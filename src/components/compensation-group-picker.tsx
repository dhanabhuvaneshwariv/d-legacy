import { useState } from 'react';

import { Button, Choices, ErrorText, Field, Muted } from '@/components/ui';
import { ACCESS_CHOICES, type CompensationAccess, type CompensationGroup } from '@/lib/compensation';
import { supabase } from '@/lib/supabase';

// The batch editor's compensation group: none, an existing group, or a new one created here.
// value 0 means no group.
export function CompensationGroupPicker({
  studioId,
  groups,
  onGroupsChange,
  value,
  onChange,
}: {
  studioId: number;
  groups: CompensationGroup[];
  onGroupsChange: (groups: CompensationGroup[]) => void;
  value: number;
  onChange: (id: number) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [access, setAccess] = useState<CompensationAccess>('credits');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const chosen = groups.find((g) => g.id === value);

  async function create() {
    if (!name.trim()) return setError('Enter a group name.');
    setBusy(true);
    setError(null);
    const { data, error } = await supabase
      .from('compensation_groups')
      .insert({ studio_id: studioId, name: name.trim(), access })
      .select('id, name, access')
      .single();
    setBusy(false);
    if (error) {
      return setError(error.code === '23505' ? 'A compensation group with this name already exists.' : error.message);
    }
    const group = data as CompensationGroup;
    onGroupsChange([...groups, group].sort((a, b) => a.name.localeCompare(b.name)));
    onChange(group.id);
    setAdding(false);
    setName('');
  }

  return (
    <>
      <Muted>Batches in the same group cover for each other&apos;s missed classes, e.g. a weekday batch and its weekend partner.</Muted>
      <Choices
        options={[{ value: 0, label: 'No group' }, ...groups.map((g) => ({ value: g.id, label: g.access === 'open' ? `${g.name} (open access)` : g.name }))]}
        value={value}
        onChange={onChange}
      />
      {value === 0 && (
        <Muted>No partner batch: no compensation while a membership runs; 1-month members still get one extra class after it ends.</Muted>
      )}
      {chosen?.access === 'open' && <Muted>Its members can come to any other batch of {chosen.name} while their membership runs.</Muted>}
      {adding ? (
        <>
          <Field label="New group name" value={name} onChangeText={setName} placeholder="e.g. Bollywood L1" />
          <Choices options={ACCESS_CHOICES} value={access} onChange={setAccess} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Create group" onPress={create} busy={busy} />
          <Button label="Cancel" variant="plain" onPress={() => setAdding(false)} />
        </>
      ) : (
        <Button label="New compensation group" variant="plain" onPress={() => setAdding(true)} />
      )}
    </>
  );
}
