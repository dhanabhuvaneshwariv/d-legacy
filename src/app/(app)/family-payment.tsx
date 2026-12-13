import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Button, Card, Choices, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { batchFitsAge, type AgeGroup } from '@/lib/batch-age';
import { addDays, canRenew, isValidIsoDate, PAYMENT_METHODS, rupees, shortDate, statusInfo, studioToday, WHOLE_NUMBER as WHOLE } from '@/lib/format';
import { fetchChildrenOfGuardian, type GuardianLink } from '@/lib/guardians';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';

type Guardian = { id: number; full_name: string; phone: string };
type MembershipInfo = {
  id: number;
  student_id: number;
  status: string;
  lifecycle: 'pending_activation' | 'activated' | 'cancelled';
  start_date: string | null;
  end_date: string | null;
  duration_days: number;
  amount_due_rupees: number;
  outstanding_rupees: number;
  combo_id: number | null;
  is_renewed: boolean;
  batchIds: number[];
};
type Batch = { id: number; name: string; age_group: AgeGroup };
type Duration = { id: number; label: string; days: number };
type Price = { batch_id: number; duration_id: number; price_rupees: number };

// One new or renewed membership for a child in this payment.
type Plan = { renewId: number | null; isNew: boolean; batchId: number | null; durationId: number | null; discount: string; paid: string | null; startNow: boolean; startDate: string };

const NO_PLAN: Plan = { renewId: null, isNew: false, batchId: null, durationId: null, discount: '', paid: null, startNow: false, startDate: '' };

export default function FamilyPayment() {
  const { guardianId } = useLocalSearchParams<{ guardianId: string }>();
  const studioId = useStudioId();

  const [guardian, setGuardian] = useState<Guardian | null>(null);
  const [children, setChildren] = useState<GuardianLink[]>([]);
  const [memberships, setMemberships] = useState<MembershipInfo[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [durations, setDurations] = useState<Duration[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [loading, setLoading] = useState(true);

  const [included, setIncluded] = useState<Record<number, boolean>>({});
  const [balance, setBalance] = useState<Record<number, string>>({});
  const [balanceStart, setBalanceStart] = useState<Record<number, string>>({});
  const [plans, setPlans] = useState<Record<number, Plan>>({});
  const [method, setMethod] = useState<string | null>(null);
  // The guardian pays unless one of their children (a brother or sister) is chosen instead.
  const [paidBy, setPaidBy] = useState<'guardian' | number>('guardian');
  const [reference, setReference] = useState('');
  const [received, setReceived] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const g = await supabase.from('guardians').select('id, full_name, phone').eq('id', Number(guardianId)).single();
      if (g.error) return setError(g.error.message);
      const kids = await fetchChildrenOfGuardian(Number(guardianId));
      if (kids.error) return setError(kids.error);
      const ids = kids.data.map((c) => c.student_id);

      const [m, b, d, p] = await Promise.all([
        supabase
          .from('membership_overview')
          .select('id, student_id, status, lifecycle, start_date, end_date, duration_days, amount_due_rupees, outstanding_rupees, combo_id, is_renewed')
          .in('student_id', ids)
          .neq('status', 'cancelled'),
        supabase.from('batches').select('id, name, age_group').eq('studio_id', studioId).eq('is_active', true).order('name'),
        supabase.from('durations').select('id, label, days').eq('studio_id', studioId).eq('is_active', true).order('days'),
        supabase.from('batch_prices').select('batch_id, duration_id, price_rupees').eq('studio_id', studioId),
      ]);
      const failed = m.error ?? b.error ?? d.error ?? p.error;
      if (failed) return setError(failed.message);
      const rows = m.data as Omit<MembershipInfo, 'batchIds'>[];
      const links = await supabase.from('membership_batches').select('membership_id, batch_id').in('membership_id', rows.map((r) => r.id));
      if (links.error) return setError(links.error.message);
      const linkRows = links.data as { membership_id: number; batch_id: number }[];

      const priceRows = p.data as Price[];
      setGuardian(g.data as Guardian);
      setChildren(kids.data);
      setMemberships(rows.map((r) => ({ ...r, batchIds: linkRows.filter((l) => l.membership_id === r.id).map((l) => l.batch_id) })));
      setBatches((b.data as Batch[]).filter((x) => priceRows.some((r) => r.batch_id === x.id)));
      setDurations(d.data as Duration[]);
      setPrices(priceRows);
    })().finally(() => setLoading(false));
  }, [guardianId, studioId]);

  const batchName = (id: number) => batches.find((b) => b.id === id)?.name ?? `Batch ${id}`;
  const today = studioToday();
  const planOf = (studentId: number) => plans[studentId] ?? NO_PLAN;
  const patchPlan = (studentId: number, patch: Partial<Plan>) => setPlans((p) => ({ ...p, [studentId]: { ...(p[studentId] ?? NO_PLAN), ...patch } }));
  const priceOf = (batchId: number | null, durationId: number | null) =>
    prices.find((x) => x.batch_id === batchId && x.duration_id === durationId)?.price_rupees ?? null;

  function chooseKind(studentId: number, value: string) {
    if (value === 'none') return setPlans((p) => ({ ...p, [studentId]: NO_PLAN }));
    if (value === 'new') return patchPlan(studentId, { ...NO_PLAN, isNew: true, startDate: today });
    const prev = memberships.find((m) => m.id === Number(value.slice(6)))!;
    const sameLength = durations.find((d) => d.days === prev.duration_days && priceOf(prev.batchIds[0], d.id) !== null);
    setPlans((p) => ({
      ...p,
      [studentId]: {
        ...NO_PLAN,
        renewId: prev.id,
        batchId: prev.batchIds[0],
        durationId: sameLength?.id ?? null,
        // Still running: continue without a gap. Already expired: start today.
        startDate: prev.end_date && prev.end_date >= today ? addDays(prev.end_date, 1) : today,
      },
    }));
  }

  // The fee a plan collects, and whether it starts now, using the same rules as the single enrol screen.
  function planFigures(plan: Plan) {
    const price = priceOf(plan.batchId, plan.durationId);
    const discount = plan.discount.trim() ? (WHOLE.test(plan.discount.trim()) ? Number(plan.discount.trim()) : null) : 0;
    const due = price !== null && discount !== null ? price - discount : null;
    const paidText = plan.paid ?? (due !== null && due > 0 ? String(due) : '');
    const paid = WHOLE.test(paidText) ? Number(paidText) : null;
    return { price, discount, due, paidText, paid, activate: due !== null && paid === due ? true : plan.startNow };
  }

  const includedKids = children.filter((c) => included[c.student_id]);

  // Collects every line the owner filled in; the first problem stops the payment.
  function buildLines(): { error: string } | { lines: Record<string, unknown>[]; total: number } {
    const lines: Record<string, unknown>[] = [];
    let total = 0;
    for (const kid of includedKids) {
      for (const m of memberships.filter((x) => x.student_id === kid.student_id && x.outstanding_rupees > 0)) {
        const text = (balance[m.id] ?? '').trim();
        if (!text) continue;
        const label = `${kid.student_name}, ${m.batchIds.map(batchName).join(' + ')} balance`;
        if (!WHOLE.test(text) || Number(text) < 1) return { error: `${label}: enter a whole-rupee amount, or leave it empty.` };
        const amount = Number(text);
        if (amount > m.outstanding_rupees) return { error: `${label}: cannot be more than the ${rupees(m.outstanding_rupees)} due.` };
        const activates = m.lifecycle === 'pending_activation' && amount === m.outstanding_rupees;
        const start = balanceStart[m.id] ?? today;
        if (activates && !isValidIsoDate(start)) return { error: `${label}: enter the start date as YYYY-MM-DD.` };
        lines.push({ membership_id: m.id, amount_rupees: amount, activate_start_date: activates ? start : null });
        total += amount;
      }

      const plan = planOf(kid.student_id);
      if (plan.isNew || plan.renewId !== null) {
        const label = `${kid.student_name}, new membership`;
        const f = planFigures(plan);
        if (plan.batchId === null) return { error: `${label}: choose a batch.` };
        if (plan.durationId === null || f.price === null) return { error: `${label}: choose a duration.` };
        if (f.discount === null) return { error: `${label}: discount must be whole rupees.` };
        if (f.due === null || f.due <= 0) return { error: `${label}: discount must be less than the price.` };
        if (f.paid === null || f.paid < 1) return { error: `${label}: amount paid must be at least ₹1.` };
        if (f.paid > f.due) return { error: `${label}: amount paid cannot be more than ${rupees(f.due)}.` };
        if (f.activate && !isValidIsoDate(plan.startDate)) return { error: `${label}: enter the start date as YYYY-MM-DD.` };
        lines.push({
          student_id: kid.student_id,
          duration_id: plan.durationId,
          batch_id: plan.batchId,
          amount_rupees: f.paid,
          discount_rupees: f.discount,
          activate: f.activate,
          start_date: f.activate ? plan.startDate : null,
          renewed_from: plan.renewId,
        });
        total += f.paid;
      }
    }
    return { lines, total };
  }

  // A running total that ignores half-typed values, shown while the owner fills the form.
  const runningTotal = useMemo(() => {
    let sum = 0;
    for (const kid of includedKids) {
      for (const m of memberships.filter((x) => x.student_id === kid.student_id && x.outstanding_rupees > 0)) {
        const t = (balance[m.id] ?? '').trim();
        if (WHOLE.test(t)) sum += Number(t);
      }
      const plan = plans[kid.student_id] ?? NO_PLAN;
      if (plan.isNew || plan.renewId !== null) {
        const price = prices.find((x) => x.batch_id === plan.batchId && x.duration_id === plan.durationId)?.price_rupees ?? null;
        const discount = plan.discount.trim() && WHOLE.test(plan.discount.trim()) ? Number(plan.discount.trim()) : 0;
        const paidText = plan.paid ?? (price !== null ? String(price - discount) : '');
        if (WHOLE.test(paidText)) sum += Number(paidText);
      }
    }
    return sum;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [included, balance, plans, prices, memberships, children]);

  const receivedText = received ?? String(runningTotal);

  async function save() {
    setError(null);
    if (includedKids.length === 0) return setError('Include at least one child.');
    const built = buildLines();
    if ('error' in built) return setError(built.error);
    if (built.lines.length === 0) return setError('Fill in at least one payment line.');
    if (!WHOLE.test(receivedText) || Number(receivedText) !== built.total) {
      return setError(`The lines add up to ${rupees(built.total)} but the amount received is ${WHOLE.test(receivedText) ? rupees(Number(receivedText)) : 'not a number'}.`);
    }
    if (method === null) return setError('Choose how they paid.');

    setBusy(true);
    const { error } = await supabase.rpc('take_family_payment', {
      p_payer_guardian_id: Number(guardianId),
      p_method: method,
      p_total_rupees: built.total,
      p_lines: built.lines,
      p_reference: reference.trim() || null,
      p_payer_student_id: paidBy === 'guardian' ? null : paidBy,
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.back();
  }

  if (loading) return <Spinner />;
  if (!guardian) return <ErrorText>{error ?? 'Guardian not found.'}</ErrorText>;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: 'Family payment' }} />
      <Title>{guardian.full_name}</Title>
      <Muted>{guardian.phone} · guardian of the children below. Tick each child this payment covers.</Muted>

      {children.length === 0 && <Muted>No current child has this guardian.</Muted>}
      {children.map((kid) => {
        const on = !!included[kid.student_id];
        const kidMemberships = memberships.filter((m) => m.student_id === kid.student_id);
        const owing = kidMemberships.filter((m) => m.outstanding_rupees > 0);
        // Everyone here is under 20, so only Kids and All batches can be renewed or started
        // (the database agrees).
        const renewable = kidMemberships.filter(
          (m) => canRenew(m) && m.batchIds.length === 1 && batches.some((b) => b.id === m.batchIds[0] && batchFitsAge(b, true)),
        );
        const plan = planOf(kid.student_id);
        const f = planFigures(plan);
        const kindValue = plan.isNew ? 'new' : plan.renewId !== null ? `renew:${plan.renewId}` : 'none';
        const offered = durations.filter((d) => priceOf(plan.batchId, d.id) !== null);
        return (
          <Card key={kid.student_id}>
            <View style={{ gap: 10 }}>
              <Row>
                <Title>#{kid.student_number} {kid.student_name}</Title>
                <Choices
                  options={[
                    { value: 'in', label: 'Include' },
                    { value: 'out', label: 'Leave out' },
                  ]}
                  value={on ? 'in' : 'out'}
                  onChange={(v) => setIncluded((s) => ({ ...s, [kid.student_id]: v === 'in' }))}
                />
              </Row>

              {on && owing.length > 0 && (
                <>
                  <SectionHeader>Balances</SectionHeader>
                  {owing.map((m) => {
                    const text = (balance[m.id] ?? '').trim();
                    const clears = m.lifecycle === 'pending_activation' && text === String(m.outstanding_rupees);
                    return (
                      <View key={m.id} style={{ gap: 8 }}>
                        <Muted>
                          {m.batchIds.map(batchName).join(' + ')} · {statusInfo(m.status).label} · due {rupees(m.outstanding_rupees)}
                        </Muted>
                        <Field
                          label="Pay toward this balance (₹)"
                          value={balance[m.id] ?? ''}
                          onChangeText={(v) => setBalance((s) => ({ ...s, [m.id]: v }))}
                          placeholder="Leave empty to skip"
                          keyboardType="number-pad"
                        />
                        {clears && (
                          <Field
                            label="Start date (this clears the balance, so it starts)"
                            value={balanceStart[m.id] ?? today}
                            onChangeText={(v) => setBalanceStart((s) => ({ ...s, [m.id]: v }))}
                            placeholder="YYYY-MM-DD"
                          />
                        )}
                      </View>
                    );
                  })}
                </>
              )}

              {on && (
                <>
                  <SectionHeader>New or renewed membership</SectionHeader>
                  <Choices
                    options={[
                      { value: 'none', label: 'None' },
                      { value: 'new', label: 'New' },
                      ...renewable.map((m) => ({ value: `renew:${m.id}`, label: `Renew ${m.batchIds.map(batchName).join(' + ')} (ends ${shortDate(m.end_date)})` })),
                    ]}
                    value={kindValue}
                    onChange={(v) => chooseKind(kid.student_id, v)}
                  />
                  {plan.isNew && (
                    <Choices
                      options={batches.filter((b) => batchFitsAge(b, true)).map((b) => ({ value: b.id, label: b.name }))}
                      value={plan.batchId}
                      onChange={(v) => patchPlan(kid.student_id, { batchId: v, durationId: null, paid: null })}
                    />
                  )}
                  {plan.renewId !== null && plan.batchId !== null && <Muted>{batchName(plan.batchId)}</Muted>}
                  {(plan.isNew || plan.renewId !== null) && plan.batchId !== null && (
                    <>
                      <Choices
                        options={offered.map((d) => ({ value: d.id, label: `${d.label} · ${rupees(priceOf(plan.batchId, d.id)!)}` }))}
                        value={plan.durationId}
                        onChange={(v) => patchPlan(kid.student_id, { durationId: v, paid: null })}
                      />
                      {f.price !== null && (
                        <>
                          <Field label="Discount (₹)" value={plan.discount} onChangeText={(v) => patchPlan(kid.student_id, { discount: v, paid: null })} placeholder="0" keyboardType="number-pad" />
                          <Muted>Fee {f.due !== null && f.due > 0 ? rupees(f.due) : '—'}</Muted>
                          <Field label="Paid for this child (₹)" value={f.paidText} onChangeText={(v) => patchPlan(kid.student_id, { paid: v })} keyboardType="number-pad" />
                          {f.due !== null && f.paid !== f.due && (
                            <Choices
                              options={[
                                { value: 'now', label: 'Start now' },
                                { value: 'later', label: 'Start when fully paid' },
                              ]}
                              value={plan.startNow ? 'now' : 'later'}
                              onChange={(v) => patchPlan(kid.student_id, { startNow: v === 'now' })}
                            />
                          )}
                          {f.activate ? (
                            <Field label="Start date" value={plan.startDate} onChangeText={(v) => patchPlan(kid.student_id, { startDate: v })} placeholder="YYYY-MM-DD" />
                          ) : (
                            <Muted>It waits until the balance is paid; you set the start date then.</Muted>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </View>
          </Card>
        );
      })}

      <SectionHeader>Payment</SectionHeader>
      <Muted>Lines add up to {rupees(runningTotal)}.</Muted>
      <Field label="Amount received (₹)" value={receivedText} onChangeText={setReceived} keyboardType="number-pad" />
      <Choices options={PAYMENT_METHODS} value={method} onChange={setMethod} />
      <SectionHeader>Paid by</SectionHeader>
      <Muted>The guardian, or one of the children paying for their brothers or sisters.</Muted>
      <Choices<'guardian' | number>
        options={[
          { value: 'guardian', label: `${guardian.full_name} (guardian)` },
          ...children.map((c) => ({ value: c.student_id, label: `#${c.student_number} ${c.student_name}` })),
        ]}
        value={paidBy}
        onChange={setPaidBy}
      />
      <Field label="Reference" value={reference} onChangeText={setReference} placeholder="Optional, e.g. UPI ref" />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Record payment" onPress={save} busy={busy} disabled={children.length === 0} />
    </ScrollView>
  );
}
