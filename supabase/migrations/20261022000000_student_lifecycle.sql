-- Student lifecycle.
-- Students: one membership tag (the most urgent across their batches) plus "New" from registration until 30 days
--   after their first membership starts. "Expired" now covers every ended membership until the student is archived
--   (it replaces "recently expired" and "inactive"), and a student with no membership that counts is
--   "no_active_membership". "Recently renewed" now means a renewal bought in the last 7 days.
-- Archiving: a nightly job archives a student 3 months after their last membership ended, 3 months after buying a
--   part-paid membership that was never paid, or 1 month after joining / their last cancellation with no membership
--   that counts. The date and the reason are kept. A student is restored only with a running, upcoming, paused or
--   part-paid membership, or together with a new membership and payment (restore_student).
-- Trials: "Trial" (booked, or attended / not yet marked during the 2-week follow-up), "Trial No Show" (marked absent),
--   "Trial Cancelled"; 2 weeks later they are archived as "Trial Not Converted" (attended), "Trial No Show" (absent or
--   never marked) or "Trial Cancelled". An archived or cancelled trial member can be booked for another trial.

-- =====================================================================
-- Archive date and reason
-- =====================================================================

alter table public.students
  add column archive_reason text check (archive_reason in ('manual', 'expired', 'unpaid', 'no_membership'));
update public.students set archive_reason = 'manual' where archived_at is not null;
alter table public.students add check ((archived_at is null) = (archive_reason is null));

-- Archiving by hand (the app sets archived_at) is recorded as manual; restoring clears the reason.
create function private.tg_students_archive_reason()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.archived_at is null then
    new.archive_reason := null;
  elsif old.archived_at is null and new.archive_reason is null then
    new.archive_reason := 'manual';
  end if;
  return new;
end;
$$;

create trigger students_archive_reason before update on public.students
  for each row execute function private.tg_students_archive_reason();

-- A restored student needs a membership that keeps them current: running, upcoming, paused or part-paid.
-- Checked at commit, so restore_student can restore and enrol in one go.
create function private.tg_students_restore_check()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.archived_at is not null and new.archived_at is null
     and exists (select 1 from public.students s where s.id = new.id and s.archived_at is null)
     and not exists (
       select 1 from public.memberships m
       where m.student_id = new.id
         and ((m.lifecycle = 'activated' and m.end_date >= private.studio_today(m.studio_id)) or m.lifecycle = 'pending_activation')) then
    raise exception 'choose a membership and record a payment to restore this student';
  end if;
  return null;
end;
$$;

create constraint trigger students_restore_needs_membership after update of archived_at on public.students
  deferrable initially deferred for each row execute function private.tg_students_restore_check();

-- Restoring with a new membership and its first payment, all or nothing. p_lines: as for enrol_student.
create function public.restore_student(
  p_student_id        bigint,
  p_method            text,
  p_total_rupees      integer,
  p_lines             jsonb,
  p_payer_guardian_id bigint default null,
  p_payer_student_id  bigint default null,
  p_reference         text   default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
begin
  select * into v_student from public.students s where s.id = p_student_id for update;
  perform private.assert_studio_member(v_student.studio_id);
  if v_student.archived_at is null then
    raise exception 'this student is not archived';
  end if;

  perform set_config('app.change_reason', 'student restored', true);
  update public.students set archived_at = null where id = p_student_id;
  return public.enrol_student(p_student_id, p_method, p_total_rupees, p_lines, p_payer_guardian_id, null, p_reference, null, p_payer_student_id);
end;
$$;

-- =====================================================================
-- Automatic archiving (run nightly)
-- =====================================================================

-- Archives every student whom nothing keeps current, and returns how many. Kept current by: a membership that is
-- running, still to come, or ended less than 3 months ago; or a part-paid one bought less than 3 months ago.
-- With no membership that counts at all, a student has 1 month from joining or from their last cancellation.
create function private.auto_archive_students()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_row   record;
  v_count integer := 0;
begin
  for v_row in
    select st.id,
           case
             when exists (select 1 from public.memberships m where m.student_id = st.id and m.lifecycle = 'activated') then 'expired'
             when exists (select 1 from public.memberships m where m.student_id = st.id and m.lifecycle = 'pending_activation') then 'unpaid'
             else 'no_membership'
           end as reason
    from public.students st
    join public.studios s on s.id = st.studio_id
    cross join lateral (select (now() at time zone s.timezone)::date as today) t
    where st.archived_at is null
      and not exists (
        select 1 from public.memberships m
        where m.student_id = st.id
          and ((m.lifecycle = 'activated' and m.end_date > (t.today - interval '3 months')::date)
            or (m.lifecycle = 'pending_activation' and (m.created_at at time zone s.timezone)::date > (t.today - interval '3 months')::date)))
      and (exists (select 1 from public.memberships m where m.student_id = st.id and m.lifecycle <> 'cancelled')
           or greatest(st.joined_on,
                       (select max((m.cancelled_at at time zone s.timezone)::date) from public.memberships m
                        where m.student_id = st.id and m.lifecycle = 'cancelled'))
              <= (t.today - interval '1 month')::date)
  loop
    perform set_config('app.change_reason', 'archived automatically: ' || v_row.reason, true);
    update public.students set archived_at = now(), archive_reason = v_row.reason where id = v_row.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Nightly at 00:15 India time (18:45 UTC). pg_cron is enabled in the Supabase dashboard (Integrations > Cron);
-- where it is not available (such as the local test database) the job is simply not scheduled.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('dlegacy-auto-archive-students', '45 18 * * *', 'select private.auto_archive_students()');
  end if;
end;
$$;

-- =====================================================================
-- Memberships and students: tags
-- =====================================================================

drop view public.student_overview;
drop view public.membership_overview;

-- Same as before, except recently_renewed: a renewal bought (not cancelled) in the last 7 days.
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
  (m.renewed_from_membership_id is not null and m.lifecycle <> 'cancelled'
   and (m.created_at at time zone s.timezone)::date between t.today - 7 and t.today) as recently_renewed,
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

-- status: the most urgent membership tag (first match wins). is_new: from registration until 30 days after the first
-- membership starts. has_current_membership: running, upcoming, paused or part-paid (what a restore needs).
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
  (extract(year from age(t.today, st.date_of_birth)) < 20) as is_kid,
  st.joined_on,
  st.archived_at,
  case
    when st.archived_at is not null then 'archived'
    when bool_or(mo.status = 'expires_today' and not mo.is_renewed) then 'expires_today'
    when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'
    when bool_or(mo.recently_renewed) then 'recently_renewed'
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then 'active'
    when bool_or(mo.status = 'paused') then 'paused'
    when bool_or(mo.status = 'awaiting_activation') then 'awaiting_activation'
    when bool_or(mo.status = 'upcoming') then 'upcoming'
    when bool_or(mo.status in ('recently_expired', 'expired')) then 'expired'
    else 'no_active_membership'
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
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 20) as guardian2_id,
  (st.archived_at is null and case
     when f.first_start is null then coalesce(bool_or(mo.status = 'awaiting_activation'), false)
     else t.today < f.first_start + 30
   end) as is_new,
  coalesce(bool_or((mo.lifecycle = 'activated' and mo.end_date >= t.today) or mo.lifecycle = 'pending_activation'), false) as has_current_membership,
  st.archive_reason
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
cross join lateral (select min(m.start_date) as first_start from public.memberships m where m.student_id = st.id) f
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today, f.first_start;

-- =====================================================================
-- Trials: several trials over time, cancellation date, new stages
-- =====================================================================

alter table public.trials add column cancelled_at timestamptz;
update public.trials set cancelled_at = created_at where is_cancelled;

-- A person may be booked again once their last trial is over; the earlier trials stay as history.
drop index public.trials_one_live_per_lead_uq;

-- Only before the class and before anyone was marked; a trial that already happened is history.
create or replace function public.cancel_trial(p_trial_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_trial public.trials%rowtype;
  v_studio_id bigint;
begin
  select * into v_trial from public.trials t where t.id = p_trial_id for update;
  perform private.assert_studio_member(v_trial.studio_id);
  v_studio_id := v_trial.studio_id;

  if v_trial.is_cancelled then
    raise exception 'this trial is already cancelled';
  end if;
  if v_trial.trial_date < private.studio_today(v_studio_id) then
    raise exception 'a trial that has already taken place cannot be cancelled';
  end if;
  if exists (select 1 from public.attendance a where a.trial_id = p_trial_id) then
    raise exception 'attendance has already been marked for this trial';
  end if;

  perform set_config('app.change_reason', 'trial cancelled', true);

  update public.trials set is_cancelled = true, cancelled_at = now() where id = p_trial_id;
  update public.leads set status = 'new' where id = v_trial.lead_id and status = 'trial_scheduled';
end;
$$;

-- For someone whose last trial was cancelled, or is over (2 weeks after the trial day).
create or replace function public.rebook_trial(p_lead_id bigint, p_batch_id bigint, p_trial_date date)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead     public.leads%rowtype;
  v_trial_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_studio_member(v_lead.studio_id);

  if v_lead.converted_student_id is not null then
    raise exception 'this person is already a student';
  end if;
  if exists (select 1 from public.trials t where t.lead_id = p_lead_id
             and not t.is_cancelled and t.trial_date + 14 >= private.studio_today(v_lead.studio_id)) then
    raise exception 'this person already has a trial';
  end if;
  perform private.assert_trial_slot(p_batch_id, p_trial_date);
  perform private.assert_batches_fit_age(v_lead.studio_id, v_lead.date_of_birth, array[p_batch_id]);

  perform set_config('app.change_reason', 'trial rebooked', true);

  insert into public.trials (studio_id, lead_id, batch_id, trial_date)
  values (v_lead.studio_id, p_lead_id, p_batch_id, p_trial_date)
  returning id into v_trial_id;

  update public.leads set status = 'trial_scheduled' where id = p_lead_id;

  return v_trial_id;
end;
$$;

-- Reminders follow up the person's latest trial.
create or replace function public.log_trial_reminder(p_lead_id bigint, p_message text, p_sent boolean, p_slot integer default 1)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead   public.leads%rowtype;
  v_trial  public.trials%rowtype;
  v_phone  text;
  v_to     text;
  v_log_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id;
  perform private.assert_studio_member(v_lead.studio_id);

  if p_sent is null then
    raise exception 'say whether the reminder was sent';
  end if;
  if p_slot is null or p_slot not in (1, 2) then
    raise exception 'choose the primary or the secondary guardian';
  end if;
  if v_lead.converted_student_id is not null then
    raise exception 'this person is already a student';
  end if;
  select * into v_trial from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled
  order by t.trial_date desc, t.id desc limit 1;
  if v_trial.id is null then
    raise exception 'this person has no trial to follow up';
  end if;
  -- Trial day through 14 days after it (same window as trial_overview's follow-up stages).
  if private.studio_today(v_lead.studio_id) not between v_trial.trial_date and v_trial.trial_date + 14 then
    raise exception 'reminders can only be sent from the trial day until 14 days after it';
  end if;

  if v_lead.guardian_phone is null then
    if p_slot = 2 then
      raise exception 'there is no secondary guardian';
    end if;
    v_phone := v_lead.phone;
    v_to := 'trial_member';
  else
    if p_slot = 2 and v_lead.guardian2_phone is null then
      raise exception 'there is no secondary guardian';
    end if;
    v_phone := case when p_slot = 2 then v_lead.guardian2_phone else v_lead.guardian_phone end;
    v_to := 'guardian';
  end if;

  insert into public.trial_reminder_logs (studio_id, lead_id, trial_id, recipient, phone, message, outcome)
  values (
    v_lead.studio_id, p_lead_id, v_trial.id, v_to, v_phone, p_message,
    case when p_sent then 'owner_confirmed_sent' else 'owner_confirmed_not_sent' end)
  returning id into v_log_id;

  return v_log_id;
end;
$$;

-- The person's latest trial decides the stage. Earlier columns are unchanged; trial columns are empty when the latest
-- trial was cancelled. Appends cancelled_on and archived_on (the day an unconverted person moves to Archived).
-- Stages: booked, follow_up and no_show (trial day to 14 days after), cancelled (up to 14 days after cancelling),
-- then not_converted (attended), archived_no_show (absent or never marked) and archived_cancelled.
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
    when lt.id is null then 'no_trial'
    when lt.is_cancelled and c.cancelled_on + 14 >= t.today then 'cancelled'
    when lt.is_cancelled then 'archived_cancelled'
    when tr.trial_date > t.today then 'booked'
    when tr.trial_date + 14 >= t.today and a.status = 'absent' then 'no_show'
    when tr.trial_date + 14 >= t.today then 'follow_up'
    when a.status = 'present' then 'not_converted'
    else 'archived_no_show'
  end as stage,
  l.guardian2_name,
  l.guardian2_phone,
  l.date_of_birth,
  c.cancelled_on,
  case when lt.is_cancelled then c.cancelled_on + 15 else tr.trial_date + 15 end as archived_on
from public.leads l
join public.studios s on s.id = l.studio_id
cross join lateral (select private.studio_today(l.studio_id) as today) t
left join lateral (
  select x.id, x.is_cancelled, x.cancelled_at from public.trials x where x.lead_id = l.id order by x.id desc limit 1
) lt on true
cross join lateral (select (lt.cancelled_at at time zone s.timezone)::date as cancelled_on) c
left join public.trials tr on tr.id = lt.id and not lt.is_cancelled
left join public.batches b on b.id = tr.batch_id
left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = tr.trial_date
left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
where l.converted_student_id is null;

-- =====================================================================
-- Security
-- =====================================================================

revoke all on public.membership_overview, public.student_overview from anon, authenticated;
grant select on public.membership_overview, public.student_overview to authenticated;

revoke execute on function
  private.tg_students_archive_reason(),
  private.tg_students_restore_check(),
  private.auto_archive_students()
from public, anon, authenticated;

revoke execute on function
  public.restore_student(bigint, text, integer, jsonb, bigint, bigint, text)
from public, anon, authenticated;
grant execute on function
  public.restore_student(bigint, text, integer, jsonb, bigint, bigint, text)
to authenticated;
