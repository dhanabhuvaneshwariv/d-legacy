import { View } from 'react-native';

import { Badge, Card, ErrorText, Muted, Row, Spinner, Title } from '@/components/ui';
import { isReplacedByRenewal, membershipStatusInfo, rupees, shortDate } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Entry = {
  id: number;
  status: string;
  lifecycle: string;
  start_date: string | null;
  end_date: string | null;
  duration_days: number;
  amount_due_rupees: number;
  paid_rupees: number;
  outstanding_rupees: number;
  recently_renewed: boolean;
  is_renewed: boolean;
  created_at: string;
  renewed_from_membership_id: number | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  pause_days: number;
  pauses: { paused_from: string; resume_on: string; days: number }[];
  batches: string;
};

const period = (m: Pick<Entry, 'start_date' | 'end_date'>) => (m.start_date ? `${shortDate(m.start_date)} – ${shortDate(m.end_date)}` : 'not started');

// Every membership the student has ever had, in one place: renewals, cancelled ones and all.
async function fetchHistory(studentId: number) {
  const [o, m] = await Promise.all([
    supabase
      .from('membership_overview')
      .select('id, status, lifecycle, start_date, end_date, duration_days, amount_due_rupees, paid_rupees, outstanding_rupees, recently_renewed, is_renewed, created_at')
      .eq('student_id', studentId),
    supabase.from('memberships').select('id, renewed_from_membership_id, cancelled_at, cancel_reason, pause_days').eq('student_id', studentId),
  ]);
  const failed = o.error ?? m.error;
  if (failed) return { data: null, error: failed };
  const extra = new Map(
    (m.data as { id: number; renewed_from_membership_id: number | null; cancelled_at: string | null; cancel_reason: string | null; pause_days: number }[]).map((x) => [x.id, x]),
  );
  const [mb, pz] = await Promise.all([
    supabase.from('membership_batches').select('membership_id, batch_id').in('membership_id', [...extra.keys()]),
    supabase
      .from('membership_pauses')
      .select('membership_id, paused_from, resume_on, days')
      .in('membership_id', [...extra.keys()])
      .gt('days', 0)
      .order('paused_from'),
  ]);
  if (mb.error) return { data: null, error: mb.error };
  if (pz.error) return { data: null, error: pz.error };
  const pauses = pz.data as { membership_id: number; paused_from: string; resume_on: string; days: number }[];
  const links = mb.data as { membership_id: number; batch_id: number }[];
  const b = await supabase.from('batches').select('id, name').in('id', [...new Set(links.map((l) => l.batch_id))]);
  if (b.error) return { data: null, error: b.error };
  const names = new Map((b.data as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const data = (o.data as Omit<Entry, 'renewed_from_membership_id' | 'cancelled_at' | 'cancel_reason' | 'pause_days' | 'pauses' | 'batches'>[])
    .map((r): Entry => ({
      ...r,
      renewed_from_membership_id: extra.get(r.id)?.renewed_from_membership_id ?? null,
      cancelled_at: extra.get(r.id)?.cancelled_at ?? null,
      cancel_reason: extra.get(r.id)?.cancel_reason ?? null,
      pause_days: extra.get(r.id)?.pause_days ?? 0,
      pauses: pauses.filter((p) => p.membership_id === r.id),
      batches: links.filter((l) => l.membership_id === r.id).map((l) => names.get(l.batch_id) ?? `Batch ${l.batch_id}`).join(' + '),
    }))
    .sort((a, c) => c.created_at.localeCompare(a.created_at));
  return { data, error: null };
}

export function MembershipHistory({ studentId }: { studentId: number }) {
  const { data, error, isLoading } = useLoad(fetchHistory, studentId);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (isLoading && !data) return <Spinner />;
  if (!data || data.length === 0) return <Muted>No memberships yet.</Muted>;

  return (
    <View style={{ marginHorizontal: -16 }}>
      {data.map((m) => (
        <EntryCard key={m.id} entry={m} all={data} showChain />
      ))}
    </View>
  );
}

// The latest membership of each batch, read-only: renewals replace the membership they renew, unless money is still owed on it.
export function CurrentMemberships({ studentId }: { studentId: number }) {
  const { data, error, isLoading } = useLoad(fetchHistory, studentId);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (isLoading && !data) return <Spinner />;
  const current = (data ?? []).filter((m) => m.lifecycle !== 'cancelled' && !isReplacedByRenewal(m));
  if (current.length === 0) return <Muted>No current memberships.</Muted>;

  return (
    <View style={{ marginHorizontal: -16 }}>
      {current.map((m) => (
        <EntryCard key={m.id} entry={m} all={data ?? []} showChain={false} />
      ))}
    </View>
  );
}

function EntryCard({ entry: m, all, showChain }: { entry: Entry; all: Entry[]; showChain: boolean }) {
  const status = membershipStatusInfo(m);
  const previous = m.renewed_from_membership_id !== null ? all.find((x) => x.id === m.renewed_from_membership_id) : undefined;
  const next = all.find((x) => x.renewed_from_membership_id === m.id && x.lifecycle !== 'cancelled');
  return (
    <Card>
      <Row>
        <Title>{m.batches || 'Batch'}</Title>
        <Badge label={status.label} tone={status.tone} />
      </Row>
      <Muted>
        {period(m)} · {m.duration_days} days{m.pause_days > 0 ? ` + ${m.pause_days} paused` : ''}
      </Muted>
      <Row>
        <Muted>Fee {rupees(m.amount_due_rupees)}</Muted>
        <Muted>Paid {rupees(m.paid_rupees)}</Muted>
        {m.outstanding_rupees > 0 && m.lifecycle !== 'cancelled' && <Muted>Due {rupees(m.outstanding_rupees)}</Muted>}
      </Row>
      {m.pauses.map((p) => (
        <Muted key={p.paused_from}>
          Paused {shortDate(p.paused_from)}, back on {shortDate(p.resume_on)} ({p.days} {p.days === 1 ? 'day' : 'days'})
        </Muted>
      ))}
      {showChain && previous && <Muted>Renewal of {period(previous)}</Muted>}
      {showChain && next && <Muted>Renewed by {period(next)}</Muted>}
      {m.lifecycle === 'cancelled' && (
        <Muted>
          Cancelled{m.cancelled_at ? ` on ${shortDate(m.cancelled_at.slice(0, 10))}` : ''}: {m.cancel_reason}
        </Muted>
      )}
    </Card>
  );
}
