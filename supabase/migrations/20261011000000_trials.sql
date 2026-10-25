-- Trials: book one free trial class per person, follow up for 14 days, then they lapse to "Trial Not Converted".
-- "Not converted" is never stored: it is worked out from the trial date, so no scheduled job is needed.
-- Leads and trials are written only through the functions below, so every rule has a single place.

alter table public.leads
  add column guardian_name  text,
  add column guardian_phone text check (guardian_phone ~ '^\+[1-9][0-9]{7,14}$'),
  add check ((guardian_name is null) = (guardian_phone is null));

-- Cancelled trials are ignored, so a person has at most one live trial (and never a second after it happened).
-- This replaces unique (lead, batch, date), which would block re-booking the same slot after a cancellation.
alter table public.trials drop constraint trials_lead_id_batch_id_trial_date_key;
create unique index trials_one_live_per_lead_uq on public.trials (lead_id) where not is_cancelled;

revoke insert, update on public.leads, public.trials from authenticated;

-- Same 7-day window as the Mark screen, so every booked trial can still be marked.
create function private.assert_trial_slot(p_batch_id bigint, p_trial_date date)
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
    raise exception 'this batch is not active';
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

create function public.book_trial(
  p_batch_id       bigint,
  p_trial_date     date,
  p_full_name      text,
  p_phone          text,
  p_email          text default null,
  p_guardian_name  text default null,
  p_guardian_phone text default null,
  p_source         text default null,
  p_notes          text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_lead_id   bigint;
  v_trial_id  bigint;
begin
  v_studio_id := private.assert_trial_slot(p_batch_id, p_trial_date);

  perform set_config('app.change_reason', 'trial booked', true);

  insert into public.leads (
    studio_id, full_name, phone, email, guardian_name, guardian_phone, source, notes, status)
  values (
    v_studio_id, trim(p_full_name), p_phone, nullif(trim(p_email), ''), nullif(trim(p_guardian_name), ''),
    p_guardian_phone, nullif(trim(p_source), ''), nullif(trim(p_notes), ''), 'trial_scheduled')
  returning id into v_lead_id;

  insert into public.trials (studio_id, lead_id, batch_id, trial_date)
  values (v_studio_id, v_lead_id, p_batch_id, p_trial_date)
  returning id into v_trial_id;

  return v_trial_id;
end;
$$;

-- For someone whose earlier trial was cancelled before it happened.
create function public.rebook_trial(p_lead_id bigint, p_batch_id bigint, p_trial_date date)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead     public.leads%rowtype;
  v_trial_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_studio_member(v_lead.studio_id);

  if v_lead.converted_student_id is not null then
    raise exception 'this person is already a student';
  end if;
  if exists (select 1 from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled) then
    raise exception 'this person already has a trial';
  end if;
  perform private.assert_trial_slot(p_batch_id, p_trial_date);

  perform set_config('app.change_reason', 'trial rebooked', true);

  insert into public.trials (studio_id, lead_id, batch_id, trial_date)
  values (v_lead.studio_id, p_lead_id, p_batch_id, p_trial_date)
  returning id into v_trial_id;

  update public.leads set status = 'trial_scheduled' where id = p_lead_id;

  return v_trial_id;
end;
$$;

-- Only before the class and before anyone was marked; a trial that already happened is history.
create function public.cancel_trial(p_trial_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_trial public.trials%rowtype;
  v_studio_id bigint;
begin
  select * into v_trial from public.trials t where t.id = p_trial_id for update;
  perform private.assert_studio_member(v_trial.studio_id);
  v_studio_id := v_trial.studio_id;

  if v_trial.is_cancelled then
    raise exception 'this trial is already cancelled';
  end if;
  if v_trial.trial_date < private.studio_today(v_studio_id) then
    raise exception 'a trial that has already taken place cannot be cancelled';
  end if;
  if exists (select 1 from public.attendance a where a.trial_id = p_trial_id) then
    raise exception 'attendance has already been marked for this trial';
  end if;

  perform set_config('app.change_reason', 'trial cancelled', true);

  update public.trials set is_cancelled = true where id = p_trial_id;
  update public.leads set status = 'new' where id = v_trial.lead_id and status = 'trial_scheduled';
end;
$$;

create table public.trial_reminder_logs (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null,
  lead_id    bigint not null,
  trial_id   bigint not null,
  recipient  text not null check (recipient in ('guardian', 'trial_member')),
  phone      text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  message    text not null check (length(trim(message)) > 0),
  -- A WhatsApp link cannot report delivery, so the owner confirms whether they pressed Send.
  outcome    text not null check (outcome in ('owner_confirmed_sent', 'owner_confirmed_not_sent')),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  foreign key (studio_id, lead_id) references public.leads (studio_id, id),
  foreign key (studio_id, trial_id) references public.trials (studio_id, id)
);
create index trial_reminder_logs_lead_idx on public.trial_reminder_logs (lead_id, created_at desc);

alter table public.trial_reminder_logs enable row level security;
create policy trial_reminder_logs_select on public.trial_reminder_logs for select to authenticated
  using (private.is_studio_member(studio_id));
create trigger trial_reminder_logs_audit after insert or update or delete on public.trial_reminder_logs
  for each row execute function public.tg_audit();

create function public.log_trial_reminder(p_lead_id bigint, p_message text, p_sent boolean)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead   public.leads%rowtype;
  v_trial  public.trials%rowtype;
  v_log_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id;
  perform private.assert_studio_member(v_lead.studio_id);

  if p_sent is null then
    raise exception 'say whether the reminder was sent';
  end if;
  if v_lead.converted_student_id is not null then
    raise exception 'this person is already a student';
  end if;
  select * into v_trial from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled;
  if v_trial.id is null then
    raise exception 'this person has no trial to follow up';
  end if;
  -- Trial day through 14 days after it (same window as trial_overview.stage = 'follow_up').
  if private.studio_today(v_lead.studio_id) not between v_trial.trial_date and v_trial.trial_date + 14 then
    raise exception 'reminders can only be sent from the trial day until 14 days after it';
  end if;

  insert into public.trial_reminder_logs (studio_id, lead_id, trial_id, recipient, phone, message, outcome)
  values (
    v_lead.studio_id, p_lead_id, v_trial.id,
    case when v_lead.guardian_phone is not null then 'guardian' else 'trial_member' end,
    coalesce(v_lead.guardian_phone, v_lead.phone), p_message,
    case when p_sent then 'owner_confirmed_sent' else 'owner_confirmed_not_sent' end)
  returning id into v_log_id;

  return v_log_id;
end;
$$;

-- One row per person who has not become a student. stage: no_trial | booked | follow_up | not_converted.
-- follow_up runs from the trial day to 14 days after it; later than that the person is "Trial Not Converted".
create view public.trial_overview with (security_invoker = true) as
select
  l.id as lead_id,
  l.studio_id,
  l.full_name,
  l.phone,
  l.email,
  l.guardian_name,
  l.guardian_phone,
  l.source,
  l.notes,
  l.created_at,
  tr.id as trial_id,
  tr.batch_id,
  b.name as batch_name,
  tr.trial_date,
  tr.trial_date + 14 as follow_up_ends_on,
  a.status as attendance_status,
  case
    when tr.id is null then 'no_trial'
    when tr.trial_date > t.today then 'booked'
    when tr.trial_date + 14 >= t.today then 'follow_up'
    else 'not_converted'
  end as stage
from public.leads l
cross join lateral (select private.studio_today(l.studio_id) as today) t
left join public.trials tr on tr.lead_id = l.id and not tr.is_cancelled
left join public.batches b on b.id = tr.batch_id
left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = tr.trial_date
left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
where l.converted_student_id is null;

-- Same as before, plus: a trial that is still to come (today or later, not marked) is cancelled,
-- because the person now attends as a student and would otherwise be listed twice.
create or replace function public.convert_lead_to_student(
  p_lead_id        bigint,
  p_date_of_birth  date,
  p_phone          text default null,
  p_guardian_name  text default null,
  p_guardian_phone text default null,
  p_full_name      text default null,
  p_email          text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead       public.leads%rowtype;
  v_student_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_studio_member(v_lead.studio_id);

  if v_lead.status = 'converted' then
    raise exception 'lead is already converted';
  end if;

  perform set_config('app.change_reason', 'lead converted', true);

  insert into public.students (
    studio_id, full_name, phone, email, date_of_birth, guardian_name, guardian_phone, source, notes)
  values (
    v_lead.studio_id, coalesce(nullif(trim(p_full_name), ''), v_lead.full_name), p_phone,
    coalesce(p_email, v_lead.email), p_date_of_birth, p_guardian_name, p_guardian_phone,
    v_lead.source, v_lead.notes)
  returning id into v_student_id;

  update public.leads
  set status = 'converted', converted_student_id = v_student_id
  where id = p_lead_id;

  update public.trials t
  set is_cancelled = true
  where t.lead_id = p_lead_id and not t.is_cancelled
    and t.trial_date >= private.studio_today(v_lead.studio_id)
    and not exists (select 1 from public.attendance a where a.trial_id = t.id);

  return v_student_id;
end;
$$;

revoke all on public.trial_overview, public.trial_reminder_logs from anon, authenticated;
grant select on public.trial_overview, public.trial_reminder_logs to authenticated;

revoke execute on function private.assert_trial_slot(bigint, date) from public, anon, authenticated;

revoke execute on function
  public.book_trial(bigint, date, text, text, text, text, text, text, text),
  public.rebook_trial(bigint, bigint, date),
  public.cancel_trial(bigint),
  public.log_trial_reminder(bigint, text, boolean)
from public, anon, authenticated;
grant execute on function
  public.book_trial(bigint, date, text, text, text, text, text, text, text),
  public.rebook_trial(bigint, bigint, date),
  public.cancel_trial(bigint),
  public.log_trial_reminder(bigint, text, boolean)
to authenticated;
