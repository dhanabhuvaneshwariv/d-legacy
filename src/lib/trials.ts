import { shortDate, type Tone } from '@/lib/format';

// Must match trial_overview.stage and the 14-day windows in the database. The last three are archived.
export type TrialStage =
  | 'no_trial'
  | 'booked'
  | 'follow_up'
  | 'no_show'
  | 'cancelled'
  | 'not_converted'
  | 'archived_no_show'
  | 'archived_cancelled';

export type TrialRow = {
  lead_id: number;
  full_name: string;
  // Optional for someone under 20, who always has a guardian instead.
  phone: string | null;
  date_of_birth: string | null;
  email: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  guardian2_name: string | null;
  guardian2_phone: string | null;
  source: string | null;
  notes: string | null;
  trial_id: number | null;
  batch_id: number | null;
  batch_name: string | null;
  trial_date: string | null;
  follow_up_ends_on: string | null;
  attendance_status: 'present' | 'absent' | null;
  stage: TrialStage;
  cancelled_on: string | null;
  // The day an unconverted person moves to Archived: 15 days after the trial or the cancellation.
  archived_on: string | null;
};

export const TRIAL_COLUMNS =
  'lead_id, full_name, phone, date_of_birth, email, guardian_name, guardian_phone, guardian2_name, guardian2_phone, source, notes, trial_id, batch_id, batch_name, trial_date, follow_up_ends_on, attendance_status, stage, cancelled_on, archived_on';

// The tag each stage shows (archived ones also show "Archived").
export const TRIAL_STAGE: Record<TrialStage, { label: string; tone: Tone }> = {
  no_trial: { label: 'No trial booked', tone: 'grey' },
  booked: { label: 'Trial', tone: 'grey' },
  follow_up: { label: 'Trial', tone: 'grey' },
  no_show: { label: 'Trial No Show', tone: 'red' },
  cancelled: { label: 'Trial Cancelled', tone: 'grey' },
  not_converted: { label: 'Trial Not Converted', tone: 'red' },
  archived_no_show: { label: 'Trial No Show', tone: 'red' },
  archived_cancelled: { label: 'Trial Cancelled', tone: 'grey' },
};

// Same "<time> after <event>" pattern as ARCHIVE_REASON in format.ts.
const ARCHIVED_HOW: Partial<Record<TrialStage, string>> = {
  not_converted: 'automatic: 2 weeks after the trial, not converted',
  archived_no_show: 'automatic: 2 weeks after the trial, no show',
  archived_cancelled: 'automatic: 2 weeks after the trial was cancelled',
};

export const isArchivedStage = (stage: TrialStage) => stage in ARCHIVED_HOW;

export const archivedTrialNote = (t: TrialRow) =>
  isArchivedStage(t.stage) ? `Archived ${shortDate(t.archived_on)} (${ARCHIVED_HOW[t.stage]})` : null;

// Another trial can be booked once the last one was cancelled or is over and archived.
export const canBookAgain = (t: TrialRow) => t.stage === 'no_trial' || t.stage === 'cancelled' || isArchivedStage(t.stage);

// Follow-up reminders run from the trial day to 14 days after it, whether they came or not.
export const inFollowUp = (t: TrialRow) => t.stage === 'follow_up' || t.stage === 'no_show';

// Who can be messaged: the guardians when there are any (slot 1 and 2), otherwise the trial member's own number.
export function reminderOptions(t: TrialRow) {
  if (!t.guardian_phone) return t.phone ? [{ slot: 1, name: t.full_name, phone: t.phone, toGuardian: false }] : [];
  const options = [{ slot: 1, name: t.guardian_name ?? 'Primary guardian', phone: t.guardian_phone, toGuardian: true }];
  if (t.guardian2_phone) options.push({ slot: 2, name: t.guardian2_name ?? 'Secondary guardian', phone: t.guardian2_phone, toGuardian: true });
  return options;
}

export function reminderMessage(t: TrialRow, studioName: string, to: { name: string; toGuardian: boolean }) {
  const batch = t.batch_name ?? 'a class';
  return to.toGuardian
    ? `Hi ${to.name}, thank you for bringing ${t.full_name} to try ${batch} at ${studioName}. Would you like to enrol? Reply or call us to enrol.`
    : `Hi ${t.full_name}, thank you for trying ${batch} at ${studioName}. Would you like to join? Reply or call us to enrol.`;
}

// wa.me takes the number as digits only, with the country code and no "+".
export function whatsappUrl(phone: string, message: string) {
  return `https://wa.me/${phone.replace(/^\+/, '')}?text=${encodeURIComponent(message)}`;
}

// Converting cancels a trial that is still to come and unmarked (the database does the same).
export function hasUpcomingTrial(t: TrialRow, today: string) {
  return t.trial_date !== null && t.trial_date >= today && t.attendance_status === null;
}
