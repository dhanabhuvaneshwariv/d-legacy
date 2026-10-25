-- Read-only attendance history: per-entry view, per-student timeline (incl. classes not marked) and unmarked classes.

create view public.attendance_history with (security_invoker = true) as
select
  cs.studio_id,
  cs.batch_id,
  cs.session_date,
  a.student_id,
  a.trial_id,
  coalesce(st.full_name, l.full_name) as full_name,
  st.student_number,
  (a.trial_id is not null) as is_trial,
  a.status
from public.attendance a
join public.class_sessions cs on cs.id = a.session_id
left join public.students st on st.id = a.student_id
left join public.trials tr on tr.id = a.trial_id
left join public.leads l on l.id = tr.lead_id;

-- Every class day the student was entitled to: saved classes (status null = left off that save)
-- plus past scheduled days of active batches that were never saved (status null).
create function public.student_attendance(p_student_id bigint)
returns table (batch_id bigint, batch_name text, class_date date, status text,
               membership_id bigint, membership_start date, membership_end date)
language sql stable security invoker set search_path = ''
as $$
  with days as (
    select mb.batch_id, m.id as membership_id, m.start_date, m.end_date, d::date as class_date
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    join public.students st on st.id = m.student_id
    join public.studios s on s.id = m.studio_id
    cross join lateral generate_series(m.start_date, least(m.end_date, private.studio_today(m.studio_id)), interval '1 day') d
    where m.student_id = p_student_id and m.lifecycle = 'activated'
      and (st.archived_at is null or d::date <= (st.archived_at at time zone s.timezone)::date)
  )
  select dy.batch_id, b.name, dy.class_date, a.status, dy.membership_id, dy.start_date, dy.end_date
  from days dy
  join public.batches b on b.id = dy.batch_id
  left join public.class_sessions cs on cs.batch_id = dy.batch_id and cs.session_date = dy.class_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = p_student_id
  where cs.id is not null
     or (b.is_active and dy.class_date < private.studio_today(b.studio_id)
         and exists (select 1 from public.batch_schedules bs
                     where bs.batch_id = dy.batch_id and bs.day_of_week = extract(isodow from dy.class_date)))
  order by dy.class_date desc, b.name;
$$;

-- Same 7-day window the Mark screen offers (excluding today), so every listed class can still be fixed.
-- Classes with nobody to mark are skipped: they can never be saved.
create function public.unmarked_classes(p_studio_id bigint)
returns table (batch_id bigint, batch_name text, class_date date)
language sql stable security invoker set search_path = ''
as $$
  select b.id, b.name, d::date
  from public.batches b
  cross join lateral generate_series(private.studio_today(b.studio_id) - 7, private.studio_today(b.studio_id) - 1, interval '1 day') d
  where b.studio_id = p_studio_id and b.is_active
    and exists (select 1 from public.batch_schedules bs where bs.batch_id = b.id and bs.day_of_week = extract(isodow from d))
    and not exists (select 1 from public.class_sessions cs where cs.batch_id = b.id and cs.session_date = d::date)
    and exists (select 1 from public.attendance_roster(b.id, d::date))
  order by d desc, b.name;
$$;

revoke all on public.attendance_history from anon, authenticated;
grant select on public.attendance_history to authenticated;

revoke execute on function public.student_attendance(bigint), public.unmarked_classes(bigint) from public, anon, authenticated;
grant execute on function public.student_attendance(bigint), public.unmarked_classes(bigint) to authenticated;
