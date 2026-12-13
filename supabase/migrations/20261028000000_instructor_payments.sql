-- Instructor salary payments, with a running balance month to month.
-- - Monthly statement: brought forward + earned that month = due. One payment per month, recorded against the month it
--   settles: the salary paid, plus an optional bonus (with a note) that never affects the balance.
-- - Whatever is unpaid carries into the next month. Salary paid above the amount due is either a bonus (not carried) or
--   an advance (carried, reducing the next month), chosen when recording it. If the amount due later drops below a
--   payment recorded without that choice, the extra counts as an advance.
-- - Payments are never edited or deleted; a wrong one is voided with a reason and recorded again.
-- Earned per month uses the same rates as the monthly report, through private.instructor_earned.

-- =====================================================================
-- Payments
-- =====================================================================

create table public.instructor_payments (
  id            bigint generated always as identity primary key,
  studio_id     bigint not null,
  instructor_id bigint not null,
  for_month     date not null check (for_month = date_trunc('month', for_month)::date),
  salary_rupees integer not null check (salary_rupees >= 0),
  bonus_rupees  integer not null default 0 check (bonus_rupees >= 0),
  bonus_note    text,
  excess_as     text check (excess_as in ('bonus', 'advance')),
  method        text not null check (method in ('upi', 'cash', 'bank_transfer', 'card', 'other')),
  paid_on       date not null,
  reference     text,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  voided_at     timestamptz,
  voided_by     uuid,
  void_reason   text,
  check (salary_rupees + bonus_rupees > 0),
  check ((voided_at is null) = (void_reason is null)),
  unique (studio_id, id),
  foreign key (studio_id, instructor_id) references public.instructors (studio_id, id)
);
-- One payment per instructor per month (a voided one doesn't count).
create unique index instructor_payments_one_per_month on public.instructor_payments (instructor_id, for_month)
  where voided_at is null;

-- Only voiding may change a payment.
create function private.tg_instructor_payments_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if old.voided_at is not null then
    raise exception 'this payment is already voided';
  end if;
  if (new.id, new.studio_id, new.instructor_id, new.for_month, new.salary_rupees, new.bonus_rupees, new.bonus_note,
      new.excess_as, new.method, new.paid_on, new.reference, new.created_at, new.created_by)
     is distinct from
     (old.id, old.studio_id, old.instructor_id, old.for_month, old.salary_rupees, old.bonus_rupees, old.bonus_note,
      old.excess_as, old.method, old.paid_on, old.reference, old.created_at, old.created_by) then
    raise exception 'an instructor payment cannot be edited; void it and record it again';
  end if;
  return new;
end;
$$;

create trigger instructor_payments_before_update before update on public.instructor_payments
  for each row execute function private.tg_instructor_payments_before_update();
create trigger instructor_payments_no_delete before delete on public.instructor_payments
  for each row execute function public.tg_block_delete();
create trigger instructor_payments_audit after insert or update or delete on public.instructor_payments
  for each row execute function public.tg_audit();

alter table public.instructor_payments enable row level security;
create policy instructor_payments_select on public.instructor_payments for select to authenticated
  using (private.is_studio_member(studio_id));

-- =====================================================================
-- Earned, and the running statement
-- =====================================================================

-- What an instructor earned in the month containing p_month: per-session classes at the rate on each class's date,
-- plus the monthly salary in force on the month's last day (today for the current month). 0 when nothing applies.
create function private.instructor_earned(p_instructor_id bigint, p_month date)
returns integer
language sql stable security invoker set search_path = ''
as $$
  with m as (
    select date_trunc('month', p_month)::date as first_day,
           (date_trunc('month', p_month) + interval '1 month - 1 day')::date as last_day
  ),
  ses as (
    select (select r.pay_type from public.instructor_pay_rates r
            where r.instructor_id = cs.instructor_id and r.effective_from <= cs.session_date
            order by r.effective_from desc limit 1) as pay_type,
           (select r.amount_rupees from public.instructor_pay_rates r
            where r.instructor_id = cs.instructor_id and r.effective_from <= cs.session_date
            order by r.effective_from desc limit 1) as amount
    from public.class_sessions cs, m
    where cs.instructor_id = p_instructor_id and cs.session_date between m.first_day and m.last_day
  )
  select (coalesce((select sum(ses.amount) from ses where ses.pay_type = 'per_session'), 0)
        + coalesce((
            select case when cur.pay_type = 'monthly' then cur.amount_rupees else 0 end
            from public.instructors i
            cross join m
            cross join lateral (
              select r.pay_type, r.amount_rupees from public.instructor_pay_rates r
              where r.instructor_id = i.id and r.effective_from <= least(m.last_day, private.studio_today(i.studio_id))
              order by r.effective_from desc limit 1
            ) cur
            where i.id = p_instructor_id), 0))::integer;
$$;

-- One row per month, from the instructor's first month (joining, first class or first payment) to the month of
-- p_until: earned, brought forward, due, the month's payment, the extra above the due and what is carried forward.
create function public.instructor_statement(p_instructor_id bigint, p_until date)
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

-- =====================================================================
-- Recording and voiding
-- =====================================================================

create function public.record_instructor_payment(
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
  perform private.assert_studio_member(v_i.studio_id);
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

create function public.void_instructor_payment(p_payment_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.instructor_payments%rowtype;
begin
  select * into v_p from public.instructor_payments p where p.id = p_payment_id for update;
  perform private.assert_studio_member(v_p.studio_id);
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

-- =====================================================================
-- Monthly report: same as before, plus the month's statement
-- =====================================================================

drop function public.instructor_month(bigint, date);
create function public.instructor_month(p_studio_id bigint, p_month date)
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
  order by i.is_active desc, i.full_name;
$$;


-- =====================================================================
-- Security
-- =====================================================================

revoke all on public.instructor_payments from anon, authenticated;
grant select on public.instructor_payments to authenticated;

revoke execute on function private.tg_instructor_payments_before_update() from public, anon, authenticated;
-- Called by the report and the statement, which run as the signed-in user (row-level security applies).
revoke execute on function private.instructor_earned(bigint, date) from public, anon, authenticated;
grant execute on function private.instructor_earned(bigint, date) to authenticated;

revoke execute on function
  public.instructor_statement(bigint, date),
  public.record_instructor_payment(bigint, date, integer, text, date, integer, text, text, text),
  public.void_instructor_payment(bigint, text),
  public.instructor_month(bigint, date)
from public, anon, authenticated;
grant execute on function
  public.instructor_statement(bigint, date),
  public.record_instructor_payment(bigint, date, integer, text, date, integer, text, text, text),
  public.void_instructor_payment(bigint, text),
  public.instructor_month(bigint, date)
to authenticated;
