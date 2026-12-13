import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';

import { Button, Card, Choices, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { isValidIsoDate, monthLabel, PAYMENT_METHODS, rupees, studioToday, WHOLE_NUMBER } from '@/lib/format';
import { balanceLabel, EXCESS_CHOICES, fetchInstructorStatement, type ExcessAs, type StatementRow } from '@/lib/instructors';
import { supabase } from '@/lib/supabase';

// Recording one month's salary payment for an instructor: the salary paid, an optional bonus, and, when the salary is
// more than the amount due, whether the extra is a bonus or an advance. The database checks it all again.
export default function InstructorPayment() {
  const { instructorId, month } = useLocalSearchParams<{ instructorId: string; month: string }>();
  const [name, setName] = useState('');
  const [row, setRow] = useState<StatementRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [salary, setSalary] = useState<string | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [paidOn, setPaidOn] = useState(studioToday());
  const [reference, setReference] = useState('');
  const [bonus, setBonus] = useState('');
  const [bonusNote, setBonusNote] = useState('');
  const [excessAs, setExcessAs] = useState<ExcessAs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [i, s] = await Promise.all([
        supabase.from('instructors').select('full_name').eq('id', Number(instructorId)).single(),
        fetchInstructorStatement(Number(instructorId), `${month}-01`),
      ]);
      const failed = i.error ?? s.error;
      if (failed) return setError(failed.message);
      setName((i.data as { full_name: string }).full_name);
      setRow((s.data ?? []).find((r) => r.month.startsWith(month)) ?? null);
    })().finally(() => setLoading(false));
  }, [instructorId, month]);

  const due = row?.due ?? 0;
  const salaryText = salary ?? (due > 0 ? String(due) : '');
  const salaryValue = WHOLE_NUMBER.test(salaryText.trim()) ? Number(salaryText.trim()) : null;
  const bonusValue = bonus.trim() ? (WHOLE_NUMBER.test(bonus.trim()) ? Number(bonus.trim()) : null) : 0;
  const extra = salaryValue !== null && salaryValue > due ? salaryValue - due : 0;

  async function save() {
    setError(null);
    if (salaryValue === null) return setError('Salary paid must be whole rupees (0 if only a bonus).');
    if (bonusValue === null) return setError('Bonus must be whole rupees, or left empty.');
    if (salaryValue + bonusValue === 0) return setError('Enter the salary paid or a bonus.');
    if (method === null) return setError('Choose how they were paid.');
    if (!isValidIsoDate(paidOn)) return setError('Enter the payment date as YYYY-MM-DD.');
    if (paidOn > studioToday()) return setError('The payment date cannot be in the future.');
    if (extra > 0 && excessAs === null) return setError(`Choose whether the extra ${rupees(extra)} is a bonus or an advance.`);
    setBusy(true);
    const { error } = await supabase.rpc('record_instructor_payment', {
      p_instructor_id: Number(instructorId),
      p_for_month: `${month}-01`,
      p_salary_rupees: salaryValue,
      p_method: method,
      p_paid_on: paidOn,
      p_bonus_rupees: bonusValue,
      p_bonus_note: bonusNote.trim() || null,
      p_reference: reference.trim() || null,
      p_excess_as: extra > 0 ? excessAs : null,
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.back();
  }

  if (loading) return <Spinner />;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: name ? `Pay ${name}` : 'Record payment' }} />
      <Title>{monthLabel(month)}</Title>
      {row && (
        <Card>
          <Row><Muted>Brought forward</Muted><Title>{rupees(row.brought_forward)}</Title></Row>
          <Row><Muted>Earned this month</Muted><Title>{rupees(row.earned)}</Title></Row>
          <Row><Muted>Due</Muted><Title>{rupees(row.due)}</Title></Row>
        </Card>
      )}

      <SectionHeader>Salary</SectionHeader>
      <Field label="Salary paid (₹)" value={salaryText} onChangeText={setSalary} keyboardType="number-pad" />
      {extra > 0 && (
        <>
          <Muted>That is {rupees(extra)} more than due. The extra is:</Muted>
          <Choices options={EXCESS_CHOICES} value={excessAs} onChange={setExcessAs} />
        </>
      )}
      {salaryValue !== null && extra === 0 && due - salaryValue > 0 && <Muted>{balanceLabel(due - salaryValue)} into next month.</Muted>}
      <Choices options={PAYMENT_METHODS} value={method} onChange={setMethod} />
      <Field label="Paid on" value={paidOn} onChangeText={setPaidOn} placeholder="YYYY-MM-DD" />
      <Field label="Reference" value={reference} onChangeText={setReference} placeholder="Optional, e.g. UPI ref" />

      <SectionHeader>Bonus</SectionHeader>
      <Muted>Optional. A bonus is paid on top and never changes the balance.</Muted>
      <Field label="Bonus (₹)" value={bonus} onChangeText={setBonus} placeholder="0" keyboardType="number-pad" />
      {!!bonus.trim() && <Field label="Bonus note" value={bonusNote} onChangeText={setBonusNote} placeholder="e.g. extra classes" />}

      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Record payment" onPress={save} busy={busy} />
    </ScrollView>
  );
}
