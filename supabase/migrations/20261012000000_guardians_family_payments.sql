-- Guardians, siblings and family payments, plus membership renewal reminders.
-- A guardian is one record per phone number in a studio, shared by every child who lists that number (siblings).
-- A child (under 18 on the studio's today) has no phone of their own and 1-2 guardians; an adult has their own phone.

drop view public.student_overview;

-- =====================================================================
-- Guardians
-- =====================================================================

create table public.guardians (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null references public.studios (id),
  full_name  text not null check (length(trim(full_name)) > 0),
  phone      text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  created_at timestamptz not null default now(),
  unique (studio_id, id),
  unique (studio_id, phone)
);

create table public.student_guardians (
  studio_id   bigint not null,
  student_id  bigint not null,
  guardian_id bigint not null,
  slot        smallint not null check (slot in (1, 2)),
  primary key (student_id, guardian_id),
  unique (student_id, slot),
  foreign key (studio_id, student_id) references public.students (studio_id, id),
  foreign key (studio_id, guardian_id) references public.guardians (studio_id, id)
);
create index student_guardians_guardian_idx on public.student_guardians (guardian_id);

insert into public.guardians (studio_id, full_name, phone)
select distinct on (s.studio_id, s.guardian_phone) s.studio_id, s.guardian_name, s.guardian_phone
from public.students s
where s.guardian_phone is not null
order by s.studio_id, s.guardian_phone, s.id;

insert into public.student_guardians (studio_id, student_id, guardian_id, slot)
select s.studio_id, s.id, g.id, 1
from public.students s
join public.guardians g on g.studio_id = s.studio_id and g.phone = s.guardian_phone;

alter table public.students drop column guardian_name, drop column guardian_phone;

create function private.is_kid(p_studio_id bigint, p_date_of_birth date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select extract(year from age(private.studio_today(p_studio_id), p_date_of_birth)) < 18;
$$;

-- Deferred to commit so a child and their guardians can be saved together.
create function private.check_student_contact(p_student_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
  v_links   integer;
begin
  select * into v_student from public.students s where s.id = p_student_id;
  if v_student.id is null then
    return;
  end if;
  select count(*) into v_links from public.student_guardians sg where sg.student_id = p_student_id;

  if private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    if v_student.phone is not null then
      raise exception 'a child has no phone of their own; add a guardian instead';
    end if;
    if v_links = 0 then
      raise exception 'a child needs at least one guardian';
    end if;
  elsif v_student.phone is null then
    raise exception 'an adult needs their own phone';
  end if;
end;
$$;

create function private.tg_student_contact()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'students' then
    perform private.check_student_contact(new.id);
  else
    perform private.check_student_contact(case when tg_op = 'DELETE' then old.student_id else new.student_id end);
  end if;
  return null;
end;
$$;

create constraint trigger students_contact_rule after insert or update of date_of_birth, phone on public.students
  deferrable initially deferred for each row execute function private.tg_student_contact();
create constraint trigger student_guardians_contact_rule after insert or update or delete on public.student_guardians
  deferrable initially deferred for each row execute function private.tg_student_contact();

-- p_guardians: [{"name": "...", "phone": "+91..."}] with one or two entries; replaces the child's guardians.
create function private.set_student_guardians(p_studio_id bigint, p_student_id bigint, p_guardians jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_guardian jsonb;
  v_slot     smallint := 0;
  v_phones   text[] := '{}';
  v_phone    text;
  v_id       bigint;
begin
  if jsonb_typeof(p_guardians) is distinct from 'array' or jsonb_array_length(p_guardians) not between 1 and 2 then
    raise exception 'a child has one or two guardians';
  end if;

  delete from public.student_guardians sg where sg.student_id = p_student_id;

  for v_guardian in select * from jsonb_array_elements(p_guardians) loop
    v_slot := v_slot + 1;
    v_phone := v_guardian ->> 'phone';
    if v_phone = any (v_phones) then
      raise exception 'the two guardians must have different phone numbers';
    end if;
    v_phones := v_phones || v_phone;

    -- A number that already exists keeps one record, so a name correction applies to every sibling.
    insert into public.guardians (studio_id, full_name, phone)
    values (p_studio_id, trim(v_guardian ->> 'name'), v_phone)
    on conflict (studio_id, phone) do update set full_name = excluded.full_name
    returning id into v_id;

    insert into public.student_guardians (studio_id, student_id, guardian_id, slot)
    values (p_studio_id, p_student_id, v_id, v_slot);
  end loop;
end;
$$;

create function public.create_student(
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

-- p_guardians null leaves the guardians as they are (an adult's are kept, hidden, in case the date of birth was wrong).
create function public.update_student(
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
  perform private.assert_studio_member(v_student.studio_id);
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

-- =====================================================================
-- Leads (trial members) take two guardians too
-- =====================================================================

alter table public.leads
  add column guardian2_name  text,
  add column guardian2_phone text check (guardian2_phone ~ '^\+[1-9][0-9]{7,14}$'),
  add check ((guardian2_name is null) = (guardian2_phone is null)),
  add check (guardian2_phone is null or guardian_phone is not null),
  add check (guardian2_phone is null or guardian2_phone <> guardian_phone);

drop function public.book_trial(bigint, date, text, text, text, text, text, text, text);
create function public.book_trial(
  p_batch_id        bigint,
  p_trial_date      date,
  p_full_name       text,
  p_phone           text,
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

  perform set_config('app.change_reason', 'trial booked', true);

  insert into public.leads (
    studio_id, full_name, phone, email, guardian_name, guardian_phone, guardian2_name, guardian2_phone,
    source, notes, status)
  values (
    v_studio_id, trim(p_full_name), p_phone, nullif(trim(p_email), ''), nullif(trim(p_guardian_name), ''),
    p_guardian_phone, nullif(trim(p_guardian2_name), ''), p_guardian2_phone,
    nullif(trim(p_source), ''), nullif(trim(p_notes), ''), 'trial_scheduled')
  returning id into v_lead_id;

  insert into public.trials (studio_id, lead_id, batch_id, trial_date)
  values (v_studio_id, v_lead_id, p_batch_id, p_trial_date)
  returning id into v_trial_id;

  return v_trial_id;
end;
$$;

-- p_slot picks which guardian is messaged (1 = primary, 2 = secondary); with no guardian the trial member's own number is used.
drop function public.log_trial_reminder(bigint, text, boolean);
create function public.log_trial_reminder(p_lead_id bigint, p_message text, p_sent boolean, p_slot integer default 1)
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
  select * into v_trial from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled;
  if v_trial.id is null then
    raise exception 'this person has no trial to follow up';
  end if;
  -- Trial day through 14 days after it (same window as trial_overview.stage = 'follow_up').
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

-- Appends the secondary guardian; earlier columns are unchanged.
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
  l.guardian2_phone
from public.leads l
cross join lateral (select private.studio_today(l.studio_id) as today) t
left join public.trials tr on tr.lead_id = l.id and not tr.is_cancelled
left join public.batches b on b.id = tr.batch_id
left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = tr.trial_date
left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
where l.converted_student_id is null;

-- p_guardians: the child's guardians as for create_student (null for an adult).
drop function public.convert_lead_to_student(bigint, date, text, text, text, text, text);
create function public.convert_lead_to_student(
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
  perform private.assert_studio_member(v_lead.studio_id);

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

-- =====================================================================
-- Payments: who paid, and which payments were made together
-- =====================================================================

create table public.payment_transactions (
  id                bigint generated always as identity primary key,
  studio_id         bigint not null,
  payer_guardian_id bigint,
  created_at        timestamptz not null default now(),
  created_by        uuid,
  unique (studio_id, id),
  foreign key (studio_id, payer_guardian_id) references public.guardians (studio_id, id)
);

alter table public.payments
  add column transaction_id bigint,
  add foreign key (studio_id, transaction_id) references public.payment_transactions (studio_id, id);
create index payments_transaction_idx on public.payments (transaction_id);

create trigger payment_transactions_no_update before update on public.payment_transactions
  for each row execute function public.tg_block_update();
create trigger payment_transactions_no_delete before delete on public.payment_transactions
  for each row execute function public.tg_block_delete();

create or replace function public.tg_payments_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.studio_id, new.membership_id, new.amount_rupees, new.paid_on, new.method,
      new.reference, new.notes, new.created_at, new.created_by, new.transaction_id)
     is distinct from
     (old.id, old.studio_id, old.membership_id, old.amount_rupees, old.paid_on, old.method,
      old.reference, old.notes, old.created_at, old.created_by, old.transaction_id) then
    raise exception 'payments cannot be edited; void it and record a new one';
  end if;
  if old.voided_at is not null then
    raise exception 'payment is already voided';
  end if;
  if new.voided_at is null then
    raise exception 'the only allowed change to a payment is voiding it';
  end if;
  return new;
end;
$$;

-- A child's payment always names the guardian who paid; an adult pays for themselves.
create function private.assert_payer(p_student_id bigint, p_guardian_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
begin
  select * into v_student from public.students s where s.id = p_student_id;
  if private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    if p_guardian_id is null then
      raise exception 'choose which guardian paid';
    end if;
    if not exists (select 1 from public.student_guardians sg
                   where sg.student_id = p_student_id and sg.guardian_id = p_guardian_id) then
      raise exception 'that person is not a guardian of this child';
    end if;
  elsif p_guardian_id is not null then
    raise exception 'an adult pays for themselves; no guardian is recorded';
  end if;
end;
$$;

create function private.new_transaction(p_studio_id bigint, p_guardian_id bigint)
returns bigint
language sql security definer set search_path = ''
as $$
  insert into public.payment_transactions (studio_id, payer_guardian_id, created_by)
  values (p_studio_id, p_guardian_id, auth.uid())
  returning id;
$$;

create function private.pay_membership(
  p_transaction_id      bigint,
  p_membership_id       bigint,
  p_amount_rupees       integer,
  p_method              text,
  p_paid_on             date,
  p_reference           text,
  p_notes               text,
  p_activate_start_date date
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m           public.memberships%rowtype;
  v_payment_id  bigint;
  v_outstanding integer;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;

  if p_activate_start_date is not null and v_m.lifecycle <> 'pending_activation' then
    raise exception 'membership is not awaiting activation';
  end if;

  perform set_config('app.change_reason', 'payment recorded', true);
  insert into public.payments (
    studio_id, membership_id, amount_rupees, paid_on, method, reference, notes, created_by, transaction_id)
  values (
    v_m.studio_id, p_membership_id, p_amount_rupees, p_paid_on, p_method, p_reference, p_notes, auth.uid(),
    p_transaction_id)
  returning id into v_payment_id;

  select v_m.amount_due_rupees - coalesce(sum(p.amount_rupees), 0)::integer into v_outstanding
  from public.payments p
  where p.membership_id = p_membership_id and p.voided_at is null;

  if p_activate_start_date is not null then
    perform set_config('app.change_reason', 'activated with payment', true);
    update public.memberships
    set lifecycle = 'activated', start_date = p_activate_start_date
    where id = p_membership_id;
    v_m.lifecycle := 'activated';
  end if;

  return jsonb_build_object(
    'payment_id', v_payment_id,
    'outstanding_rupees', v_outstanding,
    'lifecycle', v_m.lifecycle,
    'needs_activation', v_m.lifecycle = 'pending_activation' and v_outstanding = 0);
end;
$$;

-- Everything create_membership did except taking the first payment.
create function private.create_membership_core(
  p_student_id      bigint,
  p_duration_id     bigint,
  p_payment_rupees  integer,
  p_batch_id        bigint,
  p_combo_id        bigint,
  p_discount_rupees integer,
  p_activate        boolean,
  p_start_date      date,
  p_renewed_from    bigint
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id     bigint;
  v_days          integer;
  v_price         integer;
  v_due           integer;
  v_batch_ids     bigint[];
  v_membership_id bigint;
  v_prev          public.memberships%rowtype;
begin
  select s.studio_id into v_studio_id
  from public.students s
  where s.id = p_student_id and s.archived_at is null;
  perform private.assert_studio_member(v_studio_id);

  if (p_batch_id is null) = (p_combo_id is null) then
    raise exception 'choose exactly one of a batch or a combo';
  end if;
  if p_activate is null then
    raise exception 'activate must be true or false';
  end if;

  if p_renewed_from is not null then
    -- Row lock: two renewals of the same membership can't both pass the checks below.
    select * into v_prev from public.memberships m where m.id = p_renewed_from for update;
    if v_prev.id is null or v_prev.student_id <> p_student_id then
      raise exception 'the membership being renewed was not found for this student';
    end if;
    if v_prev.lifecycle <> 'activated' then
      raise exception 'only an activated membership can be renewed';
    end if;
    if p_batch_id is null or v_prev.combo_id is not null
       or (select array_agg(mb.batch_id) from public.membership_batches mb where mb.membership_id = v_prev.id)
          is distinct from array[p_batch_id] then
      raise exception 'a renewal must be for the same batch';
    end if;
    if exists (select 1 from public.memberships m
               where m.renewed_from_membership_id = v_prev.id and m.lifecycle <> 'cancelled') then
      raise exception 'this membership has already been renewed';
    end if;
  end if;

  select d.days into v_days
  from public.durations d
  where d.id = p_duration_id and d.studio_id = v_studio_id and d.is_active;
  if v_days is null then
    raise exception 'duration not found';
  end if;

  if p_batch_id is not null then
    select bp.price_rupees into v_price
    from public.batch_prices bp
    join public.batches b on b.id = bp.batch_id
    where bp.batch_id = p_batch_id and bp.duration_id = p_duration_id
      and b.studio_id = v_studio_id and b.is_active;
    v_batch_ids := array[p_batch_id];
  else
    select cp.price_rupees into v_price
    from public.combo_prices cp
    join public.combos c on c.id = cp.combo_id
    where cp.combo_id = p_combo_id and cp.duration_id = p_duration_id
      and c.studio_id = v_studio_id and c.is_active;
    select array_agg(cb.batch_id) into v_batch_ids
    from public.combo_batches cb
    where cb.combo_id = p_combo_id;
    if exists (
      select 1 from public.combo_batches cb
      join public.batches b on b.id = cb.batch_id
      where cb.combo_id = p_combo_id and not b.is_active) then
      raise exception 'the combo includes an inactive batch';
    end if;
  end if;

  if v_price is null then
    raise exception 'no price is set for this batch/combo and duration';
  end if;
  if coalesce(cardinality(v_batch_ids), 0) = 0 then
    raise exception 'the combo has no batches';
  end if;
  if p_discount_rupees is null or p_discount_rupees < 0 or p_discount_rupees >= v_price then
    raise exception 'discount must be 0 or more and less than the price';
  end if;

  v_due := v_price - p_discount_rupees;
  if p_payment_rupees is null or p_payment_rupees <= 0 or p_payment_rupees > v_due then
    raise exception 'payment must be more than 0 and at most the amount due (Rs %)', v_due;
  end if;
  if p_payment_rupees = v_due and not p_activate then
    raise exception 'a fully paid membership is always activated';
  end if;
  if p_activate and p_start_date is null then
    raise exception 'a start date is required';
  end if;
  if not p_activate and p_start_date is not null then
    raise exception 'the start date is set when the membership is activated';
  end if;

  perform set_config('app.change_reason', case when p_renewed_from is null then 'membership created' else 'membership renewed' end, true);

  insert into public.memberships (
    studio_id, student_id, combo_id, duration_days, list_price_rupees, discount_rupees,
    lifecycle, start_date, created_by, renewed_from_membership_id)
  values (
    v_studio_id, p_student_id, p_combo_id, v_days, v_price, p_discount_rupees,
    case when p_activate then 'activated' else 'pending_activation' end, p_start_date, auth.uid(), p_renewed_from)
  returning id into v_membership_id;

  insert into public.membership_batches (studio_id, membership_id, batch_id)
  select v_studio_id, v_membership_id, b.batch_id
  from unnest(v_batch_ids) as b(batch_id);

  insert into public.enrollments (studio_id, student_id, batch_id, enrolled_on)
  select v_studio_id, p_student_id, b.batch_id, coalesce(p_start_date, private.studio_today(v_studio_id))
  from unnest(v_batch_ids) as b(batch_id)
  where not exists (
    select 1 from public.enrollments e
    where e.student_id = p_student_id and e.batch_id = b.batch_id and e.ended_on is null);

  return v_membership_id;
end;
$$;

drop function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint);
create function public.create_membership(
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
  p_payer_guardian_id bigint  default null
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
  perform private.assert_studio_member(v_studio_id);
  perform private.assert_payer(p_student_id, p_payer_guardian_id);

  v_membership_id := private.create_membership_core(
    p_student_id, p_duration_id, p_payment_rupees, p_batch_id, p_combo_id, p_discount_rupees,
    p_activate, p_start_date, p_renewed_from);
  v_transaction := private.new_transaction(v_studio_id, p_payer_guardian_id);
  perform private.pay_membership(
    v_transaction, v_membership_id, p_payment_rupees, p_payment_method, p_paid_on, p_reference, p_notes, null);

  return v_membership_id;
end;
$$;

drop function public.record_payment(bigint, integer, text, date, text, text, date);
create function public.record_payment(
  p_membership_id       bigint,
  p_amount_rupees       integer,
  p_method              text,
  p_paid_on             date default null,
  p_reference           text default null,
  p_notes               text default null,
  p_activate_start_date date default null,
  p_payer_guardian_id   bigint default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m           public.memberships%rowtype;
  v_transaction bigint;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id;
  perform private.assert_studio_member(v_m.studio_id);
  perform private.assert_payer(v_m.student_id, p_payer_guardian_id);

  v_transaction := private.new_transaction(v_m.studio_id, p_payer_guardian_id);
  return private.pay_membership(
    v_transaction, p_membership_id, p_amount_rupees, p_method, p_paid_on, p_reference, p_notes, p_activate_start_date);
end;
$$;

-- One payment from one guardian covering several children.
-- p_lines: [{"student_id", "duration_id", "batch_id", "amount_rupees", "discount_rupees", "activate", "start_date", "renewed_from"}
--           (a new or renewed membership)  or  {"membership_id", "amount_rupees", "activate_start_date"} (part of a balance)]
create function public.take_family_payment(
  p_payer_guardian_id bigint,
  p_method            text,
  p_total_rupees      integer,
  p_lines             jsonb,
  p_paid_on           date default null,
  p_reference         text default null,
  p_notes             text default null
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
  perform private.assert_studio_member(v_guardian.studio_id);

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

  v_transaction := private.new_transaction(v_guardian.studio_id, p_payer_guardian_id);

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

create function public.void_transaction(p_transaction_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_t public.payment_transactions%rowtype;
begin
  select * into v_t from public.payment_transactions t where t.id = p_transaction_id for update;
  perform private.assert_studio_member(v_t.studio_id);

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

-- =====================================================================
-- Membership renewal reminders
-- =====================================================================

alter table public.reminder_logs
  add column guardian_id bigint,
  add foreign key (studio_id, guardian_id) references public.guardians (studio_id, id);
alter table public.reminder_logs drop constraint reminder_logs_platform_check;
alter table public.reminder_logs add check (platform in ('ios', 'android', 'web'));

-- A child's reminder goes to the chosen guardian; an adult's to their own phone.
create function public.log_membership_reminder(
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
  perform private.assert_studio_member(v_mo.studio_id);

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
-- Views
-- =====================================================================

-- Guardians show only for children; an adult's stored guardians stay hidden.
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
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then 'active'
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

-- Every stored link, including an adult's hidden ones; is_kid says whether it is currently in use.
create view public.student_guardian_overview with (security_invoker = true) as
select
  sg.studio_id,
  sg.student_id,
  st.student_number,
  st.full_name as student_name,
  (st.archived_at is not null) as student_archived,
  (extract(year from age((now() at time zone s.timezone)::date, st.date_of_birth)) < 18) as is_kid,
  sg.slot,
  g.id as guardian_id,
  g.full_name as guardian_name,
  g.phone as guardian_phone
from public.student_guardians sg
join public.students st on st.id = sg.student_id
join public.studios s on s.id = st.studio_id
join public.guardians g on g.id = sg.guardian_id;

create view public.payment_history with (security_invoker = true) as
select
  p.id as payment_id,
  p.studio_id,
  p.transaction_id,
  p.membership_id,
  m.student_id,
  st.student_number,
  st.full_name as student_name,
  p.amount_rupees,
  p.paid_on,
  p.method,
  p.reference,
  p.notes,
  p.created_at,
  p.voided_at,
  p.void_reason,
  t.payer_guardian_id,
  g.full_name as payer_name,
  g.phone as payer_phone
from public.payments p
join public.memberships m on m.id = p.membership_id
join public.students st on st.id = m.student_id
left join public.payment_transactions t on t.id = p.transaction_id
left join public.guardians g on g.id = t.payer_guardian_id;

-- =====================================================================
-- Security
-- =====================================================================

alter table public.guardians            enable row level security;
alter table public.student_guardians    enable row level security;
alter table public.payment_transactions enable row level security;

create policy guardians_select on public.guardians for select to authenticated
  using (private.is_studio_member(studio_id));
create policy student_guardians_select on public.student_guardians for select to authenticated
  using (private.is_studio_member(studio_id));
create policy payment_transactions_select on public.payment_transactions for select to authenticated
  using (private.is_studio_member(studio_id));

create trigger guardians_audit after insert or update or delete on public.guardians
  for each row execute function public.tg_audit();
create trigger student_guardians_audit after insert or update or delete on public.student_guardians
  for each row execute function public.tg_audit();
create trigger payment_transactions_audit after insert or update or delete on public.payment_transactions
  for each row execute function public.tg_audit();

-- Reminders are logged only through log_membership_reminder, which checks who may be messaged.
revoke insert on public.reminder_logs from authenticated;

revoke all on public.guardians, public.student_guardians, public.payment_transactions,
  public.student_overview, public.student_guardian_overview, public.payment_history from anon, authenticated;
grant select on public.guardians, public.student_guardians, public.payment_transactions,
  public.student_overview, public.student_guardian_overview, public.payment_history to authenticated;

revoke execute on function
  private.is_kid(bigint, date),
  private.check_student_contact(bigint),
  private.tg_student_contact(),
  private.set_student_guardians(bigint, bigint, jsonb),
  private.assert_payer(bigint, bigint),
  private.new_transaction(bigint, bigint),
  private.pay_membership(bigint, bigint, integer, text, date, text, text, date),
  private.create_membership_core(bigint, bigint, integer, bigint, bigint, integer, boolean, date, bigint)
from public, anon, authenticated;

revoke execute on function
  public.create_student(bigint, text, date, text, text, jsonb),
  public.update_student(bigint, text, date, text, text, jsonb),
  public.book_trial(bigint, date, text, text, text, text, text, text, text, text, text),
  public.log_trial_reminder(bigint, text, boolean, integer),
  public.convert_lead_to_student(bigint, date, text, jsonb, text, text),
  public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint, bigint),
  public.record_payment(bigint, integer, text, date, text, text, date, bigint),
  public.take_family_payment(bigint, text, integer, jsonb, date, text, text),
  public.void_transaction(bigint, text),
  public.log_membership_reminder(bigint, bigint, text, boolean, text)
from public, anon, authenticated;
grant execute on function
  public.create_student(bigint, text, date, text, text, jsonb),
  public.update_student(bigint, text, date, text, text, jsonb),
  public.book_trial(bigint, date, text, text, text, text, text, text, text, text, text),
  public.log_trial_reminder(bigint, text, boolean, integer),
  public.convert_lead_to_student(bigint, date, text, jsonb, text, text),
  public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint, bigint),
  public.record_payment(bigint, integer, text, date, text, text, date, bigint),
  public.take_family_payment(bigint, text, integer, jsonb, date, text, text),
  public.void_transaction(bigint, text),
  public.log_membership_reminder(bigint, bigint, text, boolean, text)
to authenticated;
