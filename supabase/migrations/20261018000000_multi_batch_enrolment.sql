-- Enrolling one student in several batches at once: one payment (one transaction) creates one membership per batch,
-- each with its own duration, discount, amount paid and start. Everything is saved together or not at all.
-- Batches can be marked as kids / teens batches, which only students and trial members under 20 may join
-- (new memberships, renewals and trial bookings).

alter table public.batches add column is_kids boolean not null default false;

-- A null date of birth (older trial records) is not checked.
create function private.assert_batches_fit_age(p_studio_id bigint, p_date_of_birth date, p_batch_ids bigint[])
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_date_of_birth is not null and not private.is_kid(p_studio_id, p_date_of_birth)
     and exists (select 1 from public.batches b where b.id = any (p_batch_ids) and b.is_kids) then
    raise exception 'kids / teens batches are only for under-20s';
  end if;
end;
$$;

-- =====================================================================
-- Memberships: the age check covers new memberships, renewals and family payments
-- =====================================================================

-- Same as before, plus the kids / teens batch check once the batches are known.
create or replace function private.create_membership_core(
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
  v_dob           date;
  v_days          integer;
  v_price         integer;
  v_due           integer;
  v_batch_ids     bigint[];
  v_membership_id bigint;
  v_prev          public.memberships%rowtype;
begin
  select s.studio_id, s.date_of_birth into v_studio_id, v_dob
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
  perform private.assert_batches_fit_age(v_studio_id, v_dob, v_batch_ids);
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

-- One payment for several new memberships of one student, one per batch.
-- p_lines: [{"batch_id", "duration_id", "amount_rupees", "discount_rupees", "activate", "start_date"}]
create function public.enrol_student(
  p_student_id        bigint,
  p_method            text,
  p_total_rupees      integer,
  p_lines             jsonb,
  p_payer_guardian_id bigint default null,
  p_paid_on           date default null,
  p_reference         text default null,
  p_notes             text default null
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
  perform private.assert_studio_member(v_studio_id);
  perform private.assert_payer(p_student_id, p_payer_guardian_id);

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

  v_transaction := private.new_transaction(v_studio_id, p_payer_guardian_id);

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

-- =====================================================================
-- Trials: the same age check when booking and rebooking
-- =====================================================================

create or replace function public.book_trial(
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
  perform private.assert_batches_fit_age(v_studio_id, p_date_of_birth, array[p_batch_id]);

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

-- For someone whose earlier trial was cancelled before it happened.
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
  if exists (select 1 from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled) then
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

-- =====================================================================
-- Security
-- =====================================================================

revoke execute on function private.assert_batches_fit_age(bigint, date, bigint[]) from public, anon, authenticated;

revoke execute on function
  public.enrol_student(bigint, text, integer, jsonb, bigint, date, text, text)
from public, anon, authenticated;
grant execute on function
  public.enrol_student(bigint, text, integer, jsonb, bigint, date, text, text)
to authenticated;
