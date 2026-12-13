import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { CurrentMemberships, MembershipHistory } from '@/components/membership-history';
import { PaymentHistory } from '@/components/payment-history';
import { StudentAttendanceHistory } from '@/components/student-attendance-history';
import { Badge, Button, Card, Choices, ErrorText, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { compensationLine, fetchCompensationCredits } from '@/lib/compensation';
import { useCan, useCanAny } from '@/lib/permissions';
import { rupees, shortDate, statusInfo, studioToday } from '@/lib/format';
import { fetchGuardianLinks, type GuardianLink } from '@/lib/guardians';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Overview = {
  student_number: number;
  full_name: string;
  date_of_birth: string;
  phone: string | null;
  email: string | null;
  status: string;
  is_new: boolean;
  is_kid: boolean;
  age_years: number;
  outstanding_rupees: number;
  guardians: GuardianLink[];
};

async function fetchOverview(studentId: number) {
  const [s, o, g] = await Promise.all([
    supabase.from('students').select('student_number, full_name, date_of_birth, phone, email').eq('id', studentId).single(),
    supabase.from('student_overview').select('status, is_new, is_kid, age_years, outstanding_rupees').eq('id', studentId).single(),
    fetchGuardianLinks(studentId),
  ]);
  const failed = s.error?.message ?? o.error?.message ?? g.error;
  if (failed) return { data: null, error: { message: failed } };
  return { data: { ...(s.data as object), ...(o.data as object), guardians: g.data } as Overview, error: null };
}

type Tab = 'overview' | 'memberships' | 'payments' | 'attendance';

// Read-only: everything about one student. Changes (details, payments, renewals, cancelling) are made on the edit screen.
export default function StudentView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const studentId = Number(id);
  const { data, error } = useLoad(fetchOverview, studentId);
  const credits = useLoad(fetchCompensationCredits, studentId);
  const canEdit = useCan('edit_students');
  const canOpen = useCanAny('edit_students', 'sell', 'balance_payments', 'family_payments', 'pause_memberships', 'start_dates', 'cancel_memberships', 'void_payments');
  const [tab, setTab] = useState<Tab>('overview');

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Spinner />;

  const today = studioToday();
  const compensation = (credits.data ?? []).flatMap((c) => compensationLine(c, today) ?? []);

  const status = statusInfo(data.status);
  const newTag = statusInfo('new');
  const [primary, secondary] = data.guardians;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Stack.Screen options={{ title: `#${data.student_number} ${data.full_name}` }} />

      <Row>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {data.is_new && <Badge label={newTag.label} tone={newTag.tone} />}
          <Badge label={status.label} tone={status.tone} />
        </View>
        {canOpen && <Button label={canEdit ? 'Edit' : 'Payments & renewals'} variant="plain" onPress={() => router.push({ pathname: '/student/[id]', params: { id: String(studentId) } })} />}
      </Row>

      <Choices
        options={[
          { value: 'overview', label: 'Overview' },
          { value: 'memberships', label: 'Membership history' },
          { value: 'payments', label: 'Payments' },
          { value: 'attendance', label: 'Attendance' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'overview' && (
        <>
          <View style={{ marginHorizontal: -16 }}>
            <Card>
              <Title>Details</Title>
              <Muted>
                Born {shortDate(data.date_of_birth)} · {data.age_years} years
              </Muted>
              {data.is_kid ? (
                <>
                  {primary && <Muted>Primary guardian: {primary.guardian_name} · {primary.guardian_phone}</Muted>}
                  {secondary && <Muted>Secondary guardian: {secondary.guardian_name} · {secondary.guardian_phone}</Muted>}
                  {data.phone && <Muted>Own phone: {data.phone}</Muted>}
                </>
              ) : (
                data.phone && <Muted>Phone: {data.phone}</Muted>
              )}
              {data.email && <Muted>Email: {data.email}</Muted>}
              {data.outstanding_rupees > 0 && <Muted>Balance due: {rupees(data.outstanding_rupees)}</Muted>}
            </Card>
            {compensation.length > 0 && (
              <Card>
                <Title>Compensation</Title>
                {compensation.map((line) => (
                  <Muted key={line}>{line}</Muted>
                ))}
              </Card>
            )}
            {credits.error && <ErrorText>{credits.error}</ErrorText>}
          </View>
          <SectionHeader>Current memberships</SectionHeader>
          <CurrentMemberships studentId={studentId} />
        </>
      )}

      {tab === 'memberships' && <MembershipHistory studentId={studentId} />}
      {tab === 'payments' && <PaymentHistory studentId={studentId} readOnly onChanged={() => {}} />}
      {tab === 'attendance' && <StudentAttendanceHistory studentId={studentId} />}
    </ScrollView>
  );
}
