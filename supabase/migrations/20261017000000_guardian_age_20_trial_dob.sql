-- Guardians are needed up to and including age 19 (was 17): anyone under 20 on the studio's today is treated as a child.
-- Trial bookings now take a date of birth and follow the same rule: under 20 needs a guardian (their own phone is
-- optional), 20 and over needs their own phone and has no guardians. Older trial records keep a null date of birth.

-- =====================================================================
-- The age line
-- =====================================================================

create or replace function private.is_kid(p_studio_id bigint, p_date_of_birth date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select extract(year from age(private.studio_today(p_studio_id), p_date_of_birth)) < 20;
$$;

-- Same columns as before; only the age in is_kid and the guardian columns changes.
create or replace view public.student_overview with (security_invoker = true) as
select
  st.id,
  st.studio_id,
  st.student_number,
  st.full_name,
  st.phone,
  st.email,
  st.date_of_birth,
  extract(year from age(t.today, st.date_of_birth))::integer as age_years,
  (extract(year from age(t.today, st.date_of_birth)) < 20) as is_kid,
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
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 20) as guardian1_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 20) as guardian1_phone,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 20) as guardian2_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 20) as guardian2_phone,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 20) as guardian1_id,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 20) as guardian2_id
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today;

create or replace view public.student_guardian_overview with (security_invoker = true) as
select
  sg.studio_id,
  sg.student_id,
  st.student_number,
  st.full_name as student_name,
  (st.archived_at is not null) as student_archived,
  (extract(year from age((now() at time zone s.timezone)::date, st.date_of_birth)) < 20) as is_kid,
  sg.slot,
  g.id as guardian_id,
  g.full_name as guardian_name,
  g.phone as guardian_phone
from public.student_guardians sg
join public.students st on st.id = sg.student_id
join public.studios s on s.id = st.studio_id
join public.guardians g on g.id = sg.guardian_id;

-- =====================================================================
-- Trial members: date of birth, and a phone that is optional under 20
-- =====================================================================

alter table public.leads
  add column date_of_birth date check (date_of_birth > date '1900-01-01'),
  alter column phone drop not null,
  add check (phone is not null or guardian_phone is not null);

drop function public.book_trial(bigint, date, text, text, text, text, text, text, text, text, text);
create function public.book_trial(
  p_batch_id        bigint,
  p_trial_date      date,
  p_full_name       text,
  p_date_of_birth   date,
  p_phone           text default null,
  p_email           text default null,
  p_guardian_name   text default null,
  p_guardian_phone  text default null,
  p_source          text default null,
  p_notes           text default null,
  p_guardian2_name  text default null,
  p_guardian2_phone text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_lead_id   bigint;
  v_trial_id  bigint;
begin
  v_studio_id := private.assert_trial_slot(p_batch_id, p_trial_date);

  if p_date_of_birth is null then
    raise exception 'enter the trial member''s date of birth';
  end if;
  if p_date_of_birth > private.studio_today(v_studio_id) then
    raise exception 'date of birth cannot be in the future';
  end if;

  -- The pairing rules (name with phone, a second guardian only after the first, two different numbers) are table checks.
  if private.is_kid(v_studio_id, p_date_of_birth) then
    if p_guardian_phone is null then
      raise exception 'a trial member under 20 needs at least one guardian';
    end if;
  else
    if p_phone is null then
      raise exception 'a trial member aged 20 or over needs their own phone';
    end if;
    if coalesce(nullif(trim(p_guardian_name), ''), p_guardian_phone, nullif(trim(p_guardian2_name), ''), p_guardian2_phone) is not null then
      raise exception 'a trial member aged 20 or over has no guardians';
    end if;
  end if;

  perform set_config('app.change_reason', 'trial booked', true);

  insert into public.leads (
    studio_id, full_name, date_of_birth, phone, email, guardian_name, guardian_phone, guardian2_name, guardian2_phone,
    source, notes, status)
  values (
    v_studio_id, trim(p_full_name), p_date_of_birth, p_phone, nullif(trim(p_email), ''), nullif(trim(p_guardian_name), ''),
    p_guardian_phone, nullif(trim(p_guardian2_name), ''), p_guardian2_phone,
    nullif(trim(p_source), ''), nullif(trim(p_notes), ''), 'trial_scheduled')
  returning id into v_lead_id;

  insert into public.trials (studio_id, lead_id, batch_id, trial_date)
  values (v_studio_id, v_lead_id, p_batch_id, p_trial_date)
  returning id into v_trial_id;

  return v_trial_id;
end;
$$;

-- Appends the date of birth; earlier columns are unchanged.
create or replace view public.trial_overview with (security_invoker = true) as
select
  l.id as lead_id,
  l.studio_id,
  l.full_name,
  l.phone,
  l.email,
  l.guardian_name,
  l.guardian_phone,
  l.source,
  l.notes,
  l.created_at,
  tr.id as trial_id,
  tr.batch_id,
  b.name as batch_name,
  tr.trial_date,
  tr.trial_date + 14 as follow_up_ends_on,
  a.status as attendance_status,
  case
    when tr.id is null then 'no_trial'
    when tr.trial_date > t.today then 'booked'
    when tr.trial_date + 14 >= t.today then 'follow_up'
    else 'not_converted'
  end as stage,
  l.guardian2_name,
  l.guardian2_phone,
  l.date_of_birth
from public.leads l
cross join lateral (select private.studio_today(l.studio_id) as today) t
left join public.trials tr on tr.lead_id = l.id and not tr.is_cancelled
left join public.batches b on b.id = tr.batch_id
left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = tr.trial_date
left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
where l.converted_student_id is null;

-- =====================================================================
-- Security
-- =====================================================================

revoke execute on function
  public.book_trial(bigint, date, text, date, text, text, text, text, text, text, text, text)
from public, anon, authenticated;
grant execute on function
  public.book_trial(bigint, date, text, date, text, text, text, text, text, text, text, text)
to authenticated;
