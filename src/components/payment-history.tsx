import { useState } from 'react';
import { View } from 'react-native';

import { Badge, Button, Card, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { PAYMENT_METHODS, rupees, shortDate } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Line = {
  payment_id: number;
  transaction_id: number | null;
  student_id: number;
  student_name: string;
  amount_rupees: number;
  paid_on: string;
  method: string;
  reference: string | null;
  voided_at: string | null;
  void_reason: string | null;
  payer_name: string | null;
  payer_phone: string | null;
  payer_student_number: number | null;
  payer_student_name: string | null;
};

type Group = { key: string; transactionId: number | null; lines: Line[] };

const COLUMNS =
  'payment_id, transaction_id, student_id, student_name, amount_rupees, paid_on, method, reference, voided_at, void_reason, payer_name, payer_phone, payer_student_number, payer_student_name';

// A guardian, a brother or sister, or (with neither named) the student themselves.
function paidBy(l: Line) {
  if (l.payer_name) return `${l.payer_name} (${l.payer_phone})`;
  if (l.payer_student_name) return `#${l.payer_student_number} ${l.payer_student_name}`;
  return l.student_name;
}

// This student's payments, plus the other lines of any family payment they were part of.
async function fetchGroups(studentId: number) {
  const mine = await supabase.from('payment_history').select(COLUMNS).eq('student_id', studentId).order('payment_id', { ascending: false });
  if (mine.error) return { data: null, error: mine.error };
  const own = mine.data as Line[];
  const transactionIds = [...new Set(own.flatMap((l) => (l.transaction_id === null ? [] : [l.transaction_id])))];
  let all = own;
  if (transactionIds.length) {
    const shared = await supabase.from('payment_history').select(COLUMNS).in('transaction_id', transactionIds).order('payment_id');
    if (shared.error) return { data: null, error: shared.error };
    all = [...own.filter((l) => l.transaction_id === null), ...(shared.data as Line[])];
  }
  const groups = new Map<string, Group>();
  for (const l of all) {
    const key = l.transaction_id === null ? `p${l.payment_id}` : `t${l.transaction_id}`;
    const g = groups.get(key) ?? { key, transactionId: l.transaction_id, lines: [] };
    g.lines.push(l);
    groups.set(key, g);
  }
  const data = [...groups.values()].sort((a, b) => Math.max(...b.lines.map((l) => l.payment_id)) - Math.max(...a.lines.map((l) => l.payment_id)));
  return { data, error: null };
}

type Voiding = { kind: 'line'; id: number } | { kind: 'transaction'; id: number };

export function PaymentHistory({ studentId, onChanged, readOnly = false }: { studentId: number; onChanged: () => void; readOnly?: boolean }) {
  const { data, error, isLoading, reload } = useLoad(fetchGroups, studentId);
  const [voiding, setVoiding] = useState<Voiding | null>(null);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirmVoid() {
    if (!voiding) return;
    if (!reason.trim()) return setActionError('Enter a reason.');
    setBusy(true);
    setActionError(null);
    const { error } =
      voiding.kind === 'line'
        ? await supabase.rpc('void_payment', { p_payment_id: voiding.id, p_reason: reason.trim() })
        : await supabase.rpc('void_transaction', { p_transaction_id: voiding.id, p_reason: reason.trim() });
    setBusy(false);
    if (error) return setActionError(error.message);
    setVoiding(null);
    setReason('');
    void reload();
    onChanged();
  }

  const same = (a: Voiding | null, kind: Voiding['kind'], id: number) => a?.kind === kind && a.id === id;

  return (
    <>
      <SectionHeader>Payments</SectionHeader>
      {error && <ErrorText>{error}</ErrorText>}
      {isLoading && !data && <Spinner />}
      {data?.length === 0 && <Muted>No payments yet.</Muted>}
      <View style={{ marginHorizontal: -16 }}>
        {data?.map((g) => {
          const live = g.lines.filter((l) => !l.voided_at);
          const first = g.lines[0];
          const total = live.reduce((s, l) => s + l.amount_rupees, 0);
          const method = PAYMENT_METHODS.find((m) => m.value === first.method)?.label ?? first.method;
          return (
            <Card key={g.key}>
              <Row>
                <Title>{rupees(total)}</Title>
                {live.length === 0 && <Badge label="Voided" tone="neutral" />}
              </Row>
              <Muted>
                {shortDate(first.paid_on)} · {method}
                {` · paid by ${paidBy(first)}`}
              </Muted>
              {first.reference && <Muted>Ref {first.reference}</Muted>}
              {g.lines.map((l) => (
                <View key={l.payment_id} style={{ gap: 4 }}>
                  <Row>
                    <Muted>
                      {l.student_name} · {rupees(l.amount_rupees)}
                      {l.voided_at ? ` · voided: ${l.void_reason}` : ''}
                    </Muted>
                    {!l.voided_at && !readOnly && (
                      <Button label="Void" variant="plain" onPress={() => { setVoiding({ kind: 'line', id: l.payment_id }); setReason(''); setActionError(null); }} />
                    )}
                  </Row>
                  {same(voiding, 'line', l.payment_id) && (
                    <VoidForm reason={reason} setReason={setReason} error={actionError} busy={busy} onConfirm={confirmVoid} onCancel={() => setVoiding(null)} />
                  )}
                </View>
              ))}
              {!readOnly && g.transactionId !== null && live.length > 1 && (
                <Button
                  label="Void whole transaction"
                  variant="plain"
                  onPress={() => {
                    setVoiding({ kind: 'transaction', id: g.transactionId! });
                    setReason('');
                    setActionError(null);
                  }}
                />
              )}
              {g.transactionId !== null && same(voiding, 'transaction', g.transactionId) && (
                <VoidForm reason={reason} setReason={setReason} error={actionError} busy={busy} onConfirm={confirmVoid} onCancel={() => setVoiding(null)} />
              )}
            </Card>
          );
        })}
      </View>
    </>
  );
}

function VoidForm({
  reason,
  setReason,
  error,
  busy,
  onConfirm,
  onCancel,
}: {
  reason: string;
  setReason: (v: string) => void;
  error: string | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Field label="Reason for voiding" value={reason} onChangeText={setReason} placeholder="e.g. entered for the wrong child" />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Confirm void" onPress={onConfirm} busy={busy} />
      <Button label="Cancel" variant="plain" onPress={onCancel} />
    </View>
  );
}
