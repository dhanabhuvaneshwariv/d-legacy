import { router, Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { guardianChoices, PayerChoice, payerArgs, registrationPayerArgs, type PayerValue } from '@/components/payer-choice';
import type { StudentRow } from '@/components/student-form';
import { Button, Card, Choices, ErrorText, Field, Muted, MultiChoices, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { ageGroupNote, batchFitsAge, type AgeGroup } from '@/lib/batch-age';
import { isValidIsoDate, PAYMENT_METHODS, rupees, studioToday, WHOLE_NUMBER as WHOLE } from '@/lib/format';
import { usePayer, type Sibling } from '@/lib/guardians';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';

export type EnrolStudent = { id: number; student_number: number; full_name: string; is_kid: boolean };
export type EnrolBatch = { id: number; name: string; age_group: AgeGroup };
export type EnrolDuration = { id: number; label: string; days: number };
export type EnrolPrice = { batch_id: number; duration_id: number; price_rupees: number };
export type StudioOptions = { batches: EnrolBatch[]; durations: EnrolDuration[]; prices: EnrolPrice[] };

export async function loadStudent(studentId: number) {
  const { data, error } = await supabase.from('student_overview').select('id, student_number, full_name, is_kid').eq('id', studentId).single();
  return { data: data as EnrolStudent | null, error: error?.message ?? null };
}

// The active batches that have at least one price, with the durations and prices on offer.
export async function loadStudioOptions(studioId: number): Promise<{ data: StudioOptions } | { error: string }> {
  const [b, d, p] = await Promise.all([
    supabase.from('batches').select('id, name, age_group').eq('studio_id', studioId).eq('is_active', true).order('name'),
    supabase.from('durations').select('id, label, days').eq('studio_id', studioId).eq('is_active', true).order('days'),
    supabase.from('batch_prices').select('batch_id, duration_id, price_rupees').eq('studio_id', studioId),
  ]);
  const failed = b.error ?? d.error ?? p.error;
  if (failed) return { error: failed.message };
  const prices = p.data as EnrolPrice[];
  return {
    data: {
      batches: (b.data as EnrolBatch[]).filter((x) => prices.some((r) => r.batch_id === x.id)),
      durations: d.data as EnrolDuration[],
      prices,
    },
  };
}

// A student who is not saved yet. They are created (or converted from a trial member) only together with their
// first payment, so leaving before paying saves nothing.
export type Registration = {
  row: StudentRow;
  leadId: number | null;
  isKid: boolean;
  // Current children under 20 who share one of the typed guardians' phone numbers.
  siblings: Sibling[];
  onBack: () => void;
};

type Plan = { durationId: number | null; discount: string; paid: string | null; startNow: boolean; startDate: string };

// New memberships: step 1 picks the batches and a duration for each, step 2 takes the payment for each batch.
// `restore` brings an archived student back together with the new membership and its payment (restore_student).
export function EnrolBatches(props: { studentId: number; restore?: boolean } | { registration: Registration }) {
  const registration = 'registration' in props ? props.registration : null;
  const studentId = 'studentId' in props ? props.studentId : null;
  const restore = 'studentId' in props && props.restore === true;
  const studioId = useStudioId();
  const savedPayer = usePayer(studentId);
  const today = studioToday();
  const [student, setStudent] = useState<Pick<EnrolStudent, 'full_name' | 'is_kid'> & { student_number: number | null } | null>(
    registration ? { full_name: registration.row.full_name, is_kid: registration.isKid, student_number: null } : null,
  );
  const [options, setOptions] = useState<StudioOptions | null>(null);
  // Batches the student already has a running, upcoming, paused or unpaid membership in.
  const [current, setCurrent] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);

  const [step, setStep] = useState<'choose' | 'pay'>('choose');
  const [selected, setSelected] = useState<number[]>([]);
  const [plans, setPlans] = useState<Record<number, Plan>>({});
  const [method, setMethod] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [payerId, setPayerId] = useState<PayerValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const loaded = await loadStudioOptions(studioId);
      if ('error' in loaded) return setError(loaded.error);
      setOptions(loaded.data);
      if (studentId === null) return;
      const s = await loadStudent(studentId);
      if (s.error || !s.data) return setError(s.error ?? 'Student not found.');
      setStudent(s.data);
      const m = await supabase
        .from('membership_overview')
        .select('id')
        .eq('student_id', studentId)
        .in('status', ['active', 'expiring_soon', 'expires_today', 'upcoming', 'paused', 'awaiting_activation']);
      if (m.error || !m.data.length) return;
      const mb = await supabase.from('membership_batches').select('batch_id').in('membership_id', (m.data as { id: number }[]).map((x) => x.id));
      if (!mb.error) setCurrent(new Set((mb.data as { batch_id: number }[]).map((x) => x.batch_id)));
    })().finally(() => setLoading(false));
  }, [studentId, studioId]);

  // Who can pay: a saved child's guardians and siblings, or a new child's typed guardians (by slot) and siblings.
  const payer = registration
    ? {
        isKid: registration.isKid,
        guardians: (registration.row.guardians ?? []).map((g, i) => ({ value: `slot:${i + 1}`, label: `${g.name} (${g.phone})` })),
        siblings: registration.siblings,
      }
    : savedPayer && { isKid: savedPayer.isKid, guardians: guardianChoices(savedPayer.guardians), siblings: savedPayer.siblings };

  const offered = useMemo(() => (options?.batches ?? []).filter((b) => student !== null && batchFitsAge(b, student.is_kid)), [options, student]);

  const batchName = (id: number) => options?.batches.find((b) => b.id === id)?.name ?? `Batch ${id}`;
  const priceOf = (batchId: number, durationId: number | null) =>
    options?.prices.find((p) => p.batch_id === batchId && p.duration_id === durationId)?.price_rupees ?? null;
  const durationsFor = (batchId: number) => (options?.durations ?? []).filter((d) => priceOf(batchId, d.id) !== null);
  const planOf = (batchId: number): Plan => plans[batchId] ?? { durationId: null, discount: '', paid: null, startNow: true, startDate: today };
  const patchPlan = (batchId: number, patch: Partial<Plan>) => setPlans((p) => ({ ...p, [batchId]: { ...planOf(batchId), ...patch } }));

  // The same rules as a single enrolment, applied to each batch: fully paid always starts; part-paid starts now or waits.
  function figures(batchId: number) {
    const plan = planOf(batchId);
    const price = priceOf(batchId, plan.durationId);
    const discountText = plan.discount.trim();
    const discount = discountText ? (WHOLE.test(discountText) ? Number(discountText) : null) : 0;
    const due = price !== null && discount !== null ? price - discount : null;
    const paidText = plan.paid ?? (due !== null && due > 0 ? String(due) : '');
    const paid = WHOLE.test(paidText.trim()) ? Number(paidText.trim()) : null;
    const fullyPaid = due !== null && paid === due;
    return { price, discount, due, paidText, paid, fullyPaid, activate: fullyPaid || plan.startNow };
  }

  function toggle(batchId: number) {
    setError(null);
    setSelected((s) => (s.includes(batchId) ? s.filter((x) => x !== batchId) : [...s, batchId]));
  }

  const listTotal = selected.reduce((sum, id) => sum + (priceOf(id, planOf(id).durationId) ?? 0), 0);
  const dueTotal = selected.reduce((sum, id) => sum + Math.max(figures(id).due ?? 0, 0), 0);
  const paidTotal = selected.reduce((sum, id) => sum + (figures(id).paid ?? 0), 0);

  function next() {
    setError(null);
    if (selected.length === 0) return setError('Choose at least one batch.');
    const missing = selected.find((id) => planOf(id).durationId === null);
    if (missing !== undefined) return setError(`Choose a duration for ${batchName(missing)}.`);
    setStep('pay');
  }

  async function save() {
    setError(null);
    const lines: Record<string, unknown>[] = [];
    for (const id of selected) {
      const name = batchName(id);
      const plan = planOf(id);
      const f = figures(id);
      if (plan.durationId === null || f.price === null) return setError(`${name}: choose a duration.`);
      if (f.discount === null) return setError(`${name}: discount must be whole rupees.`);
      if (f.due === null || f.due <= 0) return setError(`${name}: discount must be less than the price.`);
      if (f.paid === null || f.paid < 1) return setError(`${name}: amount paid must be at least ₹1.`);
      if (f.paid > f.due) return setError(`${name}: amount paid cannot be more than ${rupees(f.due)}.`);
      if (f.activate && !isValidIsoDate(plan.startDate)) return setError(`${name}: enter the start date as YYYY-MM-DD.`);
      lines.push({
        batch_id: id,
        duration_id: plan.durationId,
        discount_rupees: f.discount,
        amount_rupees: f.paid,
        activate: f.activate,
        start_date: f.activate ? plan.startDate : null,
      });
    }
    if (method === null) return setError('Choose how they paid.');
    if (payer === null) return setError('Still loading, try again in a moment.');
    if (payer.isKid && payerId === null) return setError('Choose who paid.');

    setBusy(true);
    const { error } = registration
      ? await supabase.rpc('register_student', {
          p_studio_id: studioId,
          p_full_name: registration.row.full_name,
          p_date_of_birth: registration.row.date_of_birth,
          p_phone: registration.row.phone,
          p_email: registration.row.email,
          p_guardians: registration.row.guardians,
          p_lead_id: registration.leadId,
          p_method: method,
          p_total_rupees: paidTotal,
          p_lines: lines,
          ...registrationPayerArgs(payer.isKid ? payerId : null),
          p_reference: reference.trim() || null,
        })
      : await supabase.rpc(restore ? 'restore_student' : 'enrol_student', {
          p_student_id: studentId,
          p_method: method,
          p_total_rupees: paidTotal,
          p_lines: lines,
          ...payerArgs(payer.isKid ? payerId : null),
          p_reference: reference.trim() || null,
        });
    setBusy(false);
    if (error) return setError(error.message);
    router.back();
  }

  if (loading) return <Spinner />;
  if (!options || !student) return <ErrorText>{error ?? 'Student not found.'}</ErrorText>;

  const title = `${restore ? 'Restore' : 'Enrol'} ${student.student_number === null ? '' : `#${student.student_number} `}${student.full_name}`;

  if (step === 'choose') {
    return (
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Stack.Screen options={{ title }} />
        {registration && <Muted>Nothing is saved until the payment is recorded on the next step.</Muted>}
        {restore && (
          <Muted>{student.full_name} has no running membership, so restoring needs a new one. Nothing is saved until the payment is recorded.</Muted>
        )}
        <SectionHeader>Batches</SectionHeader>
        {offered.length === 0 ? (
          <Muted>No active batch for this age group has a price yet. Add one in the Batches tab first.</Muted>
        ) : (
          <>
            <Muted>Choose one or more batches. Each one becomes its own membership.</Muted>
            <MultiChoices
              options={offered.map((b) => ({ value: b.id, label: current.has(b.id) ? `${b.name} · already enrolled` : b.name }))}
              values={selected}
              onToggle={toggle}
            />
          </>
        )}
        <Muted>{ageGroupNote(student.is_kid)}</Muted>

        {selected.length > 0 && (
          <View style={styles.cards}>
            {selected.map((id) => (
              <Card key={id}>
                <Title>{batchName(id)}</Title>
                {current.has(id) && <Muted>Already has a membership in this batch; new dates must not overlap it.</Muted>}
                <Choices
                  options={durationsFor(id).map((d) => ({ value: d.id, label: `${d.label} · ${rupees(priceOf(id, d.id)!)}` }))}
                  value={planOf(id).durationId}
                  onChange={(v) => patchPlan(id, { durationId: v, paid: null })}
                />
              </Card>
            ))}
          </View>
        )}

        {selected.length > 0 && (
          <Card>
            <Row>
              <Muted>{selected.length} {selected.length === 1 ? 'batch' : 'batches'}</Muted>
              <Title>{rupees(listTotal)}</Title>
            </Row>
            <Muted>Discounts and payment are on the next step.</Muted>
          </Card>
        )}

        {error && <ErrorText>{error}</ErrorText>}
        <Button label="Next: payment" onPress={next} disabled={selected.length === 0} />
        {registration && <Button label="Back to details" variant="plain" onPress={registration.onBack} />}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title }} />
      <SectionHeader>Each batch</SectionHeader>
      <View style={styles.cards}>
        {selected.map((id) => {
          const plan = planOf(id);
          const f = figures(id);
          const duration = options.durations.find((d) => d.id === plan.durationId);
          return (
            <Card key={id}>
              <Title>
                {batchName(id)} · {duration?.label}
              </Title>
              <Row>
                <Muted>Price</Muted>
                <Muted>{f.price !== null ? rupees(f.price) : '—'}</Muted>
              </Row>
              <Field
                label="Discount (₹)"
                value={plan.discount}
                onChangeText={(v) => patchPlan(id, { discount: v, paid: null })}
                placeholder="0"
                keyboardType="number-pad"
              />
              <Row>
                <Muted>Fee</Muted>
                <Title>{f.due !== null && f.due > 0 ? rupees(f.due) : '—'}</Title>
              </Row>
              <Field label="Paid now for this batch (₹)" value={f.paidText} onChangeText={(v) => patchPlan(id, { paid: v })} keyboardType="number-pad" />
              {!f.fullyPaid && (
                <Choices
                  options={[
                    { value: 'now', label: 'Start now' },
                    { value: 'later', label: 'Start when fully paid' },
                  ]}
                  value={plan.startNow ? 'now' : 'later'}
                  onChange={(v) => patchPlan(id, { startNow: v === 'now' })}
                />
              )}
              {f.activate ? (
                <Field label="Start date" value={plan.startDate} onChangeText={(v) => patchPlan(id, { startDate: v })} placeholder="YYYY-MM-DD" />
              ) : (
                <Muted>This batch waits until it is fully paid; you set the start date then.</Muted>
              )}
            </Card>
          );
        })}
      </View>

      <SectionHeader>Payment</SectionHeader>
      <Card>
        <Row>
          <Muted>Total fees</Muted>
          <Title>{rupees(dueTotal)}</Title>
        </Row>
        <Row>
          <Muted>Paying now</Muted>
          <Title>{rupees(paidTotal)}</Title>
        </Row>
        {paidTotal < dueTotal && <Muted>{rupees(dueTotal - paidTotal)} will still be due.</Muted>}
      </Card>
      <Choices options={PAYMENT_METHODS} value={method} onChange={setMethod} />
      {payer?.isKid && (
        <PayerChoice guardians={payer.guardians} siblings={payer.siblings} studentName={student.full_name} value={payerId} onChange={setPayerId} />
      )}
      <Field label="Reference" value={reference} onChangeText={setReference} placeholder="Optional, e.g. UPI ref" />

      {error && <ErrorText>{error}</ErrorText>}
      <Button
        label={
          registration ? 'Register and pay' : restore ? 'Restore and pay' : selected.length === 1 ? 'Create membership' : `Create ${selected.length} memberships`
        }
        onPress={save}
        busy={busy}
      />
      <Button label="Back to batches" variant="plain" onPress={() => setStep('choose')} disabled={busy} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14, paddingBottom: 40 },
  // Cards carry their own side margin, so the list cancels the screen padding.
  cards: { marginHorizontal: -16 },
});
