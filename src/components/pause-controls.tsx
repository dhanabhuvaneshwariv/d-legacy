import { useState } from 'react';
import { View } from 'react-native';

import { Button, ErrorText, Field, IconButton, Muted, Row, Select } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { isValidIsoDate, shortDate, studioToday } from '@/lib/format';
import { supabase } from '@/lib/supabase';

export type PauseState = {
  id: number;
  lifecycle: string;
  status: string;
  pause_from: string | null;
  pause_resume_on: string | null;
  pause_days_left: number | null;
};

type Unit = 'days' | 'months' | 'years';
const UNITS: { value: Unit; label: string }[] = [
  { value: 'days', label: 'Days' },
  { value: 'months', label: 'Months' },
  { value: 'years', label: 'Years' },
];
// Same limit the database enforces: a pause is at most 5 years.
const MAX: Record<Unit, number> = { days: 1826, months: 60, years: 5 };

// Statuses of an activated membership that can still be paused (not running a pause, not finished).
const PAUSABLE = ['active', 'upcoming', 'expiring_soon', 'expires_today'];

export function PauseControls({ membership: m, onChanged }: { membership: PauseState; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<Unit>('days');
  const [startDate, setStartDate] = useState(studioToday());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const running = m.status === 'paused';
  const scheduled = !running && m.pause_from !== null;
  const canPause = m.lifecycle === 'activated' && PAUSABLE.includes(m.status);

  let info: string | null = null;
  if (running) info = `Paused, back on ${shortDate(m.pause_resume_on)}${m.pause_days_left !== null ? ` · ${m.pause_days_left} days left` : ''}`;
  else if (scheduled) info = `Pause from ${shortDate(m.pause_from)}, back on ${shortDate(m.pause_resume_on)}`;

  if (!info && !canPause) return null;

  function openForm() {
    setError(null);
    setAmount('');
    setUnit('days');
    setStartDate(studioToday());
    setOpen(true);
  }

  async function pause() {
    setError(null);
    const length = Number(amount);
    if (!/^[0-9]+$/.test(amount) || length < 1) return setError('Enter the pause length as a whole number above 0.');
    if (length > MAX[unit]) return setError('A pause can be at most 5 years.');
    if (!isValidIsoDate(startDate)) return setError('Enter the start date as YYYY-MM-DD.');
    setBusy(true);
    const { error } = await supabase.rpc('pause_membership', {
      p_membership_id: m.id,
      p_amount: length,
      p_unit: unit,
      p_start_date: startDate,
    });
    setBusy(false);
    if (error) return setError(error.message);
    setOpen(false);
    onChanged();
  }

  async function resume() {
    setError(null);
    const ok = await confirmAction(
      running ? 'Resume membership?' : 'Cancel the pause?',
      'The unused pause days are taken off the end date.',
      running ? 'Resume' : 'Cancel pause',
    );
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc('resume_membership', { p_membership_id: m.id });
    setBusy(false);
    if (error) return setError(error.message);
    onChanged();
  }

  return (
    <>
      <Row>
        <View style={{ flex: 1 }}>{info && <Muted>{info}</Muted>}</View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(running || scheduled) && !busy && (
            <IconButton icon={running ? 'play-circle-outline' : 'close-circle-outline'} label={running ? 'Resume membership' : 'Cancel pause'} onPress={resume} />
          )}
          {canPause && !open && <IconButton icon="pause-circle-outline" label="Pause membership" onPress={openForm} />}
        </View>
      </Row>
      {!open && error && <ErrorText>{error}</ErrorText>}
      {open && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Field
            label="Pause for"
            value={amount}
            onChangeText={(t) => setAmount(t.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="e.g. 6"
          />
          <Select label="Days, months or years" placeholder="Choose" options={UNITS} value={unit} onChange={setUnit} />
          <Field label="Pause starts on" value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />
          <Muted>The end date moves later by the days paused. Students on pause are not marked in attendance.</Muted>
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Pause membership" onPress={pause} busy={busy} />
          <Button label="Cancel" variant="plain" onPress={() => setOpen(false)} />
        </View>
      )}
    </>
  );
}
