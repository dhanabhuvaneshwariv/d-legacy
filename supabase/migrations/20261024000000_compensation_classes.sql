-- Compensatory classes (see COMPENSATION_CLASSES_DESIGN.md).
-- Compensation groups: batches that cover for each other. A 'credits' group gives one credit per marked absence,
--   used by coming to another batch of the group (both meeting at least twice a week) while the membership runs.
--   An 'open' group (Zumba) lets a member come to any other batch of the group while their membership runs, with no
--   credits. A batch in no group takes no part, except for the 1-month extra class below.
-- Packages: a membership of 31 days or less ('one_extra_class') may also use at most one leftover credit in the 7
--   days after it ends, in its own batch or its group; it is lost once a renewal of the same batch starts. Longer
--   memberships ('per_miss_until_end') lose their credits at the end date. The rule is copied from the duration when
--   a membership is sold; older memberships take it from their own length.
-- Credits are a balance per membership: absences earned - compensatory classes used + debt carried in. Correcting an
--   absence to present can leave a debt, which the student's next membership in the same group takes over.
--   Cancelled memberships take no part (their credits and debt are dropped).
-- A student can't hold current memberships in two different batches of one credits group.

-- =====================================================================
-- Groups and rules
-- =====================================================================

create table public.compensation_groups (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null references public.studios (id),
  name       text not null check (length(trim(name)) > 0),
  access     text not null default 'credits' check (access in ('credits', 'open')),
  created_at timestamptz not null default now(),
  unique (studio_id, id)
);
create unique index compensation_groups_name_uq on public.compensation_groups (studio_id, lower(name));

create trigger compensation_groups_audit after insert or update or delete on public.compensation_groups
  for each row execute function public.tg_audit();

alter table public.compensation_groups enable row level security;
create policy compensation_groups_select on public.compensation_groups for select to authenticated
  using (private.is_studio_member(studio_id));
create policy compensation_groups_insert on public.compensation_groups for insert to authenticated
  with check (private.is_studio_member(studio_id));
create policy compensation_groups_update on public.compensation_groups for update to authenticated
  using (private.is_studio_member(studio_id)) with check (private.is_studio_member(studio_id));

alter table public.batches add column compensation_group_id bigint;
alter table public.batches
  add foreign key (studio_id, compensation_group_id) references public.compensation_groups (studio_id, id);

alter table public.durations
  add column compensation_rule text check (compensation_rule in ('one_extra_class', 'per_miss_until_end'));
update public.durations set compensation_rule = case when days <= 31 then 'one_extra_class' else 'per_miss_until_end' end;
alter table public.durations alter column compensation_rule set not null;

-- A new duration gets the rule for its length unless one is given.
create function private.tg_durations_compensation_rule()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.compensation_rule is null then
    new.compensation_rule := case when new.days <= 31 then 'one_extra_class' else 'per_miss_until_end' end;
  end if;
  return new;
end;
$$;

create trigger durations_compensation_rule before insert on public.durations
  for each row execute function private.tg_durations_compensation_rule();

-- Null on memberships sold before this migration: they take the rule from their own length.
alter table public.memberships
  add column compensation_rule text check (compensation_rule in ('one_extra_class', 'per_miss_until_end'));

-- Copied from the duration of the same length when the membership is sold, like the price; never changed later.
create function private.tg_memberships_compensation_rule()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.compensation_rule := coalesce(
      (select d.compensation_rule from public.durations d where d.studio_id = new.studio_id and d.days = new.duration_days),
      case when new.duration_days <= 31 then 'one_extra_class' else 'per_miss_until_end' end);
  elsif new.compensation_rule is distinct from old.compensation_rule then
    raise exception 'a membership''s compensation rule cannot be changed';
  end if;
  return new;
end;
$$;

create trigger memberships_compensation_rule before insert or update on public.memberships
  for each row execute function private.tg_memberships_compensation_rule();

-- A compensatory class is an attendance row (always present) on the session the student came to, pointing at the
-- membership it belongs to: 'credit' uses one of its credits, 'open' is a visit within an open group.
alter table public.attendance
  add column compensation_membership_id bigint,
  add column compensation_kind text check (compensation_kind in ('credit', 'open')),
  add foreign key (studio_id, compensation_membership_id) references public.memberships (studio_id, id),
  add check ((compensation_membership_id is null) = (compensation_kind is null)),
  add check (compensation_kind is null or (status = 'present' and student_id is not null));
create index attendance_compensation_idx on public.attendance (compensation_membership_id)
  where compensation_membership_id is not null;

-- =====================================================================
-- One batch per credits group
-- =====================================================================

create function private.tg_membership_batches_one_per_group()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_student bigint;
  v_group   bigint;
  v_other   text;
begin
  select m.student_id into v_student from public.memberships m where m.id = new.membership_id and m.lifecycle <> 'cancelled';
  select b.compensation_group_id into v_group
  from public.batches b
  join public.compensation_groups g on g.id = b.compensation_group_id and g.access = 'credits'
  where b.id = new.batch_id;
  if v_student is null or v_group is null then
    return null;
  end if;

  select ob.name into v_other
  from public.membership_batches mb
  join public.memberships m on m.id = mb.membership_id
  join public.batches ob on ob.id = mb.batch_id
  where m.student_id = v_student and m.id <> new.membership_id
    and ob.compensation_group_id = v_group and mb.batch_id <> new.batch_id
    and (m.lifecycle = 'pending_activation' or (m.lifecycle = 'activated' and m.end_date >= private.studio_today(m.studio_id)))
  limit 1;
  if v_other is not null then
    raise exception 'this student already has a membership in %, which is in the same compensation group', v_other;
  end if;
  return null;
end;
$$;

create trigger membership_batches_one_per_group after insert on public.membership_batches
  for each row execute function private.tg_membership_batches_one_per_group();

-- =====================================================================
-- Credits
-- =====================================================================

-- One row per activated single-batch membership of the student. balance = earned - used + carried_debt, where
-- carried_debt (0 or less) is what their previous membership in the same group (or the same batch, when it is in no
-- group) still owed. in_credit_group: the batch is in a credits group and meets at least twice a week.
create function public.compensation_credits(p_student_id bigint)
returns table (membership_id bigint, batch_id bigint, batch_name text, group_id bigint, group_name text, group_access text,
               rule text, start_date date, end_date date, in_credit_group boolean, earned integer, used_during integer,
               used_after integer, carried_debt integer, balance integer, renewal_start date)
language sql stable security invoker set search_path = ''
as $$
  with recursive ms as (
    select m.id, mb.batch_id, b.name as batch_name, g.id as group_id, g.name as group_name, g.access as group_access,
           coalesce(m.compensation_rule, case when m.duration_days <= 31 then 'one_extra_class' else 'per_miss_until_end' end) as rule,
           m.start_date, m.end_date,
           coalesce(g.access = 'credits' and (select count(*) from public.batch_schedules bs where bs.batch_id = mb.batch_id) >= 2, false) as in_credit_group,
           case when g.access = 'open' then 0 else
             (select count(*)::integer from public.attendance a join public.class_sessions cs on cs.id = a.session_id
              where a.student_id = m.student_id and cs.batch_id = mb.batch_id and a.status = 'absent'
                and cs.session_date between m.start_date and m.end_date)
           end as earned,
           (select count(*)::integer from public.attendance a join public.class_sessions cs on cs.id = a.session_id
            where a.compensation_membership_id = m.id and a.compensation_kind = 'credit' and cs.session_date <= m.end_date) as used_during,
           (select count(*)::integer from public.attendance a join public.class_sessions cs on cs.id = a.session_id
            where a.compensation_membership_id = m.id and a.compensation_kind = 'credit' and cs.session_date > m.end_date) as used_after,
           (select min(r.start_date) from public.memberships r join public.membership_batches rb on rb.membership_id = r.id
            where r.student_id = m.student_id and rb.batch_id = mb.batch_id and r.lifecycle = 'activated'
              and r.start_date > m.end_date) as renewal_start,
           coalesce(g.id, -mb.batch_id) as chain_key,
           row_number() over (partition by coalesce(g.id, -mb.batch_id) order by m.start_date, m.id) as seq
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    join public.batches b on b.id = mb.batch_id
    left join public.compensation_groups g on g.id = b.compensation_group_id
    where m.student_id = p_student_id and m.lifecycle = 'activated' and m.combo_id is null
  ),
  chain as (
    select ms.*, 0 as carried_debt from ms where ms.seq = 1
    union all
    select n.*, least(0, p.earned - p.used_during - p.used_after + p.carried_debt)
    from chain p join ms n on n.chain_key = p.chain_key and n.seq = p.seq + 1
  )
  select c.id, c.batch_id, c.batch_name, c.group_id, c.group_name, c.group_access, c.rule, c.start_date, c.end_date,
         c.in_credit_group, c.earned, c.used_during, c.used_after, c.carried_debt,
         c.earned - c.used_during - c.used_after + c.carried_debt, c.renewal_start
  from chain c
  order by c.start_date, c.id;
$$;

-- Whether the membership can be used for a compensatory class in this batch on this day. reason is null when it can;
-- kind is 'credit' or 'open', and available the credits left (null for an open group).
create function private.compensation_check(p_membership_id bigint, p_batch_id bigint, p_date date,
                                           out kind text, out available integer, out reason text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_m            public.memberships%rowtype;
  v_student      public.students%rowtype;
  v_own          bigint;
  v_own_group    bigint;
  v_access       text;
  v_target       public.batches%rowtype;
  v_c            record;
  v_in_group     boolean;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id;
  select * into v_target from public.batches b where b.id = p_batch_id;
  if v_m.id is null or v_target.id is null or v_target.studio_id <> v_m.studio_id
     or v_m.lifecycle <> 'activated' or v_m.combo_id is not null then
    reason := 'this membership cannot be used for a compensatory class';
    return;
  end if;
  select mb.batch_id into v_own from public.membership_batches mb where mb.membership_id = v_m.id;
  select b.compensation_group_id, g.access into v_own_group, v_access
  from public.batches b left join public.compensation_groups g on g.id = b.compensation_group_id
  where b.id = v_own;
  select * into v_student from public.students s where s.id = v_m.student_id;

  if v_student.archived_at is not null then
    reason := 'this student is archived';
    return;
  end if;
  if exists (select 1 from public.membership_pauses p
             where p.membership_id = v_m.id and p.days > 0 and p_date >= p.paused_from and p_date < p.resume_on) then
    reason := 'this membership is paused on that day';
    return;
  end if;
  if exists (select 1 from public.attendance a join public.class_sessions cs on cs.id = a.session_id
             where cs.batch_id = p_batch_id and cs.session_date = p_date and a.student_id = v_m.student_id)
     or exists (select 1 from public.memberships om join public.membership_batches omb on omb.membership_id = om.id
                where om.student_id = v_m.student_id and omb.batch_id = p_batch_id and om.lifecycle = 'activated'
                  and p_date between om.start_date and om.end_date) then
    reason := 'this student is already on this class''s attendance list';
    return;
  end if;

  if v_access = 'open' then
    if p_batch_id = v_own or v_target.compensation_group_id is distinct from v_own_group then
      reason := 'this batch is not in the same compensation group';
    elsif p_date not between v_m.start_date and v_m.end_date then
      reason := 'the membership is not running on that day';
    else
      kind := 'open';
    end if;
    return;
  end if;

  select * into v_c from public.compensation_credits(v_m.student_id) c where c.membership_id = v_m.id;
  v_in_group := coalesce(v_access = 'credits' and p_batch_id <> v_own and v_target.compensation_group_id = v_own_group
    and (select count(*) from public.batch_schedules bs where bs.batch_id = v_own) >= 2
    and (select count(*) from public.batch_schedules bs where bs.batch_id = p_batch_id) >= 2, false);

  if p_date between v_m.start_date and v_m.end_date then
    if not v_in_group then
      reason := 'compensation is only in another batch of the same compensation group, and both must meet at least twice a week';
      return;
    end if;
    available := greatest(0, v_c.balance);
  elsif v_c.rule = 'one_extra_class' and p_date > v_m.end_date and p_date <= v_m.end_date + 7 then
    if p_batch_id <> v_own and not v_in_group then
      reason := 'the extra class is in the student''s own batch or another batch of its compensation group';
      return;
    end if;
    if v_c.renewal_start is not null and v_c.renewal_start <= p_date then
      reason := 'the extra class ends once the renewal starts';
      return;
    end if;
    available := greatest(0, least(1, v_c.earned - v_c.used_during + v_c.carried_debt) - v_c.used_after);
  else
    reason := 'no compensation credit can be used on that day';
    return;
  end if;

  if available < 1 then
    reason := 'no compensation credit left';
  elsif (private.is_kid(v_m.studio_id, v_student.date_of_birth) and v_target.age_group = 'adults')
     or (not private.is_kid(v_m.studio_id, v_student.date_of_birth) and v_target.age_group = 'kids') then
    reason := 'this batch is for another age group';
  else
    kind := 'credit';
  end if;
end;
$$;

-- Everyone who can be added to this class as a compensatory class, one row per membership.
create function public.compensation_candidates(p_batch_id bigint, p_session_date date)
returns table (membership_id bigint, student_id bigint, student_number integer, full_name text, kind text,
               from_batch_name text, available integer)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_target public.batches%rowtype;
begin
  select * into v_target from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_target.studio_id);
  return query
    select m.id, st.id, st.student_number, st.full_name, c.kind, ob.name, c.available
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    join public.batches ob on ob.id = mb.batch_id
    join public.students st on st.id = m.student_id
    cross join lateral private.compensation_check(m.id, p_batch_id, p_session_date) c
    where m.studio_id = v_target.studio_id and m.lifecycle = 'activated' and m.combo_id is null
      and (ob.id = p_batch_id or ob.compensation_group_id = v_target.compensation_group_id)
      and p_session_date between m.start_date and m.end_date + 7
      and c.reason is null
    order by st.full_name, m.id;
end;
$$;

-- Adds a student who came for a compensatory class: marked present on that session, using the given membership.
create function public.add_compensation(p_batch_id bigint, p_session_date date, p_membership_id bigint)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id  bigint;
  v_student_id bigint;
  v_kind       text;
  v_reason     text;
  v_session_id bigint;
  v_id         bigint;
begin
  select b.studio_id into v_studio_id from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_studio_id);
  if p_session_date is null or p_session_date > private.studio_today(v_studio_id) then
    raise exception 'attendance cannot be marked for a future date';
  end if;

  -- One at a time per membership, so two quick taps can't spend the same credit twice.
  select m.student_id into v_student_id from public.memberships m
  where m.id = p_membership_id and m.studio_id = v_studio_id for update;
  if v_student_id is null then
    raise exception 'membership not found';
  end if;

  select c.kind, c.reason into v_kind, v_reason from private.compensation_check(p_membership_id, p_batch_id, p_session_date) c;
  if v_reason is not null then
    raise exception '%', v_reason;
  end if;

  perform set_config('app.change_reason', 'compensatory class added', true);

  insert into public.class_sessions (studio_id, batch_id, session_date, created_by)
  values (v_studio_id, p_batch_id, p_session_date, auth.uid())
  on conflict (batch_id, session_date) do nothing;

  select cs.id into v_session_id
  from public.class_sessions cs
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date;

  insert into public.attendance (studio_id, session_id, student_id, status, marked_by, compensation_membership_id, compensation_kind)
  values (v_studio_id, v_session_id, v_student_id, 'present', auth.uid(), p_membership_id, v_kind)
  returning id into v_id;
  return v_id;
end;
$$;

-- Takes back a compensatory class added by mistake; a used credit comes back.
create function public.remove_compensation(p_attendance_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_a public.attendance%rowtype;
begin
  select * into v_a from public.attendance a where a.id = p_attendance_id;
  perform private.assert_studio_member(v_a.studio_id);
  if v_a.compensation_membership_id is null then
    raise exception 'only a compensatory class can be removed';
  end if;
  perform set_config('app.change_reason', 'compensatory class removed', true);
  delete from public.attendance where id = p_attendance_id;
end;
$$;

-- =====================================================================
-- Attendance: compensatory classes on the list, in the register and in the student's history
-- =====================================================================

-- Appends is_compensation, compensation_kind, compensation_from (the student's own batch) and attendance_id.
-- Compensatory classes are listed after the regulars; they are always present and are not marked here.
drop function public.attendance_roster(bigint, date);
create function public.attendance_roster(p_batch_id bigint, p_session_date date)
returns table (student_id bigint, student_number integer, trial_id bigint, full_name text, is_trial boolean,
               attendance_status text, is_paused boolean, pause_days_left integer,
               is_compensation boolean, compensation_kind text, compensation_from text, attendance_id bigint)
language sql stable security invoker set search_path = ''
as $$
  select st.id, st.student_number, null::bigint, st.full_name, false, a.status,
         (pz.resume_on is not null), (pz.resume_on - p_session_date), false, null::text, null::text, a.id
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
  select null::bigint, null::integer, tr.id, l.full_name, true, a.status, false, null::integer,
         false, null::text, null::text, a.id
  from public.trials tr
  join public.leads l on l.id = tr.lead_id
  left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
  where tr.batch_id = p_batch_id and tr.trial_date = p_session_date and not tr.is_cancelled
  union all
  select st.id, st.student_number, null::bigint, st.full_name, false, a.status, false, null::integer,
         true, a.compensation_kind, ob.name, a.id
  from public.class_sessions cs
  join public.attendance a on a.session_id = cs.id and a.compensation_membership_id is not null
  join public.students st on st.id = a.student_id
  join public.membership_batches mb on mb.membership_id = a.compensation_membership_id
  join public.batches ob on ob.id = mb.batch_id
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date
  order by 5, 9, 4;
$$;

-- Same as before, except that compensatory classes can't be sent here (add_compensation / remove_compensation).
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
    except
    select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r where r.is_compensation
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

-- Appends is_compensation, compensation_kind and compensation_from (the student's own batch).
drop view public.attendance_history;
create view public.attendance_history with (security_invoker = true) as
select
  cs.studio_id,
  cs.batch_id,
  cs.session_date,
  a.student_id,
  a.trial_id,
  coalesce(st.full_name, l.full_name) as full_name,
  st.student_number,
  (a.trial_id is not null) as is_trial,
  a.status,
  (a.compensation_membership_id is not null) as is_compensation,
  a.compensation_kind,
  (select ob.name from public.membership_batches mb join public.batches ob on ob.id = mb.batch_id
   where mb.membership_id = a.compensation_membership_id limit 1) as compensation_from
from public.attendance a
join public.class_sessions cs on cs.id = a.session_id
left join public.students st on st.id = a.student_id
left join public.trials tr on tr.id = a.trial_id
left join public.leads l on l.id = tr.lead_id;

-- Appends compensation_kind and attended_batch_name: a compensatory class is listed under the student's own batch
-- (the membership it belongs to), naming the batch they came to.
drop function public.student_attendance(bigint);
create function public.student_attendance(p_student_id bigint)
returns table (batch_id bigint, batch_name text, class_date date, status text,
               membership_id bigint, membership_start date, membership_end date,
               compensation_kind text, attended_batch_name text)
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
  select * from (
    select dy.batch_id, b.name, dy.class_date, a.status, dy.membership_id, dy.start_date, dy.end_date,
           null::text, null::text
    from days dy
    join public.batches b on b.id = dy.batch_id
    left join public.class_sessions cs on cs.batch_id = dy.batch_id and cs.session_date = dy.class_date
    left join public.attendance a on a.session_id = cs.id and a.student_id = p_student_id
    where cs.id is not null
       or (b.is_active and dy.class_date < private.studio_today(b.studio_id)
           and exists (select 1 from public.batch_schedules bs
                       where bs.batch_id = dy.batch_id and bs.day_of_week = extract(isodow from dy.class_date)))
    union all
    select mb.batch_id, ob.name, cs.session_date, a.status, m.id, m.start_date, m.end_date,
           a.compensation_kind, tb.name
    from public.attendance a
    join public.class_sessions cs on cs.id = a.session_id
    join public.batches tb on tb.id = cs.batch_id
    join public.memberships m on m.id = a.compensation_membership_id
    join public.membership_batches mb on mb.membership_id = m.id
    join public.batches ob on ob.id = mb.batch_id
    where a.student_id = p_student_id and a.compensation_membership_id is not null
  ) x
  order by 3 desc, 2;
$$;

-- =====================================================================
-- Security
-- =====================================================================

revoke all on public.compensation_groups, public.attendance_history from anon, authenticated;
grant select, insert, update on public.compensation_groups to authenticated;
grant select on public.attendance_history to authenticated;

revoke execute on function
  private.tg_durations_compensation_rule(),
  private.tg_memberships_compensation_rule(),
  private.tg_membership_batches_one_per_group(),
  private.compensation_check(bigint, bigint, date)
from public, anon, authenticated;

revoke execute on function
  public.compensation_credits(bigint),
  public.compensation_candidates(bigint, date),
  public.add_compensation(bigint, date, bigint),
  public.remove_compensation(bigint),
  public.attendance_roster(bigint, date),
  public.student_attendance(bigint)
from public, anon, authenticated;
grant execute on function
  public.compensation_credits(bigint),
  public.compensation_candidates(bigint, date),
  public.add_compensation(bigint, date, bigint),
  public.remove_compensation(bigint),
  public.attendance_roster(bigint, date),
  public.student_attendance(bigint)
to authenticated;
