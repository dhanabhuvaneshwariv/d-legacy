import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';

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
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { hasUpcomingTrial, TRIAL_COLUMNS, type TrialRow } from '@/lib/trials';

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
            phone: t.phone,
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

  async function save() {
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
          `${lead.full_name}'s trial on ${dayLabel(lead.trial_date!)} will be cancelled, because they will attend as a student.`,
          'Convert',
        );
        if (!ok) return;
      }

      const { data, error } = lead
        ? await supabase.rpc('convert_lead_to_student', {
            p_lead_id: lead.lead_id,
            p_date_of_birth: result.row.date_of_birth,
            p_phone: result.row.phone,
            p_guardians: result.row.guardians,
            p_full_name: result.row.full_name,
            p_email: result.row.email,
          })
        : await supabase.rpc('create_student', {
            p_studio_id: studioId,
            p_full_name: result.row.full_name,
            p_date_of_birth: result.row.date_of_birth,
            p_phone: result.row.phone,
            p_email: result.row.email,
            p_guardians: result.row.guardians,
          });
      if (error) return setError(error.message);
      router.replace({ pathname: '/enroll/[studentId]', params: { studentId: String(data as number) } });
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: lead ? 'Convert to student' : 'New student' }} />
      {lead && <Muted>Date of birth is needed to make {lead.full_name} a student. Their trial attendance stays separate.</Muted>}
      {lead && <Muted>Phone on the trial: {lead.phone}</Muted>}
      <StudentFields
        studioId={studioId}
        values={values}
        onChange={(patch) => {
          setValues((v) => ({ ...v, ...patch }));
          setSharedWith(null);
        }}
      />
      {sharedWith && <SharedPhoneNotice matches={sharedWith} />}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={sharedWith ? 'Save anyway' : 'Save and enrol'} onPress={save} busy={busy} disabled={leadId !== undefined && !lead} />
    </ScrollView>
  );
}
