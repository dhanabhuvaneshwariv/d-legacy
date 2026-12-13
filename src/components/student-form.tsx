import { useState } from 'react';

import { Field, Muted, SectionHeader } from '@/components/ui';
import { ageOn, isValidIsoDate, normalizePhone, PHONE, studioToday } from '@/lib/format';
import { isKidDob, lookupGuardian, validateGuardians, type GuardianInput, type GuardianLink } from '@/lib/guardians';
import { supabase } from '@/lib/supabase';

type GuardianValues = { name: string; phone: string };

export type StudentValues = {
  name: string;
  dob: string;
  phone: string;
  email: string;
  guardians: [GuardianValues, GuardianValues];
};

const NO_GUARDIAN: GuardianValues = { name: '', phone: '' };

export const EMPTY_STUDENT: StudentValues = { name: '', dob: '', phone: '', email: '', guardians: [NO_GUARDIAN, NO_GUARDIAN] };

// What create_student / update_student take; guardians is null for an adult (their stored guardians stay untouched).
export type StudentRow = {
  full_name: string;
  date_of_birth: string;
  phone: string | null;
  email: string | null;
  guardians: GuardianInput[] | null;
};

export function toValues(
  row: { full_name: string; date_of_birth: string; phone: string | null; email: string | null },
  links: Pick<GuardianLink, 'slot' | 'guardian_name' | 'guardian_phone'>[],
): StudentValues {
  const at = (slot: number): GuardianValues => {
    const l = links.find((x) => x.slot === slot);
    return l ? { name: l.guardian_name, phone: l.guardian_phone } : NO_GUARDIAN;
  };
  return { name: row.full_name, dob: row.date_of_birth, phone: row.phone ?? '', email: row.email ?? '', guardians: [at(1), at(2)] };
}

// `who` only changes the wording, e.g. 'trial member' when booking a trial.
export function validateStudent(v: StudentValues, who = 'student'): { error: string } | { row: StudentRow } {
  if (!v.name.trim()) return { error: `Enter the ${who}’s name.` };
  if (!isValidIsoDate(v.dob)) return { error: 'Enter date of birth as YYYY-MM-DD, e.g. 2015-06-21.' };
  if (v.dob > studioToday()) return { error: 'Date of birth cannot be in the future.' };

  const base = { full_name: v.name.trim(), date_of_birth: v.dob, email: v.email.trim() || null };
  // Under 20: guardians are required and their own phone is an optional extra.
  if (isKidDob(v.dob)) {
    const result = validateGuardians(v.guardians);
    if ('error' in result) return result;
    const ownPhone = normalizePhone(v.phone);
    if (ownPhone && !PHONE.test(ownPhone)) return { error: 'Their own phone: enter 10 digits, or +country code and number.' };
    return { row: { ...base, phone: ownPhone, guardians: result.guardians } };
  }

  const phone = normalizePhone(v.phone);
  if (!phone) return { error: `Enter the ${who}’s phone.` };
  if (!PHONE.test(phone)) return { error: `${who[0].toUpperCase()}${who.slice(1)} phone: enter 10 digits, or +country code and number.` };
  return { row: { ...base, phone, guardians: null } };
}

export type PhoneMatch = { id: number; student_number: number; full_name: string };

// Adults may share a number, so callers only warn and ask for a second tap. Guardians are shared on purpose and not checked.
export async function findPhoneMatches(studioId: number, phone: string | null, excludeId: number | null) {
  if (!phone) return { matches: [], error: null };
  const { data, error } = await supabase.from('students').select('id, student_number, full_name').eq('studio_id', studioId).eq('phone', phone);
  if (error) return { matches: [], error: error.message };
  return { matches: (data as PhoneMatch[]).filter((m) => m.id !== excludeId), error: null };
}

export function SharedPhoneNotice({ matches }: { matches: PhoneMatch[] }) {
  return (
    <Muted>
      This phone is already used by {matches.map((m) => `#${m.student_number} ${m.full_name}`).join(', ')}. If that is right, tap the
      button again to continue.
    </Muted>
  );
}

function GuardianFields({
  index,
  value,
  onChange,
  studioId,
  studentId,
}: {
  index: 0 | 1;
  value: GuardianValues;
  onChange: (patch: Partial<GuardianValues>) => void;
  studioId: number;
  studentId: number | null;
}) {
  const [note, setNote] = useState<string | null>(null);
  const label = index === 0 ? 'Primary guardian' : 'Secondary guardian';

  // A number already saved for a sibling is one guardian: show their saved name, which can be corrected for everyone.
  async function recognise() {
    const phone = normalizePhone(value.phone);
    if (!phone || !PHONE.test(phone)) return setNote(null);
    const found = await lookupGuardian(studioId, phone);
    if (!found) return setNote(null);
    onChange({ name: found.name });
    const others = found.children.filter((c) => c.student_id !== studentId);
    setNote(
      `Saved guardian${others.length ? `, also guardian of ${others.map((c) => `#${c.student_number} ${c.student_name}`).join(', ')}` : ''}. Editing the name changes it for everyone.`,
    );
  }

  return (
    <>
      <Field
        label={`${label} phone${index === 1 ? ' (optional)' : ''}`}
        value={value.phone}
        onChangeText={(phone) => {
          onChange({ phone });
          setNote(null);
        }}
        onEndEditing={recognise}
        placeholder="10 digits"
        keyboardType="phone-pad"
      />
      <Field label={`${label} name${index === 1 ? ' (optional)' : ''}`} value={value.name} onChangeText={(name) => onChange({ name })} />
      {note && <Muted>{note}</Muted>}
    </>
  );
}

// Someone under 20 gets guardians plus their own phone as an optional extra; 20 and over gets their own phone.
export function StudentFields({
  values,
  onChange,
  studioId,
  studentId = null,
}: {
  values: StudentValues;
  onChange: (patch: Partial<StudentValues>) => void;
  studioId: number;
  studentId?: number | null;
}) {
  const kid = isKidDob(values.dob);
  const today = studioToday();

  function setGuardian(i: 0 | 1, patch: Partial<GuardianValues>) {
    const next: [GuardianValues, GuardianValues] = [values.guardians[0], values.guardians[1]];
    next[i] = { ...next[i], ...patch };
    onChange({ guardians: next });
  }

  return (
    <>
      <Field label="Full name" value={values.name} onChangeText={(name) => onChange({ name })} />
      <Field label="Date of birth" value={values.dob} onChangeText={(dob) => onChange({ dob })} placeholder="YYYY-MM-DD" />

      {kid === null && <Muted>Enter the date of birth to choose the contact details needed.</Muted>}
      {kid !== null && values.dob <= today && (
        <Muted>
          Age {ageOn(values.dob, today)}
          {kid ? ' · guardian details needed' : ''}
        </Muted>
      )}

      {kid === true && (
        <>
          <SectionHeader>Guardians</SectionHeader>
          <Muted>A child needs at least one guardian, up to two. They are used for payments and renewal reminders.</Muted>
          <GuardianFields index={0} value={values.guardians[0]} onChange={(p) => setGuardian(0, p)} studioId={studioId} studentId={studentId} />
          <GuardianFields index={1} value={values.guardians[1]} onChange={(p) => setGuardian(1, p)} studioId={studioId} studentId={studentId} />
          <Field
            label="Their own phone (optional)"
            value={values.phone}
            onChangeText={(phone) => onChange({ phone })}
            placeholder="10 digits"
            keyboardType="phone-pad"
          />
        </>
      )}

      {kid === false && (
        <>
          <SectionHeader>Contact</SectionHeader>
          <Field label="Phone" value={values.phone} onChangeText={(phone) => onChange({ phone })} placeholder="10 digits" keyboardType="phone-pad" />
        </>
      )}

      {kid !== null && (
        <Field
          label="Email"
          value={values.email}
          onChangeText={(email) => onChange({ email })}
          placeholder="Optional"
          autoCapitalize="none"
          keyboardType="email-address"
        />
      )}
    </>
  );
}
