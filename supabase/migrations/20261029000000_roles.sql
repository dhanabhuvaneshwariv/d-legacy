-- Role-based login: owner, instructor and receptionist (see the matrix in FLOWS.md).
-- - Everyone in a studio can read what they could before. Marking attendance (and compensation), trials, selling and
--   renewing memberships, registering students and taking payments stay open to every role, so those functions keep
--   their plain membership check.
-- - Membership reminders: owner and receptionist. Everything else that changes data is the owner's: archive/restore,
--   pause/resume, activate, start-date fixes, cancelling, voiding, editing student details, batches, prices, durations,
--   groups, instructors, pay, instructor attendance and salary payments, studio settings and staff.
-- - Pay rates, salary payments, the instructors' monthly report and statements: the owner sees all; an instructor sees
--   only their own; the receptionist none.
-- - Staff logins are created by the invite-staff Edge Function (it holds the secret key) and linked here by
--   add_staff_member; an instructor's login is linked to their instructor profile. Archiving that instructor removes
--   their access. A studio may have more than one owner; owners are added or removed in the SQL Editor, and the
--   Staff screen can neither change an owner's role nor remove an owner.

-- =====================================================================
-- Roles
-- =====================================================================

alter table public.studio_members drop constraint studio_members_role_check;
update public.studio_members set role = 'receptionist' where role = 'staff';
alter table public.studio_members
  add constraint studio_members_role_check check (role in ('owner', 'instructor', 'receptionist')),
  add column instructor_id bigint,
  add foreign key (studio_id, instructor_id) references public.instructors (studio_id, id),
  add check ((role = 'instructor') = (instructor_id is not null));
create unique index studio_members_one_login_per_instructor on public.studio_members (studio_id, instructor_id)
  where instructor_id is not null;

create function private.member_role(p_studio_id bigint)
returns text
language sql stable security definer set search_path = ''
as $$
  select m.role from public.studio_members m where m.studio_id = p_studio_id and m.user_id = auth.uid();
$$;

create function private.my_instructor_id(p_studio_id bigint)
returns bigint
language sql stable security definer set search_path = ''
as $$
  select m.instructor_id from public.studio_members m where m.studio_id = p_studio_id and m.user_id = auth.uid();
$$;

-- Who may do what beyond what every member can (attendance, trials, selling and renewing memberships, registering
-- students, taking payments: those functions just check membership). The app mirrors this in src/lib/permissions.ts.
create function private.can(p_studio_id bigint, p_action text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(case p_action
    when 'reminders'    then private.member_role(p_studio_id) in ('owner', 'receptionist')
    when 'manage'       then private.member_role(p_studio_id) = 'owner'
    when 'manage_staff' then private.member_role(p_studio_id) = 'owner'
    when 'see_all_pay'  then private.member_role(p_studio_id) = 'owner'
  end, false);
$$;

-- Not a member: the same error as before (ids from other studios can't be probed). A member whose role can't: says so.
create function private.assert_can(p_studio_id bigint, p_action text)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_studio_member(p_studio_id);
  if not private.can(p_studio_id, p_action) then
    raise exception '% can''t do this; ask the studio owner',
      case private.member_role(p_studio_id) when 'instructor' then 'an instructor' else 'a ' || private.member_role(p_studio_id) end
      using errcode = '42501';
  end if;
end;
$$;

-- =====================================================================
-- Functions that leave a role out (copied as they were, with the role check)
-- =====================================================================

-- private.create_student_core: the body of create_student, shared with registration.
create function private.create_student_core(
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
declare
  v_student_id bigint;
begin
  perform private.assert_studio_member(p_studio_id);
  perform set_config('app.change_reason', 'student created', true);
  p_guardians := nullif(p_guardians, 'null'::jsonb);

  insert into public.students (studio_id, full_name, phone, email, date_of_birth)
  values (p_studio_id, trim(p_full_name), p_phone, nullif(trim(p_email), ''), p_date_of_birth)
  returning id into v_student_id;

  if p_guardians is not null then
    if not private.is_kid(p_studio_id, p_date_of_birth) then
      raise exception 'an adult has no guardians';
    end if;
    perform private.set_student_guardians(p_studio_id, v_student_id, p_guardians);
  end if;
  return v_student_id;
end;
$$;


-- public.create_student on its own (a student with no membership): owner only.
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
  perform private.assert_can(p_studio_id, 'manage');
  return private.create_student_core(p_studio_id, p_full_name, p_date_of_birth, p_phone, p_email, p_guardians);
end;
$$;

-- public.register_student: every role; saves the student through the core.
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
  perform private.assert_studio_member(p_studio_id);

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


-- public.activate_membership: owner only.
create or replace function public.activate_membership(p_membership_id bigint, p_start_date date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_can(v_m.studio_id, 'manage');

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


-- public.correct_membership_start_date: owner only.
create or replace function public.correct_membership_start_date(p_membership_id bigint, p_start_date date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_can(v_m.studio_id, 'manage');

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


-- public.cancel_membership: owner only.
create or replace function public.cancel_membership(p_membership_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_can(v_m.studio_id, 'manage');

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


-- public.void_payment: owner only.
create or replace function public.void_payment(p_payment_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.payments%rowtype;
begin
  select * into v_p from public.payments p where p.id = p_payment_id for update;
  perform private.assert_can(v_p.studio_id, 'manage');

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


-- public.void_transaction: owner only.
create or replace function public.void_transaction(p_transaction_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_t public.payment_transactions%rowtype;
begin
  select * into v_t from public.payment_transactions t where t.id = p_transaction_id for update;
  perform private.assert_can(v_t.studio_id, 'manage');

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


-- public.pause_membership: owner only.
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
  perform private.assert_can(v_m.studio_id, 'manage');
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


-- public.resume_membership: owner only.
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
  perform private.assert_can(v_m.studio_id, 'manage');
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


-- public.restore_student: owner only.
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
  perform private.assert_can(v_student.studio_id, 'manage');
  if v_student.archived_at is null then
    raise exception 'this student is not archived';
  end if;

  perform set_config('app.change_reason', 'student restored', true);
  update public.students set archived_at = null where id = p_student_id;
  return public.enrol_student(p_student_id, p_method, p_total_rupees, p_lines, p_payer_guardian_id, null, p_reference, null, p_payer_student_id);
end;
$$;


-- public.update_student: owner only.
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
  perform private.assert_can(v_student.studio_id, 'manage');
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


-- public.mark_instructor_attendance: owner only.
create or replace function public.mark_instructor_attendance(p_studio_id bigint, p_date date, p_entries jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_today   date;
  v_invalid integer;
  v_clash   text;
begin
  perform private.assert_can(p_studio_id, 'manage');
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


-- public.record_instructor_payment: owner only.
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
  perform private.assert_can(v_i.studio_id, 'manage');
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


-- public.void_instructor_payment: owner only.
create or replace function public.void_instructor_payment(p_payment_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.instructor_payments%rowtype;
begin
  select * into v_p from public.instructor_payments p where p.id = p_payment_id for update;
  perform private.assert_can(v_p.studio_id, 'manage');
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


-- public.log_membership_reminder: owner and receptionist.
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
  perform private.assert_can(v_mo.studio_id, 'reminders');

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


-- =====================================================================
-- Owner-only table writes (direct edits from the app: batches, prices, students' archive flag, settings, ...)
-- =====================================================================

do $$
declare
  t text;
begin
  foreach t in array array[
    'instructors', 'durations', 'batches', 'batch_schedules', 'batch_prices', 'combos', 'combo_batches',
    'combo_prices', 'students', 'enrollments', 'leads', 'trials', 'compensation_groups', 'instructor_pay_rates'
  ] loop
    execute format('drop policy %I on public.%I', t || '_insert', t);
    execute format('drop policy %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (private.can(studio_id, ''manage''))',
                   t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.can(studio_id, ''manage'')) with check (private.can(studio_id, ''manage''))',
                   t || '_update', t);
  end loop;
  foreach t in array array['batch_schedules', 'batch_prices', 'combo_batches', 'combo_prices'] loop
    execute format('drop policy %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (private.can(studio_id, ''manage''))',
                   t || '_delete', t);
  end loop;
end;
$$;

drop policy studios_update on public.studios;
create policy studios_update on public.studios for update to authenticated
  using (private.can(id, 'manage')) with check (private.can(id, 'manage'));

drop policy reminder_logs_insert on public.reminder_logs;
create policy reminder_logs_insert on public.reminder_logs for insert to authenticated
  with check (private.can(studio_id, 'reminders') and created_by = auth.uid());

-- =====================================================================
-- Pay privacy: the owner sees all; an instructor only their own
-- =====================================================================

drop policy instructor_pay_rates_select on public.instructor_pay_rates;
create policy instructor_pay_rates_select on public.instructor_pay_rates for select to authenticated
  using (private.can(studio_id, 'see_all_pay') or instructor_id = private.my_instructor_id(studio_id));

drop policy instructor_payments_select on public.instructor_payments;
create policy instructor_payments_select on public.instructor_payments for select to authenticated
  using (private.can(studio_id, 'see_all_pay') or instructor_id = private.my_instructor_id(studio_id));

-- Same as before, for the owner or the caller's own instructor only.
create or replace function public.instructor_statement(p_instructor_id bigint, p_until date)
returns table (month date, earned integer, brought_forward integer, due integer, payment_id bigint, salary_paid integer,
               bonus integer, bonus_note text, excess_as text, extra integer, carried_forward integer, paid_on date,
               method text, reference text)
language sql stable security invoker set search_path = ''
as $$
  with recursive bounds as (
    select date_trunc('month', least(
             i.joined_on,
             (select min(cs.session_date) from public.class_sessions cs where cs.instructor_id = i.id),
             (select min(p.for_month) from public.instructor_payments p where p.instructor_id = i.id and p.voided_at is null)
           ))::date as first_month,
           date_trunc('month', p_until)::date as last_month
    from public.instructors i
    where i.id = p_instructor_id
      and (private.can(i.studio_id, 'see_all_pay') or i.id = private.my_instructor_id(i.studio_id))
  ),
  months as (
    select b.first_month as m, 1 as seq from bounds b where b.first_month <= b.last_month
    union all
    select (mo.m + interval '1 month')::date, mo.seq + 1 from months mo, bounds b where mo.m < b.last_month
  ),
  mrows as (
    select mo.m, mo.seq, private.instructor_earned(p_instructor_id, mo.m) as earned,
           p.id as payment_id, coalesce(p.salary_rupees, 0) as salary, coalesce(p.bonus_rupees, 0) as bonus,
           p.bonus_note, p.excess_as, p.paid_on, p.method, p.reference
    from months mo
    left join public.instructor_payments p
      on p.instructor_id = p_instructor_id and p.for_month = mo.m and p.voided_at is null
  ),
  chain as (
    select r.*, 0 as brought from mrows r where r.seq = 1
    union all
    select n.*, case when c.salary > c.brought + c.earned and c.excess_as = 'bonus' then 0
                     else c.brought + c.earned - c.salary end
    from chain c join mrows n on n.seq = c.seq + 1
  )
  select c.m, c.earned, c.brought, c.brought + c.earned, c.payment_id, c.salary, c.bonus, c.bonus_note, c.excess_as,
         greatest(c.salary - (c.brought + c.earned), 0),
         case when c.salary > c.brought + c.earned and c.excess_as = 'bonus' then 0 else c.brought + c.earned - c.salary end,
         c.paid_on, c.method, c.reference
  from chain c
  order by c.m;
$$;


-- Same as before, for the owner or the caller's own instructor only.
create or replace function public.instructor_month(p_studio_id bigint, p_month date)
returns table (instructor_id bigint, full_name text, is_active boolean, sessions integer, present integer,
               absent integer, leave integer, half_day integer, pay_type text, pay_amount integer,
               amount_due integer, unpriced_sessions integer, brought_forward integer, due_total integer,
               payment_id bigint, salary_paid integer, bonus integer, bonus_note text, excess_as text, extra integer,
               carried_forward integer, paid_on date, method text)
language sql stable security invoker set search_path = ''
as $$
  with m as (
    select date_trunc('month', p_month)::date as first_day,
           (date_trunc('month', p_month) + interval '1 month - 1 day')::date as last_day
  ),
  ses as (
    select cs.instructor_id, cs.session_date,
           (select r.pay_type from public.instructor_pay_rates r
            where r.instructor_id = cs.instructor_id and r.effective_from <= cs.session_date
            order by r.effective_from desc limit 1) as pay_type,
           (select r.amount_rupees from public.instructor_pay_rates r
            where r.instructor_id = cs.instructor_id and r.effective_from <= cs.session_date
            order by r.effective_from desc limit 1) as amount
    from public.class_sessions cs, m
    where cs.studio_id = p_studio_id and cs.instructor_id is not null
      and cs.session_date between m.first_day and m.last_day
  )
  select i.id, i.full_name, i.is_active,
         (select count(*)::integer from ses where ses.instructor_id = i.id),
         (select count(*)::integer from public.instructor_attendance a where a.instructor_id = i.id and a.status = 'present' and a.on_date between m.first_day and m.last_day),
         (select count(*)::integer from public.instructor_attendance a where a.instructor_id = i.id and a.status = 'absent' and a.on_date between m.first_day and m.last_day),
         (select count(*)::integer from public.instructor_attendance a where a.instructor_id = i.id and a.status = 'leave' and a.on_date between m.first_day and m.last_day),
         (select count(*)::integer from public.instructor_attendance a where a.instructor_id = i.id and a.status = 'half_day' and a.on_date between m.first_day and m.last_day),
         cur.pay_type, cur.amount_rupees,
         case when cur.pay_type is null and not exists (select 1 from ses where ses.instructor_id = i.id and ses.pay_type = 'per_session')
              then null
              else coalesce((select sum(ses.amount)::integer from ses where ses.instructor_id = i.id and ses.pay_type = 'per_session'), 0)
                 + case when cur.pay_type = 'monthly' then cur.amount_rupees else 0 end
         end,
         (select count(*)::integer from ses where ses.instructor_id = i.id and ses.pay_type is distinct from 'per_session'),
         st.brought_forward, st.due, st.payment_id, st.salary_paid, st.bonus, st.bonus_note, st.excess_as, st.extra,
         st.carried_forward, st.paid_on, st.method
  from public.instructors i
  cross join m
  left join lateral (
    select r.pay_type, r.amount_rupees from public.instructor_pay_rates r
    where r.instructor_id = i.id and r.effective_from <= least(m.last_day, private.studio_today(i.studio_id))
    order by r.effective_from desc limit 1
  ) cur on true
  left join lateral (
    select s.* from public.instructor_statement(i.id, m.last_day) s where s.month = m.first_day
  ) st on true
  where i.studio_id = p_studio_id
    and (private.can(p_studio_id, 'see_all_pay') or i.id = private.my_instructor_id(p_studio_id))
  order by i.is_active desc, i.full_name;
$$;


-- =====================================================================
-- Staff
-- =====================================================================

-- The studio's logins: email and last sign-in come from auth.users. Owner only.
create function public.staff_members(p_studio_id bigint)
returns table (user_id uuid, email text, role text, instructor_id bigint, instructor_name text,
               invited_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.assert_can(p_studio_id, 'manage_staff');
  return query
    select m.user_id, u.email::text, m.role, m.instructor_id, i.full_name, m.created_at, u.last_sign_in_at
    from public.studio_members m
    join auth.users u on u.id = m.user_id
    left join public.instructors i on i.id = m.instructor_id
    where m.studio_id = p_studio_id
    order by (m.role = 'owner') desc, m.role, u.email;
end;
$$;

-- The checks shared by adding a login and changing a role.
create function private.check_staff_role(p_studio_id bigint, p_role text, p_instructor_id bigint)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_role is null or p_role not in ('instructor', 'receptionist') then
    raise exception 'choose instructor or receptionist';
  end if;
  if p_role = 'instructor' and not exists (
       select 1 from public.instructors i where i.id = p_instructor_id and i.studio_id = p_studio_id and i.is_active) then
    raise exception 'choose an active instructor profile for this login';
  end if;
  if p_role = 'receptionist' and p_instructor_id is not null then
    raise exception 'a receptionist login is not linked to an instructor profile';
  end if;
end;
$$;

-- Links a login to the studio. Called only by the invite-staff Edge Function (secret key), after it has checked that
-- p_invited_by is the caller and created or found the login; checked again here.
create function public.add_staff_member(p_studio_id bigint, p_user_id uuid, p_role text, p_instructor_id bigint,
                                        p_invited_by uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.studio_members m
                 where m.studio_id = p_studio_id and m.user_id = p_invited_by and m.role = 'owner') then
    raise exception 'only the studio owner can add staff';
  end if;
  perform private.check_staff_role(p_studio_id, p_role, p_instructor_id);
  if exists (select 1 from public.studio_members m where m.user_id = p_user_id) then
    raise exception 'this email already has access to a studio';
  end if;
  if exists (select 1 from public.studio_members m where m.studio_id = p_studio_id and m.instructor_id = p_instructor_id) then
    raise exception 'this instructor already has a login';
  end if;
  perform set_config('app.change_reason', 'staff invited', true);
  insert into public.studio_members (studio_id, user_id, role, instructor_id)
  values (p_studio_id, p_user_id, p_role, case when p_role = 'instructor' then p_instructor_id end);
end;
$$;

create function public.set_staff_role(p_studio_id bigint, p_user_id uuid, p_role text, p_instructor_id bigint default null)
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
  perform private.check_staff_role(p_studio_id, p_role, p_instructor_id);
  if exists (select 1 from public.studio_members m
             where m.studio_id = p_studio_id and m.instructor_id = p_instructor_id and m.user_id <> p_user_id) then
    raise exception 'this instructor already has a login';
  end if;
  perform set_config('app.change_reason', 'staff role changed', true);
  update public.studio_members
  set role = p_role, instructor_id = case when p_role = 'instructor' then p_instructor_id end
  where studio_id = p_studio_id and user_id = p_user_id;
end;
$$;

create function public.remove_staff_access(p_studio_id bigint, p_user_id uuid)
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
    raise exception 'the owner''s access cannot be removed';
  end if;
  perform set_config('app.change_reason', 'staff access removed', true);
  delete from public.studio_members where studio_id = p_studio_id and user_id = p_user_id;
end;
$$;

-- Archiving an instructor also removes their login's access to the studio.
create function private.tg_instructors_archive_access()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.is_active and not new.is_active then
    perform set_config('app.change_reason', 'instructor archived: access removed', true);
    delete from public.studio_members m where m.studio_id = new.studio_id and m.instructor_id = new.id;
  end if;
  return null;
end;
$$;

create trigger instructors_archive_access after update of is_active on public.instructors
  for each row execute function private.tg_instructors_archive_access();

-- =====================================================================
-- Security
-- =====================================================================

revoke execute on function
  private.member_role(bigint),
  private.my_instructor_id(bigint),
  private.can(bigint, text),
  private.assert_can(bigint, text),
  private.check_staff_role(bigint, text, bigint),
  private.create_student_core(bigint, text, date, text, text, jsonb),
  private.tg_instructors_archive_access()
from public, anon, authenticated;
-- Row-level security policies and the report call these as the signed-in user.
grant execute on function private.can(bigint, text), private.my_instructor_id(bigint) to authenticated;

revoke execute on function
  public.staff_members(bigint),
  public.set_staff_role(bigint, uuid, text, bigint),
  public.remove_staff_access(bigint, uuid),
  public.add_staff_member(bigint, uuid, text, bigint, uuid)
from public, anon, authenticated;
grant execute on function
  public.staff_members(bigint),
  public.set_staff_role(bigint, uuid, text, bigint),
  public.remove_staff_access(bigint, uuid)
to authenticated;
-- Only the Edge Function (secret key) links new logins.
grant execute on function public.add_staff_member(bigint, uuid, text, bigint, uuid) to service_role;
