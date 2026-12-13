import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Badge, Button, Card, ErrorText, Muted, Row, Spinner, Title } from '@/components/ui';
import { dayLabel, shortDate, studioToday, type Tone } from '@/lib/format';
import { fetchAll, supabase } from '@/lib/supabase';
import { makeStyles } from '@/lib/theme';

const PAGE = 10;

type Day = {
  batch_id: number;
  batch_name: string;
  class_date: string;
  status: 'present' | 'absent' | null;
  membership_id: number;
  membership_start: string;
  membership_end: string;
  // Set on a compensatory class (or open-access visit): listed under the student's own batch, attended elsewhere.
  compensation_kind: 'credit' | 'open' | null;
  attended_batch_name: string | null;
};

const compensationLabel = (d: Day) =>
  d.compensation_kind === 'open'
    ? `Came to ${d.attended_batch_name}`
    : d.attended_batch_name === d.batch_name
      ? 'Compensatory class'
      : `Compensatory class · ${d.attended_batch_name}`;
type BatchHistory = { batchId: number; name: string; days: Day[] };

const STATUS: Record<string, { label: string; tone: Tone }> = {
  present: { label: 'Present', tone: 'good' },
  absent: { label: 'Absent', tone: 'bad' },
  none: { label: 'Not marked', tone: 'neutral' },
};

function summary(days: Day[]) {
  const present = days.filter((d) => d.status === 'present').length;
  const marked = days.filter((d) => d.status !== null).length;
  const unmarked = days.length - marked;
  const base = marked ? `${present} of ${marked} classes · ${Math.round((present * 100) / marked)}%` : 'No classes marked';
  return unmarked ? `${base} · ${unmarked} not marked` : base;
}

export function StudentAttendanceHistory({ studentId }: { studentId: number }) {
  const styles = useStyles();
  const [batches, setBatches] = useState<BatchHistory[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchAll<Day>((from, to) => supabase.rpc('student_attendance', { p_student_id: studentId }).range(from, to)).then((h) => {
      if (!live) return;
      if (h.error || !h.data) return setError(h.error?.message ?? 'Could not load attendance.');
      const groups = new Map<number, BatchHistory>();
      for (const d of h.data) {
        const g = groups.get(d.batch_id) ?? { batchId: d.batch_id, name: d.batch_name, days: [] };
        g.days.push(d);
        groups.set(d.batch_id, g);
      }
      setBatches([...groups.values()].sort((a, b) => a.name.localeCompare(b.name)));
    });
    return () => {
      live = false;
    };
  }, [studentId]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!batches) return <Spinner />;

  return (
    <View style={{ marginHorizontal: -16, gap: 4 }}>
      {batches.length === 0 && (
        <View style={styles.heading}>
          <Muted>No classes yet while a membership was active.</Muted>
        </View>
      )}
      {batches.map((b) => (
        <BatchBlock key={b.batchId} history={b} />
      ))}
    </View>
  );
}

function BatchBlock({ history }: { history: BatchHistory }) {
  const styles = useStyles();
  const [shown, setShown] = useState(PAGE);
  const today = studioToday();
  // Summaries count the batch's own classes; compensatory classes are listed but not counted.
  const own = history.days.filter((d) => d.compensation_kind === null);
  const thisMonth = own.filter((d) => d.class_date.startsWith(today.slice(0, 7)));
  const current = own.find((d) => d.membership_end >= today);
  const currentDays = current ? own.filter((d) => d.membership_id === current.membership_id) : [];

  return (
    <Card>
      <Title>{history.name}</Title>
      <View style={styles.summary}>
        <Text style={styles.summaryLabel}>This month</Text>
        <Muted>{summary(thisMonth)}</Muted>
      </View>
      {current && (
        <View style={styles.summary}>
          <Text style={styles.summaryLabel}>
            Current membership ({shortDate(current.membership_start)} – {shortDate(current.membership_end)})
          </Text>
          <Muted>{summary(currentDays)}</Muted>
        </View>
      )}
      <Text style={[styles.summaryLabel, styles.recent]}>Recent classes</Text>
      {history.days.slice(0, shown).map((d) => {
        const s = STATUS[d.status ?? 'none'];
        return (
          <Row key={`${d.class_date}-${d.attended_batch_name ?? ''}`}>
            <Muted>
              {dayLabel(d.class_date)} {d.class_date.slice(0, 4)}
              {d.compensation_kind !== null ? ` · ${compensationLabel(d)}` : ''}
            </Muted>
            <Badge label={s.label} tone={s.tone} />
          </Row>
        );
      })}
      {shown < history.days.length && <Button label="Show more" variant="plain" onPress={() => setShown((n) => n + PAGE)} />}
    </Card>
  );
}

const useStyles = makeStyles((t) => ({
  heading: { paddingHorizontal: 16, paddingBottom: 10 },
  summary: { gap: 2 },
  summaryLabel: { fontSize: 14, fontWeight: '600', color: t.text },
  recent: { marginTop: 6 },
}));
