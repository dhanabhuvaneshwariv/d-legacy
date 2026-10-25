-- Cancelling a membership also ends the student's enrolment in its batches, unless another membership
-- (not cancelled) still covers that batch. Otherwise a cancelled membership kept counting toward batch capacity.

create or replace function public.cancel_membership(p_membership_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);

  if v_m.lifecycle = 'cancelled' then
    raise exception 'membership is already cancelled';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = 'membership cancelled: ' || trim(p_reason)
  where membership_id = p_membership_id and voided_at is null;

  update public.memberships
  set lifecycle = 'cancelled', cancelled_at = now(), cancel_reason = trim(p_reason)
  where id = p_membership_id;

  update public.enrollments e
  set ended_on = greatest(e.enrolled_on, private.studio_today(v_m.studio_id))
  where e.student_id = v_m.student_id and e.ended_on is null
    and e.batch_id in (select mb.batch_id from public.membership_batches mb where mb.membership_id = p_membership_id)
    and not exists (
      select 1
      from public.memberships o
      join public.membership_batches ob on ob.membership_id = o.id
      where o.student_id = v_m.student_id and o.id <> p_membership_id and o.lifecycle <> 'cancelled'
        and ob.batch_id = e.batch_id);
end;
$$;
