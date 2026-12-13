-- Wording only: the app says "archive" instead of "deactivate", so the messages that said "inactive", "no longer an
-- active instructor" or "this batch is not active" now say "archived", and the instructors' "register" is called
-- "instructor attendance". Nothing else changes; safe to run again.

-- p_entries: [{instructor_id, status}]. Today and the 7 days before only.
create or replace function public.mark_instructor_attendance(p_studio_id bigint, p_date date, p_entries jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_today   date;
  v_invalid integer;
  v_clash   text;
begin
  perform private.assert_studio_member(p_studio_id);
  v_today := private.studio_today(p_studio_id);
  if p_date is null or p_date > v_today then
    raise exception 'instructor attendance cannot be marked for a future date';
  end if;
  if p_date < v_today - 7 then
    raise exception 'instructor attendance can only be marked for the last 7 days';
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'entries must be a non-empty array';
  end if;

  select count(*) into v_invalid
  from jsonb_to_recordset(p_entries) as e(instructor_id bigint, status text)
  where e.status is null or e.status not in ('present', 'absent', 'leave', 'half_day')
     or not exists (select 1 from public.instructors i
                    where i.id = e.instructor_id and i.studio_id = p_studio_id and i.is_active);
  if v_invalid > 0 then
    raise exception '% instructor attendance entries are invalid (unknown or archived instructor, or bad status)', v_invalid;
  end if;
  if (select count(e.instructor_id) <> count(distinct e.instructor_id)
      from jsonb_to_recordset(p_entries) as e(instructor_id bigint)) then
    raise exception 'each instructor can appear only once';
  end if;

  select i.full_name || ' took ' || b.name into v_clash
  from jsonb_to_recordset(p_entries) as e(instructor_id bigint, status text)
  join public.instructors i on i.id = e.instructor_id
  join public.class_sessions cs on cs.instructor_id = e.instructor_id and cs.session_date = p_date
  join public.batches b on b.id = cs.batch_id
  where e.status in ('absent', 'leave')
  limit 1;
  if v_clash is not null then
    raise exception '% that day, so they can''t be marked absent or on leave', v_clash;
  end if;

  perform set_config('app.change_reason', 'instructor register marked', true);
  insert into public.instructor_attendance (studio_id, instructor_id, on_date, status, marked_by)
  select p_studio_id, e.instructor_id, p_date, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(instructor_id bigint, status text)
  on conflict (instructor_id, on_date)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;
end;
$$;


-- Same as before, plus the instructor who took the class (required).
create or replace function public.mark_attendance(p_batch_id bigint, p_session_date date, p_entries jsonb, p_instructor_id bigint default null)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id  bigint;
  v_session_id bigint;
  v_invalid    integer;
  v_instructor public.instructors%rowtype;
  v_register   text;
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
    select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r where not r.is_paused
    except
    select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r where r.is_compensation
  )
  select count(*) into v_invalid
  from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint, status text)
  where num_nonnulls(e.student_id, e.trial_id) <> 1
     or e.status is null or e.status not in ('present', 'absent')
     or not exists (select 1 from roster r
                    where r.student_id is not distinct from e.student_id and r.trial_id is not distinct from e.trial_id);
  if v_invalid > 0 then
    raise exception '% attendance entries are invalid (no active membership on that date, membership paused, wrong trial, or bad status)', v_invalid;
  end if;

  -- Students and trials are checked separately: student #1 and trial #1 are different people.
  if (select count(e.student_id) <> count(distinct e.student_id) or count(e.trial_id) <> count(distinct e.trial_id)
      from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint)) then
    raise exception 'each student or trial can appear only once';
  end if;

  -- The instructor who took the class: required, active, and not absent or on leave that day.
  select * into v_instructor from public.instructors i where i.id = p_instructor_id and i.studio_id = v_studio_id;
  if v_instructor.id is null then
    raise exception 'choose the instructor who took this class';
  end if;
  if not v_instructor.is_active then
    raise exception '% is an archived instructor', v_instructor.full_name;
  end if;
  select ia.status into v_register from public.instructor_attendance ia
  where ia.instructor_id = p_instructor_id and ia.on_date = p_session_date;
  if v_register in ('absent', 'leave') then
    raise exception '% is marked % on that day in instructor attendance', v_instructor.full_name,
      case when v_register = 'leave' then 'on leave' else 'absent' end;
  end if;

  perform set_config('app.change_reason', 'attendance marked', true);

  insert into public.class_sessions (studio_id, batch_id, session_date, created_by)
  values (v_studio_id, p_batch_id, p_session_date, auth.uid())
  on conflict (batch_id, session_date) do nothing;

  select cs.id into v_session_id
  from public.class_sessions cs
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date;

  update public.class_sessions set instructor_id = p_instructor_id
  where id = v_session_id and instructor_id is distinct from p_instructor_id;
  -- Taking a class marks an instructor not yet in the register as present that day.
  insert into public.instructor_attendance (studio_id, instructor_id, on_date, status, marked_by)
  values (v_studio_id, p_instructor_id, p_session_date, 'present', auth.uid())
  on conflict (instructor_id, on_date) do nothing;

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


-- Booking or rebooking a trial in an archived batch.
create or replace function private.assert_trial_slot(p_batch_id bigint, p_trial_date date)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_active    boolean;
begin
  select b.studio_id, b.is_active into v_studio_id, v_active from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_studio_id);

  if not v_active then
    raise exception 'this batch is archived';
  end if;
  if p_trial_date is null then
    raise exception 'choose a trial date';
  end if;
  if p_trial_date < private.studio_today(v_studio_id) - 7 then
    raise exception 'a trial can be booked for today, a future date, or up to 7 days back';
  end if;
  if not exists (select 1 from public.batch_schedules bs
                 where bs.batch_id = p_batch_id and bs.day_of_week = extract(isodow from p_trial_date)) then
    raise exception 'this batch has no class on that day';
  end if;
  return v_studio_id;
end;
$$;

