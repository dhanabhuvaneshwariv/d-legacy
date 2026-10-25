-- Renewals: a membership can record the one it renews (same student, same single batch, at most one live renewal).

alter table public.memberships
  add column renewed_from_membership_id bigint,
  add foreign key (studio_id, renewed_from_membership_id) references public.memberships (studio_id, id),
  add check (renewed_from_membership_id <> id);

-- A cancelled renewal frees the original membership to be renewed again.
create unique index memberships_renewed_once_uq on public.memberships (renewed_from_membership_id)
  where lifecycle <> 'cancelled';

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
  return new;
end;
$$;

drop function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text);

create function public.create_membership(
  p_student_id      bigint,
  p_duration_id     bigint,
  p_payment_rupees  integer,
  p_payment_method  text,
  p_batch_id        bigint  default null,
  p_combo_id        bigint  default null,
  p_discount_rupees integer default 0,
  p_paid_on         date    default null,
  p_activate        boolean default true,
  p_start_date      date    default null,
  p_reference       text    default null,
  p_notes           text    default null,
  p_renewed_from    bigint  default null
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

  insert into public.payments (studio_id, membership_id, amount_rupees, paid_on, method, reference, notes, created_by)
  values (v_studio_id, v_membership_id, p_payment_rupees, p_paid_on, p_payment_method, p_reference, p_notes, auth.uid());

  return v_membership_id;
end;
$$;

revoke execute on function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint)
  to authenticated;

-- Adds is_renewed and student_archived at the end; earlier columns are unchanged.
create or replace view public.membership_overview with (security_invoker = true) as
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
  (st.archived_at is not null) as student_archived
from public.memberships m
join public.studios s on s.id = m.studio_id
join public.students st on st.id = m.student_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join paid pd on pd.membership_id = m.id;
