-- Wording only: the trial reminder errors say "primary" and "secondary" guardian.
-- Needed only if 20261012000000 was applied before its wording changed; on a fresh database it changes nothing.

create or replace function public.log_trial_reminder(p_lead_id bigint, p_message text, p_sent boolean, p_slot integer default 1)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead   public.leads%rowtype;
  v_trial  public.trials%rowtype;
  v_phone  text;
  v_to     text;
  v_log_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id;
  perform private.assert_studio_member(v_lead.studio_id);

  if p_sent is null then
    raise exception 'say whether the reminder was sent';
  end if;
  if p_slot is null or p_slot not in (1, 2) then
    raise exception 'choose the primary or the secondary guardian';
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

  if v_lead.guardian_phone is null then
    if p_slot = 2 then
      raise exception 'there is no secondary guardian';
    end if;
    v_phone := v_lead.phone;
    v_to := 'trial_member';
  else
    if p_slot = 2 and v_lead.guardian2_phone is null then
      raise exception 'there is no secondary guardian';
    end if;
    v_phone := case when p_slot = 2 then v_lead.guardian2_phone else v_lead.guardian_phone end;
    v_to := 'guardian';
  end if;

  insert into public.trial_reminder_logs (studio_id, lead_id, trial_id, recipient, phone, message, outcome)
  values (
    v_lead.studio_id, p_lead_id, v_trial.id, v_to, v_phone, p_message,
    case when p_sent then 'owner_confirmed_sent' else 'owner_confirmed_not_sent' end)
  returning id into v_log_id;

  return v_log_id;
end;
$$;
