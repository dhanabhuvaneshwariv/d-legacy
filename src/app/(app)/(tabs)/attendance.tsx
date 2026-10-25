import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { AttendanceRegister } from '@/components/attendance-register';
import { Badge, Button, Card, Choices, ErrorText, Muted, Row, Select, Spinner, Title } from '@/components/ui';
import { addDays, clockTime, dayLabel, isoWeekday, studioToday } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { makeStyles, useAppTheme } from '@/lib/theme';

const DAYS_BACK = 7;

type ClassSlot = { batch_id: number; name: string; start_time: string; end_time: string };
type Status = 'present' | 'absent';
type RosterRow = {
  student_id: number | null;
  student_number: number | null;
  trial_id: number | null;
  full_name: string;
  is_trial: boolean;
  attendance_status: Status | null;
  is_paused: boolean;
  pause_days_left: number | null;
};

const rowKey = (r: RosterRow) => (r.is_trial ? `t${r.trial_id}` : `s${r.student_id}`);

async function fetchClasses(studioId: number, date: string) {
  const [s, b] = await Promise.all([
    supabase
      .from('batch_schedules')
      .select('batch_id, start_time, end_time')
      .eq('studio_id', studioId)
      .eq('day_of_week', isoWeekday(date))
      .order('start_time'),
    supabase.from('batches').select('id, name').eq('studio_id', studioId).eq('is_active', true),
  ]);
  const error = s.error ?? b.error;
  if (error) return { data: null, error };
  const names = new Map((b.data as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const data = (s.data as Omit<ClassSlot, 'name'>[])
    .filter((x) => names.has(x.batch_id))
    .map((x): ClassSlot => ({ ...x, name: names.get(x.batch_id)! }));
  return { data, error: null };
}

type Preset = { batchId: number; date: string; key: string };

export default function Attendance() {
  const [mode, setMode] = useState<'mark' | 'history'>('mark');
  // Opened from a Today class card: that batch and date are pre-selected, once per request (t).
  const params = useLocalSearchParams<{ batchId?: string; date?: string; t?: string }>();
  const preset: Preset | null = params.batchId && params.date && params.t ? { batchId: Number(params.batchId), date: params.date, key: params.t } : null;
  const [seenPreset, setSeenPreset] = useState<string | null>(null);
  if (preset && preset.key !== seenPreset) {
    setSeenPreset(preset.key);
    setMode('mark');
  }
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <Choices
          options={[
            { value: 'mark', label: 'Mark' },
            { value: 'history', label: 'History' },
          ]}
          value={mode}
          onChange={setMode}
        />
      </View>
      {/* Mark stays mounted so unsaved ticks survive a look at History; History remounts to show fresh saves. */}
      <View style={{ flex: 1, display: mode === 'mark' ? 'flex' : 'none' }}>
        <MarkAttendance preset={preset} />
      </View>
      {mode === 'history' && <AttendanceRegister />}
    </View>
  );
}

function MarkAttendance({ preset }: { preset: Preset | null }) {
  const studioId = useStudioId();
  const styles = useStyles();
  const theme = useAppTheme();
  const today = studioToday();
  const dates = Array.from({ length: DAYS_BACK + 1 }, (_, i) => addDays(today, -i));

  const [date, setDate] = useState(today);
  const [batchId, setBatchId] = useState<number | null>(null);
  const [classes, setClasses] = useState<ClassSlot[] | null>(null);
  const [roster, setRoster] = useState<RosterRow[] | null>(null);
  const [present, setPresent] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [seenPreset, setSeenPreset] = useState<string | null>(null);
  if (preset && preset.key !== seenPreset) {
    setSeenPreset(preset.key);
    setDate(preset.date);
    setBatchId(preset.batchId);
    setClasses(null);
    setRoster(null);
    setPresent(new Set());
    setError(null);
  }

  useFocusEffect(
    useCallback(() => {
      let live = true;
      fetchClasses(studioId, date).then(({ data, error }) => {
        if (!live) return;
        setError(error?.message ?? null);
        setClasses(data);
        setBatchId((id) => (data?.some((c) => c.batch_id === id) ? id : null));
      });
      return () => {
        live = false;
      };
    }, [studioId, date]),
  );

  // seenPreset is a dependency because tapping the same class on Today again clears the roster without
  // changing batchId or date; without it the roster would never reload and the spinner would stay up.
  useEffect(() => {
    if (batchId === null) return;
    let live = true;
    supabase.rpc('attendance_roster', { p_batch_id: batchId, p_session_date: date }).then(({ data, error }) => {
      if (!live) return;
      if (error) return setError(error.message);
      const rows = data as RosterRow[];
      setRoster(rows);
      setPresent(new Set(rows.filter((r) => r.attendance_status === 'present').map(rowKey)));
    });
    return () => {
      live = false;
    };
  }, [batchId, date, seenPreset]);

  function pickDate(next: string) {
    if (next === date) return;
    setDate(next);
    setClasses(null);
    setBatchId(null);
    setRoster(null);
    setError(null);
  }

  function pickBatch(next: number) {
    if (next === batchId) return;
    setBatchId(next);
    setRoster(null);
    setError(null);
  }

  function toggle(key: string) {
    setPresent((p) => {
      const next = new Set(p);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  const statusOf = (r: RosterRow): Status => (present.has(rowKey(r)) ? 'present' : 'absent');
  const visible = batchId !== null ? roster : null;
  // A student on pause is listed but cannot be marked; the database ignores them in counts and saves.
  const markable = visible?.filter((r) => !r.is_paused) ?? [];
  const dirty = markable.some((r) => r.attendance_status !== statusOf(r));

  async function save() {
    if (!roster || batchId === null) return;
    setBusy(true);
    setError(null);
    const entries = roster
      .filter((r) => !r.is_paused)
      .map((r) => (r.is_trial ? { trial_id: r.trial_id, status: statusOf(r) } : { student_id: r.student_id, status: statusOf(r) }));
    const { error } = await supabase.rpc('mark_attendance', { p_batch_id: batchId, p_session_date: date, p_entries: entries });
    setBusy(false);
    if (error) return setError(error.message);
    const saved = roster.map((r) => ({ ...r, attendance_status: statusOf(r) }));
    // Skip if the admin switched date or batch while saving.
    setRoster((current) => (current === roster ? saved : current));
  }

  return (
    <FlatList
      data={visible ?? []}
      extraData={present}
      keyExtractor={rowKey}
      contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={
        <View style={styles.filters}>
          <Select
            label="Date"
            placeholder="Choose a date"
            options={dates.map((d, i) => ({
              value: d,
              label: `${i === 0 ? 'Today · ' : i === 1 ? 'Yesterday · ' : ''}${dayLabel(d)}`,
            }))}
            value={date}
            onChange={pickDate}
          />
          {classes === null ? (
            !error && <Spinner />
          ) : classes.length === 0 ? (
            <Muted>No active batch has a class on this day.</Muted>
          ) : (
            <Select
              label="Batch"
              placeholder="Choose a batch"
              options={classes.map((c) => ({
                value: c.batch_id,
                label: `${c.name} · ${clockTime(c.start_time)}–${clockTime(c.end_time)}`,
              }))}
              value={batchId}
              onChange={pickBatch}
            />
          )}
          {error && <ErrorText>{error}</ErrorText>}
        </View>
      }
      ListEmptyComponent={
        batchId === null || error ? undefined : visible === null ? (
          <Spinner />
        ) : (
          <View style={styles.empty}>
            <Muted>No student has an active membership in this batch on this day.</Muted>
          </View>
        )
      }
      ListFooterComponent={
        visible?.length ? (
          <View style={styles.footer}>
            <Muted>
              {markable.filter((r) => statusOf(r) === 'present').length} of {markable.length} present. Anyone not marked
              present is saved as absent.
            </Muted>
            <Muted>{dirty ? 'Not saved yet.' : 'Saved.'}</Muted>
            <Button label="Save attendance" onPress={save} busy={busy} disabled={!dirty} />
          </View>
        ) : undefined
      }
      renderItem={({ item }) => {
        const on = statusOf(item) === 'present';
        return (
          <Card>
            <Row>
              <View style={styles.name}>
                <Title>{item.is_trial ? item.full_name : `#${item.student_number} ${item.full_name}`}</Title>
                {item.is_trial && <Badge label="Trial" tone="info" />}
              </View>
              {item.is_paused ? (
                <View style={styles.paused}>
                  <Badge label="Paused" tone="info" />
                  {item.pause_days_left !== null && <Muted>{item.pause_days_left} {item.pause_days_left === 1 ? 'day' : 'days'} left</Muted>}
                </View>
              ) : (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${item.full_name} present`}
                onPress={() => toggle(rowKey(item))}
                style={({ pressed }) => [styles.toggle, on && styles.toggleOn, pressed && styles.pressed]}>
                <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={on ? theme.onPrimary : theme.accent} />
                <Text style={[styles.toggleText, on && styles.toggleTextOn]}>{on ? 'Present' : 'Mark Present'}</Text>
              </Pressable>
              )}
            </Row>
          </Card>
        );
      }}
    />
  );
}

const useStyles = makeStyles((t) => ({
  filters: { padding: 16, gap: 14 },
  footer: { paddingHorizontal: 16, paddingTop: 6, gap: 10 },
  empty: { paddingHorizontal: 16 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  paused: { alignItems: 'flex-end', gap: 4 },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.accent,
  },
  toggleOn: { backgroundColor: t.primary, borderColor: t.primary },
  toggleText: { fontSize: 14, fontWeight: '600', color: t.accent },
  toggleTextOn: { color: t.onPrimary },
  pressed: { opacity: 0.7 },
}));
