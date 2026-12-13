import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Linking, View } from 'react-native';

import { TrialCard } from '@/components/trial-card';
import { Badge, Button, Card, Choices, ErrorText, Fab, FAB_CLEARANCE, Field, IconButton, Muted, Row, StateMessage, Title } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { archivedNote, dayLabel, rupees, shortDate, statusInfo, studioToday } from '@/lib/format';
import { useCan, useCanAny } from '@/lib/permissions';
import { useStudio, useStudioId } from '@/lib/studio';
import { fetchAll, supabase } from '@/lib/supabase';
import { isArchivedStage, reminderMessage, reminderOptions, TRIAL_COLUMNS, whatsappUrl, type TrialRow, type TrialStage } from '@/lib/trials';
import { useLoad } from '@/lib/use-load';

type StudentRow = {
  id: number;
  student_number: number;
  full_name: string;
  phone: string | null;
  is_kid: boolean;
  guardian1_name: string | null;
  guardian1_phone: string | null;
  guardian2_name: string | null;
  guardian2_phone: string | null;
  status: string;
  outstanding_rupees: number;
  latest_end_date: string | null;
  is_new: boolean;
  has_current_membership: boolean;
  archived_at: string | null;
  archive_reason: string | null;
};

const fetchStudents = (studioId: number) =>
  fetchAll<StudentRow>((from, to) =>
    supabase
      .from('student_overview')
      .select(
        'id, student_number, full_name, phone, is_kid, guardian1_name, guardian1_phone, guardian2_name, guardian2_phone, status, outstanding_rupees, latest_end_date, is_new, has_current_membership, archived_at, archive_reason',
      )
      .eq('studio_id', studioId)
      .order('student_number')
      .range(from, to),
  );

type Mode = 'current' | 'trials' | 'archived';
type TrialItem = TrialRow & { lastReminder: string | null };
type Item = { kind: 'student'; row: StudentRow } | { kind: 'trial'; row: TrialItem };
type ReminderOption = ReturnType<typeof reminderOptions>[number];
type PendingReminder = { trial: TrialRow; message: string; slot: number };

async function fetchTrials(studioId: number) {
  const [t, r] = await Promise.all([
    fetchAll<TrialRow>((from, to) =>
      supabase.from('trial_overview').select(TRIAL_COLUMNS).eq('studio_id', studioId).order('lead_id').range(from, to),
    ),
    fetchAll<{ trial_id: number; created_at: string }>((from, to) =>
      supabase
        .from('trial_reminder_logs')
        .select('trial_id, created_at')
        .eq('studio_id', studioId)
        .eq('outcome', 'owner_confirmed_sent')
        .order('id')
        .range(from, to),
    ),
  ]);
  if (t.error || r.error) return { data: null, error: t.error ?? r.error };
  // Matched by trial, so reminders about an earlier, cancelled trial don't show on a new one.
  const last = new Map<number, string>();
  for (const l of r.data) if (!last.has(l.trial_id) || l.created_at > last.get(l.trial_id)!) last.set(l.trial_id, l.created_at);
  return {
    data: t.data.map((x): TrialItem => ({ ...x, lastReminder: x.trial_id === null ? null : (last.get(x.trial_id) ?? null) })),
    error: null,
  };
}

// Most urgent first: follow-ups that end soonest (no-shows first), then upcoming trials, then cancelled ones.
const STAGE_ORDER: Record<TrialStage, number> = {
  no_show: 0,
  follow_up: 1,
  booked: 2,
  cancelled: 3,
  no_trial: 4,
  not_converted: 5,
  archived_no_show: 6,
  archived_cancelled: 7,
};
const byUrgency = (a: TrialRow, b: TrialRow) =>
  STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
  (a.follow_up_ends_on ?? '').localeCompare(b.follow_up_ends_on ?? '') ||
  a.full_name.localeCompare(b.full_name);

export default function Students() {
  const studioId = useStudioId();
  const canArchive = useCan('archive_students');
  const canRegister = useCan('register');
  const canTrials = useCan('trials');
  const canTrialReminders = useCan('trial_reminders');
  // The student edit screen has something for them to do.
  const canOpenStudent = useCanAny('edit_students', 'sell', 'balance_payments', 'family_payments', 'pause_memberships', 'start_dates', 'cancel_memberships', 'void_payments');
  const { studio } = useStudio();
  const students = useLoad(fetchStudents, studioId);
  const trials = useLoad(fetchTrials, studioId);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<Mode>('current');
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingReminder | null>(null);
  const [choosing, setChoosing] = useState<TrialRow | null>(null);
  const [logging, setLogging] = useState(false);
  const today = studioToday();

  // Archiving keeps memberships, payments and attendance; the student just leaves every list and count.
  async function remove(s: StudentRow) {
    const ok = await confirmAction(
      `Remove #${s.student_number} ${s.full_name}?`,
      'They will be hidden from student lists, attendance and counts. Their memberships, payments and attendance history are kept.',
      'Remove',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.rpc('set_student_archived', { p_student_id: s.id, p_archived: true });
    if (error) return setActionError(error.message);
    void students.reload();
  }

  // With a running, upcoming, paused or part-paid membership they come straight back (the database reopens their
  // enrolment). Otherwise restoring means choosing a membership and recording its payment first.
  async function restore(s: StudentRow) {
    if (!s.has_current_membership) {
      router.push({ pathname: '/enroll/[studentId]', params: { studentId: String(s.id), restore: '1' } });
      return;
    }
    const ok = await confirmAction(
      `Restore #${s.student_number} ${s.full_name}?`,
      'They will appear in student lists, attendance and counts again.',
      'Restore',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.rpc('set_student_archived', { p_student_id: s.id, p_archived: false });
    if (error) return setActionError(error.message);
    void students.reload();
  }

  async function cancelTrial(t: TrialRow) {
    const ok = await confirmAction(
      `Cancel ${t.full_name}'s trial?`,
      `The trial on ${dayLabel(t.trial_date!)} will be cancelled. They can be booked for a trial again later.`,
      'Yes, cancel trial',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.rpc('cancel_trial', { p_trial_id: t.trial_id });
    if (error) return setActionError(error.message);
    void trials.reload();
  }

  // With two guardians the owner picks who to message first; the link then opens straight from that tap
  // (browsers block pop-ups opened after an await).
  function startReminder(t: TrialRow) {
    setActionError(null);
    const options = reminderOptions(t);
    if (options.length === 0) return setActionError('There is no phone number to remind.');
    if (options.length === 1) remind(t, options[0]);
    else setChoosing(t);
  }

  function remind(t: TrialRow, to: ReminderOption) {
    setChoosing(null);
    const message = reminderMessage(t, studio?.name ?? 'our studio', to);
    Linking.openURL(whatsappUrl(to.phone, message)).then(
      () => setPending({ trial: t, message, slot: to.slot }),
      () => setActionError('Could not open WhatsApp.'),
    );
  }

  // WhatsApp can't report whether Send was pressed, so the owner confirms.
  async function answerReminder(sent: boolean) {
    if (!pending) return;
    setLogging(true);
    const { error } = await supabase.rpc('log_trial_reminder', {
      p_lead_id: pending.trial.lead_id,
      p_message: pending.message,
      p_sent: sent,
      p_slot: pending.slot,
    });
    setLogging(false);
    if (error) return setActionError(error.message);
    setPending(null);
    void trials.reload();
  }

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const studentRows = (students.data ?? []).filter((s) => (s.status === 'archived') === (mode === 'archived'));
    const trialRows = (trials.data ?? []).filter((t) => isArchivedStage(t.stage) === (mode === 'archived'));
    const matchStudent = (s: StudentRow) =>
      !q ||
      s.full_name.toLowerCase().includes(q) ||
      String(s.student_number) === q.replace(/^#/, '') ||
      !!s.phone?.includes(q) ||
      [s.guardian1_phone, s.guardian2_phone].some((p) => !!p?.includes(q)) ||
      [s.guardian1_name, s.guardian2_name].some((n) => !!n?.toLowerCase().includes(q));
    const matchTrial = (t: TrialRow) =>
      !q ||
      t.full_name.toLowerCase().includes(q) ||
      !!t.phone?.includes(q) ||
      [t.guardian_phone, t.guardian2_phone].some((p) => !!p?.includes(q));

    const studentItems = studentRows.filter(matchStudent).map((row): Item => ({ kind: 'student', row }));
    const trialItems = trialRows.filter(matchTrial).sort(byUrgency).map((row): Item => ({ kind: 'trial', row }));
    return mode === 'current' ? studentItems : mode === 'trials' ? trialItems : [...studentItems, ...trialItems];
  }, [students.data, trials.data, query, mode]);

  const needsStudents = mode !== 'trials';
  const needsTrials = mode !== 'current';
  const isLoading = (needsStudents && students.isLoading) || (needsTrials && trials.isLoading);
  const error = (needsStudents ? students.error : null) ?? (needsTrials ? trials.error : null);

  const emptyText = query
    ? 'Nobody matches.'
    : mode === 'trials'
      ? 'No trial members. Tap + to book a trial.'
      : mode === 'archived'
        ? 'No archived students or unconverted trials.'
        : 'No students yet. Tap + to add one.';

  const archived = mode === 'archived';

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={items}
        keyExtractor={(i) => `${i.kind}${i.kind === 'student' ? i.row.id : i.row.lead_id}`}
        refreshing={isLoading}
        onRefresh={() => {
          void students.reload();
          void trials.reload();
        }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }}
        ListHeaderComponent={
          <View style={{ padding: 16, gap: 10 }}>
            <Choices
              options={[
                { value: 'current', label: 'Current' },
                { value: 'trials', label: 'Trials' },
                { value: 'archived', label: 'Archived' },
              ]}
              value={mode}
              onChange={setMode}
            />
            <Field label="Search" placeholder="Name, number or phone" value={query} onChangeText={setQuery} autoCorrect={false} />
            {choosing && (
              <Card>
                <Title>Remind who?</Title>
                {reminderOptions(choosing).map((o) => (
                  <Button key={o.slot} label={`${o.name} · ${o.phone}`} variant="plain" onPress={() => remind(choosing, o)} />
                ))}
                <Button label="Cancel" variant="plain" onPress={() => setChoosing(null)} />
              </Card>
            )}
            {pending && (
              <Card>
                <Title>Did you send the reminder to {pending.trial.full_name}?</Title>
                <Muted>WhatsApp can&apos;t tell us, so please confirm.</Muted>
                <Button label="Yes, sent" onPress={() => answerReminder(true)} busy={logging} />
                <Button label="No, not sent" variant="plain" onPress={() => answerReminder(false)} disabled={logging} />
              </Card>
            )}
            {actionError && <ErrorText>{actionError}</ErrorText>}
          </View>
        }
        ListEmptyComponent={<StateMessage isLoading={isLoading} error={error} empty={emptyText} />}
        renderItem={({ item }) => {
          if (item.kind === 'trial') {
            const t = item.row;
            return (
              <TrialCard
                trial={t}
                lastReminder={t.lastReminder}
                today={today}
                onBook={canTrials ? () => router.push({ pathname: '/trial/new', params: { leadId: String(t.lead_id) } }) : undefined}
                onCancel={canTrials ? () => cancelTrial(t) : undefined}
                onConvert={canRegister ? () => router.push({ pathname: '/student/new', params: { leadId: String(t.lead_id) } }) : undefined}
                onRemind={canTrialReminders ? () => startReminder(t) : undefined}
              />
            );
          }
          const s = item.row;
          const status = statusInfo(s.status);
          const newTag = statusInfo('new');
          return (
            <Card>
              <Row>
                <Title>#{s.student_number} {s.full_name}</Title>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <IconButton
                    icon="eye-outline"
                    label={`View ${s.full_name}`}
                    onPress={() => router.push({ pathname: '/student-view/[id]', params: { id: String(s.id) } })}
                  />
                  {archived ? (
                    canArchive && <IconButton icon="arrow-undo-outline" label={`Restore ${s.full_name}`} onPress={() => restore(s)} />
                  ) : (
                    <>
                      {canOpenStudent && (
                        <IconButton
                          icon="create-outline"
                          label={`Edit ${s.full_name}`}
                          onPress={() => router.push({ pathname: '/student/[id]', params: { id: String(s.id) } })}
                        />
                      )}
                      {canArchive && <IconButton icon="trash-outline" label={`Remove ${s.full_name}`} onPress={() => remove(s)} />}
                    </>
                  )}
                </View>
              </Row>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {s.is_new && <Badge label={newTag.label} tone={newTag.tone} />}
                <Badge label={status.label} tone={status.tone} />
              </View>
              <Muted>{s.is_kid ? `Guardian ${s.guardian1_name} · ${s.guardian1_phone}` : s.phone}</Muted>
              <Row>
                <Muted>Ends {shortDate(s.latest_end_date)}</Muted>
                {s.outstanding_rupees > 0 && <Muted>Due {rupees(s.outstanding_rupees)}</Muted>}
              </Row>
              {archived && <Muted>{archivedNote(s.archived_at, s.archive_reason)}</Muted>}
            </Card>
          );
        }}
      />
      {(mode === 'trials' ? canTrials : canRegister) && (
        <Fab
          label={mode === 'trials' ? 'Book trial' : 'Add student'}
          onPress={() => router.push(mode === 'trials' ? '/trial/new' : '/student/new')}
        />
      )}
    </View>
  );
}
