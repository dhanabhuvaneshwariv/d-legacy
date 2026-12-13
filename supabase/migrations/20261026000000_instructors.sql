-- Instructors: onboarding details, pay rates over time, a daily register (present / absent / leave / half day) and
-- the instructor who took each class.
-- - Phone, date of birth and joining date are required (name already was); email and styles are optional.
-- - Pay is per session or monthly, with the date each rate starts; a month's report uses the rates that applied then.
--   Per session: each class is paid at the rate on its date. Monthly: the rate on the month's last day (today for the
--   current month); absences, leave and half days are shown, not deducted.
-- - The register can be marked for today and the 7 days before. Someone who took a class that day can't be marked
--   absent or on leave.
-- - Saving a class's attendance needs its instructor: active, and not absent or on leave that day. An instructor not
--   yet in the register that day is marked present.
-- mark_attendance gains p_instructor_id, so the app needs this migration (and an older app can no longer save).

-- =====================================================================
-- Instructor details
-- =====================================================================

alter table public.instructors
  add column email         text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column date_of_birth date,
  add column styles        text,
  add column joined_on     date;

create function private.tg_instructors_validate()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.phone is null then
    raise exception 'enter the instructor''s phone';
  end if;
  if new.date_of_birth is null then
    raise exception 'enter the instructor''s date of birth';
  end if;
  if new.date_of_birth > private.studio_today(new.studio_id) then
    raise exception 'date of birth cannot be in the future';
  end if;
  if new.joined_on is null then
    raise exception 'enter the instructor''s joining date';
  end if;
  return new;
end;
$$;

create trigger instructors_validate before insert or update on public.instructors
  for each row execute function private.tg_instructors_validate();

-- =====================================================================
-- Pay rates (a new row from the date a rate starts; earlier rows stay for earlier months)
-- =====================================================================

create table public.instructor_pay_rates (
  id             bigint generated always as identity primary key,
  studio_id      bigint not null,
  instructor_id  bigint not null,
  pay_type       text not null check (pay_type in ('per_session', 'monthly')),
  amount_rupees  integer not null check (amount_rupees > 0),
  effective_from date not null,
  created_at     timestamptz not null default now(),
  unique (instructor_id, effective_from),
  unique (studio_id, id),
  foreign key (studio_id, instructor_id) references public.instructors (studio_id, id)
);

create trigger instructor_pay_rates_no_delete before delete on public.instructor_pay_rates
  for each row execute function public.tg_block_delete();
create trigger instructor_pay_rates_audit after insert or update or delete on public.instructor_pay_rates
  for each row execute function public.tg_audit();

alter table public.instructor_pay_rates enable row level security;
create policy instructor_pay_rates_select on public.instructor_pay_rates for select to authenticated
  using (private.is_studio_member(studio_id));
create policy instructor_pay_rates_insert on public.instructor_pay_rates for insert to authenticated
  with check (private.is_studio_member(studio_id));
create policy instructor_pay_rates_update on public.instructor_pay_rates for update to authenticated
  using (private.is_studio_member(studio_id)) with check (private.is_studio_member(studio_id));

-- =====================================================================
-- Daily register
-- =====================================================================

create table public.instructor_attendance (
  id            bigint generated always as identity primary key,
  studio_id     bigint not null,
  instructor_id bigint not null,
  on_date       date not null,
  status        text not null check (status in ('present', 'absent', 'leave', 'half_day')),
  marked_at     timestamptz not null default now(),
  marked_by     uuid,
  unique (instructor_id, on_date),
  unique (studio_id, id),
  foreign key (studio_id, instructor_id) references public.instructors (studio_id, id)
);

create trigger instructor_attendance_audit after insert or update or delete on public.instructor_attendance
  for each row execute function public.tg_audit();

alter table public.instructor_attendance enable row level security;
create policy instructor_attendance_select on public.instructor_attendance for select to authenticated
  using (private.is_studio_member(studio_id));

-- p_entries: [{instructor_id, status}]. Today and the 7 days before only.
create function public.mark_instructor_attendance(p_studio_id bigint, p_date date, p_entries jsonb)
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
    raise exception 'the register cannot be marked for a future date';
  end if;
  if p_date < v_today - 7 then
    raise exception 'the register can only be marked for the last 7 days';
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
    raise exception '% register entries are invalid (unknown or inactive instructor, or bad status)', v_invalid;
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

-- =====================================================================
-- Who took each class
-- =====================================================================

alter table public.class_sessions add column instructor_id bigint;
alter table public.class_sessions
  add foreign key (studio_id, instructor_id) references public.instructors (studio_id, id);
create index class_sessions_instructor_idx on public.class_sessions (instructor_id, session_date)
  where instructor_id is not null;

-- Same as before, plus the instructor who took the class (required).
drop function public.mark_attendance(bigint, date, jsonb);
create function public.mark_attendance(p_batch_id bigint, p_session_date date, p_entries jsonb, p_instructor_id bigint default null)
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
    raise exception '% is no longer an active instructor', v_instructor.full_name;
  end if;
  select ia.status into v_register from public.instructor_attendance ia
  where ia.instructor_id = p_instructor_id and ia.on_date = p_session_date;
  if v_register in ('absent', 'leave') then
    raise exception '% is marked % on that day in the instructors'' register', v_instructor.full_name,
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


-- =====================================================================
-- Monthly report
-- =====================================================================

-- One row per instructor for the month that contains p_month. amount_due: per-session classes at the rate on each
-- class's date, plus the monthly salary in force on the month's last day (today for the current month); null when no
-- rate applies. unpriced_sessions: classes taken on a day with no per-session rate (nothing is added for them).
create function public.instructor_month(p_studio_id bigint, p_month date)
returns table (instructor_id bigint, full_name text, is_active boolean, sessions integer, present integer,
               absent integer, leave integer, half_day integer, pay_type text, pay_amount integer,
               amount_due integer, unpriced_sessions integer)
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
         (select count(*)::integer from ses where ses.instructor_id = i.id and ses.pay_type is distinct from 'per_session')
  from public.instructors i
  cross join m
  left join lateral (
    select r.pay_type, r.amount_rupees from public.instructor_pay_rates r
    where r.instructor_id = i.id and r.effective_from <= least(m.last_day, private.studio_today(i.studio_id))
    order by r.effective_from desc limit 1
  ) cur on true
  where i.studio_id = p_studio_id
  order by i.is_active desc, i.full_name;
$$;

-- =====================================================================
-- Security
-- =====================================================================

revoke all on public.instructor_pay_rates, public.instructor_attendance from anon, authenticated;
grant select, insert, update on public.instructor_pay_rates to authenticated;
grant select on public.instructor_attendance to authenticated;

revoke execute on function private.tg_instructors_validate() from public, anon, authenticated;

revoke execute on function
  public.mark_attendance(bigint, date, jsonb, bigint),
  public.mark_instructor_attendance(bigint, date, jsonb),
  public.instructor_month(bigint, date)
from public, anon, authenticated;
grant execute on function
  public.mark_attendance(bigint, date, jsonb, bigint),
  public.mark_instructor_attendance(bigint, date, jsonb),
  public.instructor_month(bigint, date)
to authenticated;
