import { rupees } from '@/lib/format';
import { supabase } from '@/lib/supabase';

// Instructors: details, pay rates over time, the daily register and who took each class.
// The rules live in the database (20261026000000_instructors.sql); this file only describes them.

export type Instructor = {
  id: number;
  full_name: string;
  phone: string | null;
  email: string | null;
  date_of_birth: string | null;
  styles: string | null;
  joined_on: string | null;
  is_active: boolean;
};

export const INSTRUCTOR_COLUMNS = 'id, full_name, phone, email, date_of_birth, styles, joined_on, is_active';

export const fetchInstructors = (studioId: number) =>
  supabase
    .from('instructors')
    .select(INSTRUCTOR_COLUMNS)
    .eq('studio_id', studioId)
    .order('is_active', { ascending: false })
    .order('full_name')
    .then((r) => ({ data: r.data as Instructor[] | null, error: r.error }));

export type PayType = 'per_session' | 'monthly';
export type PayRate = { id: number; pay_type: PayType; amount_rupees: number; effective_from: string };

export const PAY_TYPE_CHOICES: { value: PayType; label: string }[] = [
  { value: 'per_session', label: 'Per session' },
  { value: 'monthly', label: 'Monthly' },
];

export const payLabel = (type: PayType, amount: number) => `${rupees(amount)} ${type === 'monthly' ? 'a month' : 'a session'}`;

// The rate in force on a date: the latest one that started on or before it.
export const rateOn = (rates: PayRate[], date: string) =>
  rates.filter((r) => r.effective_from <= date).sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0] ?? null;

// The daily register. Must match instructor_attendance.status.
export type RegisterStatus = 'present' | 'absent' | 'leave' | 'half_day';

export const REGISTER_CHOICES: { value: RegisterStatus; label: string }[] = [
  { value: 'present', label: 'Present' },
  { value: 'absent', label: 'Absent' },
  { value: 'leave', label: 'Leave' },
  { value: 'half_day', label: 'Half day' },
];

export const registerLabel = (s: RegisterStatus) => REGISTER_CHOICES.find((c) => c.value === s)?.label ?? s;

// Must match the 7 days in public.mark_instructor_attendance.
export const REGISTER_DAYS_BACK = 7;

// One row of public.instructor_month.
export type InstructorMonth = {
  instructor_id: number;
  full_name: string;
  is_active: boolean;
  sessions: number;
  present: number;
  absent: number;
  leave: number;
  half_day: number;
  pay_type: PayType | null;
  pay_amount: number | null;
  amount_due: number | null;
  unpriced_sessions: number;
  // The month's statement (public.instructor_statement): null when the month is before the instructor's first month.
  brought_forward: number | null;
  due_total: number | null;
  payment_id: number | null;
  salary_paid: number | null;
  bonus: number | null;
  bonus_note: string | null;
  excess_as: ExcessAs | null;
  extra: number | null;
  carried_forward: number | null;
  paid_on: string | null;
  method: string | null;
};

// Salary paid above the amount due: a bonus (not carried) or an advance (reduces the next month).
export type ExcessAs = 'bonus' | 'advance';

export const EXCESS_CHOICES: { value: ExcessAs; label: string }[] = [
  { value: 'bonus', label: 'Bonus (not carried)' },
  { value: 'advance', label: 'Advance (reduces next month)' },
];

// One row of public.instructor_statement.
export type StatementRow = {
  month: string;
  earned: number;
  brought_forward: number;
  due: number;
  payment_id: number | null;
  salary_paid: number;
  bonus: number;
  bonus_note: string | null;
  excess_as: ExcessAs | null;
  extra: number;
  carried_forward: number;
  paid_on: string | null;
  method: string | null;
  reference: string | null;
};

export const fetchInstructorStatement = (instructorId: number, until: string) =>
  supabase
    .rpc('instructor_statement', { p_instructor_id: instructorId, p_until: until })
    .then((r) => ({ data: r.data as StatementRow[] | null, error: r.error }));

// "Carried forward ₹200" / "Advance ₹300" (a negative balance is money paid ahead).
export const balanceLabel = (carried: number) => (carried < 0 ? `Advance ${rupees(-carried)}` : `Carried forward ${rupees(carried)}`);

export const fetchInstructorMonth = (studioId: number, month: string) =>
  supabase
    .rpc('instructor_month', { p_studio_id: studioId, p_month: `${month}-01` })
    .then((r) => ({ data: r.data as InstructorMonth[] | null, error: r.error }));
