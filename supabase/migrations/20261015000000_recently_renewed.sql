-- "Recently renewed": a renewal that started within the last 7 days (counting its start date).
-- A student whose status would otherwise be Active shows it; expiring, awaiting and other warnings still win.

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
  (st.archived_at is not null) as student_archived,
  (m.renewed_from_membership_id is not null and m.lifecycle = 'activated'
   and m.start_date between t.today - 7 and t.today) as recently_renewed
from public.memberships m
join public.studios s on s.id = m.studio_id
join public.students st on st.id = m.student_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join paid pd on pd.membership_id = m.id;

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
  (extract(year from age(t.today, st.date_of_birth)) < 18) as is_kid,
  st.joined_on,
  st.archived_at,
  case
    when st.archived_at is not null then 'archived'
    when bool_or(mo.status = 'expires_today' and not mo.is_renewed) then 'expires_today'
    when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then
      case when bool_or(mo.recently_renewed) then 'recently_renewed' else 'active' end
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
