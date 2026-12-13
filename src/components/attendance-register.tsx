import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { ErrorText, Muted, Select, Spinner } from '@/components/ui';
import { monthLabel, nextMonth, recentMonths, weekdayShort } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { fetchAll, supabase } from '@/lib/supabase';
import { makeStyles } from '@/lib/theme';

const MONTHS = 12;

type Status = 'present' | 'absent';
type BatchOption = { id: number; name: string; is_active: boolean };
type Entry = {
  session_date: string;
  student_id: number | null;
  trial_id: number | null;
  full_name: string;
  student_number: number | null;
  is_trial: boolean;
  status: Status;
  is_compensation: boolean;
  compensation_kind: 'credit' | 'open' | null;
  compensation_from: string | null;
};
// note: shown under the name, e.g. "Trial" or "Compensatory class" (only when every entry in the row is one).
type RegisterRow = { key: string; name: string; label: string; isTrial: boolean; note: string | null; cells: Map<string, Status> };
type Register = { dates: string[]; rows: RegisterRow[] };

const entryNote = (e: Entry) =>
  e.is_trial ? 'Trial' : !e.is_compensation ? null : e.compensation_kind === 'open' ? `From ${e.compensation_from}` : 'Compensatory class';

function fetchEntries(batchId: number, month: string) {
  return fetchAll<Entry>((from, to) =>
    supabase
      .from('attendance_history')
      .select('session_date, student_id, trial_id, full_name, student_number, is_trial, status, is_compensation, compensation_kind, compensation_from')
      .eq('batch_id', batchId)
      .gte('session_date', `${month}-01`)
      .lt('session_date', `${nextMonth(month)}-01`)
      .order('session_date')
      .order('student_id')
      .order('trial_id')
      .range(from, to),
  );
}

// Who took each class of the batch that month.
async function fetchTakenBy(batchId: number, month: string) {
  const { data, error } = await supabase
    .from('class_sessions')
    .select('session_date, instructors(full_name)')
    .eq('batch_id', batchId)
    .gte('session_date', `${month}-01`)
    .lt('session_date', `${nextMonth(month)}-01`)
    .not('instructor_id', 'is', null)
    .order('session_date');
  if (error) return { data: null, error };
  const rows = data as unknown as { session_date: string; instructors: { full_name: string } | null }[];
  return { data: rows.map((r) => ({ date: r.session_date, name: r.instructors?.full_name ?? '' })), error: null };
}

function buildRegister(entries: Entry[]): Register {
  const rows = new Map<string, RegisterRow>();
  for (const e of entries) {
    const key = e.is_trial ? `t${e.trial_id}` : `s${e.student_id}`;
    let row = rows.get(key);
    if (!row) {
      const label = e.is_trial ? e.full_name : `#${e.student_number} ${e.full_name}`;
      row = { key, name: e.full_name, label, isTrial: e.is_trial, note: entryNote(e), cells: new Map() };
      rows.set(key, row);
    } else if (row.note !== entryNote(e)) {
      row.note = null;
    }
    row.cells.set(e.session_date, e.status);
  }
  return {
    dates: [...new Set(entries.map((e) => e.session_date))],
    rows: [...rows.values()].sort((a, b) => Number(a.isTrial) - Number(b.isTrial) || a.name.localeCompare(b.name)),
  };
}

export function AttendanceRegister() {
  const studioId = useStudioId();
  const styles = useStyles();
  const months = recentMonths(MONTHS);

  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [batchId, setBatchId] = useState<number | null>(null);
  const [month, setMonth] = useState(months[0]);
  const [register, setRegister] = useState<Register | null>(null);
  const [takenBy, setTakenBy] = useState<{ date: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      supabase
        .from('batches')
        .select('id, name, is_active')
        .eq('studio_id', studioId)
        .order('is_active', { ascending: false })
        .order('name')
        .then(({ data, error }) => {
          if (!live) return;
          if (error) return setError(error.message);
          setBatches(data as BatchOption[]);
        });
      return () => {
        live = false;
      };
    }, [studioId]),
  );

  useFocusEffect(
    useCallback(() => {
      if (batchId === null) return;
      let live = true;
      Promise.all([fetchEntries(batchId, month), fetchTakenBy(batchId, month)]).then(([entries, taken]) => {
        if (!live) return;
        const failed = entries.error ?? taken.error;
        if (failed) return setError(failed.message);
        setRegister(buildRegister(entries.data ?? []));
        setTakenBy(taken.data ?? []);
      });
      return () => {
        live = false;
      };
    }, [batchId, month]),
  );

  function pickBatch(next: number) {
    if (next === batchId) return;
    setBatchId(next);
    setRegister(null);
    setError(null);
  }

  function pickMonth(next: string) {
    if (next === month) return;
    setMonth(next);
    setRegister(null);
    setError(null);
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Select
        label="Batch"
        placeholder="Choose a batch"
        options={batches.map((b) => ({ value: b.id, label: b.is_active ? b.name : `${b.name} (archived)` }))}
        value={batchId}
        onChange={pickBatch}
      />
      <Select
        label="Month"
        placeholder="Choose a month"
        options={months.map((m) => ({ value: m, label: monthLabel(m) }))}
        value={month}
        onChange={pickMonth}
      />
      {error && <ErrorText>{error}</ErrorText>}
      {batchId === null || error ? null : register === null ? (
        <Spinner />
      ) : register.dates.length === 0 ? (
        <Muted>No attendance saved for this batch in {monthLabel(month)}.</Muted>
      ) : (
        <>
          <Muted>
            {register.dates.length} {register.dates.length === 1 ? 'class' : 'classes'} saved in {monthLabel(month)}. P = present, A
            = absent, – = no active membership that day.
          </Muted>
          <Grid register={register} />
          {takenBy.length > 0 && (
            <Muted>Taken by: {takenBy.map((t) => `${weekdayShort(t.date)} ${Number(t.date.slice(8))} – ${t.name}`).join(' · ')}</Muted>
          )}
        </>
      )}
    </ScrollView>
  );
}

function Grid({ register }: { register: Register }) {
  const styles = useStyles();
  return (
    <View style={styles.grid}>
      <View style={styles.nameCol}>
        <View style={[styles.cell, styles.head]}>
          <Text style={styles.headText}>Student</Text>
        </View>
        {register.rows.map((r) => (
          <View key={r.key} style={[styles.cell, styles.nameCell]}>
            <Text style={styles.name} numberOfLines={1}>
              {r.label}
            </Text>
            {r.note && (
              <Text style={styles.trial} numberOfLines={1}>
                {r.note}
              </Text>
            )}
          </View>
        ))}
      </View>
      <ScrollView horizontal>
        <View>
          <View style={styles.gridRow}>
            {register.dates.map((d) => (
              <View key={d} style={[styles.cell, styles.head, styles.dateCell]}>
                <Text style={styles.headText}>{weekdayShort(d)}</Text>
                <Text style={styles.headText}>{Number(d.slice(8))}</Text>
              </View>
            ))}
            <View style={[styles.cell, styles.head, styles.pctCell]}>
              <Text style={styles.headText}>%</Text>
            </View>
          </View>
          {register.rows.map((r) => {
            const marked = [...r.cells.values()];
            const present = marked.filter((s) => s === 'present').length;
            return (
              <View key={r.key} style={styles.gridRow}>
                {register.dates.map((d) => {
                  const s = r.cells.get(d);
                  return (
                    <View key={d} style={[styles.cell, styles.dateCell]}>
                      {s ? (
                        <View style={[styles.mark, s === 'present' ? styles.present : styles.absent]}>
                          <Text style={s === 'present' ? styles.presentText : styles.absentText}>{s === 'present' ? 'P' : 'A'}</Text>
                        </View>
                      ) : (
                        <Text style={styles.none}>–</Text>
                      )}
                    </View>
                  );
                })}
                <View style={[styles.cell, styles.pctCell]}>
                  <Text style={styles.pct}>{Math.round((present * 100) / marked.length)}%</Text>
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const CELL_HEIGHT = 44;

const useStyles = makeStyles((t) => ({
  body: { padding: 16, gap: 14, paddingBottom: 32 },
  grid: { flexDirection: 'row', borderWidth: 1, borderColor: t.border, borderRadius: 12, backgroundColor: t.card, overflow: 'hidden' },
  nameCol: { width: 150, borderRightWidth: 1, borderRightColor: t.border },
  gridRow: { flexDirection: 'row' },
  cell: { height: CELL_HEIGHT, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: t.border },
  head: { backgroundColor: t.background },
  headText: { fontSize: 12, fontWeight: '600', color: t.muted, textAlign: 'center' },
  nameCell: { paddingHorizontal: 10 },
  name: { fontSize: 14, color: t.text },
  trial: { fontSize: 11, color: t.muted },
  dateCell: { width: 44, alignItems: 'center' },
  pctCell: { width: 56, alignItems: 'center' },
  mark: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  present: { backgroundColor: t.tones.good.bg },
  absent: { backgroundColor: t.tones.bad.bg },
  presentText: { fontSize: 13, fontWeight: '700', color: t.tones.good.fg },
  absentText: { fontSize: 13, fontWeight: '700', color: t.tones.bad.fg },
  none: { fontSize: 14, color: t.muted },
  pct: { fontSize: 13, fontWeight: '600', color: t.text },
}));
