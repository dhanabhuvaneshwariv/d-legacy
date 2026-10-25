import type { Tone } from '@/lib/format';

// Must match trial_overview.stage and the 14-day window in the database.
export type TrialStage = 'no_trial' | 'booked' | 'follow_up' | 'not_converted';

export type TrialRow = {
  lead_id: number;
  full_name: string;
  phone: string;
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
};

export const TRIAL_COLUMNS =
  'lead_id, full_name, phone, email, guardian_name, guardian_phone, guardian2_name, guardian2_phone, source, notes, trial_id, batch_id, batch_name, trial_date, follow_up_ends_on, attendance_status, stage';

export const TRIAL_STAGE: Record<TrialStage, { label: string; tone: Tone }> = {
  no_trial: { label: 'No trial booked', tone: 'neutral' },
  booked: { label: 'Trial booked', tone: 'info' },
  follow_up: { label: 'Follow up', tone: 'warn' },
  not_converted: { label: 'Trial Not Converted', tone: 'bad' },
};

// Who can be messaged: the guardians when there are any (slot 1 and 2), otherwise the trial member's own number.
export function reminderOptions(t: TrialRow) {
  if (!t.guardian_phone) return [{ slot: 1, name: t.full_name, phone: t.phone, toGuardian: false }];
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
