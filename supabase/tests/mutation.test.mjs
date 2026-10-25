// Breaks one business rule at a time in a copy of the migrations and checks schema.test.mjs notices.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIGRATIONS_DIR } from './lib/supabase-standin.mjs';

const SCHEMA_TEST = fileURLToPath(new URL('./schema.test.mjs', import.meta.url));

const MUTANTS = [
  ['no_overpayment_guard', 'if v_paid + new.amount_rupees > v_due then', 'if false then'],
  ['no_tenant_check_in_select', 'for select to authenticated using (private.is_studio_member(studio_id))', 'for select to authenticated using (true)'],
  ['off_by_one_end_date', 'start_date + (duration_days - 1 + pause_days)', 'start_date + (duration_days + pause_days)'],
  ['no_overlap_check', 'if v_conflict is not null then', 'if false then'],
  ['no_archive_end_enrolment', 'if old.archived_at is null and new.archived_at is not null then', 'if false then'],
  ['student_numbers_skip', 'set last_value = c.last_value + 1', 'set last_value = c.last_value + 2'],
  ['studio_today_leaks', '(auth.uid() is null or private.is_studio_member(p_studio_id))', 'true'],
  ['no_trial_lead_update', "and l.status in ('new', 'contacted', 'trial_scheduled')", 'and false'],
  ['trial_convert_keeps_upcoming', 'and t.trial_date >= private.studio_today(v_lead.studio_id)', 'and false'],
  ['shared_numbering', 'values (new.studio_id, 1)', 'values ((select min(s.id) from public.studios s), 1)'],
  ['attendance_dup_check_old',
    'count(e.student_id) <> count(distinct e.student_id) or count(e.trial_id) <> count(distinct e.trial_id)',
    'count(*) <> count(distinct coalesce(e.student_id, e.trial_id))'],
  ['roster_includes_unpaid', "m.lifecycle = 'activated' and p_session_date between m.start_date and m.end_date", "m.lifecycle <> 'cancelled'"],
  ['roster_ignores_membership_dates', 'and p_session_date between m.start_date and m.end_date', ''],
  ['roster_keeps_archived', 'p_session_date <= (st.archived_at at time zone s.timezone)::date', 'true'],
  ['attendance_save_unchecked', 'or not exists (select 1 from roster r', 'or false and not exists (select 1 from roster r'],
  ['history_view_leaks', 'create view public.attendance_history with (security_invoker = true) as', 'create view public.attendance_history as'],
  ['timeline_hides_unmarked', 'or (b.is_active and dy.class_date <', 'or (false and dy.class_date <'],
  ['unmarked_lists_empty_classes', 'and exists (select 1 from public.attendance_roster(b.id, d::date) r where not r.is_paused)', ''],
  ['renewal_any_batch', 'is distinct from array[p_batch_id] then', 'is distinct from array[p_batch_id] and false then'],
  ['renewal_twice', "raise exception 'this membership has already been renewed';", 'null;'],
  ['renewal_link_mutable', 'old.created_by, old.renewed_from_membership_id)', 'old.created_by, new.renewed_from_membership_id)'],
  ['renewed_flag_ignores_cancel', "where r.renewed_from_membership_id = m.id and r.lifecycle <> 'cancelled'", 'where r.renewed_from_membership_id = m.id'],
  ['restore_no_reenrol', 'elsif old.archived_at is not null and new.archived_at is null then', 'elsif false then'],
  ['restore_reopens_expired', "or (m.lifecycle = 'activated' and m.end_date >= private.studio_today(new.studio_id)))", "or m.lifecycle = 'activated')"],
  ['student_status_hides_expiring', "when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'", ''],
  ['student_expiring_ignores_renewal', "mo.status = 'expiring_soon' and not mo.is_renewed", "mo.status = 'expiring_soon'"],
  ['trial_window_off_by_one', "when tr.trial_date + 14 >= t.today then 'follow_up'", "when tr.trial_date + 13 >= t.today then 'follow_up'"],
  ['trial_any_weekday', "raise exception 'this batch has no class on that day';", 'null;'],
  ['trial_unbounded_backdate', 'if p_trial_date < private.studio_today(v_studio_id) - 7 then', 'if false then'],
  ['trial_cancel_after_attendance', "raise exception 'attendance has already been marked for this trial';", 'null;'],
  ['trial_cancel_past', 'if v_trial.trial_date < private.studio_today(v_studio_id) then', 'if false then'],
  ['trial_second_live', 'create unique index trials_one_live_per_lead_uq on public.trials (lead_id) where not is_cancelled;', 'create index trials_one_live_per_lead_uq on public.trials (lead_id) where not is_cancelled;'],
  ['trial_direct_writes', 'revoke insert, update on public.leads, public.trials from authenticated;', ''],
  ['trial_reminder_any_time', "raise exception 'reminders can only be sent from the trial day until 14 days after it';", 'null;'],
  ['adult_phone_not_required', 'elsif v_student.phone is null then', 'elsif false then'],
  ['kid_needs_no_guardian', 'if v_links = 0 then', 'if false then'],
  ['kid_may_have_phone', 'if v_student.phone is not null then', 'if false then'],
  ['kid_age_limit', 'extract(year from age(private.studio_today(p_studio_id), p_date_of_birth)) < 18;', 'extract(year from age(private.studio_today(p_studio_id), p_date_of_birth)) < 17;'],
  ['third_guardian_allowed', 'jsonb_array_length(p_guardians) not between 1 and 2', 'jsonb_array_length(p_guardians) not between 1 and 3'],
  ['same_guardian_twice', "raise exception 'the two guardians must have different phone numbers';", 'null;'],
  ['guardian_rename_not_shared', 'do update set full_name = excluded.full_name', 'do update set full_name = guardians.full_name'],
  ['adult_with_guardians', "raise exception 'an adult has no guardians';", 'null;'],
  ['payer_not_checked', "raise exception 'that person is not a guardian of this child';", 'null;'],
  ['payer_optional_for_kids', "raise exception 'choose which guardian paid';", 'null;'],
  ['adult_payer_allowed', "raise exception 'an adult pays for themselves; no guardian is recorded';", 'null;'],
  ['family_total_unchecked', 'if v_sum <> p_total_rupees then', 'if false then'],
  ['family_line_kind_unchecked', "if (v_line ? 'membership_id') = (v_line ? 'student_id') then", 'if false then'],
  ['family_amount_unchecked', "(v_line ->> 'amount_rupees') !~ '^[1-9][0-9]*$'", 'false'],
  ['void_transaction_does_nothing', 'where transaction_id = p_transaction_id and voided_at is null;', 'where transaction_id = p_transaction_id and false;'],
  ['void_transaction_twice', "raise exception 'every payment in this transaction is already voided';", 'null;'],
  ['reminder_any_status', "if v_mo.status not in ('expiring_soon', 'expires_today', 'recently_expired') or v_mo.is_renewed then", 'if false then'],
  ['reminder_to_stranger', "raise exception 'choose one of this child''s guardians';", 'null;'],
  ['reminder_archived_student', "raise exception 'this student is archived';", 'null;'],
  ['trial_second_guardian_phone', 'v_phone := case when p_slot = 2 then v_lead.guardian2_phone else v_lead.guardian_phone end;', 'v_phone := v_lead.guardian_phone;'],
  ['trial_two_guardians_same', 'add check (guardian2_phone is null or guardian2_phone <> guardian_phone)', 'add check (true)'],
  ['direct_reminder_insert', 'revoke insert on public.reminder_logs from authenticated;', ''],
  ['transactions_editable', 'create trigger payment_transactions_no_update before update on public.payment_transactions', 'create trigger payment_transactions_no_update before delete on public.payment_transactions'],
  ['guardians_leak', 'create policy guardians_select on public.guardians for select to authenticated', 'create policy guardians_select_any on public.guardians for select to authenticated using (true);\ncreate policy guardians_select on public.guardians for select to authenticated'],
  ['payment_history_leaks', 'create view public.payment_history with (security_invoker = true) as', 'create view public.payment_history as'],
  ['cancel_keeps_enrolment', 'set ended_on = greatest(e.enrolled_on, private.studio_today(v_m.studio_id))', 'set ended_on = null'],
  ['recent_renewal_window_short', 'and m.start_date between t.today - 7 and t.today) as recently_renewed', 'and m.start_date between t.today - 6 and t.today) as recently_renewed'],
  ['recent_renewal_includes_future', 'and m.start_date between t.today - 7 and t.today) as recently_renewed', 'and m.start_date >= t.today - 7) as recently_renewed'],
  ['recent_renewal_any_membership', "(m.renewed_from_membership_id is not null and m.lifecycle = 'activated'", "(m.lifecycle = 'activated'"],
  ['recent_renewal_counts_unstarted', "(m.renewed_from_membership_id is not null and m.lifecycle = 'activated'", '(m.renewed_from_membership_id is not null'],
  ['student_never_recently_renewed', "case when bool_or(mo.recently_renewed) then 'recently_renewed' else 'active' end", "'active'"],
  ['cancel_ends_shared_batch', "where o.student_id = v_m.student_id and o.id <> p_membership_id and o.lifecycle <> 'cancelled'", "where o.student_id = v_m.student_id and o.id <> p_membership_id and o.lifecycle <> 'cancelled' and false"],
  ['cancel_ignores_start_date', 'set ended_on = greatest(e.enrolled_on, private.studio_today(v_m.studio_id))', 'set ended_on = private.studio_today(v_m.studio_id)'],
  ['pause_months_counted_as_days', "when 'months' then (v_start + make_interval(months => p_amount))::date", "when 'months' then v_start + p_amount"],
  ['pause_in_the_past', 'if v_start < v_today then', 'if false then'],
  ['pause_start_window_open', 'if v_start > v_today + 30 then', 'if false then'],
  ['pause_before_membership_starts', 'if v_start < v_m.start_date then', 'if false then'],
  ['pause_after_membership_ends', 'if v_start > v_m.end_date then', 'if false then'],
  ['pause_overlap_allowed', "raise exception 'this membership already has a pause in that period';", 'null;'],
  ['pause_cancelled_membership', "raise exception 'a cancelled membership cannot be paused';", 'null;'],
  ['pause_awaiting_activation', "raise exception 'a membership awaiting activation cannot be paused';", 'null;'],
  ['pause_length_unbounded', "if (p_unit = 'days' and p_amount > 1826) or (p_unit = 'months' and p_amount > 60) or (p_unit = 'years' and p_amount > 5) then", 'if false then'],
  ['pause_zero_length', 'if p_amount is null or p_amount < 1 then', 'if p_amount is null then'],
  ['pause_unit_unchecked', "if p_unit is null or p_unit not in ('days', 'months', 'years') then", 'if false then'],
  ['pause_renewals_not_moved', 'perform private.shift_renewals(v_m.id, v_days);', ''],
  ['resume_renewals_not_moved', 'perform private.shift_renewals(v_m.id, -v_returned);', ''],
  ['pause_started_renewal_moves', "raise exception 'the renewal has already started, so this membership cannot be paused or resumed';", 'null;'],
  ['resume_returns_wrong_days', 'v_returned := v_p.resume_on - v_back_on;', 'v_returned := v_p.resume_on - v_p.paused_from;'],
  ['start_date_change_during_pause', "raise exception 'resume the pause before changing the start date';", 'null;'],
  ['paused_student_can_be_marked', 'select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r where not r.is_paused', 'select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r'],
  ['timeline_counts_paused_days', 'where p.membership_id = m.id and p.days > 0 and d::date >= p.paused_from and d::date < p.resume_on)', 'where false)'],
  ['paused_status_ignored', 'when pz.paused_from <= t.today', 'when false and pz.paused_from <= t.today'],
  ['pause_days_changed_freely', 'if new.pause_days is distinct from old.pause_days', 'if false and new.pause_days is distinct from old.pause_days'],
  ['pause_totals_unchecked', 'if v_recorded <> v_total then', 'if false then'],
  ['pauses_deletable', 'create trigger membership_pauses_no_delete before delete on public.membership_pauses', 'create trigger membership_pauses_no_delete before update on public.membership_pauses'],
  ['membership_overview_leaks', 'create view public.membership_overview with (security_invoker = true) as', 'create view public.membership_overview as'],
  ['pause_tables_open_to_anon', 'revoke all on public.membership_pauses, public.membership_overview, public.student_overview from anon, authenticated;', ''],
];

let caught = 0;
for (const [name, from, to] of MUTANTS) {
  const dir = mkdtempSync(join(tmpdir(), 'dlegacy-mutant-'));
  try {
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    // Later migrations may redefine a function, so the rule is broken in every file that contains it.
    let applied = false;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql'))) {
      const src = readFileSync(join(dir, f), 'utf8');
      const mutated = src.replaceAll(from, to);
      if (mutated !== src) {
        writeFileSync(join(dir, f), mutated);
        applied = true;
      }
    }
    if (!applied) {
      console.log(`${name}: NOT APPLIED - pattern not found, update this mutant`);
      continue;
    }
    const run = spawnSync(process.execPath, [SCHEMA_TEST, dir], { encoding: 'utf8' });
    // Only failing checks count; a migration that doesn't even load proves nothing about the rule.
    const failed = /FAILED: (\d+)/.exec(run.stdout ?? '');
    if (run.status !== 0 && failed) {
      caught++;
      const first = (run.stdout.split('\n').find((l) => l.startsWith('  - ')) ?? '').trim();
      console.log(`${name}: caught (${failed[1]} failing checks, e.g. ${first})`);
    } else if (run.status === 0) {
      console.log(`${name}: SURVIVED - no check noticed the broken rule`);
    } else {
      console.log(`${name}: BROKEN - mutant did not run: ${(run.stderr || run.stdout).split('\n')[0]}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`\nMUTANTS CAUGHT: ${caught}/${MUTANTS.length}`);
if (caught !== MUTANTS.length) process.exit(1);
