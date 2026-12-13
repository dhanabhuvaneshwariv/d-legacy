import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Badge, Button, Card, ErrorText, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { dayLabel, monthLabel, PAYMENT_METHODS, rupees, shortDate, studioToday } from '@/lib/format';
import {
  balanceLabel,
  fetchInstructorMonth,
  INSTRUCTOR_COLUMNS,
  payLabel,
  rateOn,
  registerLabel,
  type Instructor,
  type InstructorMonth,
  type PayRate,
  type RegisterStatus,
} from '@/lib/instructors';
import { useCan } from '@/lib/permissions';
import { useStudio } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

const PAGE = 15;

type Taken = { session_date: string; batches: { name: string } | null };
type Marked = { on_date: string; status: RegisterStatus };
type Paid = { id: number; for_month: string; salary_rupees: number; bonus_rupees: number; bonus_note: string | null; paid_on: string; method: string; voided_at: string | null; void_reason: string | null };
type Data = { instructor: Instructor; rates: PayRate[]; month: InstructorMonth | null; taken: Taken[]; register: Marked[]; payments: Paid[] };

async function fetchInstructor(instructorId: number) {
  const i = await supabase.from('instructors').select(`${INSTRUCTOR_COLUMNS}, studio_id`).eq('id', instructorId).single();
  if (i.error) return { data: null, error: i.error };
  const row = i.data as Instructor & { studio_id: number };
  const [r, m, t, a, p] = await Promise.all([
    supabase.from('instructor_pay_rates').select('id, pay_type, amount_rupees, effective_from').eq('instructor_id', instructorId),
    fetchInstructorMonth(row.studio_id, studioToday().slice(0, 7)),
    supabase.from('class_sessions').select('session_date, batches(name)').eq('instructor_id', instructorId).order('session_date', { ascending: false }).limit(200),
    supabase.from('instructor_attendance').select('on_date, status').eq('instructor_id', instructorId).order('on_date', { ascending: false }).limit(200),
    supabase
      .from('instructor_payments')
      .select('id, for_month, salary_rupees, bonus_rupees, bonus_note, paid_on, method, voided_at, void_reason')
      .eq('instructor_id', instructorId)
      .order('for_month', { ascending: false })
      .order('id', { ascending: false }),
  ]);
  const failed = r.error ?? m.error ?? t.error ?? a.error ?? p.error;
  if (failed) return { data: null, error: failed };
  return {
    data: {
      instructor: row,
      rates: r.data as PayRate[],
      month: (m.data ?? []).find((x) => x.instructor_id === instructorId) ?? null,
      taken: t.data as unknown as Taken[],
      register: a.data as Marked[],
      payments: p.data as Paid[],
    } as Data,
    error: null,
  };
}

const TONE: Record<RegisterStatus, 'good' | 'bad' | 'warn' | 'neutral'> = { present: 'good', absent: 'bad', leave: 'neutral', half_day: 'warn' };

// Read-only: everything about one instructor. Changes are made on the edit screen.
export default function InstructorView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const instructorId = Number(id);
  const { data, error } = useLoad(fetchInstructor, instructorId);
  const canManage = useCan('manage_instructors');
  const { studio } = useStudio();
  const seesPay = useCan('see_all_pay') || studio?.instructorId === instructorId;
  const [shownTaken, setShownTaken] = useState(PAGE);
  const [shownRegister, setShownRegister] = useState(PAGE);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Spinner />;
  const { instructor: i, month } = data;
  const current = rateOn(data.rates, studioToday());

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Stack.Screen options={{ title: i.full_name }} />
      <Row>
        <View style={{ flexDirection: 'row', gap: 6 }}>{!i.is_active && <Badge label="Archived" tone="neutral" />}</View>
        {canManage && <Button label="Edit" variant="plain" onPress={() => router.push({ pathname: '/instructor/[id]', params: { id: String(instructorId) } })} />}
      </Row>

      <View style={{ marginHorizontal: -16 }}>
        <Card>
          <Title>Details</Title>
          {i.phone && <Muted>Phone: {i.phone}</Muted>}
          {i.email && <Muted>Email: {i.email}</Muted>}
          {i.date_of_birth && <Muted>Born {shortDate(i.date_of_birth)}</Muted>}
          {i.styles && <Muted>Teaches: {i.styles}</Muted>}
          {i.joined_on && <Muted>Joined {shortDate(i.joined_on)}</Muted>}
          {seesPay && <Muted>{current ? `Pay: ${payLabel(current.pay_type, current.amount_rupees)}` : 'No pay rate set'}</Muted>}
        </Card>
        {seesPay && month && (
          <Card>
            <Title>This month</Title>
            <Muted>
              {month.sessions} {month.sessions === 1 ? 'class' : 'classes'} · Present {month.present} · Half day {month.half_day} · Leave {month.leave} ·
              Absent {month.absent}
            </Muted>
            {month.amount_due !== null && <Muted>Earned so far: {rupees(month.amount_due)}</Muted>}
            {month.due_total !== null && (
              <Muted>
                {month.payment_id !== null
                  ? `Paid ${rupees(month.salary_paid ?? 0)} · ${month.carried_forward ? balanceLabel(month.carried_forward) : 'settled'}`
                  : `Due ${rupees(month.due_total)} (not paid yet)`}
              </Muted>
            )}
          </Card>
        )}
      </View>

      <SectionHeader>Classes taken</SectionHeader>
      {data.taken.length === 0 ? (
        <Muted>No classes yet.</Muted>
      ) : (
        <View style={{ marginHorizontal: -16 }}>
          <Card>
            {data.taken.slice(0, shownTaken).map((t, n) => (
              <Row key={`${t.session_date}-${n}`}>
                <Muted>{dayLabel(t.session_date)} {t.session_date.slice(0, 4)}</Muted>
                <Muted>{t.batches?.name ?? ''}</Muted>
              </Row>
            ))}
            {shownTaken < data.taken.length && <Button label="Show more" variant="plain" onPress={() => setShownTaken((x) => x + PAGE)} />}
          </Card>
        </View>
      )}

      {seesPay && <SectionHeader>Salary payments</SectionHeader>}
      {!seesPay ? null : data.payments.length === 0 ? (
        <Muted>No payments yet. Record them from Manage → Instructors → Monthly report.</Muted>
      ) : (
        <View style={{ marginHorizontal: -16 }}>
          <Card>
            {data.payments.map((pm) => (
              <View key={pm.id} style={{ gap: 2 }}>
                <Row>
                  <Muted>
                    {monthLabel(pm.for_month.slice(0, 7))} · paid {shortDate(pm.paid_on)} · {PAYMENT_METHODS.find((x) => x.value === pm.method)?.label ?? pm.method}
                  </Muted>
                  <Title>{rupees(pm.salary_rupees + pm.bonus_rupees)}</Title>
                </Row>
                {pm.bonus_rupees > 0 && <Muted>Includes bonus {rupees(pm.bonus_rupees)}{pm.bonus_note ? ` · ${pm.bonus_note}` : ''}</Muted>}
                {pm.voided_at && <Badge label={`Voided: ${pm.void_reason}`} tone="neutral" />}
              </View>
            ))}
          </Card>
        </View>
      )}

      <SectionHeader>Attendance</SectionHeader>
      {data.register.length === 0 ? (
        <Muted>Not marked yet.</Muted>
      ) : (
        <View style={{ marginHorizontal: -16 }}>
          <Card>
            {data.register.slice(0, shownRegister).map((m) => (
              <Row key={m.on_date}>
                <Muted>{dayLabel(m.on_date)} {m.on_date.slice(0, 4)}</Muted>
                <Badge label={registerLabel(m.status)} tone={TONE[m.status]} />
              </Row>
            ))}
            {shownRegister < data.register.length && <Button label="Show more" variant="plain" onPress={() => setShownRegister((x) => x + PAGE)} />}
          </Card>
        </View>
      )}
    </ScrollView>
  );
}
