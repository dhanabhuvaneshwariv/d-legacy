-- Pausing a membership: the owner puts it on hold for a number of days, months or years and the end date moves
-- later by the length of the pause. Resuming early takes the unused days back. A renewal that already exists is
-- moved by the same number of days. A paused student is listed in the attendance list as "Paused" but cannot be marked.

drop view public.student_overview;
drop view public.membership_overview;

-- end_date used to be start + duration - 1. pause_days is the total length of the pauses applied so far.
alter table public.memberships add column pause_days integer not null default 0 check (pause_days >= 0);
alter table public.memberships drop column end_date;
alter table public.memberships
  add column end_date date generated always as (start_date + (duration_days - 1 + pause_days)) stored;
create index memberships_end_date_idx on public.memberships (studio_id, end_date);

-- paused_from is the first paused day; resume_on is the first day back (the pause covers paused_from up to,
-- not including, resume_on). planned_resume_on keeps what was first agreed when a pause is ended early.
create table public.membership_pauses (
  id                bigint generated always as identity primary key,
  studio_id         bigint not null,
  membership_id     bigint not null,
  paused_from       date not null,
  planned_resume_on date not null,
  resume_on         date not null,
  length_amount     integer not null check (length_amount > 0),
  length_unit       text not null check (length_unit in ('days', 'months', 'years')),
  days              integer generated always as (resume_on - paused_from) stored,
  created_at        timestamptz not null default now(),
  created_by        uuid,
  check (planned_resume_on > paused_from),
  check (resume_on >= paused_from and resume_on <= planned_resume_on),
  unique (studio_id, id),
  foreign key (studio_id, membership_id) references public.memberships (studio_id, id)
);
create index membership_pauses_membership_idx on public.membership_pauses (membership_id);

create trigger membership_pauses_no_delete before delete on public.membership_pauses
  for each row execute function public.tg_block_delete();
create trigger membership_pauses_audit after insert or update or delete on public.membership_pauses
  for each row execute function public.tg_audit();

alter table public.membership_pauses enable row level security;
create policy membership_pauses_select on public.membership_pauses for select to authenticated
  using (private.is_studio_member(studio_id));

create or replace function public.tg_memberships_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.studio_id, new.student_id, new.combo_id, new.duration_days,
      new.list_price_rupees, new.discount_rupees, new.created_at, new.created_by, new.renewed_from_membership_id)
     is distinct from
     (old.id, old.studio_id, old.student_id, old.combo_id, old.duration_days,
      old.list_price_rupees, old.discount_rupees, old.created_at, old.created_by, old.renewed_from_membership_id) then
    raise exception 'membership price and terms cannot be changed; cancel it and create a new one';
  end if;
  if old.lifecycle = 'cancelled' then
    raise exception 'membership is cancelled';
  end if;
  if old.lifecycle = 'activated' and new.lifecycle = 'pending_activation' then
    raise exception 'an activated membership cannot go back to awaiting activation';
  end if;
  if old.start_date is not null and new.start_date is distinct from old.start_date
     and coalesce(current_setting('app.change_reason', true), '') = '' then
    raise exception 'a reason is required to change the start date';
  end if;
  if new.pause_days is distinct from old.pause_days
     and coalesce(current_setting('app.change_reason', true), '') = '' then
    raise exception 'pause days can only change by pausing or resuming a membership';
  end if;
  return new;
end;
$$;

-- The pause days on a membership always equal the days of its recorded pauses; checked at commit.
create function private.check_pause_totals(p_membership_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_recorded integer;
  v_total    integer;
begin
  select m.pause_days into v_recorded from public.memberships m where m.id = p_membership_id;
  if v_recorded is null then
    return;
  end if;
  select coalesce(sum(p.days), 0) into v_total from public.membership_pauses p where p.membership_id = p_membership_id;
  if v_recorded <> v_total then
    raise exception 'the pause days of a membership must match its recorded pauses';
  end if;
end;
$$;

create function private.tg_pause_totals()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'memberships' then
    perform private.check_pause_totals(new.id);
  else
    perform private.check_pause_totals(case when tg_op = 'DELETE' then old.membership_id else new.membership_id end);
  end if;
  return null;
end;
$$;

create constraint trigger membership_pauses_totals after insert or update or delete on public.membership_pauses
  deferrable initially deferred for each row execute function private.tg_pause_totals();
create constraint trigger memberships_pause_totals after update of pause_days on public.memberships
  deferrable initially deferred for each row execute function private.tg_pause_totals();

-- Renewals of a paused membership (and renewals of those) move by the same number of days; negative days move them back.
create function private.shift_renewals(p_membership_id bigint, p_days integer)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_ids       bigint[];
begin
  with recursive chain as (
    select r.id from public.memberships r
    where r.renewed_from_membership_id = p_membership_id and r.lifecycle <> 'cancelled'
    union all
    select r.id from public.memberships r
    join chain c on r.renewed_from_membership_id = c.id
    where r.lifecycle <> 'cancelled')
  select array_agg(c.id) into v_ids from chain c;
  if v_ids is null then
    return;
  end if;

  select m.studio_id into v_studio_id from public.memberships m where m.id = p_membership_id;
  perform 1 from public.memberships r where r.id = any (v_ids) for update;
  if exists (select 1 from public.memberships r
             where r.id = any (v_ids) and r.lifecycle = 'activated' and r.start_date <= private.studio_today(v_studio_id)) then
    raise exception 'the renewal has already started, so this membership cannot be paused or resumed';
  end if;

  perform set_config('app.change_reason',
    case when p_days > 0 then 'moved because the earlier membership was paused'
         else 'moved back because the earlier membership was resumed early' end, true);
  update public.memberships r
  set start_date = r.start_date + p_days
  where r.id = any (v_ids) and r.lifecycle = 'activated';
end;
$$;

create function public.pause_membership(
  p_membership_id bigint,
  p_amount        integer,
  p_unit          text,
  p_start_date    date default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m      public.memberships%rowtype;
  v_today  date;
  v_start  date;
  v_resume date;
  v_days   integer;
  v_id     bigint;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);
  v_today := private.studio_today(v_m.studio_id);

  if v_m.lifecycle = 'cancelled' then
    raise exception 'a cancelled membership cannot be paused';
  end if;
  if v_m.lifecycle = 'pending_activation' then
    raise exception 'a membership awaiting activation cannot be paused';
  end if;
  if p_amount is null or p_amount < 1 then
    raise exception 'enter the pause length as a whole number above 0';
  end if;
  if p_unit is null or p_unit not in ('days', 'months', 'years') then
    raise exception 'choose days, months or years';
  end if;
  if (p_unit = 'days' and p_amount > 1826) or (p_unit = 'months' and p_amount > 60) or (p_unit = 'years' and p_amount > 5) then
    raise exception 'a pause can be at most 5 years';
  end if;

  v_start := coalesce(p_start_date, v_today);
  if v_m.end_date < v_today then
    raise exception 'this membership has already ended';
  end if;
  if v_start < v_today then
    raise exception 'a pause cannot start in the past';
  end if;
  if v_start > v_today + 30 then
    raise exception 'a pause can start at most 30 days from today';
  end if;
  if v_start < v_m.start_date then
    raise exception 'a pause cannot start before the membership does';
  end if;
  if v_start > v_m.end_date then
    raise exception 'a pause cannot start after the membership ends';
  end if;

  v_resume := case p_unit
    when 'days' then v_start + p_amount
    when 'months' then (v_start + make_interval(months => p_amount))::date
    else (v_start + make_interval(years => p_amount))::date end;
  v_days := v_resume - v_start;

  if exists (select 1 from public.membership_pauses p
             where p.membership_id = v_m.id and p.days > 0 and p.paused_from < v_resume and p.resume_on > v_start) then
    raise exception 'this membership already has a pause in that period';
  end if;

  perform private.shift_renewals(v_m.id, v_days);

  perform set_config('app.change_reason', 'membership paused', true);
  insert into public.membership_pauses (studio_id, membership_id, paused_from, planned_resume_on, resume_on, length_amount, length_unit, created_by)
  values (v_m.studio_id, v_m.id, v_start, v_resume, v_resume, p_amount, p_unit, auth.uid())
  returning id into v_id;
  update public.memberships set pause_days = pause_days + v_days where id = v_m.id;

  return jsonb_build_object(
    'pause_id', v_id, 'paused_from', v_start, 'resume_on', v_resume, 'days', v_days,
    'end_date', v_m.end_date + v_days);
end;
$$;

-- Ends the pause that is running today, or cancels the next one that has not started. The unused days are taken back.
create function public.resume_membership(p_membership_id bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m        public.memberships%rowtype;
  v_p        public.membership_pauses%rowtype;
  v_today    date;
  v_back_on  date;
  v_returned integer;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);
  v_today := private.studio_today(v_m.studio_id);

  if v_m.lifecycle = 'cancelled' then
    raise exception 'a cancelled membership has no pause to end';
  end if;

  select * into v_p from public.membership_pauses p
  where p.membership_id = v_m.id and p.days > 0 and p.paused_from <= v_today and p.resume_on > v_today
  order by p.paused_from limit 1;
  if v_p.id is null then
    select * into v_p from public.membership_pauses p
    where p.membership_id = v_m.id and p.days > 0 and p.paused_from > v_today
    order by p.paused_from limit 1;
  end if;
  if v_p.id is null then
    raise exception 'this membership has no pause to end';
  end if;

  v_back_on := greatest(v_today, v_p.paused_from);
  v_returned := v_p.resume_on - v_back_on;

  perform private.shift_renewals(v_m.id, -v_returned);

  perform set_config('app.change_reason', 'membership resumed', true);
  update public.membership_pauses set resume_on = v_back_on where id = v_p.id;
  update public.memberships set pause_days = pause_days - v_returned where id = v_m.id;

  return jsonb_build_object('pause_id', v_p.id, 'resume_on', v_back_on, 'returned_days', v_returned, 'end_date', v_m.end_date - v_returned);
end;
$$;

-- The start date of a membership with a pause that is running or still to come cannot be corrected.
create or replace function public.correct_membership_start_date(p_membership_id bigint, p_start_date date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);

  if v_m.lifecycle <> 'activated' then
    raise exception 'only an activated membership can have its start date corrected';
  end if;
  if p_start_date is null then
    raise exception 'a start date is required';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;
  if exists (select 1 from public.membership_pauses p
             where p.membership_id = p_membership_id and p.days > 0 and p.resume_on > private.studio_today(v_m.studio_id)) then
    raise exception 'resume the pause before changing the start date';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.memberships set start_date = p_start_date where id = p_membership_id;
end;
$$;

-- =====================================================================
-- Attendance: a paused student is listed (tagged) but cannot be marked and is never "not marked".
-- =====================================================================

drop function public.attendance_roster(bigint, date);
create function public.attendance_roster(p_batch_id bigint, p_session_date date)
returns table (student_id bigint, student_number integer, trial_id bigint, full_name text, is_trial boolean,
               attendance_status text, is_paused boolean, pause_days_left integer)
language sql stable security invoker set search_path = ''
as $$
  select st.id, st.student_number, null::bigint, st.full_name, false, a.status,
         (pz.resume_on is not null), (pz.resume_on - p_session_date)
  from public.students st
  join public.studios s on s.id = st.studio_id
  left join public.class_sessions cs on cs.batch_id = p_batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = st.id
  left join lateral (
    select p.resume_on
    from public.membership_pauses p
    join public.memberships pm on pm.id = p.membership_id
    join public.membership_batches pb on pb.membership_id = p.membership_id and pb.batch_id = p_batch_id
    where pm.student_id = st.id and pm.lifecycle = 'activated' and p.days > 0
      and p_session_date >= p.paused_from and p_session_date < p.resume_on
    order by p.resume_on desc limit 1
  ) pz on true
  where st.id in (
      select m.student_id
      from public.membership_batches mb
      join public.memberships m on m.id = mb.membership_id
      where mb.batch_id = p_batch_id
        and m.lifecycle = 'activated' and p_session_date between m.start_date and m.end_date)
    -- Same cut-off as archiving's end of enrolment: still listed on the day they were archived.
    and (st.archived_at is null or p_session_date <= (st.archived_at at time zone s.timezone)::date)
  union all
  select null::bigint, null::integer, tr.id, l.full_name, true, a.status, false, null::integer
  from public.trials tr
  join public.leads l on l.id = tr.lead_id
  left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
  where tr.batch_id = p_batch_id and tr.trial_date = p_session_date and not tr.is_cancelled
  order by 5, 4;
$$;

create or replace function public.mark_attendance(p_batch_id bigint, p_session_date date, p_entries jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id  bigint;
  v_session_id bigint;
  v_invalid    integer;
begin
  select b.studio_id into v_studio_id from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_studio_id);

  if p_session_date is null or p_session_date > private.studio_today(v_studio_id) then
    raise exception 'attendance cannot be marked for a future date';
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'entries must be a non-empty array';
  end if;

  with roster as materialized (
    select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r where not r.is_paused
  )
  select count(*) into v_invalid
  from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint, status text)
  where num_nonnulls(e.student_id, e.trial_id) <> 1
     or e.status is null or e.status not in ('present', 'absent')
     or not exists (select 1 from roster r
                    where r.student_id is not distinct from e.student_id and r.trial_id is not distinct from e.trial_id);
  if v_invalid > 0 then
    raise exception '% attendance entries are invalid (no active membership on that date, membership paused, wrong trial, or bad status)', v_invalid;
  end if;

  -- Students and trials are checked separately: student #1 and trial #1 are different people.
  if (select count(e.student_id) <> count(distinct e.student_id) or count(e.trial_id) <> count(distinct e.trial_id)
      from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint)) then
    raise exception 'each student or trial can appear only once';
  end if;

  perform set_config('app.change_reason', 'attendance marked', true);

  insert into public.class_sessions (studio_id, batch_id, session_date, created_by)
  values (v_studio_id, p_batch_id, p_session_date, auth.uid())
  on conflict (batch_id, session_date) do nothing;

  select cs.id into v_session_id
  from public.class_sessions cs
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date;

  insert into public.attendance (studio_id, session_id, student_id, status, marked_by)
  select v_studio_id, v_session_id, e.student_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(student_id bigint, status text)
  where e.student_id is not null
  on conflict (session_id, student_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  insert into public.attendance (studio_id, session_id, trial_id, status, marked_by)
  select v_studio_id, v_session_id, e.trial_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  where e.trial_id is not null
  on conflict (session_id, trial_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  -- Attending a trial moves the lead forward so the follow-up becomes due.
  update public.leads l
  set status = 'trial_attended'
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  join public.trials tr on tr.id = e.trial_id
  where e.status = 'present' and l.id = tr.lead_id
    and l.status in ('new', 'contacted', 'trial_scheduled');

  return v_session_id;
end;
$$;

create or replace function public.student_attendance(p_student_id bigint)
returns table (batch_id bigint, batch_name text, class_date date, status text,
               membership_id bigint, membership_start date, membership_end date)
language sql stable security invoker set search_path = ''
as $$
  with days as (
    select mb.batch_id, m.id as membership_id, m.start_date, m.end_date, d::date as class_date
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    join public.students st on st.id = m.student_id
    join public.studios s on s.id = m.studio_id
    cross join lateral generate_series(m.start_date, least(m.end_date, private.studio_today(m.studio_id)), interval '1 day') d
    where m.student_id = p_student_id and m.lifecycle = 'activated'
      and (st.archived_at is null or d::date <= (st.archived_at at time zone s.timezone)::date)
      and not exists (select 1 from public.membership_pauses p
                      where p.membership_id = m.id and p.days > 0 and d::date >= p.paused_from and d::date < p.resume_on)
  )
  select dy.batch_id, b.name, dy.class_date, a.status, dy.membership_id, dy.start_date, dy.end_date
  from days dy
  join public.batches b on b.id = dy.batch_id
  left join public.class_sessions cs on cs.batch_id = dy.batch_id and cs.session_date = dy.class_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = p_student_id
  where cs.id is not null
     or (b.is_active and dy.class_date < private.studio_today(b.studio_id)
         and exists (select 1 from public.batch_schedules bs
                     where bs.batch_id = dy.batch_id and bs.day_of_week = extract(isodow from dy.class_date)))
  order by dy.class_date desc, b.name;
$$;

create or replace function public.unmarked_classes(p_studio_id bigint)
returns table (batch_id bigint, batch_name text, class_date date)
language sql stable security invoker set search_path = ''
as $$
  select b.id, b.name, d::date
  from public.batches b
  cross join lateral generate_series(private.studio_today(b.studio_id) - 7, private.studio_today(b.studio_id) - 1, interval '1 day') d
  where b.studio_id = p_studio_id and b.is_active
    and exists (select 1 from public.batch_schedules bs where bs.batch_id = b.id and bs.day_of_week = extract(isodow from d))
    and not exists (select 1 from public.class_sessions cs where cs.batch_id = b.id and cs.session_date = d::date)
    and exists (select 1 from public.attendance_roster(b.id, d::date) r where not r.is_paused)
  order by d desc, b.name;
$$;

-- =====================================================================
-- Views: a running pause makes the status 'paused'
-- =====================================================================

create view public.membership_overview with (security_invoker = true) as
with paid as (
  select p.membership_id, sum(p.amount_rupees)::integer as paid_rupees
  from public.payments p
  where p.voided_at is null
  group by p.membership_id
)
select
  m.id,
  m.studio_id,
  m.student_id,
  m.combo_id,
  m.duration_days,
  m.list_price_rupees,
  m.discount_rupees,
  m.amount_due_rupees,
  coalesce(pd.paid_rupees, 0)                       as paid_rupees,
  m.amount_due_rupees - coalesce(pd.paid_rupees, 0) as outstanding_rupees,
  m.lifecycle,
  m.start_date,
  m.end_date,
  case when m.end_date >= t.today then m.end_date - t.today end as days_left,
  case
    when m.lifecycle = 'cancelled'                                          then 'cancelled'
    when m.lifecycle = 'pending_activation'                                 then 'awaiting_activation'
    when pz.paused_from <= t.today                                          then 'paused'
    when m.start_date > t.today                                             then 'upcoming'
    when m.end_date = t.today                                               then 'expires_today'
    when m.end_date > t.today and m.end_date - t.today <= s.expiring_soon_days then 'expiring_soon'
    when m.end_date > t.today                                               then 'active'
    when t.today - m.end_date <= s.recently_expired_days                    then 'recently_expired'
    else 'expired'
  end as status,
  m.created_at,
  exists (select 1 from public.memberships r
          where r.renewed_from_membership_id = m.id and r.lifecycle <> 'cancelled') as is_renewed,
  (st.archived_at is not null) as student_archived,
  (m.renewed_from_membership_id is not null and m.lifecycle = 'activated'
   and m.start_date between t.today - 7 and t.today) as recently_renewed,
  pz.paused_from as pause_from,
  pz.resume_on as pause_resume_on,
  case when pz.paused_from <= t.today then pz.resume_on - t.today end as pause_days_left
from public.memberships m
join public.studios s on s.id = m.studio_id
join public.students st on st.id = m.student_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join paid pd on pd.membership_id = m.id
left join lateral (
  select p.paused_from, p.resume_on
  from public.membership_pauses p
  where p.membership_id = m.id and p.days > 0 and p.resume_on > t.today
  order by p.paused_from limit 1
) pz on m.lifecycle = 'activated';

create view public.student_overview with (security_invoker = true) as
select
  st.id,
  st.studio_id,
  st.student_number,
  st.full_name,
  st.phone,
  st.email,
  st.date_of_birth,
  extract(year from age(t.today, st.date_of_birth))::integer as age_years,
  (extract(year from age(t.today, st.date_of_birth)) < 18) as is_kid,
  st.joined_on,
  st.archived_at,
  case
    when st.archived_at is not null then 'archived'
    when bool_or(mo.status = 'expires_today' and not mo.is_renewed) then 'expires_today'
    when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then
      case when bool_or(mo.recently_renewed) then 'recently_renewed' else 'active' end
    when bool_or(mo.status = 'paused') then 'paused'
    when bool_or(mo.status = 'awaiting_activation') then 'awaiting_activation'
    when bool_or(mo.status = 'upcoming') then 'upcoming'
    when bool_or(mo.status = 'recently_expired') then 'recently_expired'
    when bool_or(mo.status = 'expired') then 'inactive'
    else 'new'
  end as status,
  coalesce(sum(mo.outstanding_rupees) filter (where mo.status <> 'cancelled'), 0)::integer as outstanding_rupees,
  max(mo.end_date) filter (where mo.status <> 'cancelled') as latest_end_date,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_phone,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_phone,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_id,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_id
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today;

-- =====================================================================
-- Security
-- =====================================================================

revoke all on public.membership_pauses, public.membership_overview, public.student_overview from anon, authenticated;
grant select on public.membership_pauses, public.membership_overview, public.student_overview to authenticated;

revoke execute on function
  private.check_pause_totals(bigint),
  private.tg_pause_totals(),
  private.shift_renewals(bigint, integer)
from public, anon, authenticated;

revoke execute on function
  public.pause_membership(bigint, integer, text, date),
  public.resume_membership(bigint),
  public.attendance_roster(bigint, date)
from public, anon, authenticated;
grant execute on function
  public.pause_membership(bigint, integer, text, date),
  public.resume_membership(bigint),
  public.attendance_roster(bigint, date)
to authenticated;
