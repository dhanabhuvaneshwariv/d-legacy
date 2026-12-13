import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';

import { EnrolBatches, type Registration } from '@/components/enrol-batches';
import {
    EMPTY_STUDENT,
    findPhoneMatches,
    SharedPhoneNotice,
    StudentFields,
    validateStudent,
    type PhoneMatch,
    type StudentValues,
} from '@/components/student-form';
import { Button, ErrorText, Muted, Spinner } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { dayLabel, studioToday } from '@/lib/format';
import { isKidDob, lookupGuardian, type Sibling } from '@/lib/guardians';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { hasUpcomingTrial, TRIAL_COLUMNS, type TrialRow } from '@/lib/trials';

// Children already at the studio who share one of these guardian numbers: they can pay as a brother or sister.
async function siblingsByGuardianPhone(studioId: number, phones: string[]) {
  const found = await Promise.all(phones.map((phone) => lookupGuardian(studioId, phone)));
  const siblings = new Map<number, Sibling>();
  for (const c of found.flatMap((g) => g?.children ?? [])) {
    siblings.set(c.student_id, { student_id: c.student_id, student_number: c.student_number, student_name: c.student_name });
  }
  return [...siblings.values()].sort((a, b) => a.student_number - b.student_number);
}

// Registration (or converting a trial member) is saved only with the first payment, on the enrol steps that follow.
// Leaving before then saves nothing.
export default function NewStudent() {
  // `leadId` turns this into converting a trial member (or restoring a Trial Not Converted one).
  const { leadId } = useLocalSearchParams<{ leadId?: string }>();
  const studioId = useStudioId();
  const [values, setValues] = useState<StudentValues>(EMPTY_STUDENT);
  const [lead, setLead] = useState<TrialRow | null>(null);
  const [loading, setLoading] = useState(leadId !== undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sharedWith, setSharedWith] = useState<PhoneMatch[] | null>(null);
  const [registration, setRegistration] = useState<Registration | null>(null);

  useEffect(() => {
    if (leadId === undefined) return;
    supabase
      .from('trial_overview')
      .select(TRIAL_COLUMNS)
      .eq('lead_id', Number(leadId))
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else if (!data) setError('This person is already a student or could not be found.');
        else {
          const t = data as TrialRow;
          setLead(t);
          setValues({
            ...EMPTY_STUDENT,
            name: t.full_name,
            dob: t.date_of_birth ?? '',
            phone: t.phone ?? '',
            email: t.email ?? '',
            guardians: [
              { name: t.guardian_name ?? '', phone: t.guardian_phone ?? '' },
              { name: t.guardian2_name ?? '', phone: t.guardian2_phone ?? '' },
            ],
          });
        }
        setLoading(false);
      });
  }, [leadId]);

  async function next() {
    setError(null);
    const result = validateStudent(values);
    if ('error' in result) return setError(result.error);

    setBusy(true);
    try {
      if (sharedWith === null) {
        const { matches, error } = await findPhoneMatches(studioId, result.row.phone, null);
        if (error) return setError(error);
        if (matches.length) return setSharedWith(matches);
      }

      if (lead && hasUpcomingTrial(lead, studioToday())) {
        const ok = await confirmAction(
          'Cancel the upcoming trial?',
          `${lead.full_name}'s trial on ${dayLabel(lead.trial_date!)} will be cancelled once they are enrolled, because they will attend as a student.`,
          'Continue',
        );
        if (!ok) return;
      }

      const isKid = isKidDob(result.row.date_of_birth) === true;
      const siblings = isKid ? await siblingsByGuardianPhone(studioId, (result.row.guardians ?? []).map((g) => g.phone)) : [];
      setRegistration({ row: result.row, leadId: lead?.lead_id ?? null, isKid, siblings, onBack: () => setRegistration(null) });
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (registration) return <EnrolBatches registration={registration} />;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: lead ? 'Convert to student' : 'New student' }} />
      {lead && (
        <Muted>
          {lead.date_of_birth ? '' : `Date of birth is needed to make ${lead.full_name} a student. `}Their trial attendance stays separate.
        </Muted>
      )}
      {lead?.phone && <Muted>Phone on the trial: {lead.phone}</Muted>}
      <StudentFields
        studioId={studioId}
        values={values}
        onChange={(patch) => {
          setValues((v) => ({ ...v, ...patch }));
          setSharedWith(null);
        }}
      />
      <Muted>Next you choose the batches and record the payment. Nothing is saved until then.</Muted>
      {sharedWith && <SharedPhoneNotice matches={sharedWith} />}
      {error && <ErrorText>{error}</ErrorText>}
      <Button
        label={sharedWith ? 'Continue anyway' : 'Next: choose batches'}
        onPress={next}
        busy={busy}
        disabled={leadId !== undefined && !lead}
      />
    </ScrollView>
  );
}
