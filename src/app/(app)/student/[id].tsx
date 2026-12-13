import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { PauseControls } from '@/components/pause-controls';
import { guardianChoices, guardianPayer, PayerChoice, payerArgs, type PayerValue } from '@/components/payer-choice';
import { PaymentHistory } from '@/components/payment-history';
import {
  findPhoneMatches,
  SharedPhoneNotice,
  StudentFields,
  toValues,
  validateStudent,
  type PhoneMatch,
  type StudentValues,
} from '@/components/student-form';
import { Badge, Button, Card, Choices, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { canRenew, isReplacedByRenewal, isValidIsoDate, membershipStatusInfo, PAYMENT_METHODS, rupees, shortDate, studioToday, WHOLE_NUMBER } from '@/lib/format';
import { fetchGuardianLinks, fetchSiblings, guardianLabel, type GuardianLink, type Sibling } from '@/lib/guardians';
import { useCan } from '@/lib/permissions';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Membership = {
  id: number;
  status: string;
  lifecycle: 'pending_activation' | 'activated' | 'cancelled';
  start_date: string | null;
  end_date: string | null;
  amount_due_rupees: number;
  outstanding_rupees: number;
  combo_id: number | null;
  is_renewed: boolean;
  recently_renewed: boolean;
  pause_from: string | null;
  pause_resume_on: string | null;
  pause_days_left: number | null;
  batches: string[];
};

async function fetchMemberships(studentId: number) {
  const m = await supabase
    .from('membership_overview')
    .select('id, status, lifecycle, start_date, end_date, amount_due_rupees, outstanding_rupees, combo_id, is_renewed, recently_renewed, pause_from, pause_resume_on, pause_days_left')
    .eq('student_id', studentId)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false });
  if (m.error) return { data: null, error: m.error };
  const rows = m.data as Omit<Membership, 'batches'>[];
  const mb = await supabase
    .from('membership_batches')
    .select('membership_id, batch_id')
    .in('membership_id', rows.map((r) => r.id));
  if (mb.error) return { data: null, error: mb.error };
  const links = mb.data as { membership_id: number; batch_id: number }[];
  const b = await supabase.from('batches').select('id, name').in('id', [...new Set(links.map((l) => l.batch_id))]);
  if (b.error) return { data: null, error: b.error };
  const names = new Map((b.data as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const data = rows.map((r) => ({
    ...r,
    batches: links.filter((l) => l.membership_id === r.id).map((l) => names.get(l.batch_id) ?? `Batch ${l.batch_id}`),
  }));
  return { data, error: null };
}

type Bundle =
  | { ok: false; error: string }
  | {
      ok: true;
      row: { student_number: number; full_name: string; date_of_birth: string; phone: string | null; email: string | null };
      isKid: boolean;
      guardians: GuardianLink[];
      siblings: Sibling[];
    };

async function fetchStudentBundle(studentId: number): Promise<Bundle> {
  const [s, o, g] = await Promise.all([
    supabase.from('students').select('student_number, full_name, date_of_birth, phone, email').eq('id', studentId).single(),
    supabase.from('student_overview').select('is_kid').eq('id', studentId).single(),
    fetchGuardianLinks(studentId),
  ]);
  const failed = s.error?.message ?? o.error?.message ?? g.error;
  if (failed) return { ok: false, error: failed };
  const isKid = (o.data as { is_kid: boolean }).is_kid;
  return {
    ok: true,
    row: s.data as Extract<Bundle, { ok: true }>['row'],
    isKid,
    guardians: g.data,
    siblings: isKid ? await fetchSiblings(studentId, g.data) : [],
  };
}

export default function EditStudent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const studentId = Number(id);
  const studioId = useStudioId();
  const canEdit = useCan('edit_students');
  const canVoid = useCan('void_payments');
  const canFamily = useCan('family_payments');
  const canSell = useCan('sell');

  const [heading, setHeading] = useState('Edit student');
  const [values, setValues] = useState<StudentValues | null>(null);
  const [saved, setSavedState] = useState<{ isKid: boolean; guardians: GuardianLink[]; siblings: Sibling[]; name: string } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sharedWith, setSharedWith] = useState<PhoneMatch[] | null>(null);
  const memberships = useLoad(fetchMemberships, studentId);
  const current = memberships.data?.filter((m) => !isReplacedByRenewal(m));
  // Remounting the payment history re-reads it after a payment or cancellation.
  const [historyKey, setHistoryKey] = useState(0);
  const refresh = () => {
    void memberships.reload();
    setHistoryKey((k) => k + 1);
  };

  // Also applied after saving, so "child or adult" and the guardians follow the saved date of birth.
  function apply(b: Bundle, fillForm: boolean) {
    if (!b.ok) return setLoadError(b.error);
    setHeading(`#${b.row.student_number} ${b.row.full_name}`);
    setSavedState({ isKid: b.isKid, guardians: b.guardians, siblings: b.siblings, name: b.row.full_name });
    if (fillForm) setValues(toValues(b.row, b.guardians));
  }

  useEffect(() => {
    let live = true;
    void fetchStudentBundle(studentId).then((b) => {
      if (live) apply(b, true);
    });
    return () => {
      live = false;
    };
  }, [studentId]);

  async function saveDetails() {
    if (!values) return;
    setError(null);
    setSaved(false);
    const result = validateStudent(values);
    if ('error' in result) return setError(result.error);

    setBusy(true);
    try {
      if (sharedWith === null) {
        const { matches, error } = await findPhoneMatches(studioId, result.row.phone, studentId);
        if (error) return setError(error);
        if (matches.length) return setSharedWith(matches);
      }
      const { error } = await supabase.rpc('update_student', {
        p_student_id: studentId,
        p_full_name: result.row.full_name,
        p_date_of_birth: result.row.date_of_birth,
        p_phone: result.row.phone,
        p_email: result.row.email,
        p_guardians: result.row.guardians,
      });
      if (error) return setError(error.message);
      setSharedWith(null);
      setSaved(true);
      apply(await fetchStudentBundle(studentId), false);
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <ErrorText>{loadError}</ErrorText>;
  if (!values || !saved) return <Spinner />;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: heading }} />

      {canEdit ? (
        <>
          <StudentFields
            studioId={studioId}
            studentId={studentId}
            values={values}
            onChange={(patch) => {
              setValues((v) => (v ? { ...v, ...patch } : v));
              setSharedWith(null);
              setSaved(false);
            }}
          />
          {sharedWith && <SharedPhoneNotice matches={sharedWith} />}
          {error && <ErrorText>{error}</ErrorText>}
          {savedNotice && <Muted>Details saved.</Muted>}
          <Button label={sharedWith ? 'Save anyway' : 'Save details'} onPress={saveDetails} busy={busy} />
        </>
      ) : (
        <Muted>Your role can&apos;t change a student&apos;s details.</Muted>
      )}

      {canFamily && saved.isKid && saved.guardians.length > 0 && (
        <>
          <SectionHeader>Family payment</SectionHeader>
          <Muted>Pay for this child and their brothers or sisters in one transaction.</Muted>
          {saved.guardians.map((g) => (
            <Button
              key={g.guardian_id}
              label={`Pay with ${guardianLabel(g)}`}
              variant="plain"
              onPress={() => router.push({ pathname: '/family-payment', params: { guardianId: String(g.guardian_id) } })}
            />
          ))}
        </>
      )}

      <SectionHeader>Memberships</SectionHeader>
      {memberships.error && <ErrorText>{memberships.error}</ErrorText>}
      {memberships.isLoading && !memberships.data && <Spinner />}
      {current?.length === 0 && <Muted>No memberships yet.</Muted>}
      <View style={{ marginHorizontal: -16 }}>
        {current?.map((m) => (
          <MembershipCard key={m.id} studentId={studentId} membership={m} payer={saved} onChanged={refresh} />
        ))}
      </View>
      {canSell && (
        <Button
          label="Add to another batch"
          variant="plain"
          onPress={() => router.push({ pathname: '/enroll/[studentId]', params: { studentId: String(studentId) } })}
        />
      )}

      <PaymentHistory key={historyKey} studentId={studentId} onChanged={memberships.reload} readOnly={!canVoid} />
    </ScrollView>
  );
}

function MembershipCard({
  studentId,
  membership: m,
  payer,
  onChanged,
}: {
  studentId: number;
  membership: Membership;
  payer: { isKid: boolean; guardians: GuardianLink[]; siblings: Sibling[]; name: string };
  onChanged: () => void;
}) {
  const canPause = useCan('pause_memberships');
  const canStart = useCan('start_dates');
  const canCancel = useCan('cancel_memberships');
  const canSell = useCan('sell');
  const canPay = useCan('balance_payments');
  const [mode, setMode] = useState<'view' | 'start' | 'pay' | 'cancel'>('view');
  const [startDate, setStartDate] = useState(m.start_date ?? studioToday());
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(String(m.outstanding_rupees));
  const [method, setMethod] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [startNow, setStartNow] = useState(false);
  const [payerId, setPayerId] = useState<PayerValue | null>(payer.guardians.length === 1 ? guardianPayer(payer.guardians[0].guardian_id) : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const status = membershipStatusInfo(m);
  const pending = m.lifecycle === 'pending_activation';

  const amountValue = WHOLE_NUMBER.test(amount.trim()) ? Number(amount.trim()) : null;
  const clearsBalance = amountValue === m.outstanding_rupees;
  // Paying off a waiting membership in full always starts it, so the owner sets the date now.
  const activateWithPayment = pending && (clearsBalance || startNow);

  function open(next: 'start' | 'pay' | 'cancel') {
    setError(null);
    setReason('');
    setStartDate(m.start_date ?? studioToday());
    setAmount(String(m.outstanding_rupees));
    setMode(next);
  }

  // Memberships and payments are never deleted; cancelling hides it from the lists and keeps the record.
  async function cancelMembership() {
    setError(null);
    if (!reason.trim()) return setError('Enter a reason for cancelling.');
    setBusy(true);
    const { error } = await supabase.rpc('cancel_membership', { p_membership_id: m.id, p_reason: reason.trim() });
    setBusy(false);
    if (error) return setError(error.message);
    onChanged();
  }

  async function saveStartDate() {
    setError(null);
    if (!isValidIsoDate(startDate)) return setError('Enter the start date as YYYY-MM-DD.');
    if (!pending && !reason.trim()) return setError('Enter a reason for the change.');
    setBusy(true);
    const { error } = pending
      ? await supabase.rpc('activate_membership', { p_membership_id: m.id, p_start_date: startDate })
      : await supabase.rpc('correct_membership_start_date', {
          p_membership_id: m.id,
          p_start_date: startDate,
          p_reason: reason.trim(),
        });
    setBusy(false);
    if (error) return setError(error.message);
    setMode('view');
    setReason('');
    onChanged();
  }

  async function savePayment() {
    setError(null);
    if (amountValue === null || amountValue < 1) return setError('Enter an amount of at least ₹1.');
    if (amountValue > m.outstanding_rupees) return setError(`Amount cannot be more than the ${rupees(m.outstanding_rupees)} due.`);
    if (method === null) return setError('Choose how they paid.');
    if (payer.isKid && payerId === null) return setError('Choose who paid.');
    if (activateWithPayment && !isValidIsoDate(startDate)) return setError('Enter the start date as YYYY-MM-DD.');
    setBusy(true);
    const { error } = await supabase.rpc('record_payment', {
      p_membership_id: m.id,
      p_amount_rupees: amountValue,
      p_method: method,
      p_reference: reference.trim() || null,
      p_activate_start_date: activateWithPayment ? startDate : null,
      ...payerArgs(payer.isKid ? payerId : null),
    });
    setBusy(false);
    if (error) return setError(error.message);
    setMode('view');
    setReference('');
    setMethod(null);
    setStartNow(false);
    onChanged();
  }

  return (
    <Card>
      <Row>
        <Title>{m.batches.join(' + ') || 'Batch'}</Title>
        <Badge label={status.label} tone={status.tone} />
      </Row>
      <Muted>{m.start_date ? `${shortDate(m.start_date)} – ${shortDate(m.end_date)}` : 'Start date not set'}</Muted>
      <Row>
        <Muted>Fee {rupees(m.amount_due_rupees)}</Muted>
        {m.outstanding_rupees > 0 && <Muted>Due {rupees(m.outstanding_rupees)}</Muted>}
      </Row>

      {canPause && <PauseControls membership={m} onChanged={onChanged} />}

      {mode === 'start' && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Field label={pending ? 'Start date' : 'New start date'} value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />
          {!pending && <Field label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. entered wrong date" />}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={pending ? 'Activate' : 'Save start date'} onPress={saveStartDate} busy={busy} />
          <Button label="Cancel" variant="plain" onPress={() => setMode('view')} />
        </View>
      )}

      {mode === 'pay' && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Field label={`Amount (₹, up to ${rupees(m.outstanding_rupees)})`} value={amount} onChangeText={setAmount} keyboardType="number-pad" />
          <Choices options={PAYMENT_METHODS} value={method} onChange={setMethod} />
          {payer.isKid && <PayerChoice guardians={guardianChoices(payer.guardians)} siblings={payer.siblings} studentName={payer.name} value={payerId} onChange={setPayerId} />}
          <Field label="Reference" value={reference} onChangeText={setReference} placeholder="Optional, e.g. UPI ref" />
          {pending &&
            (clearsBalance ? (
              <Muted>This clears the balance, so the membership starts. Set its start date.</Muted>
            ) : (
              <Choices
                options={[
                  { value: 'now', label: 'Start now' },
                  { value: 'later', label: 'Wait until fully paid' },
                ]}
                value={startNow ? 'now' : 'later'}
                onChange={(v) => setStartNow(v === 'now')}
              />
            ))}
          {activateWithPayment && <Field label="Start date" value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Record payment" onPress={savePayment} busy={busy} />
          <Button label="Cancel" variant="plain" onPress={() => setMode('view')} />
        </View>
      )}

      {mode === 'cancel' && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Muted>
            This removes the membership from the student&apos;s list and takes them out of the batch (unless another membership still covers it).
            {m.amount_due_rupees > m.outstanding_rupees ? ` The ${rupees(m.amount_due_rupees - m.outstanding_rupees)} still counted as paid on it is voided.` : ''}
            {' '}Payment history keeps the record.
          </Muted>
          <Field label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. added to the wrong batch" />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Cancel membership" onPress={cancelMembership} busy={busy} />
          <Button label="Keep membership" variant="plain" onPress={() => setMode('view')} />
        </View>
      )}

      {mode === 'view' && (
        <>
          {m.is_renewed && <Muted>Renewed.</Muted>}
          {m.amount_due_rupees > 0 && m.outstanding_rupees === m.amount_due_rupees && (
            <Muted>No payment is counted on this membership. Record a payment, or cancel it.</Muted>
          )}
          {canSell && canRenew(m) && (
            <Button
              label="Renew"
              variant="plain"
              onPress={() =>
                router.push({ pathname: '/enroll/[studentId]', params: { studentId: String(studentId), renew: String(m.id) } })
              }
            />
          )}
          {canPay && m.outstanding_rupees > 0 && <Button label="Record payment" variant="plain" onPress={() => open('pay')} />}
          {canStart && <Button label={pending ? 'Set start date' : 'Change start date'} variant="plain" onPress={() => open('start')} />}
          {canCancel && <Button label="Cancel membership" variant="plain" onPress={() => open('cancel')} />}
        </>
      )}
    </Card>
  );
}
