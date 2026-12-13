import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Linking, Platform, View } from 'react-native';

import { PauseControls } from '@/components/pause-controls';
import { Badge, Button, Card, Choices, ErrorText, Field, Muted, Row, StateMessage, Title } from '@/components/ui';
import { canRenew, isReplacedByRenewal, membershipStatusInfo, rupees, shortDate, studioDateOf } from '@/lib/format';
import { useCan } from '@/lib/permissions';
import { useStudioId } from '@/lib/studio';
import { fetchAll, supabase } from '@/lib/supabase';
import { whatsappUrl } from '@/lib/trials';
import { useLoad } from '@/lib/use-load';

type MembershipRow = {
  id: number;
  student_id: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
  days_left: number | null;
  amount_due_rupees: number;
  outstanding_rupees: number;
  combo_id: number | null;
  is_renewed: boolean;
  recently_renewed: boolean;
  lifecycle: string;
  pause_from: string | null;
  pause_resume_on: string | null;
  pause_days_left: number | null;
};
type StudentInfo = {
  id: number;
  student_number: number;
  full_name: string;
  phone: string | null;
  is_kid: boolean;
  guardian1_id: number | null;
  guardian1_name: string | null;
  guardian1_phone: string | null;
  guardian2_id: number | null;
  guardian2_name: string | null;
  guardian2_phone: string | null;
};
type Item = MembershipRow & { student: StudentInfo | undefined; batches: string; lastReminder: string | null };
type Contact = { guardianId: number | null; name: string; phone: string };
type Pending = { item: Item; guardianId: number | null; message: string };

// Matches the statuses the database accepts for a renewal reminder.
const REMINDABLE = ['expiring_soon', 'expires_today', 'recently_expired'];
const canRemind = (m: MembershipRow) => !m.is_renewed && REMINDABLE.includes(m.status);

async function fetchMemberships(studioId: number) {
  const [m, s, mb, b, r] = await Promise.all([    fetchAll<MembershipRow>((from, to) =>
      supabase
        .from('membership_overview')
        .select('id, student_id, status, start_date, end_date, days_left, amount_due_rupees, outstanding_rupees, combo_id, is_renewed, recently_renewed, lifecycle, pause_from, pause_resume_on, pause_days_left')
        .eq('studio_id', studioId)
        .eq('student_archived', false)
        .neq('status', 'cancelled')
        .order('end_date', { ascending: true, nullsFirst: true })
        .order('id')
        .range(from, to),
    ),
    fetchAll<StudentInfo>((from, to) =>
      supabase
        .from('student_overview')
        .select('id, student_number, full_name, phone, is_kid, guardian1_id, guardian1_name, guardian1_phone, guardian2_id, guardian2_name, guardian2_phone')
        .eq('studio_id', studioId)
        .order('id')
        .range(from, to),
    ),
    fetchAll<{ membership_id: number; batch_id: number }>((from, to) =>
      supabase.from('membership_batches').select('membership_id, batch_id').eq('studio_id', studioId).order('membership_id').order('batch_id').range(from, to),
    ),
    supabase.from('batches').select('id, name').eq('studio_id', studioId),
    fetchAll<{ membership_id: number; created_at: string }>((from, to) =>
      supabase
        .from('reminder_logs')
        .select('membership_id, created_at')
        .eq('studio_id', studioId)
        .eq('outcome', 'owner_confirmed_sent')
        .order('id')
        .range(from, to),
    ),
  ]);
  if (m.error || s.error || mb.error || b.error || r.error) return { data: null, error: m.error ?? s.error ?? mb.error ?? b.error ?? r.error };
  const names = new Map(s.data.map((x) => [x.id, x]));
  const batchNames = new Map((b.data as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const batchesOf = new Map<number, string[]>();
  for (const l of mb.data) batchesOf.set(l.membership_id, [...(batchesOf.get(l.membership_id) ?? []), batchNames.get(l.batch_id) ?? `Batch ${l.batch_id}`]);
  const last = new Map<number, string>();
  for (const l of r.data) if (!last.has(l.membership_id) || l.created_at > last.get(l.membership_id)!) last.set(l.membership_id, l.created_at);
  return {
    data: m.data.map((x): Item => ({ ...x, student: names.get(x.student_id), batches: (batchesOf.get(x.id) ?? []).join(' + '), lastReminder: last.get(x.id) ?? null })),
    error: null,
  };
}

// `phrase` finishes the count line under the filters, e.g. "5 memberships expiring soon".
const FILTERS: { label: string; phrase: string; match: (m: Item) => boolean }[] = [
  { label: 'All', phrase: '', match: () => true },
  { label: 'Expiring', phrase: 'expiring soon', match: (m) => !m.is_renewed && (m.status === 'expiring_soon' || m.status === 'expires_today') },
  { label: 'Expired', phrase: 'expired', match: (m) => !m.is_renewed && (m.status === 'recently_expired' || m.status === 'expired') },
  { label: 'Awaiting', phrase: 'awaiting activation', match: (m) => m.status === 'awaiting_activation' },
  { label: 'Recently renewed', phrase: 'recently renewed', match: (m) => m.recently_renewed },
  { label: 'Paused', phrase: 'paused', match: (m) => m.status === 'paused' },
  { label: 'Balance due', phrase: 'with a balance due', match: (m) => m.outstanding_rupees > 0 },
];

function countLine(count: number, filterIndex: number, query: string, outstanding: number) {
  const f = FILTERS[filterIndex];
  const words = [String(count), count === 1 ? 'membership' : 'memberships', f.phrase].filter(Boolean).join(' ');
  const search = query.trim() ? ` matching “${query.trim()}”` : '';
  const total = f.label === 'Balance due' && count > 0 ? ` · ${rupees(outstanding)} due in total` : '';
  return `${words}${search}${total}`;
}

// Same fields as the Students tab search: name, number, phone, and guardian names and phones.
function matchesSearch(item: Item, query: string) {
  const q = query.trim().toLowerCase();
  const s = item.student;
  if (!q) return true;
  if (!s) return false;
  return (
    s.full_name.toLowerCase().includes(q) ||
    String(s.student_number) === q.replace(/^#/, '') ||
    !!s.phone?.includes(q) ||
    [s.guardian1_phone, s.guardian2_phone].some((p) => !!p?.includes(q)) ||
    [s.guardian1_name, s.guardian2_name].some((n) => !!n?.toLowerCase().includes(q))
  );
}

// A child's reminder goes to one of their guardians; an adult's to their own phone.
function contactsOf(item: Item): Contact[] {
  const s = item.student;
  if (!s) return [];
  if (!s.is_kid) return s.phone ? [{ guardianId: null, name: s.full_name, phone: s.phone }] : [];
  const list: Contact[] = [];
  if (s.guardian1_id !== null && s.guardian1_phone) list.push({ guardianId: s.guardian1_id, name: s.guardian1_name ?? 'Primary guardian', phone: s.guardian1_phone });
  if (s.guardian2_id !== null && s.guardian2_phone) list.push({ guardianId: s.guardian2_id, name: s.guardian2_name ?? 'Secondary guardian', phone: s.guardian2_phone });
  return list;
}

function reminderText(item: Item, to: Contact) {
  const verb = item.status === 'recently_expired' ? 'ended' : 'ends';
  const date = shortDate(item.end_date);
  const batch = item.batches || 'dance';
  return item.student?.is_kid
    ? `Hi ${to.name}, ${item.student.full_name}'s ${batch} membership ${verb} on ${date}. Would you like to renew? Reply or call us.`
    : `Hi ${to.name}, your ${batch} membership ${verb} on ${date}. Would you like to renew? Reply or call us.`;
}

export default function Memberships() {
  const studioId = useStudioId();
  const canPause = useCan('pause_memberships');
  const canRemindRole = useCan('membership_reminders');
  const canSell = useCan('sell');
  const { data, error, isLoading, reload } = useLoad(fetchMemberships, studioId);
  const [filter, setFilter] = useState(0);
  const [query, setQuery] = useState('');
  const [choosing, setChoosing] = useState<Item | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [logging, setLogging] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Counts follow the search, so each chip says how many of the matching memberships it would show.
  const searched = useMemo(() => (data ?? []).filter((m) => !isReplacedByRenewal(m) && matchesSearch(m, query)), [data, query]);
  const counts = useMemo(() => FILTERS.map((f) => searched.filter(f.match).length), [searched]);
  const visible = useMemo(() => searched.filter(FILTERS[filter].match), [searched, filter]);
  const outstanding = visible.reduce((sum, m) => sum + m.outstanding_rupees, 0);

  // The link must open straight from the tap (browsers block pop-ups opened after an await).
  function remind(item: Item, to: Contact) {
    setChoosing(null);
    const message = reminderText(item, to);
    Linking.openURL(whatsappUrl(to.phone, message)).then(
      () => setPending({ item, guardianId: to.guardianId, message }),
      () => setActionError('Could not open WhatsApp.'),
    );
  }

  function startReminder(item: Item) {
    setActionError(null);
    const contacts = contactsOf(item);
    if (contacts.length === 0) return setActionError('There is no phone number to remind.');
    if (contacts.length === 1) remind(item, contacts[0]);
    else setChoosing(item);
  }

  // WhatsApp can't report whether Send was pressed, so the owner confirms.
  async function answerReminder(sent: boolean) {
    if (!pending) return;
    setLogging(true);
    const { error } = await supabase.rpc('log_membership_reminder', {
      p_membership_id: pending.item.id,
      p_guardian_id: pending.guardianId,
      p_message: pending.message,
      p_sent: sent,
      p_platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web',
    });
    setLogging(false);
    if (error) return setActionError(error.message);
    setPending(null);
    void reload();
  }

  return (
    <FlatList
      data={visible}
      keyExtractor={(m) => String(m.id)}
      refreshing={isLoading}
      onRefresh={reload}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={
        <View style={{ padding: 16, gap: 10 }}>
          {/* Counts appear once the list has loaded, so a chip never shows a misleading 0 while loading. */}
          <Choices
            options={FILTERS.map((f, i) => ({ value: i, label: data ? `${f.label} · ${counts[i]}` : f.label }))}
            value={filter}
            onChange={setFilter}
          />
          <Field label="Search" placeholder="Name, number or phone" value={query} onChangeText={setQuery} autoCorrect={false} />
          {data && <Title>{countLine(visible.length, filter, query, outstanding)}</Title>}
          {choosing && (
            <Card>
              <Title>Remind who?</Title>
              {contactsOf(choosing).map((c) => (
                <Button key={c.guardianId} label={`${c.name} · ${c.phone}`} variant="plain" onPress={() => remind(choosing, c)} />
              ))}
              <Button label="Cancel" variant="plain" onPress={() => setChoosing(null)} />
            </Card>
          )}
          {pending && (
            <Card>
              <Title>Did you send the reminder for {pending.item.student?.full_name}?</Title>
              <Muted>WhatsApp can&apos;t tell us, so please confirm.</Muted>
              <Button label="Yes, sent" onPress={() => answerReminder(true)} busy={logging} />
              <Button label="No, not sent" variant="plain" onPress={() => answerReminder(false)} disabled={logging} />
            </Card>
          )}
          {actionError && <ErrorText>{actionError}</ErrorText>}
        </View>
      }
      ListEmptyComponent={<StateMessage isLoading={isLoading} error={error} empty={query.trim() ? 'Nobody matches.' : 'No memberships here.'} />}
      renderItem={({ item }) => {
        const status = membershipStatusInfo(item);
        return (
          <Card>
            <Row>
              <Title>
                {item.student ? `#${item.student.student_number} ${item.student.full_name}` : `Student ${item.student_id}`}
              </Title>
              <Badge label={status.label} tone={status.tone} />
            </Row>
            <Muted>
              {item.start_date ? `${shortDate(item.start_date)} – ${shortDate(item.end_date)}` : 'Start date not set'}
              {item.days_left !== null && item.status !== 'paused' ? ` · ${item.days_left} days left` : ''}
            </Muted>
            <Row>
              <Muted>Fee {rupees(item.amount_due_rupees)}</Muted>
              {item.outstanding_rupees > 0 && <Muted>Due {rupees(item.outstanding_rupees)}</Muted>}
            </Row>
            {canPause && <PauseControls membership={item} onChanged={reload} />}
            {item.is_renewed && <Muted>Renewed.</Muted>}
            {item.lastReminder && <Muted>Last reminder sent {shortDate(studioDateOf(item.lastReminder))}.</Muted>}
            {canRemindRole && canRemind(item) && <Button label="Remind" variant="plain" onPress={() => startReminder(item)} />}
            {canSell && canRenew(item) && (
              <Button
                label="Renew"
                variant="plain"
                onPress={() =>
                  router.push({
                    pathname: '/enroll/[studentId]',
                    params: { studentId: String(item.student_id), renew: String(item.id) },
                  })
                }
              />
            )}
          </Card>
        );
      }}
    />
  );
}
