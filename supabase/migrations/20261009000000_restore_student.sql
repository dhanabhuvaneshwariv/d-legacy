-- Restoring an archived student reopens enrolment in batches they still have a running, upcoming or unpaid membership for.

create or replace function public.tg_students_archive()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.archived_at is null and new.archived_at is not null then
    update public.enrollments e
    set ended_on = greatest(e.enrolled_on, private.studio_today(new.studio_id))
    where e.student_id = new.id and e.ended_on is null;
  elsif old.archived_at is not null and new.archived_at is null then
    insert into public.enrollments (studio_id, student_id, batch_id, enrolled_on)
    select distinct new.studio_id, new.id, mb.batch_id, private.studio_today(new.studio_id)
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    where m.student_id = new.id
      and (m.lifecycle = 'pending_activation'
           or (m.lifecycle = 'activated' and m.end_date >= private.studio_today(new.studio_id)))
      and not exists (select 1 from public.enrollments e
                      where e.student_id = new.id and e.batch_id = mb.batch_id and e.ended_on is null);
  end if;
  return null;
end;
$$;
