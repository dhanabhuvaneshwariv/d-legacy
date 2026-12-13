-- Registration fixes:
-- 1. A student under 20 may give their own phone (optional); a guardian is still required.
-- 2. register_student creates the student (or converts a trial member), their guardians, memberships and the first
--    payment in one go, so a registration without a payment leaves nothing behind.
-- 3. Batches are kept to one age group: kids / teens batches only for under-20s, every other batch only for 20 and over.
--    This applies to new memberships, renewals, family payments and trial bookings.

-- =====================================================================
-- 1. A child's own phone is optional
-- =====================================================================

-- Deferred to commit so a child and their guardians can be saved together.
create or replace function private.check_student_contact(p_student_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
  v_links   integer;
begin
  select * into v_student from public.students s where s.id = p_student_id;
  if v_student.id is null then
    return;
  end if;
  select count(*) into v_links from public.student_guardians sg where sg.student_id = p_student_id;

  if private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    if v_links = 0 then
      raise exception 'a child needs at least one guardian';
    end if;
  elsif v_student.phone is null then
    raise exception 'an adult needs their own phone';
  end if;
end;
$$;

-- =====================================================================
-- 3. One age group per batch
-- =====================================================================

-- A null date of birth (older trial records) is not checked.
create or replace function private.assert_batches_fit_age(p_studio_id bigint, p_date_of_birth date, p_batch_ids bigint[])
returns void
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_kid boolean;
begin
  if p_date_of_birth is null then
    return;
  end if;
  v_kid := private.is_kid(p_studio_id, p_date_of_birth);
  if not v_kid and exists (select 1 from public.batches b where b.id = any (p_batch_ids) and b.is_kids) then
    raise exception 'kids / teens batches are only for under-20s';
  end if;
  if v_kid and exists (select 1 from public.batches b where b.id = any (p_batch_ids) and not b.is_kids) then
    raise exception 'under-20s can only join kids / teens batches';
  end if;
end;
$$;

-- =====================================================================
-- 2. Registration with its first payment, all or nothing
-- =====================================================================

-- p_lines: as for enrol_student. p_lead_id converts that trial member instead of creating a new person.
-- The guardian who paid is given by slot (1 = primary, 2 = secondary), since a new child's guardians have no id yet.
create function public.register_student(
  p_studio_id           bigint,
  p_full_name           text,
  p_date_of_birth       date,
  p_method              text,
  p_total_rupees        integer,
  p_lines               jsonb,
  p_phone               text    default null,
  p_email               text    default null,
  p_guardians           jsonb   default null,
  p_lead_id             bigint  default null,
  p_payer_guardian_slot integer default null,
  p_payer_student_id    bigint  default null,
  p_reference           text    default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student_id bigint;
  v_guardian   bigint;
begin
  perform private.assert_studio_member(p_studio_id);

  if p_lead_id is null then
    v_student_id := public.create_student(p_studio_id, p_full_name, p_date_of_birth, p_phone, p_email, p_guardians);
  else
    if not exists (select 1 from public.leads l where l.id = p_lead_id and l.studio_id = p_studio_id) then
      raise exception 'not found or not authorised' using errcode = '42501';
    end if;
    v_student_id := public.convert_lead_to_student(p_lead_id, p_date_of_birth, p_phone, p_guardians, p_full_name, p_email);
  end if;

  if p_payer_guardian_slot is not null then
    if p_payer_student_id is not null then
      raise exception 'name the guardian or the sibling who paid, not both';
    end if;
    select sg.guardian_id into v_guardian
    from public.student_guardians sg
    where sg.student_id = v_student_id and sg.slot = p_payer_guardian_slot;
    if v_guardian is null then
      raise exception 'there is no guardian in that slot to have paid';
    end if;
  end if;

  return public.enrol_student(v_student_id, p_method, p_total_rupees, p_lines, v_guardian, null, p_reference, null, p_payer_student_id)
         || jsonb_build_object('student_id', v_student_id);
end;
$$;

-- =====================================================================
-- Security
-- =====================================================================

revoke execute on function
  public.register_student(bigint, text, date, text, integer, jsonb, text, text, jsonb, bigint, integer, bigint, text)
from public, anon, authenticated;
grant execute on function
  public.register_student(bigint, text, date, text, integer, jsonb, text, text, jsonb, bigint, integer, bigint, text)
to authenticated;
