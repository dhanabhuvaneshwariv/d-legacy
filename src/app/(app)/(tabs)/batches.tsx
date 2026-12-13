import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, View } from 'react-native';

import { InstructorsSection } from '@/components/instructors-section';
import { StaffSection } from '@/components/staff-section';
import { Badge, Card, Choices, ErrorText, Fab, FAB_CLEARANCE, IconButton, Muted, Row, StateMessage, Title } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { useCan } from '@/lib/permissions';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type BatchRow = {
  id: number;
  name: string;
  dance_style: string | null;
  level: string | null;
  capacity: number | null;
  enrolled_count: number;
  is_full: boolean;
  is_active: boolean;
};

const fetchBatches = (studioId: number) =>
  supabase
    .from('batch_overview')
    .select('id, name, dance_style, level, capacity, enrolled_count, is_full, is_active')
    .eq('studio_id', studioId)
    .order('is_active', { ascending: false })
    .order('name')
    .then((r) => ({ data: r.data as BatchRow[] | null, error: r.error }));

// The Manage tab: batches, instructors and (for owners) Team: roles and staff logins.
export default function Manage() {
  const [section, setSection] = useState<'batches' | 'instructors' | 'staff'>('batches');
  const canManageStaff = useCan('manage_staff');
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <Choices
          options={[
            { value: 'batches', label: 'Batches' },
            { value: 'instructors', label: 'Instructors' },
            ...(canManageStaff ? [{ value: 'staff' as const, label: 'Team' }] : []),
          ]}
          value={section}
          onChange={setSection}
        />
      </View>
      {section === 'batches' && <BatchList />}
      {section === 'instructors' && <InstructorsSection />}
      {section === 'staff' && canManageStaff && <StaffSection />}
    </View>
  );
}

function BatchList() {
  const studioId = useStudioId();
  const canManage = useCan('manage_batches');
  const { data, error, isLoading, reload } = useLoad(fetchBatches, studioId);
  const [showArchived, setShowArchived] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Batches are archived, not deleted, so memberships and attendance history stay intact.
  async function setActive(b: BatchRow, active: boolean) {
    const ok = await confirmAction(
      active ? `Restore ${b.name}?` : `Archive ${b.name}?`,
      active
        ? 'It will be offered again for enrolment, renewal and attendance.'
        : 'It will no longer be offered for enrolment, renewal or attendance. Existing memberships and history are kept. You can restore it later.',
      active ? 'Restore' : 'Archive',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.from('batches').update({ is_active: active }).eq('id', b.id);
    if (error) return setActionError(error.message);
    void reload();
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={(data ?? []).filter((b) => b.is_active !== showArchived)}
        keyExtractor={(b) => String(b.id)}
        refreshing={isLoading}
        onRefresh={reload}
        contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }}
        ListHeaderComponent={
          <View style={{ padding: 16, gap: 10 }}>
            <Choices
              options={[
                { value: 'current', label: 'Current' },
                { value: 'archived', label: 'Archived' },
              ]}
              value={showArchived ? 'archived' : 'current'}
              onChange={(v) => setShowArchived(v === 'archived')}
            />
            {actionError && <ErrorText>{actionError}</ErrorText>}
          </View>
        }
        ListEmptyComponent={
          <StateMessage
            isLoading={isLoading}
            error={error}
            empty={showArchived ? 'No archived batches.' : 'No batches yet. Tap + to add one.'}
          />
        }
        renderItem={({ item }) => (
          <Card>
            <Row>
              <Title>{item.name}</Title>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {!item.is_active ? (
                  <Badge label="Archived" tone="neutral" />
                ) : item.is_full ? (
                  <Badge label="Full" tone="warn" />
                ) : null}
                {canManage && (
                  <>
                    <IconButton
                      icon="create-outline"
                      label={`Edit ${item.name}`}
                      onPress={() => router.push({ pathname: '/batch/[id]', params: { id: String(item.id) } })}
                    />
                    {item.is_active ? (
                      <IconButton icon="archive-outline" label={`Archive ${item.name}`} onPress={() => setActive(item, false)} />
                    ) : (
                      <IconButton icon="arrow-undo-outline" label={`Restore ${item.name}`} onPress={() => setActive(item, true)} />
                    )}
                  </>
                )}
              </View>
            </Row>
            {(item.dance_style || item.level) && <Muted>{[item.dance_style, item.level].filter(Boolean).join(' · ')}</Muted>}
            <Muted>
              {item.enrolled_count} enrolled{item.capacity ? ` of ${item.capacity}` : ''}
            </Muted>
          </Card>
        )}
      />
      {canManage && <Fab label="New batch" onPress={() => router.push({ pathname: '/batch/[id]', params: { id: 'new' } })} />}
    </View>
  );
}
