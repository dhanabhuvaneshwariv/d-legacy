import { useStudio } from '@/lib/studio';

// What a role can be allowed to do. Must match the permission keys in 20261030000000_custom_roles.sql (studio_roles
// and the private.assert_can checks). Owners can do everything; the app only uses this to hide what someone can't do.
export type Permission =
  | 'attendance'
  | 'compensation'
  | 'trials'
  | 'trial_reminders'
  | 'register'
  | 'sell'
  | 'balance_payments'
  | 'family_payments'
  | 'membership_reminders'
  | 'edit_students'
  | 'archive_students'
  | 'pause_memberships'
  | 'start_dates'
  | 'cancel_memberships'
  | 'void_payments'
  | 'manage_batches'
  | 'manage_instructors'
  | 'instructor_attendance'
  | 'see_all_pay'
  | 'instructor_salaries';

// Never given to a role: inviting people, roles and removing access.
export type OwnerOnly = 'manage_staff';

export type PermissionInfo = { key: Permission; label: string; risky?: boolean };

// The list the owner picks from when creating a role, in groups.
export const PERMISSION_GROUPS: { title: string; items: PermissionInfo[] }[] = [
  {
    title: 'Attendance',
    items: [
      { key: 'attendance', label: "Mark student attendance (and choose the class's instructor)" },
      { key: 'compensation', label: 'Add or remove compensatory classes' },
    ],
  },
  {
    title: 'Trials',
    items: [
      { key: 'trials', label: 'Book, cancel and re-book trials' },
      { key: 'trial_reminders', label: 'Send trial reminders' },
    ],
  },
  {
    title: 'Students and memberships',
    items: [
      { key: 'register', label: 'Register new students and convert trials (needs "Sell and renew memberships")' },
      { key: 'sell', label: 'Sell and renew memberships (including adding a student to another batch)' },
      { key: 'balance_payments', label: 'Record balance payments' },
      { key: 'family_payments', label: 'Family payments' },
      { key: 'membership_reminders', label: 'Send membership reminders' },
      { key: 'edit_students', label: 'Edit student details and guardians' },
      { key: 'archive_students', label: 'Archive and restore students (restoring with a payment also needs "Sell")' },
      { key: 'pause_memberships', label: 'Pause and resume memberships' },
      { key: 'start_dates', label: 'Start a waiting membership and change start dates' },
      { key: 'cancel_memberships', label: 'Cancel memberships', risky: true },
      { key: 'void_payments', label: 'Void payments and family transactions', risky: true },
    ],
  },
  {
    title: 'Batches',
    items: [{ key: 'manage_batches', label: 'Manage batches: create, edit, archive, schedules, prices, age group, compensation groups' }],
  },
  {
    title: 'Instructors',
    items: [
      { key: 'manage_instructors', label: 'Manage instructor profiles and pay rates' },
      { key: 'instructor_attendance', label: 'Mark instructor attendance' },
      { key: 'see_all_pay', label: "See every instructor's pay, salary payments and monthly report", risky: true },
      { key: 'instructor_salaries', label: 'Record and void instructor salary payments', risky: true },
    ],
  },
];

export const ALL_PERMISSIONS: Permission[] = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));

export function useCan(what: Permission | OwnerOnly) {
  const { studio } = useStudio();
  if (!studio) return false;
  if (studio.kind === 'owner') return true;
  return what !== 'manage_staff' && studio.permissions.includes(what);
}

// Any of several (e.g. whether the student edit screen has anything for this person to do).
export function useCanAny(...what: Permission[]) {
  const { studio } = useStudio();
  if (!studio) return false;
  return studio.kind === 'owner' || what.some((p) => studio.permissions.includes(p));
}
