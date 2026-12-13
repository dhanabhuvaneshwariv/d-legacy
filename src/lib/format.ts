export function rupees(amount: number) {
  return `₹${amount.toLocaleString('en-IN')}`;
}

// Must match the payments.method check constraint.
export const PAYMENT_METHODS = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
];

export const WHOLE_NUMBER = /^\d+$/;

// Same rule as the database: E.164, e.g. +919876543210.
export const PHONE = /^\+[1-9][0-9]{7,14}$/;

// A bare 10-digit number is treated as Indian; anything else must already include its country code.
export function normalizePhone(input: string): string | null {
  const compact = input.replace(/[\s\-()]/g, '');
  if (!compact) return null;
  return /^\d{10}$/.test(compact) ? `+91${compact}` : compact;
}

export function isValidIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// Whole years from a date of birth to a day (both YYYY-MM-DD), counted like the database's age().
export function ageOn(dob: string, day: string) {
  const [y, m, d] = dob.split('-').map(Number);
  const [dy, dm, dd] = day.split('-').map(Number);
  return dy - y - (dm < m || (dm === m && dd < d) ? 1 : 0);
}

// V1 is India-only and IST has no daylight saving, so a fixed +05:30 offset matches the studio's "today".
export function studioToday() {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

// The studio's calendar day (IST) on which a database timestamp fell.
export function studioDateOf(timestamp: string) {
  return new Date(Date.parse(timestamp) + 330 * 60_000).toISOString().slice(0, 10);
}

function utcDate(isoDate: string) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(isoDate: string, days: number) {
  const date = utcDate(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// 1 = Monday ... 7 = Sunday, matching batch_schedules.day_of_week.
export function isoWeekday(isoDate: string) {
  return utcDate(isoDate).getUTCDay() || 7;
}

export function dayLabel(isoDate: string) {
  return utcDate(isoDate).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function weekdayShort(isoDate: string) {
  return utcDate(isoDate).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
}

// Months as 'YYYY-MM', newest first, starting with the studio's current month.
export function recentMonths(count: number) {
  const [y, m] = studioToday().split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
}

export function nextMonth(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

export function monthLabel(month: string) {
  return utcDate(`${month}-01`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function clockTime(time: string) {
  return time.slice(0, 5);
}

export function shortDate(isoDate: string | null) {
  if (!isoDate) return '—';
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

// green, red, gold and grey are only for the student lifecycle tags; other badges use the rest.
export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info' | 'green' | 'red' | 'gold' | 'grey';

// Student and membership tags. A student's status is the most urgent membership tag (see student_overview);
// "new" is shown as an extra tag alongside it.
const STATUS: Record<string, { label: string; tone: Tone }> = {
  new: { label: 'New', tone: 'green' },
  active: { label: 'Active', tone: 'green' },
  recently_renewed: { label: 'Recently Renewed', tone: 'green' },
  expiring_soon: { label: 'Expiring soon', tone: 'gold' },
  expires_today: { label: 'Expiring today', tone: 'red' },
  recently_expired: { label: 'Expired', tone: 'red' },
  expired: { label: 'Expired', tone: 'red' },
  awaiting_activation: { label: 'Awaiting activation', tone: 'grey' },
  upcoming: { label: 'Upcoming', tone: 'grey' },
  paused: { label: 'Paused', tone: 'grey' },
  archived: { label: 'Archived', tone: 'grey' },
  no_active_membership: { label: 'No Active Membership', tone: 'grey' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

// How a student came to be archived (students.archive_reason). Automatic ones read "<time> after <event>", fixed
// wording that stays true however long ago it happened (same pattern as ARCHIVED_HOW in trials.ts).
const ARCHIVE_REASON: Record<string, string> = {
  manual: 'manual',
  expired: 'automatic: 3 months after membership expired',
  unpaid: 'automatic: 3 months after a part-paid membership was bought, still unpaid',
  no_membership: 'automatic: 1 month after joining or last cancellation, with no active membership',
};

export function archivedNote(archivedAt: string | null, reason: string | null) {
  if (!archivedAt) return null;
  return `Archived ${shortDate(studioDateOf(archivedAt))} (${(reason && ARCHIVE_REASON[reason]) ?? 'manual'})`;
}

export function statusInfo(status: string) {
  return STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
}

// A renewal and the membership it renews share one card (the latest). The older one stays visible only while money is owed on it.
export function isReplacedByRenewal(m: { is_renewed: boolean; outstanding_rupees: number }) {
  return m.is_renewed && m.outstanding_rupees === 0;
}

// A renewal bought in the last week reads "Recently Renewed" whether it has started yet or not (running, upcoming,
// part-paid or paused). Only "Expiring today" and "Expiring soon" outrank it, the same order as a student's tag.
export function membershipStatusInfo(m: { status: string; recently_renewed: boolean }) {
  const outranks = m.status === 'expires_today' || m.status === 'expiring_soon';
  return statusInfo(m.recently_renewed && !outranks ? 'recently_renewed' : m.status);
}

const RENEWABLE = ['active', 'expiring_soon', 'expires_today', 'recently_expired', 'expired'];

// Combo memberships are excluded until combos have their own screens.
export function canRenew(m: { status: string; combo_id: number | null; is_renewed: boolean }) {
  return RENEWABLE.includes(m.status) && m.combo_id === null && !m.is_renewed;
}
