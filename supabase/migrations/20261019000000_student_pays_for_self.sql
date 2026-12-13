-- A child can now pay for themselves. A payment names a guardian as payer, or names nobody, which means the student
-- paid; that was already the meaning for adults. A named guardian must still be one of the child's own, and an adult's
-- payment still names nobody. (A family payment always comes from a guardian, so it is unchanged.)

create or replace function private.assert_payer(p_student_id bigint, p_guardian_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
begin
  if p_guardian_id is null then
    return;
  end if;
  select * into v_student from public.students s where s.id = p_student_id;
  if private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    if not exists (select 1 from public.student_guardians sg
                   where sg.student_id = p_student_id and sg.guardian_id = p_guardian_id) then
      raise exception 'that person is not a guardian of this child';
    end if;
  else
    raise exception 'an adult pays for themselves; no guardian is recorded';
  end if;
end;
$$;

revoke execute on function private.assert_payer(bigint, bigint) from public, anon, authenticated;
