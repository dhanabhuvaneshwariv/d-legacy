-- A brother or sister can pay for a child: on a family payment, and on a single child's enrolment, renewal or balance.
-- A sibling is another current child under 20 who shares one of the child's guardians. A payment now names a guardian,
-- a sibling, or nobody (the student paid; always so for an adult). Every payment function takes p_payer_student_id.

alter table public.payment_transactions
  add column payer_student_id bigint,
  add foreign key (studio_id, payer_student_id) references public.students (studio_id, id),
  add check (num_nonnulls(payer_guardian_id, payer_student_id) <= 1);

-- The sibling rule for a single child's payment; a null sibling means a guardian or the student paid.
create function private.assert_payer_sibling(p_student_id bigint, p_guardian_id bigint, p_sibling_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
begin
  if p_sibling_id is null then
    return;
  end if;
  if p_guardian_id is not null then
    raise exception 'name the guardian or the sibling who paid, not both';
  end if;
  select * into v_student from public.students s where s.id = p_student_id;
  if not private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    raise exception 'an adult pays for themselves; no sibling is recorded';
  end if;
  if p_sibling_id = p_student_id or not exists (
       select 1
       from public.student_guardians mine
       join public.student_guardians theirs on theirs.guardian_id = mine.guardian_id
       join public.students sib on sib.id = theirs.student_id
       where mine.student_id = p_student_id and theirs.student_id = p_sibling_id
         and sib.archived_at is null and private.is_kid(sib.studio_id, sib.date_of_birth)) then
    raise exception 'only a brother or sister of this child can pay for them';
  end if;
end;
$$;

create function private.new_transaction(p_studio_id bigint, p_guardian_id bigint, p_student_id bigint)
returns bigint
language sql security definer set search_path = ''
as $$
  insert into public.payment_transactions (studio_id, payer_guardian_id, payer_student_id, created_by)
  values (p_studio_id, p_guardian_id, p_student_id, auth.uid())
  returning id;
$$;

-- =====================================================================
-- A single child's payments
-- =====================================================================

drop function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint, bigint);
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
  perform private.assert_studio_member(v_studio_id);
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

drop function public.record_payment(bigint, integer, text, date, text, text, date, bigint);
create function public.record_payment(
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
  perform private.assert_studio_member(v_m.studio_id);
  perform private.assert_payer(v_m.student_id, p_payer_guardian_id);
  perform private.assert_payer_sibling(v_m.student_id, p_payer_guardian_id, p_payer_student_id);

  v_transaction := private.new_transaction(v_m.studio_id, p_payer_guardian_id, p_payer_student_id);
  return private.pay_membership(
    v_transaction, p_membership_id, p_amount_rupees, p_method, p_paid_on, p_reference, p_notes, p_activate_start_date);
end;
$$;

-- One payment for several new memberships of one student, one per batch.
-- p_lines: [{"batch_id", "duration_id", "amount_rupees", "discount_rupees", "activate", "start_date"}]
drop function public.enrol_student(bigint, text, integer, jsonb, bigint, date, text, text);
create function public.enrol_student(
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
  perform private.assert_studio_member(v_studio_id);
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

-- =====================================================================
-- Family payment: the guardian still picks the family; the payer is that guardian or one of their children
-- =====================================================================

-- One payment covering several children of one guardian, paid by the guardian or by one of those children.
-- p_lines: [{"student_id", "duration_id", "batch_id", "amount_rupees", "discount_rupees", "activate", "start_date", "renewed_from"}
--           (a new or renewed membership)  or  {"membership_id", "amount_rupees", "activate_start_date"} (part of a balance)]
drop function public.take_family_payment(bigint, text, integer, jsonb, date, text, text);
create function public.take_family_payment(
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
  perform private.assert_studio_member(v_guardian.studio_id);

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

-- =====================================================================
-- Payment history shows a paying sibling (appended columns; earlier ones unchanged)
-- =====================================================================

drop view public.payment_history;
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
  g.phone as payer_phone,
  t.payer_student_id,
  ps.student_number as payer_student_number,
  ps.full_name as payer_student_name
from public.payments p
join public.memberships m on m.id = p.membership_id
join public.students st on st.id = m.student_id
left join public.payment_transactions t on t.id = p.transaction_id
left join public.guardians g on g.id = t.payer_guardian_id
left join public.students ps on ps.id = t.payer_student_id;

-- =====================================================================
-- Security
-- =====================================================================

revoke all on public.payment_history from anon, authenticated;
grant select on public.payment_history to authenticated;

revoke execute on function
  private.assert_payer_sibling(bigint, bigint, bigint),
  private.new_transaction(bigint, bigint, bigint)
from public, anon, authenticated;

revoke execute on function
  public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint, bigint, bigint),
  public.record_payment(bigint, integer, text, date, text, text, date, bigint, bigint),
  public.enrol_student(bigint, text, integer, jsonb, bigint, date, text, text, bigint),
  public.take_family_payment(bigint, text, integer, jsonb, date, text, text, bigint)
from public, anon, authenticated;
grant execute on function
  public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint, bigint, bigint),
  public.record_payment(bigint, integer, text, date, text, text, date, bigint, bigint),
  public.enrol_student(bigint, text, integer, jsonb, bigint, date, text, text, bigint),
  public.take_family_payment(bigint, text, integer, jsonb, date, text, text, bigint)
to authenticated;
