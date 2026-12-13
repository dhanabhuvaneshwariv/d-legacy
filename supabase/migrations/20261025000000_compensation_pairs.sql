-- Compensatory classes: a batch takes part through its partner batch, not by how often it meets.
-- Every batch meets twice a week; a batch has compensation when it has a partner (a weekday batch and a weekend batch
-- of the same class), which the owner records by putting both in one compensation group. A batch with no partner is in
-- no group: no credits while the membership runs, but a 1-month member still gets the extra class in their own batch
-- in the week after it ends (unchanged). Removes the "meets at least twice a week" rule from the two functions below;
-- nothing else changes.

-- One row per activated single-batch membership of the student. balance = earned - used + carried_debt, where
-- carried_debt (0 or less) is what their previous membership in the same group (or the same batch, when it is in no
-- group) still owed. in_credit_group: the batch is in a credits group (it has a partner batch).
create or replace function public.compensation_credits(p_student_id bigint)
returns table (membership_id bigint, batch_id bigint, batch_name text, group_id bigint, group_name text, group_access text,
               rule text, start_date date, end_date date, in_credit_group boolean, earned integer, used_during integer,
               used_after integer, carried_debt integer, balance integer, renewal_start date)
language sql stable security invoker set search_path = ''
as $$
  with recursive ms as (
    select m.id, mb.batch_id, b.name as batch_name, g.id as group_id, g.name as group_name, g.access as group_access,
           coalesce(m.compensation_rule, case when m.duration_days <= 31 then 'one_extra_class' else 'per_miss_until_end' end) as rule,
           m.start_date, m.end_date,
           coalesce(g.access = 'credits', false) as in_credit_group,
           case when g.access = 'open' then 0 else
             (select count(*)::integer from public.attendance a join public.class_sessions cs on cs.id = a.session_id
              where a.student_id = m.student_id and cs.batch_id = mb.batch_id and a.status = 'absent'
                and cs.session_date between m.start_date and m.end_date)
           end as earned,
           (select count(*)::integer from public.attendance a join public.class_sessions cs on cs.id = a.session_id
            where a.compensation_membership_id = m.id and a.compensation_kind = 'credit' and cs.session_date <= m.end_date) as used_during,
           (select count(*)::integer from public.attendance a join public.class_sessions cs on cs.id = a.session_id
            where a.compensation_membership_id = m.id and a.compensation_kind = 'credit' and cs.session_date > m.end_date) as used_after,
           (select min(r.start_date) from public.memberships r join public.membership_batches rb on rb.membership_id = r.id
            where r.student_id = m.student_id and rb.batch_id = mb.batch_id and r.lifecycle = 'activated'
              and r.start_date > m.end_date) as renewal_start,
           coalesce(g.id, -mb.batch_id) as chain_key,
           row_number() over (partition by coalesce(g.id, -mb.batch_id) order by m.start_date, m.id) as seq
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    join public.batches b on b.id = mb.batch_id
    left join public.compensation_groups g on g.id = b.compensation_group_id
    where m.student_id = p_student_id and m.lifecycle = 'activated' and m.combo_id is null
  ),
  chain as (
    select ms.*, 0 as carried_debt from ms where ms.seq = 1
    union all
    select n.*, least(0, p.earned - p.used_during - p.used_after + p.carried_debt)
    from chain p join ms n on n.chain_key = p.chain_key and n.seq = p.seq + 1
  )
  select c.id, c.batch_id, c.batch_name, c.group_id, c.group_name, c.group_access, c.rule, c.start_date, c.end_date,
         c.in_credit_group, c.earned, c.used_during, c.used_after, c.carried_debt,
         c.earned - c.used_during - c.used_after + c.carried_debt, c.renewal_start
  from chain c
  order by c.start_date, c.id;
$$;

-- Whether the membership can be used for a compensatory class in this batch on this day. reason is null when it can;
-- kind is 'credit' or 'open', and available the credits left (null for an open group).
create or replace function private.compensation_check(p_membership_id bigint, p_batch_id bigint, p_date date,
                                           out kind text, out available integer, out reason text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_m            public.memberships%rowtype;
  v_student      public.students%rowtype;
  v_own          bigint;
  v_own_group    bigint;
  v_access       text;
  v_target       public.batches%rowtype;
  v_c            record;
  v_in_group     boolean;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id;
  select * into v_target from public.batches b where b.id = p_batch_id;
  if v_m.id is null or v_target.id is null or v_target.studio_id <> v_m.studio_id
     or v_m.lifecycle <> 'activated' or v_m.combo_id is not null then
    reason := 'this membership cannot be used for a compensatory class';
    return;
  end if;
  select mb.batch_id into v_own from public.membership_batches mb where mb.membership_id = v_m.id;
  select b.compensation_group_id, g.access into v_own_group, v_access
  from public.batches b left join public.compensation_groups g on g.id = b.compensation_group_id
  where b.id = v_own;
  select * into v_student from public.students s where s.id = v_m.student_id;

  if v_student.archived_at is not null then
    reason := 'this student is archived';
    return;
  end if;
  if exists (select 1 from public.membership_pauses p
             where p.membership_id = v_m.id and p.days > 0 and p_date >= p.paused_from and p_date < p.resume_on) then
    reason := 'this membership is paused on that day';
    return;
  end if;
  if exists (select 1 from public.attendance a join public.class_sessions cs on cs.id = a.session_id
             where cs.batch_id = p_batch_id and cs.session_date = p_date and a.student_id = v_m.student_id)
     or exists (select 1 from public.memberships om join public.membership_batches omb on omb.membership_id = om.id
                where om.student_id = v_m.student_id and omb.batch_id = p_batch_id and om.lifecycle = 'activated'
                  and p_date between om.start_date and om.end_date) then
    reason := 'this student is already on this class''s attendance list';
    return;
  end if;

  if v_access = 'open' then
    if p_batch_id = v_own or v_target.compensation_group_id is distinct from v_own_group then
      reason := 'this batch is not in the same compensation group';
    elsif p_date not between v_m.start_date and v_m.end_date then
      reason := 'the membership is not running on that day';
    else
      kind := 'open';
    end if;
    return;
  end if;

  select * into v_c from public.compensation_credits(v_m.student_id) c where c.membership_id = v_m.id;
  v_in_group := coalesce(v_access = 'credits' and p_batch_id <> v_own
    and v_target.compensation_group_id = v_own_group, false);

  if p_date between v_m.start_date and v_m.end_date then
    if not v_in_group then
      reason := 'compensation is only in another batch of the same compensation group';
      return;
    end if;
    available := greatest(0, v_c.balance);
  elsif v_c.rule = 'one_extra_class' and p_date > v_m.end_date and p_date <= v_m.end_date + 7 then
    if p_batch_id <> v_own and not v_in_group then
      reason := 'the extra class is in the student''s own batch or another batch of its compensation group';
      return;
    end if;
    if v_c.renewal_start is not null and v_c.renewal_start <= p_date then
      reason := 'the extra class ends once the renewal starts';
      return;
    end if;
    available := greatest(0, least(1, v_c.earned - v_c.used_during + v_c.carried_debt) - v_c.used_after);
  else
    reason := 'no compensation credit can be used on that day';
    return;
  end if;

  if available < 1 then
    reason := 'no compensation credit left';
  elsif (private.is_kid(v_m.studio_id, v_student.date_of_birth) and v_target.age_group = 'adults')
     or (not private.is_kid(v_m.studio_id, v_student.date_of_birth) and v_target.age_group = 'kids') then
    reason := 'this batch is for another age group';
  else
    kind := 'credit';
  end if;
end;
$$;

