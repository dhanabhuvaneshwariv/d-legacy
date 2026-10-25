-- Student status shows "expires today" / "expiring soon" like the Memberships and Today tabs.
-- A membership that has already been renewed no longer counts as expiring.
-- Columns are unchanged; only the status rule differs.

create or replace view public.student_overview with (security_invoker = true) as
select
  st.id,
  st.studio_id,
  st.student_number,
  st.full_name,
  st.phone,
  st.email,
  st.guardian_name,
  st.guardian_phone,
  st.date_of_birth,
  extract(year from age(t.today, st.date_of_birth))::integer as age_years,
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
  max(mo.end_date) filter (where mo.status <> 'cancelled') as latest_end_date
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today;
