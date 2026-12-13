import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { AddCompensation } from '@/components/add-compensation';
import { AttendanceRegister } from '@/components/attendance-register';
import { Badge, Button, Card, Choices, ErrorText, Muted, Row, Select, Spinner, Title } from '@/components/ui';
import { fetchCompensationGroups, type CompensationGroup } from '@/lib/compensation';
import { fetchInstructors, type Instructor } from '@/lib/instructors';
import { useCan } from '@/lib/permissions';
import { addDays, clockTime, dayLabel, isoWeekday, statusInfo, studioToday } from '@/lib/format';
import { useStudio, useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { makeStyles, useAppTheme } from '@/lib/theme';

const DAYS_BACK = 7;

type ClassSlot = { batch_id: number; name: string; start_time: string; end_time: string; group: CompensationGroup | null };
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
  // A compensatory class (or open-access visit): always present, added and removed with its own buttons.
  is_compensation: boolean;
  compensation_kind: 'credit' | 'open' | null;
  compensation_from: string | null;
  attendance_id: number | null;
};

const rowKey = (r: RosterRow) => (r.is_trial ? `t${r.trial_id}` : r.is_compensation ? `c${r.attendance_id}` : `s${r.student_id}`);

async function fetchClasses(studioId: number, date: string) {
  const [s, b, g] = await Promise.all([
    supabase
      .from('batch_schedules')
      .select('batch_id, start_time, end_time')
      .eq('studio_id', studioId)
      .eq('day_of_week', isoWeekday(date))
      .order('start_time'),
    supabase.from('batches').select('id, name, compensation_group_id').eq('studio_id', studioId).eq('is_active', true),
    fetchCompensationGroups(studioId),
  ]);
  const error = s.error ?? b.error ?? g.error;
  if (error) return { data: null, error };
  const groups = new Map((g.data ?? []).map((x) => [x.id, x]));
  const batches = new Map((b.data as { id: number; name: string; compensation_group_id: number | null }[]).map((x) => [x.id, x]));
  const data = (s.data as Omit<ClassSlot, 'name' | 'group'>[])
    .filter((x) => batches.has(x.batch_id))
    .map((x): ClassSlot => {
      const batch = batches.get(x.batch_id)!;
      return { ...x, name: batch.name, group: groups.get(batch.compensation_group_id ?? -1) ?? null };
    });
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
  // An instructor's own login: they are pre-selected as the class's instructor (they can still change it).
  const myInstructorId = useStudio().studio?.instructorId ?? null;
  const canMark = useCan('attendance');
  const canCompensate = useCan('compensation');
  const styles = useStyles();
  const theme = useAppTheme();
  const today = studioToday();
  const dates = Array.from({ length: DAYS_BACK + 1 }, (_, i) => addDays(today, -i));

  const [date, setDate] = useState(today);
  const [batchId, setBatchId] = useState<number | null>(null);
  const [classes, setClasses] = useState<ClassSlot[] | null>(null);
  const [roster, setRoster] = useState<RosterRow[] | null>(null);
  const [present, setPresent] = useState<Set<string>>(new Set());
  const [newIds, setNewIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Who took the class: required to save. savedInstructor is what the database has for this class.
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [instructorId, setInstructorId] = useState<number | null>(null);
  const [savedInstructor, setSavedInstructor] = useState<number | null>(null);

  const [seenPreset, setSeenPreset] = useState<string | null>(null);
  if (preset && preset.key !== seenPreset) {
    setSeenPreset(preset.key);
    setDate(preset.date);
    setBatchId(preset.batchId);
    setClasses(null);
    setRoster(null);
    setPresent(new Set());
    setInstructorId(null);
    setSavedInstructor(null);
    setError(null);
  }

  useFocusEffect(
    useCallback(() => {
      let live = true;
      fetchInstructors(studioId).then(({ data }) => {
        if (live && data) setInstructors(data.filter((i) => i.is_active));
      });
      return () => {
        live = false;
      };
    }, [studioId]),
  );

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
    Promise.all([
      supabase.rpc('attendance_roster', { p_batch_id: batchId, p_session_date: date }),
      supabase.from('class_sessions').select('instructor_id').eq('batch_id', batchId).eq('session_date', date).maybeSingle(),
    ]).then(async ([{ data, error }, session]) => {
      if (!live) return;
      const failed = error ?? session.error;
      if (failed) return setError(failed.message);
      const rows = data as RosterRow[];
      setRoster(rows);
      setPresent(new Set(rows.filter((r) => r.attendance_status === 'present').map(rowKey)));
      const taken = (session.data as { instructor_id: number | null } | null)?.instructor_id ?? null;
      setSavedInstructor(taken);
      setInstructorId(taken ?? myInstructorId);
      // Students in their first 30 days carry the "New" tag here too.
      const ids = rows.flatMap((r) => (r.student_id === null ? [] : [r.student_id]));
      if (!ids.length) return setNewIds(new Set());
      const n = await supabase.from('student_overview').select('id').in('id', ids).eq('is_new', true);
      if (live && !n.error) setNewIds(new Set((n.data as { id: number }[]).map((x) => x.id)));
    });
    return () => {
      live = false;
    };
  }, [batchId, date, seenPreset, myInstructorId]);

  function pickDate(next: string) {
    if (next === date) return;
    setDate(next);
    setClasses(null);
    setBatchId(null);
    setRoster(null);
    setInstructorId(null);
    setSavedInstructor(null);
    setError(null);
  }

  function pickBatch(next: number) {
    if (next === batchId) return;
    setBatchId(next);
    setRoster(null);
    setInstructorId(null);
    setSavedInstructor(null);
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
  // Compensatory classes are always present and are added or removed on their own.
  const markable = visible?.filter((r) => !r.is_paused && !r.is_compensation) ?? [];
  const compensations = visible?.filter((r) => r.is_compensation).length ?? 0;
  const dirty = markable.some((r) => r.attendance_status !== statusOf(r)) || instructorId !== savedInstructor;
  const slot = classes?.find((c) => c.batch_id === batchId);
  const addLabel = slot?.group?.access === 'open' ? `+ Add ${slot.group.name} member` : '+ Add compensation';

  // Reloads only the compensatory classes, so ticks not saved yet stay as they are.
  async function refreshCompensations() {
    if (batchId === null || !roster) return;
    const before = roster;
    const { data, error } = await supabase.rpc('attendance_roster', { p_batch_id: batchId, p_session_date: date });
    if (error) return setError(error.message);
    const fresh = (data as RosterRow[]).filter((r) => r.is_compensation);
    const merged = [...before.filter((r) => !r.is_compensation && !r.is_trial), ...fresh, ...before.filter((r) => r.is_trial)];
    // Skip if the admin switched date or batch meanwhile.
    setRoster((current) => (current === before ? merged : current));
    // Someone just added from another batch can be New too.
    const ids = fresh.flatMap((r) => (r.student_id === null ? [] : [r.student_id]));
    if (!ids.length) return;
    const n = await supabase.from('student_overview').select('id').in('id', ids).eq('is_new', true);
    if (!n.error) setNewIds((s) => new Set([...s, ...(n.data as { id: number }[]).map((x) => x.id)]));
  }

  async function removeCompensation(r: RosterRow) {
    setError(null);
    const { error } = await supabase.rpc('remove_compensation', { p_attendance_id: r.attendance_id });
    if (error) return setError(error.message);
    await refreshCompensations();
  }

  async function save() {
    if (!roster || batchId === null) return;
    if (instructorId === null) return setError('Choose the instructor who took this class.');
    setBusy(true);
    setError(null);
    const entries = roster
      .filter((r) => !r.is_paused && !r.is_compensation)
      .map((r) => (r.is_trial ? { trial_id: r.trial_id, status: statusOf(r) } : { student_id: r.student_id, status: statusOf(r) }));
    const { error } = await supabase.rpc('mark_attendance', {
      p_batch_id: batchId,
      p_session_date: date,
      p_entries: entries,
      p_instructor_id: instructorId,
    });
    setBusy(false);
    if (error) return setError(error.message);
    const saved = roster.map((r) => ({ ...r, attendance_status: statusOf(r) }));
    // Skip if the admin switched date or batch while saving.
    setRoster((current) => (current === roster ? saved : current));
    setSavedInstructor(instructorId);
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
          {canMark && batchId !== null && visible !== null && (
            <Select
              label="Instructor"
              placeholder={instructors.length ? 'Choose who took this class' : 'No instructors yet (Manage → Instructors)'}
              options={instructors.map((i) => ({ value: i.id, label: i.full_name }))}
              value={instructorId}
              onChange={setInstructorId}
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
        batchId !== null && visible ? (
          <View style={styles.footer}>
            {canMark && markable.length > 0 && (
              <>
                <Muted>
                  {markable.filter((r) => statusOf(r) === 'present').length} of {markable.length} present. Anyone not marked
                  present is saved as absent.
                </Muted>
                <Muted>{instructorId === null ? 'Choose the instructor to save.' : dirty ? 'Not saved yet.' : 'Saved.'}</Muted>
                <Button label="Save attendance" onPress={save} busy={busy} disabled={!dirty || instructorId === null} />
              </>
            )}
            {compensations > 0 && (
              <Muted>
                {compensations} {compensations === 1 ? 'student' : 'students'} added from other batches (saved as present).
              </Muted>
            )}
            {canCompensate && slot && !slot.group && (
              <Muted>This batch is in no compensation group, so only 1-month extra classes can be added here.</Muted>
            )}
            {canCompensate && <AddCompensation key={`${batchId}-${date}`} batchId={batchId} date={date} label={addLabel} onAdded={refreshCompensations} />}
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
                {item.is_trial && <Badge label="Trial" tone="grey" />}
                {item.is_compensation && (
                  <Badge label={item.compensation_kind === 'open' ? `From ${item.compensation_from}` : 'Compensatory class'} tone="grey" />
                )}
                {item.student_id !== null && newIds.has(item.student_id) && <Badge label={statusInfo('new').label} tone={statusInfo('new').tone} />}
              </View>
              {item.is_compensation ? (
                <View style={styles.paused}>
                  <Badge label="Present" tone="good" />
                  {canCompensate && <Button label="Remove" variant="plain" onPress={() => removeCompensation(item)} />}
                </View>
              ) : item.is_paused ? (
                <View style={styles.paused}>
                  <Badge label={statusInfo('paused').label} tone={statusInfo('paused').tone} />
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
