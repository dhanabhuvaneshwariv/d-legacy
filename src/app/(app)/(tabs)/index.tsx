import { router } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, Pressable, View } from 'react-native';

import { Badge, Card, Choices, Muted, Row, SectionHeader, StateMessage, Title } from '@/components/ui';
import { clockTime, rupees, studioToday } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { fetchAll, supabase } from '@/lib/supabase';
import { useThemeChoice, type ThemeChoice } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

type ClassRow = { batch_id: number; batch_name: string; start_time: string; end_time: string; attendance_taken: boolean };
type MembershipRow = { status: string; outstanding_rupees: number; is_renewed: boolean };

const fetchClasses = (studioId: number) =>
  supabase
    .from('todays_classes')
    .select('batch_id, batch_name, start_time, end_time, attendance_taken')
    .eq('studio_id', studioId)
    .order('start_time')
    .then((r) => ({ data: r.data as ClassRow[] | null, error: r.error }));

const fetchMemberships = (studioId: number) =>
  fetchAll<MembershipRow>((from, to) =>
    supabase
      .from('membership_overview')
      .select('status, outstanding_rupees, is_renewed')
      .eq('studio_id', studioId)
      .eq('student_archived', false)
      .neq('status', 'cancelled')
      .order('id')
      .range(from, to),
  );

const fetchUnmarked = (studioId: number) =>
  supabase
    .rpc('unmarked_classes', { p_studio_id: studioId })
    .then((r) => ({ data: r.data as { batch_id: number }[] | null, error: r.error }));

// Trials booked for today's classes, counted per batch (trial members are not students, so they have their own count).
const fetchTrialCounts = (studioId: number) =>
  supabase
    .from('trials')
    .select('batch_id')
    .eq('studio_id', studioId)
    .eq('trial_date', studioToday())
    .eq('is_cancelled', false)
    .then((r) => ({
      data: r.data ? countBy((r.data as { batch_id: number }[]).map((t) => t.batch_id)) : null,
      error: r.error,
    }));

// Students who came to today's classes from other batches (compensatory classes and open-access visits), per batch.
const fetchCompensationCounts = (studioId: number) =>
  supabase
    .from('attendance_history')
    .select('batch_id')
    .eq('studio_id', studioId)
    .eq('session_date', studioToday())
    .eq('is_compensation', true)
    .then((r) => ({
      data: r.data ? countBy((r.data as { batch_id: number }[]).map((a) => a.batch_id)) : null,
      error: r.error,
    }));

// Who took each of today's classes (set when attendance is saved).
const fetchTodaysInstructors = (studioId: number) =>
  supabase
    .from('class_sessions')
    .select('batch_id, instructors(full_name)')
    .eq('studio_id', studioId)
    .eq('session_date', studioToday())
    .not('instructor_id', 'is', null)
    .then((r) => ({
      data: r.data
        ? new Map((r.data as unknown as { batch_id: number; instructors: { full_name: string } | null }[]).map((s) => [s.batch_id, s.instructors?.full_name ?? '']))
        : null,
      error: r.error,
    }));

function countBy(ids: number[]) {
  const counts = new Map<number, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

const THEME_OPTIONS: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function Today() {
  const studioId = useStudioId();
  const classes = useLoad(fetchClasses, studioId);
  const memberships = useLoad(fetchMemberships, studioId);
  const unmarked = useLoad(fetchUnmarked, studioId);
  const trialCounts = useLoad(fetchTrialCounts, studioId);
  const compensationCounts = useLoad(fetchCompensationCounts, studioId);
  const instructorsToday = useLoad(fetchTodaysInstructors, studioId);
  const [themeChoice, setThemeChoice] = useThemeChoice();

  const attention = useMemo(() => {
    const rows = memberships.data ?? [];
    // A renewed membership no longer needs chasing, so it drops out of the expiry counts.
    const count = (...statuses: string[]) => rows.filter((m) => !m.is_renewed && statuses.includes(m.status)).length;
    return {
      expiring: count('expiring_soon', 'expires_today'),
      recentlyExpired: count('recently_expired'),
      awaiting: count('awaiting_activation'),
      outstanding: rows.reduce((sum, m) => sum + m.outstanding_rupees, 0),
    };
  }, [memberships.data]);

  return (
    <FlatList
      data={classes.data ?? []}
      keyExtractor={(c) => String(c.batch_id)}
      refreshing={classes.isLoading}
      onRefresh={() => {
        void classes.reload();
        void memberships.reload();
        void unmarked.reload();
        void trialCounts.reload();
        void compensationCounts.reload();
        void instructorsToday.reload();
      }}
      contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={
        <View>
          <SectionHeader>Needs attention</SectionHeader>
          <Card>
            <Row><Muted>Expiring in the next 7 days</Muted><Title>{attention.expiring}</Title></Row>
            <Row><Muted>Expired in the last 7 days</Muted><Title>{attention.recentlyExpired}</Title></Row>
            <Row><Muted>Awaiting activation</Muted><Title>{attention.awaiting}</Title></Row>
            <Row><Muted>Total balance due</Muted><Title>{rupees(attention.outstanding)}</Title></Row>
            <Row><Muted>Classes not marked (last 7 days)</Muted><Title>{unmarked.data?.length ?? 0}</Title></Row>
          </Card>
          <SectionHeader>Today&apos;s classes</SectionHeader>
        </View>
      }
      ListEmptyComponent={<StateMessage isLoading={classes.isLoading} error={classes.error} empty="No classes scheduled today." />}
      ListFooterComponent={
        <View>
          <SectionHeader>Appearance</SectionHeader>
          <View style={{ paddingHorizontal: 16 }}>
            <Choices options={THEME_OPTIONS} value={themeChoice} onChange={setThemeChoice} />
          </View>
        </View>
      }
      renderItem={({ item }) => (
        // The timestamp makes every tap a new request, so the Attendance tab re-applies it even for the same class.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Take attendance for ${item.batch_name}`}
          onPress={() =>
            router.navigate({
              pathname: '/attendance',
              params: { batchId: String(item.batch_id), date: studioToday(), t: String(Date.now()) },
            })
          }
          style={({ pressed }) => pressed && { opacity: 0.7 }}>
          <Card>
            <Row>
              <Title>{item.batch_name}</Title>
              <Badge label={item.attendance_taken ? 'Attendance taken' : 'Not taken'} tone={item.attendance_taken ? 'good' : 'warn'} />
            </Row>
            <Muted>{clockTime(item.start_time)} – {clockTime(item.end_time)}</Muted>
            <Muted>
              {instructorsToday.data?.get(item.batch_id) ? `Instructor: ${instructorsToday.data.get(item.batch_id)}` : 'No instructor yet'}
            </Muted>
            <Muted>Trial students today: {trialCounts.data?.get(item.batch_id) ?? 0}</Muted>
            {!!compensationCounts.data?.get(item.batch_id) && (
              <Muted>From other batches today: {compensationCounts.data.get(item.batch_id)}</Muted>
            )}
          </Card>
        </Pressable>
      )}
    />
  );
}
