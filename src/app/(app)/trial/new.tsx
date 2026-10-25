import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { Button, ErrorText, Field, Muted, SectionHeader, Select, Spinner } from '@/components/ui';
import { addDays, clockTime, dayLabel, isoWeekday, normalizePhone, PHONE, studioToday } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { TRIAL_COLUMNS, type TrialRow } from '@/lib/trials';

const DAYS_AHEAD = 28;
const DAYS_BACK = 7;
const GUARDIAN_LABEL = ['Primary guardian', 'Secondary guardian'];

type Batch = { id: number; name: string; capacity: number | null };
type Slot = { batch_id: number; day_of_week: number; start_time: string; end_time: string };

export default function BookTrial() {
  // `leadId` rebooks someone whose earlier trial was cancelled.
  const { leadId } = useLocalSearchParams<{ leadId?: string }>();
  const studioId = useStudioId();
  const today = studioToday();

  const [lead, setLead] = useState<TrialRow | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [guardians, setGuardians] = useState<[{ name: string; phone: string }, { name: string; phone: string }]>([
    { name: '', phone: '' },
    { name: '', phone: '' },
  ]);
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('');
  const [notes, setNotes] = useState('');
  const [batchId, setBatchId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(null);

  const [roster, setRoster] = useState<{ key: string; count: number } | null>(null);
  const [sharedWith, setSharedWith] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [b, s, l] = await Promise.all([
        supabase.from('batches').select('id, name, capacity').eq('studio_id', studioId).eq('is_active', true).order('name'),
        supabase.from('batch_schedules').select('batch_id, day_of_week, start_time, end_time').eq('studio_id', studioId),
        leadId === undefined
          ? Promise.resolve({ data: null, error: null })
          : supabase.from('trial_overview').select(TRIAL_COLUMNS).eq('lead_id', Number(leadId)).maybeSingle(),
      ]);
      const failed = b.error ?? s.error ?? l.error;
      if (failed) return setError(failed.message);
      const slotRows = s.data as Slot[];
      // A batch with no class days could never take a trial.
      setBatches((b.data as Batch[]).filter((x) => slotRows.some((r) => r.batch_id === x.id)));
      setSlots(slotRows);
      if (leadId === undefined) return;
      const t = l.data as TrialRow | null;
      if (!t) return setError('This person is already a student or could not be found.');
      if (t.stage !== 'no_trial') return setError('This person already has a trial.');
      setLead(t);
    })().finally(() => setLoading(false));
  }, [studioId, leadId]);

  // Upcoming days first, then the last week (trials can be entered after the fact).
  const dateOptions = useMemo(() => {
    if (batchId === null) return [];
    const classDays = new Map(slots.filter((s) => s.batch_id === batchId).map((s) => [s.day_of_week, s]));
    const offsets = [
      ...Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => i),
      ...Array.from({ length: DAYS_BACK }, (_, i) => -(i + 1)),
    ];
    return offsets.flatMap((offset) => {
      const d = addDays(today, offset);
      const slot = classDays.get(isoWeekday(d));
      if (!slot) return [];
      const prefix = offset === 0 ? 'Today · ' : offset < 0 ? 'Past · ' : '';
      return [{ value: d, label: `${prefix}${dayLabel(d)} · ${clockTime(slot.start_time)}–${clockTime(slot.end_time)}` }];
    });
  }, [batchId, slots, today]);

  // Students and trials already counted for that class; the database only warns about capacity, so this does too.
  useEffect(() => {
    if (batchId === null || date === null) return;
    let live = true;
    const key = `${batchId}:${date}`;
    supabase.rpc('attendance_roster', { p_batch_id: batchId, p_session_date: date }).then(({ data }) => {
      if (live && data) setRoster({ key, count: (data as { is_paused: boolean }[]).filter((r) => !r.is_paused).length });
    });
    return () => {
      live = false;
    };
  }, [batchId, date]);
  const taken = roster?.key === `${batchId}:${date}` ? roster.count : null;

  const capacity = batches.find((b) => b.id === batchId)?.capacity ?? null;

  async function findMatches(trialPhone: string) {
    const [s, t] = await Promise.all([
      supabase.from('students').select('student_number, full_name').eq('studio_id', studioId).eq('phone', trialPhone),
      supabase.from('trial_overview').select('full_name').eq('studio_id', studioId).eq('phone', trialPhone),
    ]);
    const failed = s.error ?? t.error;
    if (failed) return { names: [], error: failed.message };
    const students = (s.data as { student_number: number; full_name: string }[]).map((x) => `${x.full_name} (student #${x.student_number})`);
    const others = (t.data as { full_name: string }[]).map((x) => `${x.full_name} (trial)`);
    return { names: [...new Set([...students, ...others])], error: null };
  }

  async function save() {
    setError(null);
    if (batchId === null) return setError('Choose a batch.');
    if (date === null) return setError('Choose the trial date.');

    const row = {
      name: name.trim(),
      phone: normalizePhone(phone),
      email: email.trim() || null,
      guardians: guardians.map((g) => ({ name: g.name.trim() || null, phone: normalizePhone(g.phone) })),
    };
    if (!lead) {
      if (!row.name) return setError('Enter the name.');
      if (!row.phone) return setError('Enter a phone number.');
      if (!PHONE.test(row.phone)) return setError('Phone: enter 10 digits, or +country code and number.');
      for (const [i, g] of row.guardians.entries()) {
        if (g.phone && !PHONE.test(g.phone)) return setError(`${GUARDIAN_LABEL[i]} phone: enter 10 digits, or +country code and number.`);
        if (!!g.name !== !!g.phone) return setError(`${GUARDIAN_LABEL[i]}: enter both name and phone, or neither.`);
      }
      if (row.guardians[1].phone && !row.guardians[0].phone) return setError('Enter the primary guardian before the secondary guardian.');
      if (row.guardians[1].phone && row.guardians[1].phone === row.guardians[0].phone) return setError('The two guardians need different phone numbers.');
    }

    setBusy(true);
    try {
      if (!lead && sharedWith === null) {
        const { names, error } = await findMatches(row.phone!);
        if (error) return setError(error);
        if (names.length) return setSharedWith(names);
      }

      const { error } = lead
        ? await supabase.rpc('rebook_trial', { p_lead_id: lead.lead_id, p_batch_id: batchId, p_trial_date: date })
        : await supabase.rpc('book_trial', {
            p_batch_id: batchId,
            p_trial_date: date,
            p_full_name: row.name,
            p_phone: row.phone,
            p_email: row.email,
            p_guardian_name: row.guardians[0].name,
            p_guardian_phone: row.guardians[0].phone,
            p_guardian2_name: row.guardians[1].name,
            p_guardian2_phone: row.guardians[1].phone,
            p_source: source.trim() || null,
            p_notes: notes.trim() || null,
          });
      if (error) return setError(error.message);
      router.back();
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;

  const reset = () => setSharedWith(null);
  const setGuardian = (i: 0 | 1, patch: Partial<{ name: string; phone: string }>) =>
    setGuardians((g) => (i === 0 ? [{ ...g[0], ...patch }, g[1]] : [g[0], { ...g[1], ...patch }]));

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: lead ? 'Book trial again' : 'Book trial' }} />

      {lead ? (
        <Muted>{lead.full_name} · {lead.phone}</Muted>
      ) : (
        <>
          <Field label="Full name" value={name} onChangeText={(v) => { setName(v); reset(); }} />
          <Field label="Phone" value={phone} onChangeText={(v) => { setPhone(v); reset(); }} placeholder="10 digits" keyboardType="phone-pad" />
          <Field label="Primary guardian name" value={guardians[0].name} onChangeText={(v) => setGuardian(0, { name: v })} placeholder="Optional" />
          <Field label="Primary guardian phone" value={guardians[0].phone} onChangeText={(v) => setGuardian(0, { phone: v })} placeholder="Optional, 10 digits" keyboardType="phone-pad" />
          <Field label="Secondary guardian name" value={guardians[1].name} onChangeText={(v) => setGuardian(1, { name: v })} placeholder="Optional" />
          <Field label="Secondary guardian phone" value={guardians[1].phone} onChangeText={(v) => setGuardian(1, { phone: v })} placeholder="Optional, 10 digits" keyboardType="phone-pad" />
          <Field label="Email" value={email} onChangeText={setEmail} placeholder="Optional" autoCapitalize="none" keyboardType="email-address" />
          <Field label="How did they hear about us?" value={source} onChangeText={setSource} placeholder="Optional" />
          <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Optional" multiline />
        </>
      )}

      <SectionHeader>Trial class</SectionHeader>
      <Select
        label="Batch"
        placeholder="Choose a batch"
        options={batches.map((b) => ({ value: b.id, label: b.name }))}
        value={batchId}
        onChange={(v) => {
          setBatchId(v);
          setDate(null);
        }}
      />
      <Select label="Date" placeholder={batchId === null ? 'Choose a batch first' : 'Choose a class day'} options={dateOptions} value={date} onChange={setDate} />
      <Muted>Shows the batch&apos;s class days from the last {DAYS_BACK} days to the next {DAYS_AHEAD} days.</Muted>
      {capacity !== null && taken !== null && taken >= capacity && (
        <Muted>This class already has {taken} of {capacity} places taken (students and trials). You can still book.</Muted>
      )}

      {sharedWith && <Muted>This phone is already used by {sharedWith.join(', ')}. If this is a different person, tap Book anyway.</Muted>}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={sharedWith ? 'Book anyway' : 'Book trial'} onPress={save} busy={busy} disabled={leadId !== undefined && !lead} />
    </ScrollView>
  );
}
