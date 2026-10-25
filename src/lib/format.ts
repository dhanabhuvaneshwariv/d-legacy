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

export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'good' },
  recently_renewed: { label: 'Recently renewed', tone: 'good' },
  expiring_soon: { label: 'Expiring soon', tone: 'warn' },
  expires_today: { label: 'Expires today', tone: 'warn' },
  recently_expired: { label: 'Recently expired', tone: 'bad' },
  expired: { label: 'Expired', tone: 'bad' },
  inactive: { label: 'Inactive', tone: 'bad' },
  awaiting_activation: { label: 'Awaiting activation', tone: 'info' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  paused: { label: 'Paused', tone: 'info' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  archived: { label: 'Archived', tone: 'neutral' },
  new: { label: 'New', tone: 'neutral' },
};

export function statusInfo(status: string) {
  return STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
}

// A renewal and the membership it renews share one card (the latest). The older one stays visible only while money is owed on it.
export function isReplacedByRenewal(m: { is_renewed: boolean; outstanding_rupees: number }) {
  return m.is_renewed && m.outstanding_rupees === 0;
}

// A renewal that started within the last week reads "Recently renewed" while it is otherwise just active.
export function membershipStatusInfo(m: { status: string; recently_renewed: boolean }) {
  return statusInfo(m.recently_renewed && m.status === 'active' ? 'recently_renewed' : m.status);
}

const RENEWABLE = ['active', 'expiring_soon', 'expires_today', 'recently_expired', 'expired'];

// Combo memberships are excluded until combos have their own screens.
export function canRenew(m: { status: string; combo_id: number | null; is_renewed: boolean }) {
  return RENEWABLE.includes(m.status) && m.combo_id === null && !m.is_renewed;
}
