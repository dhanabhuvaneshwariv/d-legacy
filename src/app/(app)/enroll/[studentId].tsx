import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { EnrolBatches, loadStudent, loadStudioOptions, type EnrolStudent, type StudioOptions } from '@/components/enrol-batches';
import { guardianChoices, PayerChoice, payerArgs, type PayerValue } from '@/components/payer-choice';
import { Button, Card, Choices, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { batchFitsAge, wrongAgeReason } from '@/lib/batch-age';
import { addDays, isValidIsoDate, PAYMENT_METHODS, rupees, studioToday, WHOLE_NUMBER as WHOLE } from '@/lib/format';
import { usePayer } from '@/lib/guardians';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';

type Renewal = { id: number; batchId: number; batchName: string };

export default function Enrol() {
  // `renew` is the id of the membership being renewed; the batch is then fixed to that membership's batch.
  // `restore` brings an archived student back with a new membership and payment.
  const { studentId, renew, restore } = useLocalSearchParams<{ studentId: string; renew?: string; restore?: string }>();
  if (renew) return <Renew studentId={Number(studentId)} renewId={Number(renew)} />;
  return <EnrolBatches studentId={Number(studentId)} restore={restore === '1'} />;
}

// ---------------------------------------------------------------------
// Renewal: one batch, the same as the membership being renewed.
// ---------------------------------------------------------------------

function Renew({ studentId, renewId }: { studentId: number; renewId: number }) {
  const studioId = useStudioId();
  const payer = usePayer(studentId);
  const [payerId, setPayerId] = useState<PayerValue | null>(null);
  const [student, setStudent] = useState<EnrolStudent | null>(null);
  const [options, setOptions] = useState<StudioOptions | null>(null);
  const [renewal, setRenewal] = useState<Renewal | null>(null);
  const [loading, setLoading] = useState(true);

  const [durationId, setDurationId] = useState<number | null>(null);
  const [discount, setDiscount] = useState('');
  // null means "pay the full amount due", so changing duration or discount keeps it in sync.
  const [paid, setPaid] = useState<string | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [startNow, setStartNow] = useState(true);
  const [startDate, setStartDate] = useState(studioToday());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [loaded, s] = await Promise.all([loadStudioOptions(studioId), loadStudent(studentId)]);
      if ('error' in loaded) return setError(loaded.error);
      if (s.error || !s.data) return setError(s.error ?? 'Student not found.');
      setOptions(loaded.data);
      setStudent(s.data);

      const [m, mb] = await Promise.all([
        supabase.from('memberships').select('id, student_id, duration_days, end_date').eq('id', renewId).single(),
        supabase.from('membership_batches').select('batch_id').eq('membership_id', renewId),
      ]);
      const renewFailed = m.error ?? mb.error;
      if (renewFailed) return setError(renewFailed.message);
      const prev = m.data as { id: number; student_id: number; duration_days: number; end_date: string };
      const links = mb.data as { batch_id: number }[];
      if (prev.student_id !== studentId || links.length !== 1) return setError('This membership cannot be renewed here.');
      const renewBatchId = links[0].batch_id;
      const nb = await supabase.from('batches').select('name').eq('id', renewBatchId).single();
      if (nb.error) return setError(nb.error.message);
      setRenewal({ id: prev.id, batchId: renewBatchId, batchName: (nb.data as { name: string }).name });
      const sameLength = loaded.data.durations.find(
        (x) => x.days === prev.duration_days && loaded.data.prices.some((r) => r.batch_id === renewBatchId && r.duration_id === x.id),
      );
      setDurationId(sameLength?.id ?? null);
      const today = studioToday();
      // Still running: continue without a gap. Already expired: start today (editable).
      setStartDate(prev.end_date >= today ? addDays(prev.end_date, 1) : today);
    })().finally(() => setLoading(false));
  }, [studentId, studioId, renewId]);

  const batch = renewal ? options?.batches.find((b) => b.id === renewal.batchId) : undefined;
  // A batch is for one age group; a student who is now in the other one cannot renew it. The database refuses it too.
  const wrongAge = !!batch && !!student && !batchFitsAge(batch, student.is_kid);
  const batchId = batch && !wrongAge ? batch.id : null;

  const offered = (options?.durations ?? []).filter((d) => options?.prices.some((p) => p.batch_id === batchId && p.duration_id === d.id));
  const price = options?.prices.find((p) => p.batch_id === batchId && p.duration_id === durationId)?.price_rupees ?? null;
  const discountValue = discount.trim() ? Number(discount) : 0;
  const due = price !== null && WHOLE.test(String(discountValue)) ? price - discountValue : null;
  const paidText = paid ?? (due !== null && due > 0 ? String(due) : '');
  const paidValue = WHOLE.test(paidText) ? Number(paidText) : null;
  const fullyPaid = due !== null && paidValue === due;
  const activate = fullyPaid || startNow;

  async function save() {
    setError(null);
    if (batchId === null) return setError('This membership cannot be renewed.');
    if (durationId === null || price === null) return setError('Choose a duration.');
    if (discount.trim() && !WHOLE.test(discount.trim())) return setError('Discount must be whole rupees.');
    if (due === null || due <= 0) return setError('Discount must be less than the price.');
    if (paidValue === null || paidValue < 1) return setError('Amount paid now must be at least ₹1.');
    if (paidValue > due) return setError(`Amount paid now cannot be more than ${rupees(due)}.`);
    if (method === null) return setError('Choose how they paid.');
    if (payer === null) return setError('Still loading, try again in a moment.');
    if (payer.isKid && payerId === null) return setError('Choose who paid.');
    if (activate && !isValidIsoDate(startDate)) return setError('Enter the start date as YYYY-MM-DD.');

    setBusy(true);
    const { error } = await supabase.rpc('create_membership', {
      p_student_id: studentId,
      p_duration_id: durationId,
      p_payment_rupees: paidValue,
      p_payment_method: method,
      p_batch_id: batchId,
      p_discount_rupees: discountValue,
      p_activate: activate,
      p_start_date: activate ? startDate : null,
      p_reference: reference.trim() || null,
      p_renewed_from: renewal?.id ?? null,
      ...payerArgs(payer.isKid ? payerId : null),
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.back();
  }

  if (loading) return <Spinner />;

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: student ? `Renew #${student.student_number} ${student.full_name}` : 'Renew' }} />

      <SectionHeader>Batch</SectionHeader>
      {renewal && batchId !== null ? (
        <Title>{renewal.batchName}</Title>
      ) : renewal && wrongAge ? (
        <Muted>
          {batch && wrongAgeReason(batch)} {student?.full_name} is {student?.is_kid ? 'below 20' : '20 or above'}, so it can&apos;t be renewed.
          Enrol them in {student?.is_kid ? 'a Kids' : 'an Adults'} or All batch instead.
        </Muted>
      ) : (
        renewal && <Muted>{renewal.batchName} is archived or has no price, so it can&apos;t be renewed.</Muted>
      )}

      {batchId !== null && (
        <>
          <SectionHeader>Duration</SectionHeader>
          <Choices
            options={offered.map((d) => ({
              value: d.id,
              label: `${d.label} · ${rupees(options!.prices.find((p) => p.batch_id === batchId && p.duration_id === d.id)!.price_rupees)}`,
            }))}
            value={durationId}
            onChange={(v) => {
              setDurationId(v);
              setPaid(null);
            }}
          />
        </>
      )}

      {price !== null && (
        <>
          <SectionHeader>Payment</SectionHeader>
          <Field
            label="Discount (₹)"
            value={discount}
            onChangeText={(v) => {
              setDiscount(v);
              setPaid(null);
            }}
            placeholder="0"
            keyboardType="number-pad"
          />
          <Card>
            <Row><Muted>Price</Muted><Title>{rupees(price)}</Title></Row>
            <Row><Muted>Amount due</Muted><Title>{due !== null && due > 0 ? rupees(due) : '—'}</Title></Row>
          </Card>
          <Field label="Paid now (₹)" value={paidText} onChangeText={setPaid} keyboardType="number-pad" />
          <Choices options={PAYMENT_METHODS} value={method} onChange={setMethod} />
          {payer?.isKid && (
            <PayerChoice
              guardians={guardianChoices(payer.guardians)}
              siblings={payer.siblings}
              studentName={student?.full_name ?? 'The student'}
              value={payerId}
              onChange={setPayerId}
            />
          )}
          <Field label="Reference" value={reference} onChangeText={setReference} placeholder="Optional, e.g. UPI ref" />

          <SectionHeader>Start</SectionHeader>
          {!fullyPaid && (
            <Choices
              options={[
                { value: 'now', label: 'Start now' },
                { value: 'later', label: 'Start when fully paid' },
              ]}
              value={startNow ? 'now' : 'later'}
              onChange={(v) => setStartNow(v === 'now')}
            />
          )}
          {activate ? (
            <Field label="Start date" value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />
          ) : (
            <Muted>The membership waits until the balance is paid; you set the start date then.</Muted>
          )}
        </>
      )}

      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Renew membership" onPress={save} busy={busy} disabled={price === null} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14, paddingBottom: 40 },
});
