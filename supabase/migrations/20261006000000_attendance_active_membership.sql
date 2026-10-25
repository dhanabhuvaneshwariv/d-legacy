-- Attendance is only for students whose activated membership covers the class date
-- (not awaiting payment, not upcoming, not expired, not cancelled).

create or replace function public.attendance_roster(p_batch_id bigint, p_session_date date)
returns table (student_id bigint, student_number integer, trial_id bigint, full_name text, is_trial boolean, attendance_status text)
language sql stable security invoker set search_path = ''
as $$
  select st.id, st.student_number, null::bigint, st.full_name, false, a.status
  from public.students st
  join public.studios s on s.id = st.studio_id
  left join public.class_sessions cs on cs.batch_id = p_batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = st.id
  where st.id in (
      select m.student_id
      from public.membership_batches mb
      join public.memberships m on m.id = mb.membership_id
      where mb.batch_id = p_batch_id
        and m.lifecycle = 'activated' and p_session_date between m.start_date and m.end_date)
    -- Same cut-off as archiving's end of enrolment: still listed on the day they were archived.
    and (st.archived_at is null or p_session_date <= (st.archived_at at time zone s.timezone)::date)
  union all
  select null::bigint, null::integer, tr.id, l.full_name, true, a.status
  from public.trials tr
  join public.leads l on l.id = tr.lead_id
  left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
  where tr.batch_id = p_batch_id and tr.trial_date = p_session_date and not tr.is_cancelled
  order by 5, 4;
$$;

-- Validates entries against attendance_roster, so what can be saved is exactly what the app lists.
create or replace function public.mark_attendance(p_batch_id bigint, p_session_date date, p_entries jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id  bigint;
  v_session_id bigint;
  v_invalid    integer;
begin
  select b.studio_id into v_studio_id from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_studio_id);

  if p_session_date is null or p_session_date > private.studio_today(v_studio_id) then
    raise exception 'attendance cannot be marked for a future date';
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'entries must be a non-empty array';
  end if;

  with roster as materialized (
    select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r
  )
  select count(*) into v_invalid
  from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint, status text)
  where num_nonnulls(e.student_id, e.trial_id) <> 1
     or e.status is null or e.status not in ('present', 'absent')
     or not exists (select 1 from roster r
                    where r.student_id is not distinct from e.student_id and r.trial_id is not distinct from e.trial_id);
  if v_invalid > 0 then
    raise exception '% attendance entries are invalid (no active membership on that date, wrong trial, or bad status)', v_invalid;
  end if;

  -- Students and trials are checked separately: student #1 and trial #1 are different people.
  if (select count(e.student_id) <> count(distinct e.student_id) or count(e.trial_id) <> count(distinct e.trial_id)
      from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint)) then
    raise exception 'each student or trial can appear only once';
  end if;

  perform set_config('app.change_reason', 'attendance marked', true);

  insert into public.class_sessions (studio_id, batch_id, session_date, created_by)
  values (v_studio_id, p_batch_id, p_session_date, auth.uid())
  on conflict (batch_id, session_date) do nothing;

  select cs.id into v_session_id
  from public.class_sessions cs
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date;

  insert into public.attendance (studio_id, session_id, student_id, status, marked_by)
  select v_studio_id, v_session_id, e.student_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(student_id bigint, status text)
  where e.student_id is not null
  on conflict (session_id, student_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  insert into public.attendance (studio_id, session_id, trial_id, status, marked_by)
  select v_studio_id, v_session_id, e.trial_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  where e.trial_id is not null
  on conflict (session_id, trial_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  -- Attending a trial moves the lead forward so the follow-up becomes due.
  update public.leads l
  set status = 'trial_attended'
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  join public.trials tr on tr.id = e.trial_id
  where e.status = 'present' and l.id = tr.lead_id
    and l.status in ('new', 'contacted', 'trial_scheduled');

  return v_session_id;
end;
$$;
