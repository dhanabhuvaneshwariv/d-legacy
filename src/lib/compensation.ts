import { addDays, shortDate } from '@/lib/format';
import { supabase } from '@/lib/supabase';

// Compensatory classes. The rules live in the database (private.compensation_check); this file only describes them.

// 'credits': one missed class = one compensatory class in another batch of the group.
// 'open': members can come to any batch of the group while their membership runs (e.g. Zumba).
export type CompensationAccess = 'credits' | 'open';
export type CompensationGroup = { id: number; name: string; access: CompensationAccess };

export const ACCESS_CHOICES: { value: CompensationAccess; label: string }[] = [
  { value: 'credits', label: 'Credits (1 missed class = 1 class)' },
  { value: 'open', label: 'Open access (any batch in the group)' },
];

export const fetchCompensationGroups = (studioId: number) =>
  supabase
    .from('compensation_groups')
    .select('id, name, access')
    .eq('studio_id', studioId)
    .order('name')
    .then((r) => ({ data: r.data as CompensationGroup[] | null, error: r.error }));

// Must match the 7 days in private.compensation_check.
const EXTRA_CLASS_DAYS = 7;

// One row of public.compensation_credits.
export type CompensationCredit = {
  membership_id: number;
  batch_name: string;
  group_access: CompensationAccess | null;
  rule: 'one_extra_class' | 'per_miss_until_end';
  end_date: string;
  in_credit_group: boolean;
  earned: number;
  used_during: number;
  used_after: number;
  carried_debt: number;
  balance: number;
  renewal_start: string | null;
};

export const fetchCompensationCredits = (studentId: number) =>
  supabase
    .rpc('compensation_credits', { p_student_id: studentId })
    .then((r) => ({ data: r.data as CompensationCredit[] | null, error: r.error }));

const plural = (n: number) => `${n} compensation ${n === 1 ? 'credit' : 'credits'}`;

// What the student can still use from this membership today, or null when there is nothing to show.
export function compensationLine(c: CompensationCredit, today: string) {
  if (c.group_access === 'open') return null;
  const extraUntil = addDays(c.end_date, EXTRA_CLASS_DAYS);
  if (today <= c.end_date) {
    if (c.in_credit_group && c.balance > 0) {
      const extra = c.rule === 'one_extra_class' ? ` (1 of them can also be used until ${shortDate(extraUntil)})` : '';
      return `${c.batch_name}: ${plural(c.balance)} · use by ${shortDate(c.end_date)}${extra}`;
    }
    if (c.rule === 'one_extra_class' && c.balance > 0) {
      return `${c.batch_name}: 1 extra class after the membership ends, until ${shortDate(extraUntil)}`;
    }
    return null;
  }
  const renewed = c.renewal_start !== null && c.renewal_start <= today;
  if (c.rule !== 'one_extra_class' || today > extraUntil || renewed) return null;
  const extra = Math.min(1, c.earned - c.used_during + c.carried_debt) - c.used_after;
  return extra > 0 ? `${c.batch_name}: 1 extra class · use by ${shortDate(extraUntil)}` : null;
}
