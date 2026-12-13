-- Roles the owner defines: a role is a name and a list of permissions (what people in that role may change). Owners can
-- do everything; inviting people and managing roles stay with owners. Everyone in a studio can still see its data,
-- except instructor pay (permission see_all_pay, or one's own when the login is linked to an instructor profile).
-- - Starter roles "Instructor" and "Receptionist" are created for every studio with the permissions they had; existing
--   instructor and receptionist logins move to them.
-- - Restoring a student needs archive_students and sell; registering (or converting a trial) needs register and sell.
--   A role can't have register without sell.
-- - Deleting a role removes access for everyone who has it.
-- - Linking a login to an instructor profile is optional for anyone (own pay, pre-selected on attendance).

-- =====================================================================
-- Roles
-- =====================================================================

create table public.studio_roles (
  id          bigint generated always as identity primary key,
  studio_id   bigint not null references public.studios (id),
  name        text not null check (length(trim(name)) > 0),
  permissions text[] not null default '{}'
              check (permissions <@ array['attendance', 'compensation', 'trials', 'trial_reminders', 'register', 'sell', 'balance_payments', 'family_payments', 'membership_reminders', 'edit_students', 'archive_students', 'pause_memberships', 'start_dates', 'cancel_memberships', 'void_payments', 'manage_batches', 'manage_instructors', 'instructor_attendance', 'see_all_pay', 'instructor_salaries']::text[]),
  created_at  timestamptz not null default now(),
  check (not ('register' = any (permissions)) or 'sell' = any (permissions)),
  unique (studio_id, id)
);
create unique index studio_roles_name_uq on public.studio_roles (studio_id, lower(name));

create trigger studio_roles_audit after insert or update or delete on public.studio_roles
  for each row execute function public.tg_audit();

alter table public.studio_roles enable row level security;
create policy studio_roles_select on public.studio_roles for select to authenticated
  using (private.is_studio_member(studio_id));

-- Starter roles for every studio, now and when a studio is created.
create function private.add_starter_roles(p_studio_id bigint)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.studio_roles (studio_id, name, permissions)
  values (p_studio_id, 'Instructor', array['attendance', 'compensation', 'trials', 'trial_reminders', 'register', 'sell', 'balance_payments', 'family_payments']::text[]),
         (p_studio_id, 'Receptionist', array['attendance', 'compensation', 'trials', 'trial_reminders', 'register', 'sell', 'balance_payments', 'family_payments', 'membership_reminders']::text[]);
$$;

create function private.tg_studios_starter_roles()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.add_starter_roles(new.id);
  return null;
end;
$$;

create trigger studios_starter_roles after insert on public.studios
  for each row execute function private.tg_studios_starter_roles();

select private.add_starter_roles(s.id) from public.studios s;

-- Members: 'owner', or 'staff' with a role. Linking to an instructor profile is optional for anyone.
do $$
declare
  c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.studio_members'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%instructor_id%' loop
    execute format('alter table public.studio_members drop constraint %I', c.conname);
  end loop;
end;
$$;
alter table public.studio_members drop constraint studio_members_role_check;
alter table public.studio_members add column role_id bigint;
alter table public.studio_members add foreign key (studio_id, role_id) references public.studio_roles (studio_id, id);
update public.studio_members m
set role_id = r.id, role = 'staff'
from public.studio_roles r
where r.studio_id = m.studio_id and m.role in ('instructor', 'receptionist')
  and r.name = case m.role when 'instructor' then 'Instructor' else 'Receptionist' end;
alter table public.studio_members
  add constraint studio_members_role_check check (role in ('owner', 'staff')),
  add check ((role = 'staff') = (role_id is not null));

-- =====================================================================
-- Who may do what
-- =====================================================================

create function private.member_role_name(p_studio_id bigint)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(r.name, m.role) from public.studio_members m
  left join public.studio_roles r on r.id = m.role_id
  where m.studio_id = p_studio_id and m.user_id = auth.uid();
$$;

-- Owners may do everything. Staff may do what their role lists; inviting people and managing roles ('manage_staff')
-- and the remaining owner-only edits ('manage': students' own row, durations, settings) are never given to a role.
create or replace function private.can(p_studio_id bigint, p_action text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select case
      when m.role = 'owner' then true
      when p_action in ('manage', 'manage_staff') then false
      else p_action = any (r.permissions)
    end
    from public.studio_members m
    left join public.studio_roles r on r.id = m.role_id
    where m.studio_id = p_studio_id and m.user_id = auth.uid()
  ), false);
$$;

create or replace function private.assert_can(p_studio_id bigint, p_action text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_studio_member(p_studio_id);
  if not private.can(p_studio_id, p_action) then
    raise exception 'your role (%) can''t do this; ask the studio owner', coalesce(private.member_role_name(p_studio_id), 'staff')
      using errcode = '42501';
  end if;
end;
$$;


-- =====================================================================
-- Every function that changes data checks its permission (copied as they were, with the permission check)
-- =====================================================================

-- public.mark_attendance: attendance.
create or replace function public.mark_attendance(p_batch_id bigint, p_session_date date, p_entries jsonb, p_instructor_id bigint default null)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id  bigint;
  v_session_id bigint;
  v_invalid    integer;
  v_instructor public.instructors%rowtype;
  v_register   text;
begin
  select b.studio_id into v_studio_id from public.batches b where b.id = p_batch_id;
  perform private.assert_can(v_studio_id, 'attendance');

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

  -- The instructor who took the class: required, active, and not absent or on leave that day.
  select * into v_instructor from public.instructors i where i.id = p_instructor_id and i.studio_id = v_studio_id;
  if v_instructor.id is null then
    raise exception 'choose the instructor who took this class';
  end if;
  if not v_instructor.is_active then
    raise exception '% is an archived instructor', v_instructor.full_name;
  end if;
  select ia.status into v_register from public.instructor_attendance ia
  where ia.instructor_id = p_instructor_id and ia.on_date = p_session_date;
  if v_register in ('absent', 'leave') then
    raise exception '% is marked % on that day in instructor attendance', v_instructor.full_name,
      case when v_register = 'leave' then 'on leave' else 'absent' end;
  end if;

  perform set_config('app.change_reason', 'attendance marked', true);

  insert into public.class_sessions (studio_id, batch_id, session_date, created_by)
  values (v_studio_id, p_batch_id, p_session_date, auth.uid())
  on conflict (batch_id, session_date) do nothing;

  select cs.id into v_session_id
  from public.class_sessions cs
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date;

  update public.class_sessions set instructor_id = p_instructor_id
  where id = v_session_id and instructor_id is distinct from p_instructor_id;
  -- Taking a class marks an instructor not yet in the register as present that day.
  insert into public.instructor_attendance (studio_id, instructor_id, on_date, status, marked_by)
  values (v_studio_id, p_instructor_id, p_session_date, 'present', auth.uid())
  on conflict (instructor_id, on_date) do nothing;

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


-- public.add_compensation: compensation.
create or replace function public.add_compensation(p_batch_id bigint, p_session_date date, p_membership_id bigint)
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
  perform private.assert_can(v_studio_id, 'compensation');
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


-- public.remove_compensation: compensation.
create or replace function public.remove_compensation(p_attendance_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_a public.attendance%rowtype;
begin
  select * into v_a from public.attendance a where a.id = p_attendance_id;
  perform private.assert_can(v_a.studio_id, 'compensation');
  if v_a.compensation_membership_id is null then
    raise exception 'only a compensatory class can be removed';
  end if;
  perform set_config('app.change_reason', 'compensatory class removed', true);
  delete from public.attendance where id = p_attendance_id;
end;
$$;


-- private.assert_trial_slot: trials.
create or replace function private.assert_trial_slot(p_batch_id bigint, p_trial_date date)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_active    boolean;
begin
  select b.studio_id, b.is_active into v_studio_id, v_active from public.batches b where b.id = p_batch_id;
  perform private.assert_can(v_studio_id, 'trials');

  if not v_active then
    raise exception 'this batch is archived';
  end if;
  if p_trial_date is null then
    raise exception 'choose a trial date';
  end if;
  if p_trial_date < private.studio_today(v_studio_id) - 7 then
    raise exception 'a trial can be booked for today, a future date, or up to 7 days back';
  end if;
  if not exists (select 1 from public.batch_schedules bs
                 where bs.batch_id = p_batch_id and bs.day_of_week = extract(isodow from p_trial_date)) then
    raise exception 'this batch has no class on that day';
  end if;
  return v_studio_id;
end;
$$;


-- public.cancel_trial: trials.
create or replace function public.cancel_trial(p_trial_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_trial public.trials%rowtype;
  v_studio_id bigint;
begin
  select * into v_trial from public.trials t where t.id = p_trial_id for update;
  perform private.assert_can(v_trial.studio_id, 'trials');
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


-- public.rebook_trial: trials.
create or replace function public.rebook_trial(p_lead_id bigint, p_batch_id bigint, p_trial_date date)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead     public.leads%rowtype;
  v_trial_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_can(v_lead.studio_id, 'trials');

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


-- public.log_trial_reminder: trial_reminders.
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
  perform private.assert_can(v_lead.studio_id, 'trial_reminders');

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


-- public.register_student: register.
create or replace function public.register_student(
  p_studio_id           bigint,
  p_full_name           text,
  p_date_of_birth       date,
  p_method              text,
  p_total_rupees        integer,
  p_lines               jsonb,
  p_phone               text    default null,
  p_email               text    default null,
  p_guardians           jsonb   default null,
  p_lead_id             bigint  default null,
  p_payer_guardian_slot integer default null,
  p_payer_student_id    bigint  default null,
  p_reference           text    default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student_id bigint;
  v_guardian   bigint;
begin
  perform private.assert_can(p_studio_id, 'register');

  if p_lead_id is null then
    v_student_id := private.create_student_core(p_studio_id, p_full_name, p_date_of_birth, p_phone, p_email, p_guardians);
  else
    if not exists (select 1 from public.leads l where l.id = p_lead_id and l.studio_id = p_studio_id) then
      raise exception 'not found or not authorised' using errcode = '42501';
    end if;
    v_student_id := public.convert_lead_to_student(p_lead_id, p_date_of_birth, p_phone, p_guardians, p_full_name, p_email);
  end if;

  if p_payer_guardian_slot is not null then
    if p_payer_student_id is not null then
      raise exception 'name the guardian or the sibling who paid, not both';
    end if;
    select sg.guardian_id into v_guardian
    from public.student_guardians sg
    where sg.student_id = v_student_id and sg.slot = p_payer_guardian_slot;
    if v_guardian is null then
      raise exception 'there is no guardian in that slot to have paid';
    end if;
  end if;

  return public.enrol_student(v_student_id, p_method, p_total_rupees, p_lines, v_guardian, null, p_reference, null, p_payer_student_id)
         || jsonb_build_object('student_id', v_student_id);
end;
$$;


-- public.convert_lead_to_student: register.
create or replace function public.convert_lead_to_student(
  p_lead_id        bigint,
  p_date_of_birth  date,
  p_phone          text default null,
  p_guardians      jsonb default null,
  p_full_name      text default null,
  p_email          text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead       public.leads%rowtype;
  v_student_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_can(v_lead.studio_id, 'register');

  if v_lead.status = 'converted' then
    raise exception 'lead is already converted';
  end if;

  perform set_config('app.change_reason', 'lead converted', true);
  p_guardians := nullif(p_guardians, 'null'::jsonb);

  insert into public.students (studio_id, full_name, phone, email, date_of_birth, source, notes)
  values (
    v_lead.studio_id, coalesce(nullif(trim(p_full_name), ''), v_lead.full_name), p_phone,
    coalesce(p_email, v_lead.email), p_date_of_birth, v_lead.source, v_lead.notes)
  returning id into v_student_id;

  if p_guardians is not null then
    if not private.is_kid(v_lead.studio_id, p_date_of_birth) then
      raise exception 'an adult has no guardians';
    end if;
    perform private.set_student_guardians(v_lead.studio_id, v_student_id, p_guardians);
  end if;

  update public.leads
  set status = 'converted', converted_student_id = v_student_id
  where id = p_lead_id;

  -- An upcoming unmarked trial would list the person twice once they attend as a student.
  update public.trials t
  set is_cancelled = true
  where t.lead_id = p_lead_id and not t.is_cancelled
    and t.trial_date >= private.studio_today(v_lead.studio_id)
    and not exists (select 1 from public.attendance a where a.trial_id = t.id);

  return v_student_id;
end;
$$;


-- public.create_membership: sell.
create or replace function public.create_membership(
  p_student_id        bigint,
  p_duration_id       bigint,
  p_payment_rupees    integer,
  p_payment_method    text,
  p_batch_id          bigint  default null,
  p_combo_id          bigint  default null,
  p_discount_rupees   integer default 0,
  p_paid_on           date    default null,
  p_activate          boolean default true,
  p_start_date        date    default null,
  p_reference         text    default null,
  p_notes             text    default null,
  p_renewed_from      bigint  default null,
  p_payer_guardian_id bigint  default null,
  p_payer_student_id  bigint  default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id     bigint;
  v_membership_id bigint;
  v_transaction   bigint;
begin
  select s.studio_id into v_studio_id
  from public.students s
  where s.id = p_student_id and s.archived_at is null;
  perform private.assert_can(v_studio_id, 'sell');
  perform private.assert_payer(p_student_id, p_payer_guardian_id);
  perform private.assert_payer_sibling(p_student_id, p_payer_guardian_id, p_payer_student_id);

  v_membership_id := private.create_membership_core(
    p_student_id, p_duration_id, p_payment_rupees, p_batch_id, p_combo_id, p_discount_rupees,
    p_activate, p_start_date, p_renewed_from);
  v_transaction := private.new_transaction(v_studio_id, p_payer_guardian_id, p_payer_student_id);
  perform private.pay_membership(
    v_transaction, v_membership_id, p_payment_rupees, p_payment_method, p_paid_on, p_reference, p_notes, null);

  return v_membership_id;
end;
$$;


-- public.enrol_student: sell.
create or replace function public.enrol_student(
  p_student_id        bigint,
  p_method            text,
  p_total_rupees      integer,
  p_lines             jsonb,
  p_payer_guardian_id bigint default null,
  p_paid_on           date default null,
  p_reference         text default null,
  p_notes             text default null,
  p_payer_student_id  bigint default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id   bigint;
  v_line        jsonb;
  v_sum         integer := 0;
  v_amount      integer;
  v_transaction bigint;
  v_id          bigint;
  v_ids         bigint[] := '{}';
begin
  select s.studio_id into v_studio_id
  from public.students s
  where s.id = p_student_id and s.archived_at is null;
  perform private.assert_can(v_studio_id, 'sell');
  perform private.assert_payer(p_student_id, p_payer_guardian_id);
  perform private.assert_payer_sibling(p_student_id, p_payer_guardian_id, p_payer_student_id);

  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'choose at least one batch';
  end if;
  if p_total_rupees is null or p_total_rupees < 1 then
    raise exception 'enter the amount received';
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line -> 'batch_id') is distinct from 'number' then
      raise exception 'each line needs a batch';
    end if;
    if jsonb_typeof(v_line -> 'amount_rupees') is distinct from 'number' or (v_line ->> 'amount_rupees') !~ '^[1-9][0-9]*$' then
      raise exception 'each batch needs a whole-rupee amount paid above 0';
    end if;
    v_sum := v_sum + (v_line ->> 'amount_rupees')::integer;
  end loop;
  if (select count(*) <> count(distinct l ->> 'batch_id') from jsonb_array_elements(p_lines) l) then
    raise exception 'each batch can be chosen only once';
  end if;
  if v_sum <> p_total_rupees then
    raise exception 'the batches add up to Rs % but Rs % was received', v_sum, p_total_rupees;
  end if;

  v_transaction := private.new_transaction(v_studio_id, p_payer_guardian_id, p_payer_student_id);

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_amount := (v_line ->> 'amount_rupees')::integer;
    v_id := private.create_membership_core(
      p_student_id, (v_line ->> 'duration_id')::bigint, v_amount, (v_line ->> 'batch_id')::bigint, null,
      coalesce((v_line ->> 'discount_rupees')::integer, 0), (v_line ->> 'activate')::boolean,
      (v_line ->> 'start_date')::date, null);
    perform private.pay_membership(v_transaction, v_id, v_amount, p_method, p_paid_on, p_reference, p_notes, null);
    v_ids := v_ids || v_id;
  end loop;

  return jsonb_build_object('transaction_id', v_transaction, 'membership_ids', to_jsonb(v_ids));
end;
$$;


-- public.record_payment: balance_payments.
create or replace function public.record_payment(
  p_membership_id       bigint,
  p_amount_rupees       integer,
  p_method              text,
  p_paid_on             date default null,
  p_reference           text default null,
  p_notes               text default null,
  p_activate_start_date date default null,
  p_payer_guardian_id   bigint default null,
  p_payer_student_id    bigint default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m           public.memberships%rowtype;
  v_transaction bigint;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id;
  perform private.assert_can(v_m.studio_id, 'balance_payments');
  perform private.assert_payer(v_m.student_id, p_payer_guardian_id);
  perform private.assert_payer_sibling(v_m.student_id, p_payer_guardian_id, p_payer_student_id);

  v_transaction := private.new_transaction(v_m.studio_id, p_payer_guardian_id, p_payer_student_id);
  return private.pay_membership(
    v_transaction, p_membership_id, p_amount_rupees, p_method, p_paid_on, p_reference, p_notes, p_activate_start_date);
end;
$$;


-- public.take_family_payment: family_payments.
create or replace function public.take_family_payment(
  p_payer_guardian_id bigint,
  p_method            text,
  p_total_rupees      integer,
  p_lines             jsonb,
  p_paid_on           date default null,
  p_reference         text default null,
  p_notes             text default null,
  p_payer_student_id  bigint default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_guardian    public.guardians%rowtype;
  v_membership  public.memberships%rowtype;
  v_student     public.students%rowtype;
  v_line        jsonb;
  v_sum         integer := 0;
  v_amount      integer;
  v_transaction bigint;
  v_id          bigint;
  v_ids         bigint[] := '{}';
begin
  select * into v_guardian from public.guardians g where g.id = p_payer_guardian_id;
  perform private.assert_can(v_guardian.studio_id, 'family_payments');

  if p_payer_student_id is not null and not exists (
       select 1 from public.student_guardians sg
       join public.students s on s.id = sg.student_id
       where sg.guardian_id = p_payer_guardian_id and sg.student_id = p_payer_student_id
         and s.archived_at is null and private.is_kid(s.studio_id, s.date_of_birth)) then
    raise exception 'the sibling who paid must be one of this guardian''s children';
  end if;

  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'add at least one line to the payment';
  end if;
  if p_total_rupees is null or p_total_rupees < 1 then
    raise exception 'enter the amount received';
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line -> 'amount_rupees') is distinct from 'number' or (v_line ->> 'amount_rupees') !~ '^[1-9][0-9]*$' then
      raise exception 'each line needs a whole-rupee amount above 0';
    end if;
    if (v_line ? 'membership_id') = (v_line ? 'student_id') then
      raise exception 'each line is either a payment toward a balance (membership_id) or a new membership (student_id)';
    end if;
    v_sum := v_sum + (v_line ->> 'amount_rupees')::integer;
  end loop;
  if v_sum <> p_total_rupees then
    raise exception 'the lines add up to Rs % but Rs % was received', v_sum, p_total_rupees;
  end if;

  -- A sibling who paid is recorded instead of the guardian; the guardian still decides which children can be included.
  v_transaction := private.new_transaction(
    v_guardian.studio_id, case when p_payer_student_id is null then p_payer_guardian_id end, p_payer_student_id);

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_amount := (v_line ->> 'amount_rupees')::integer;

    if v_line ? 'membership_id' then
      select * into v_membership from public.memberships m where m.id = (v_line ->> 'membership_id')::bigint;
      if v_membership.id is null or v_membership.studio_id <> v_guardian.studio_id then
        raise exception 'membership not found';
      end if;
      perform private.assert_payer(v_membership.student_id, p_payer_guardian_id);
      perform private.pay_membership(
        v_transaction, v_membership.id, v_amount, p_method, p_paid_on, p_reference, p_notes,
        (v_line ->> 'activate_start_date')::date);
      v_id := v_membership.id;
    else
      select * into v_student from public.students s where s.id = (v_line ->> 'student_id')::bigint;
      if v_student.id is null or v_student.studio_id <> v_guardian.studio_id or v_student.archived_at is not null then
        raise exception 'student not found';
      end if;
      perform private.assert_payer(v_student.id, p_payer_guardian_id);
      v_id := private.create_membership_core(
        v_student.id, (v_line ->> 'duration_id')::bigint, v_amount, (v_line ->> 'batch_id')::bigint, null,
        coalesce((v_line ->> 'discount_rupees')::integer, 0), (v_line ->> 'activate')::boolean,
        (v_line ->> 'start_date')::date, (v_line ->> 'renewed_from')::bigint);
      perform private.pay_membership(v_transaction, v_id, v_amount, p_method, p_paid_on, p_reference, p_notes, null);
    end if;
    v_ids := v_ids || v_id;
  end loop;

  return jsonb_build_object('transaction_id', v_transaction, 'membership_ids', to_jsonb(v_ids));
end;
$$;


-- public.log_membership_reminder: membership_reminders.
create or replace function public.log_membership_reminder(
  p_membership_id bigint,
  p_guardian_id   bigint,
  p_message       text,
  p_sent          boolean,
  p_platform      text
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_mo        record;
  v_student   public.students%rowtype;
  v_phone     text;
  v_recipient text;
  v_log_id    bigint;
begin
  select * into v_mo from public.membership_overview mo where mo.id = p_membership_id;
  perform private.assert_can(v_mo.studio_id, 'membership_reminders');

  if p_sent is null then
    raise exception 'say whether the reminder was sent';
  end if;
  if v_mo.student_archived then
    raise exception 'this student is archived';
  end if;
  if v_mo.status not in ('expiring_soon', 'expires_today', 'recently_expired') or v_mo.is_renewed then
    raise exception 'this membership does not need a renewal reminder';
  end if;

  select * into v_student from public.students s where s.id = v_mo.student_id;
  if private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    select g.phone into v_phone
    from public.student_guardians sg
    join public.guardians g on g.id = sg.guardian_id
    where sg.student_id = v_student.id and sg.guardian_id = p_guardian_id;
    if v_phone is null then
      raise exception 'choose one of this child''s guardians';
    end if;
    v_recipient := 'guardian';
  else
    if p_guardian_id is not null then
      raise exception 'an adult is reminded on their own phone';
    end if;
    v_phone := v_student.phone;
    v_recipient := 'student';
  end if;

  insert into public.reminder_logs (
    studio_id, membership_id, recipient, phone, message, reminder_kind, outcome, platform, guardian_id)
  values (
    v_mo.studio_id, p_membership_id, v_recipient, v_phone, p_message, v_mo.status,
    case when p_sent then 'owner_confirmed_sent' else 'owner_confirmed_not_sent' end, p_platform, p_guardian_id)
  returning id into v_log_id;

  return v_log_id;
end;
$$;


-- public.update_student: edit_students.
create or replace function public.update_student(
  p_student_id    bigint,
  p_full_name     text,
  p_date_of_birth date,
  p_phone         text default null,
  p_email         text default null,
  p_guardians     jsonb default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
begin
  select * into v_student from public.students s where s.id = p_student_id for update;
  perform private.assert_can(v_student.studio_id, 'edit_students');
  perform set_config('app.change_reason', 'student details changed', true);
  p_guardians := nullif(p_guardians, 'null'::jsonb);

  update public.students
  set full_name = trim(p_full_name), date_of_birth = p_date_of_birth, phone = p_phone, email = nullif(trim(p_email), '')
  where id = p_student_id;

  if p_guardians is not null then
    if not private.is_kid(v_student.studio_id, p_date_of_birth) then
      raise exception 'an adult has no guardians';
    end if;
    perform private.set_student_guardians(v_student.studio_id, p_student_id, p_guardians);
  end if;
end;
$$;


-- public.create_student: edit_students.
create or replace function public.create_student(
  p_studio_id     bigint,
  p_full_name     text,
  p_date_of_birth date,
  p_phone         text default null,
  p_email         text default null,
  p_guardians     jsonb default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.assert_can(p_studio_id, 'edit_students');
  return private.create_student_core(p_studio_id, p_full_name, p_date_of_birth, p_phone, p_email, p_guardians);
end;
$$;


-- public.restore_student: archive_students.
create or replace function public.restore_student(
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
  perform private.assert_can(v_student.studio_id, 'archive_students');
  if v_student.archived_at is null then
    raise exception 'this student is not archived';
  end if;

  perform set_config('app.change_reason', 'student restored', true);
  update public.students set archived_at = null where id = p_student_id;
  return public.enrol_student(p_student_id, p_method, p_total_rupees, p_lines, p_payer_guardian_id, null, p_reference, null, p_payer_student_id);
end;
$$;


-- public.pause_membership: pause_memberships.
create or replace function public.pause_membership(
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
  perform private.assert_can(v_m.studio_id, 'pause_memberships');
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


-- public.resume_membership: pause_memberships.
create or replace function public.resume_membership(p_membership_id bigint)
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
  perform private.assert_can(v_m.studio_id, 'pause_memberships');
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


-- public.activate_membership: start_dates.
create or replace function public.activate_membership(p_membership_id bigint, p_start_date date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_can(v_m.studio_id, 'start_dates');

  if v_m.lifecycle <> 'pending_activation' then
    raise exception 'membership is not awaiting activation';
  end if;
  if p_start_date is null then
    raise exception 'a start date is required';
  end if;

  perform set_config('app.change_reason', 'membership activated', true);
  update public.memberships
  set lifecycle = 'activated', start_date = p_start_date
  where id = p_membership_id;
end;
$$;


-- public.correct_membership_start_date: start_dates.
create or replace function public.correct_membership_start_date(p_membership_id bigint, p_start_date date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_can(v_m.studio_id, 'start_dates');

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


-- public.cancel_membership: cancel_memberships.
create or replace function public.cancel_membership(p_membership_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_can(v_m.studio_id, 'cancel_memberships');

  if v_m.lifecycle = 'cancelled' then
    raise exception 'membership is already cancelled';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = 'membership cancelled: ' || trim(p_reason)
  where membership_id = p_membership_id and voided_at is null;

  update public.memberships
  set lifecycle = 'cancelled', cancelled_at = now(), cancel_reason = trim(p_reason)
  where id = p_membership_id;

  update public.enrollments e
  set ended_on = greatest(e.enrolled_on, private.studio_today(v_m.studio_id))
  where e.student_id = v_m.student_id and e.ended_on is null
    and e.batch_id in (select mb.batch_id from public.membership_batches mb where mb.membership_id = p_membership_id)
    and not exists (
      select 1
      from public.memberships o
      join public.membership_batches ob on ob.membership_id = o.id
      where o.student_id = v_m.student_id and o.id <> p_membership_id and o.lifecycle <> 'cancelled'
        and ob.batch_id = e.batch_id);
end;
$$;


-- public.void_payment: void_payments.
create or replace function public.void_payment(p_payment_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.payments%rowtype;
begin
  select * into v_p from public.payments p where p.id = p_payment_id for update;
  perform private.assert_can(v_p.studio_id, 'void_payments');

  if v_p.voided_at is not null then
    raise exception 'payment is already voided';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
  where id = p_payment_id;
end;
$$;


-- public.void_transaction: void_payments.
create or replace function public.void_transaction(p_transaction_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_t public.payment_transactions%rowtype;
begin
  select * into v_t from public.payment_transactions t where t.id = p_transaction_id for update;
  perform private.assert_can(v_t.studio_id, 'void_payments');

  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;
  if not exists (select 1 from public.payments p where p.transaction_id = p_transaction_id and p.voided_at is null) then
    raise exception 'every payment in this transaction is already voided';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
  where transaction_id = p_transaction_id and voided_at is null;
end;
$$;


-- public.mark_instructor_attendance: instructor_attendance.
create or replace function public.mark_instructor_attendance(p_studio_id bigint, p_date date, p_entries jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_today   date;
  v_invalid integer;
  v_clash   text;
begin
  perform private.assert_can(p_studio_id, 'instructor_attendance');
  v_today := private.studio_today(p_studio_id);
  if p_date is null or p_date > v_today then
    raise exception 'instructor attendance cannot be marked for a future date';
  end if;
  if p_date < v_today - 7 then
    raise exception 'instructor attendance can only be marked for the last 7 days';
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'entries must be a non-empty array';
  end if;

  select count(*) into v_invalid
  from jsonb_to_recordset(p_entries) as e(instructor_id bigint, status text)
  where e.status is null or e.status not in ('present', 'absent', 'leave', 'half_day')
     or not exists (select 1 from public.instructors i
                    where i.id = e.instructor_id and i.studio_id = p_studio_id and i.is_active);
  if v_invalid > 0 then
    raise exception '% instructor attendance entries are invalid (unknown or archived instructor, or bad status)', v_invalid;
  end if;
  if (select count(e.instructor_id) <> count(distinct e.instructor_id)
      from jsonb_to_recordset(p_entries) as e(instructor_id bigint)) then
    raise exception 'each instructor can appear only once';
  end if;

  select i.full_name || ' took ' || b.name into v_clash
  from jsonb_to_recordset(p_entries) as e(instructor_id bigint, status text)
  join public.instructors i on i.id = e.instructor_id
  join public.class_sessions cs on cs.instructor_id = e.instructor_id and cs.session_date = p_date
  join public.batches b on b.id = cs.batch_id
  where e.status in ('absent', 'leave')
  limit 1;
  if v_clash is not null then
    raise exception '% that day, so they can''t be marked absent or on leave', v_clash;
  end if;

  perform set_config('app.change_reason', 'instructor register marked', true);
  insert into public.instructor_attendance (studio_id, instructor_id, on_date, status, marked_by)
  select p_studio_id, e.instructor_id, p_date, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(instructor_id bigint, status text)
  on conflict (instructor_id, on_date)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;
end;
$$;


-- public.record_instructor_payment: instructor_salaries.
create or replace function public.record_instructor_payment(
  p_instructor_id bigint,
  p_for_month     date,
  p_salary_rupees integer,
  p_method        text,
  p_paid_on       date    default null,
  p_bonus_rupees  integer default 0,
  p_bonus_note    text    default null,
  p_reference     text    default null,
  p_excess_as     text    default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_i      public.instructors%rowtype;
  v_month  date := date_trunc('month', p_for_month)::date;
  v_today  date;
  v_due    integer;
  v_excess text;
  v_id     bigint;
begin
  -- One at a time per instructor, so two quick taps can't record the same month twice.
  select * into v_i from public.instructors i where i.id = p_instructor_id for update;
  perform private.assert_can(v_i.studio_id, 'instructor_salaries');
  v_today := private.studio_today(v_i.studio_id);

  if p_for_month is null or v_month > date_trunc('month', v_today)::date then
    raise exception 'a salary payment can only be for this month or an earlier one';
  end if;
  if p_salary_rupees is null or p_salary_rupees < 0 or coalesce(p_bonus_rupees, 0) < 0 then
    raise exception 'amounts must be whole rupees, 0 or more';
  end if;
  if p_salary_rupees + coalesce(p_bonus_rupees, 0) = 0 then
    raise exception 'enter the salary paid or a bonus';
  end if;
  if coalesce(p_paid_on, v_today) > v_today then
    raise exception 'the payment date cannot be in the future';
  end if;
  if p_method is null or p_method not in ('upi', 'cash', 'bank_transfer', 'card', 'other') then
    raise exception 'choose how they were paid';
  end if;
  if exists (select 1 from public.instructor_payments p
             where p.instructor_id = p_instructor_id and p.for_month = v_month and p.voided_at is null) then
    raise exception 'a payment for % is already recorded; void it first to record it again', to_char(v_month, 'FMMonth YYYY');
  end if;

  select s.due into v_due from public.instructor_statement(p_instructor_id, v_month) s where s.month = v_month;
  v_due := coalesce(v_due, 0);
  if p_salary_rupees > v_due then
    if p_excess_as is null or p_excess_as not in ('bonus', 'advance') then
      raise exception 'the salary paid is more than the Rs % due: choose whether the extra is a bonus or an advance', v_due;
    end if;
    v_excess := p_excess_as;
  end if;

  perform set_config('app.change_reason', 'instructor salary paid', true);
  insert into public.instructor_payments (studio_id, instructor_id, for_month, salary_rupees, bonus_rupees, bonus_note,
                                          excess_as, method, paid_on, reference, created_by)
  values (v_i.studio_id, p_instructor_id, v_month, p_salary_rupees, coalesce(p_bonus_rupees, 0),
          nullif(trim(p_bonus_note), ''), v_excess, p_method, coalesce(p_paid_on, v_today), nullif(trim(p_reference), ''),
          auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;


-- public.void_instructor_payment: instructor_salaries.
create or replace function public.void_instructor_payment(p_payment_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.instructor_payments%rowtype;
begin
  select * into v_p from public.instructor_payments p where p.id = p_payment_id for update;
  perform private.assert_can(v_p.studio_id, 'instructor_salaries');
  if v_p.voided_at is not null then
    raise exception 'this payment is already voided';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;
  perform set_config('app.change_reason', trim(p_reason), true);
  update public.instructor_payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
  where id = p_payment_id;
end;
$$;


-- Archiving and un-archiving a student (un-archiving without a payment needs a current membership).
create function public.set_student_archived(p_student_id bigint, p_archived boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
begin
  select s.studio_id into v_studio_id from public.students s where s.id = p_student_id;
  perform private.assert_can(v_studio_id, 'archive_students');
  if p_archived is null then
    raise exception 'say whether to archive or restore';
  end if;
  perform set_config('app.change_reason', case when p_archived then 'student archived' else 'student restored' end, true);
  update public.students set archived_at = case when p_archived then now() end where id = p_student_id;
end;
$$;

-- =====================================================================
-- Direct table writes
-- =====================================================================

do $$
declare
  t text;
begin
  foreach t in array array['batches', 'batch_schedules', 'batch_prices', 'combos', 'combo_batches', 'combo_prices', 'compensation_groups'] loop
    execute format('drop policy %I on public.%I', t || '_insert', t);
    execute format('drop policy %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can(studio_id, ''manage_batches''))',
                   t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.can(studio_id, ''manage_batches'')) with check (private.can(studio_id, ''manage_batches''))',
                   t || '_update', t);
  end loop;
  foreach t in array array['batch_schedules', 'batch_prices', 'combo_batches', 'combo_prices'] loop
    execute format('drop policy %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.can(studio_id, ''manage_batches''))',
                   t || '_delete', t);
  end loop;
  foreach t in array array['instructors', 'instructor_pay_rates'] loop
    execute format('drop policy %I on public.%I', t || '_insert', t);
    execute format('drop policy %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can(studio_id, ''manage_instructors''))',
                   t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.can(studio_id, ''manage_instructors'')) with check (private.can(studio_id, ''manage_instructors''))',
                   t || '_update', t);
  end loop;
end;
$$;

drop policy reminder_logs_insert on public.reminder_logs;
create policy reminder_logs_insert on public.reminder_logs for insert to authenticated
  with check (private.can(studio_id, 'membership_reminders') and created_by = auth.uid());

-- =====================================================================
-- Roles and staff (owners only)
-- =====================================================================

create function private.check_role(p_name text, p_permissions text[])
returns void
language plpgsql immutable set search_path = ''
as $$
begin
  if coalesce(length(trim(p_name)), 0) = 0 then
    raise exception 'give the role a name';
  end if;
  if not (coalesce(p_permissions, '{}') <@ array['attendance', 'compensation', 'trials', 'trial_reminders', 'register', 'sell', 'balance_payments', 'family_payments', 'membership_reminders', 'edit_students', 'archive_students', 'pause_memberships', 'start_dates', 'cancel_memberships', 'void_payments', 'manage_batches', 'manage_instructors', 'instructor_attendance', 'see_all_pay', 'instructor_salaries']::text[]) then
    raise exception 'unknown permission';
  end if;
  if 'register' = any (p_permissions) and not ('sell' = any (p_permissions)) then
    raise exception 'registering students also needs "Sell and renew memberships"';
  end if;
end;
$$;

create function public.create_role(p_studio_id bigint, p_name text, p_permissions text[])
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_id bigint;
begin
  perform private.assert_can(p_studio_id, 'manage_staff');
  perform private.check_role(p_name, p_permissions);
  perform set_config('app.change_reason', 'role created', true);
  insert into public.studio_roles (studio_id, name, permissions)
  values (p_studio_id, trim(p_name), coalesce(p_permissions, '{}'))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.update_role(p_role_id bigint, p_name text, p_permissions text[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
begin
  select r.studio_id into v_studio_id from public.studio_roles r where r.id = p_role_id;
  perform private.assert_can(v_studio_id, 'manage_staff');
  perform private.check_role(p_name, p_permissions);
  perform set_config('app.change_reason', 'role changed', true);
  update public.studio_roles set name = trim(p_name), permissions = coalesce(p_permissions, '{}') where id = p_role_id;
end;
$$;

-- Deleting a role removes access for everyone who has it.
create function public.delete_role(p_role_id bigint)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_removed   integer;
begin
  select r.studio_id into v_studio_id from public.studio_roles r where r.id = p_role_id;
  perform private.assert_can(v_studio_id, 'manage_staff');
  perform set_config('app.change_reason', 'role deleted: access removed', true);
  delete from public.studio_members m where m.role_id = p_role_id;
  get diagnostics v_removed = row_count;
  delete from public.studio_roles where id = p_role_id;
  return v_removed;
end;
$$;

drop function public.staff_members(bigint);
create function public.staff_members(p_studio_id bigint)
returns table (user_id uuid, email text, role text, role_id bigint, role_name text, instructor_id bigint,
               instructor_name text, invited_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_can(p_studio_id, 'manage_staff');
  return query
    select m.user_id, u.email::text, m.role, m.role_id, r.name, m.instructor_id, i.full_name, m.created_at, u.last_sign_in_at
    from public.studio_members m
    join auth.users u on u.id = m.user_id
    left join public.studio_roles r on r.id = m.role_id
    left join public.instructors i on i.id = m.instructor_id
    where m.studio_id = p_studio_id
    order by (m.role = 'owner') desc, r.name, u.email;
end;
$$;

-- The checks shared by adding a login and changing it: a role of this studio, and (optionally) an active instructor
-- profile of this studio that no other login is linked to.
create function private.check_staff_link(p_studio_id bigint, p_user_id uuid, p_role_id bigint, p_instructor_id bigint)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.studio_roles r where r.id = p_role_id and r.studio_id = p_studio_id) then
    raise exception 'choose a role';
  end if;
  if p_instructor_id is not null and not exists (
       select 1 from public.instructors i where i.id = p_instructor_id and i.studio_id = p_studio_id and i.is_active) then
    raise exception 'choose an active instructor profile for this login';
  end if;
  if p_instructor_id is not null and exists (
       select 1 from public.studio_members m
       where m.studio_id = p_studio_id and m.instructor_id = p_instructor_id and m.user_id <> p_user_id) then
    raise exception 'this instructor already has a login';
  end if;
end;
$$;

drop function public.add_staff_member(bigint, uuid, text, bigint, uuid);
-- Links a login to the studio. Called only by the invite-staff Edge Function (secret key), after it has checked that
-- p_invited_by is the caller and created or found the login; checked again here.
create function public.add_staff_member(p_studio_id bigint, p_user_id uuid, p_role_id bigint, p_instructor_id bigint,
                                        p_invited_by uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.studio_members m
                 where m.studio_id = p_studio_id and m.user_id = p_invited_by and m.role = 'owner') then
    raise exception 'only the studio owner can add staff';
  end if;
  if exists (select 1 from public.studio_members m where m.user_id = p_user_id) then
    raise exception 'this email already has access to a studio';
  end if;
  perform private.check_staff_link(p_studio_id, p_user_id, p_role_id, p_instructor_id);
  perform set_config('app.change_reason', 'staff invited', true);
  insert into public.studio_members (studio_id, user_id, role, role_id, instructor_id)
  values (p_studio_id, p_user_id, 'staff', p_role_id, p_instructor_id);
end;
$$;

drop function public.set_staff_role(bigint, uuid, text, bigint);
create function public.set_staff_role(p_studio_id bigint, p_user_id uuid, p_role_id bigint, p_instructor_id bigint default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_current text;
begin
  perform private.assert_can(p_studio_id, 'manage_staff');
  select m.role into v_current from public.studio_members m where m.studio_id = p_studio_id and m.user_id = p_user_id;
  if v_current is null then
    raise exception 'this login is not part of the studio';
  end if;
  if v_current = 'owner' then
    raise exception 'the owner''s role cannot be changed';
  end if;
  perform private.check_staff_link(p_studio_id, p_user_id, p_role_id, p_instructor_id);
  perform set_config('app.change_reason', 'staff role changed', true);
  update public.studio_members
  set role_id = p_role_id, instructor_id = p_instructor_id
  where studio_id = p_studio_id and user_id = p_user_id;
end;
$$;

-- Archiving an instructor removes access for a staff login linked to them (never an owner's).
create or replace function private.tg_instructors_archive_access()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.is_active and not new.is_active then
    perform set_config('app.change_reason', 'instructor archived: access removed', true);
    delete from public.studio_members m where m.studio_id = new.studio_id and m.instructor_id = new.id and m.role = 'staff';
  end if;
  return null;
end;
$$;

-- =====================================================================
-- Security
-- =====================================================================

revoke all on public.studio_roles from anon, authenticated;
grant select on public.studio_roles to authenticated;

drop function private.check_staff_role(bigint, text, bigint);

revoke execute on function
  private.add_starter_roles(bigint),
  private.tg_studios_starter_roles(),
  private.member_role_name(bigint),
  private.check_role(text, text[]),
  private.check_staff_link(bigint, uuid, bigint, bigint)
from public, anon, authenticated;

revoke execute on function
  public.set_student_archived(bigint, boolean),
  public.create_role(bigint, text, text[]),
  public.update_role(bigint, text, text[]),
  public.delete_role(bigint),
  public.staff_members(bigint),
  public.set_staff_role(bigint, uuid, bigint, bigint),
  public.add_staff_member(bigint, uuid, bigint, bigint, uuid)
from public, anon, authenticated;
grant execute on function
  public.set_student_archived(bigint, boolean),
  public.create_role(bigint, text, text[]),
  public.update_role(bigint, text, text[]),
  public.delete_role(bigint),
  public.staff_members(bigint),
  public.set_staff_role(bigint, uuid, bigint, bigint)
to authenticated;
-- Only the Edge Function (secret key) links new logins.
grant execute on function public.add_staff_member(bigint, uuid, bigint, bigint, uuid) to service_role;
