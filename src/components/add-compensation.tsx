import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button, Card, ErrorText, Field, Muted, Spinner, Title } from '@/components/ui';
import { supabase } from '@/lib/supabase';

type Candidate = {
  membership_id: number;
  student_number: number;
  full_name: string;
  kind: 'credit' | 'open';
  from_batch_name: string;
  available: number | null;
};

// "+ Add compensation" (or "+ Add <group> member" for an open-access group) on the attendance screen: lists who can
// come to this class instead of one they missed, or as an open-access visit, and adds the chosen one as present.
export function AddCompensation({
  batchId,
  date,
  label,
  onAdded,
}: {
  batchId: number;
  date: string;
  label: string;
  onAdded: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function show() {
    setOpen(true);
    setCandidates(null);
    setError(null);
    setSearch('');
    const { data, error } = await supabase.rpc('compensation_candidates', { p_batch_id: batchId, p_session_date: date });
    if (error) return setError(error.message);
    setCandidates(data as Candidate[]);
  }

  async function add(c: Candidate) {
    setBusyId(c.membership_id);
    setError(null);
    const { error } = await supabase.rpc('add_compensation', { p_batch_id: batchId, p_session_date: date, p_membership_id: c.membership_id });
    setBusyId(null);
    if (error) return setError(error.message);
    setOpen(false);
    onAdded();
  }

  if (!open) return <Button label={label} variant="plain" onPress={show} />;

  const term = search.trim().toLowerCase();
  const shown = (candidates ?? []).filter(
    (c) => !term || c.full_name.toLowerCase().includes(term) || String(c.student_number) === term.replace(/^#/, ''),
  );

  return (
    <View style={{ gap: 10 }}>
      <Field label="Search by name or number" value={search} onChangeText={setSearch} placeholder="e.g. Priya or 12" />
      {error && <ErrorText>{error}</ErrorText>}
      {candidates === null ? (
        !error && <Spinner />
      ) : shown.length === 0 ? (
        <Muted>{candidates.length === 0 ? 'No one can be added to this class.' : 'No one matches the search.'}</Muted>
      ) : (
        <View style={{ marginHorizontal: -16 }}>
          {shown.map((c) => (
            <Pressable
              key={c.membership_id}
              accessibilityRole="button"
              accessibilityLabel={`Add ${c.full_name}`}
              disabled={busyId !== null}
              onPress={() => add(c)}
              style={({ pressed }) => pressed && { opacity: 0.7 }}>
              <Card>
                <Title>
                  #{c.student_number} {c.full_name}
                </Title>
                <Muted>
                  From {c.from_batch_name}
                  {c.kind === 'credit' && c.available !== null ? ` · ${c.available} ${c.available === 1 ? 'credit' : 'credits'}` : ''}
                  {busyId === c.membership_id ? ' · adding…' : ''}
                </Muted>
              </Card>
            </Pressable>
          ))}
        </View>
      )}
      <Button label="Close" variant="plain" onPress={() => setOpen(false)} />
    </View>
  );
}
