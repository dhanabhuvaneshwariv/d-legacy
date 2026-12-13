-- READ ONLY: who the nightly automatic archive would archive if it ran right now, and why.
-- Same rules as private.auto_archive_students() (migration 20261022000000_student_lifecycle.sql); this changes nothing.
-- Run it in the Supabase SQL Editor. The schema tests check that it picks exactly the students the job archives.
--
-- reason:
--   expired        their last membership ended 3 or more months ago, and nothing else is running, to come or part-paid
--   unpaid         a part-paid membership bought 3 or more months ago was never paid, and nothing else keeps them current
--   no_membership  no membership that counts (none, or all cancelled) for 1 month since joining or their last cancellation

select
  s.name as studio,
  st.student_number,
  st.full_name,
  case
    when exists (select 1 from public.memberships m where m.student_id = st.id and m.lifecycle = 'activated') then 'expired'
    when exists (select 1 from public.memberships m where m.student_id = st.id and m.lifecycle = 'pending_activation') then 'unpaid'
    else 'no_membership'
  end as reason,
  (select max(m.end_date) from public.memberships m
   where m.student_id = st.id and m.lifecycle = 'activated') as last_membership_ended,
  (select min((m.created_at at time zone s.timezone)::date) from public.memberships m
   where m.student_id = st.id and m.lifecycle = 'pending_activation') as part_paid_since,
  st.joined_on,
  (select max((m.cancelled_at at time zone s.timezone)::date) from public.memberships m
   where m.student_id = st.id and m.lifecycle = 'cancelled') as last_cancelled_on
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
order by s.name, st.student_number;
