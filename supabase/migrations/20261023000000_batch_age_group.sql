-- A batch's age group is now one of three: kids / teens only ('kids'), 20 and over only ('adults'), or open to everyone
-- ('all'); the batch editor shows them as Kids (below 20), Adults (20 and above) and All. It replaces batches.is_kids; existing batches keep their
-- group (true became 'kids', false became 'adults'). The rule still applies to new memberships, renewals, family
-- payments and trial bookings.

alter table public.batches
  add column age_group text not null default 'adults' check (age_group in ('kids', 'adults', 'all'));
update public.batches set age_group = 'kids' where is_kids;
alter table public.batches drop column is_kids;

-- A null date of birth (older trial records) is not checked. A batch open to everyone fits any age.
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
  if not v_kid and exists (select 1 from public.batches b where b.id = any (p_batch_ids) and b.age_group = 'kids') then
    raise exception 'kids / teens batches are only for under-20s';
  end if;
  if v_kid and exists (select 1 from public.batches b where b.id = any (p_batch_ids) and b.age_group = 'adults') then
    raise exception 'batches for 20 and over are not for under-20s';
  end if;
end;
$$;
