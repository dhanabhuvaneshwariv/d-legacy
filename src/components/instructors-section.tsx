import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';

import { Badge, Button, Card, Choices, ErrorText, Fab, FAB_CLEARANCE, Field, IconButton, Muted, Row, Select, Spinner, StateMessage, Title } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { addDays, dayLabel, monthLabel, PAYMENT_METHODS, recentMonths, rupees, shortDate, studioToday } from '@/lib/format';
import {
  balanceLabel,
  fetchInstructorMonth,
  fetchInstructors,
  payLabel,
  REGISTER_CHOICES,
  REGISTER_DAYS_BACK,
  registerLabel,
  type Instructor,
  type InstructorMonth,
  type RegisterStatus,
} from '@/lib/instructors';
import { useCan } from '@/lib/permissions';
import { useStudio, useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Mode = 'list' | 'register' | 'report';

// Manage → Instructors: the list (onboarding and editing), daily instructor attendance and the monthly report.
export function InstructorsSection() {
  const [mode, setMode] = useState<Mode>('list');
  const { studio } = useStudio();
  const seesReport = useCan('see_all_pay') || studio?.instructorId != null;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
        <Choices
          options={[
            { value: 'list', label: 'List' },
            { value: 'register', label: 'Attendance' },
            ...(seesReport ? [{ value: 'report' as const, label: 'Monthly report' }] : []),
          ]}
          value={mode}
          onChange={setMode}
        />
      </View>
      {mode === 'list' && <InstructorList />}
      {mode === 'register' && <InstructorRegister />}
      {mode === 'report' && seesReport && <InstructorReport />}
    </View>
  );
}

function InstructorList() {
  const studioId = useStudioId();
  const canManage = useCan('manage_instructors');
  const { data, error, isLoading, reload } = useLoad(fetchInstructors, studioId);
  const [showArchived, setShowArchived] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Instructors are archived, not deleted, so the classes they took and their register stay.
  async function setActive(i: Instructor, active: boolean) {
    const ok = await confirmAction(
      active ? `Restore ${i.full_name}?` : `Archive ${i.full_name}?`,
      active
        ? 'They can be chosen for classes and marked in attendance again.'
        : 'They can no longer be chosen for classes or marked in attendance. Their history is kept. You can restore them later.',
      active ? 'Restore' : 'Archive',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.from('instructors').update({ is_active: active }).eq('id', i.id);
    if (error) return setActionError(error.message);
    void reload();
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={(data ?? []).filter((i) => i.is_active !== showArchived)}
        keyExtractor={(i) => String(i.id)}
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
            empty={showArchived ? 'No archived instructors.' : 'No instructors yet. Tap + to add one.'}
          />
        }
        renderItem={({ item }) => (
          <Card>
            <Row>
              <Title>{item.full_name}</Title>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {!item.is_active && <Badge label="Archived" tone="neutral" />}
                <IconButton
                  icon="eye-outline"
                  label={`View ${item.full_name}`}
                  onPress={() => router.push({ pathname: '/instructor-view/[id]', params: { id: String(item.id) } })}
                />
                {canManage && (
                  <>
                    <IconButton
                      icon="create-outline"
                      label={`Edit ${item.full_name}`}
                      onPress={() => router.push({ pathname: '/instructor/[id]', params: { id: String(item.id) } })}
                    />
                    {item.is_active ? (
                      <IconButton icon="archive-outline" label={`Archive ${item.full_name}`} onPress={() => setActive(item, false)} />
                    ) : (
                      <IconButton icon="arrow-undo-outline" label={`Restore ${item.full_name}`} onPress={() => setActive(item, true)} />
                    )}
                  </>
                )}
              </View>
            </Row>
            {item.phone && <Muted>{item.phone}</Muted>}
            {item.styles && <Muted>{item.styles}</Muted>}
          </Card>
        )}
      />
      {canManage && <Fab label="New instructor" onPress={() => router.push({ pathname: '/instructor/[id]', params: { id: 'new' } })} />}
    </View>
  );
}

type RegisterRow = { instructor_id: number; status: RegisterStatus };
type SessionRow = { instructor_id: number; batches: { name: string } | null };

function InstructorRegister() {
  const studioId = useStudioId();
  const canManage = useCan('instructor_attendance');
  const today = studioToday();
  const dates = Array.from({ length: REGISTER_DAYS_BACK + 1 }, (_, i) => addDays(today, -i));
  const [date, setDate] = useState(today);
  const [instructors, setInstructors] = useState<Instructor[] | null>(null);
  const [saved, setSaved] = useState<Map<number, RegisterStatus>>(new Map());
  const [chosen, setChosen] = useState<Map<number, RegisterStatus>>(new Map());
  const [taught, setTaught] = useState<Map<number, string[]>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      Promise.all([
        fetchInstructors(studioId),
        supabase.from('instructor_attendance').select('instructor_id, status').eq('studio_id', studioId).eq('on_date', date),
        supabase.from('class_sessions').select('instructor_id, batches(name)').eq('studio_id', studioId).eq('session_date', date).not('instructor_id', 'is', null),
      ]).then(([i, r, s]) => {
        if (!live) return;
        const failed = i.error ?? r.error ?? s.error;
        if (failed) return setError(failed.message);
        setInstructors((i.data ?? []).filter((x) => x.is_active));
        const marks = new Map((r.data as RegisterRow[]).map((x) => [x.instructor_id, x.status]));
        setSaved(marks);
        setChosen(new Map(marks));
        const classes = new Map<number, string[]>();
        for (const row of s.data as unknown as SessionRow[]) {
          classes.set(row.instructor_id, [...(classes.get(row.instructor_id) ?? []), row.batches?.name ?? 'a class']);
        }
        setTaught(classes);
      });
      return () => {
        live = false;
      };
    }, [studioId, date]),
  );

  function pickDate(next: string) {
    setDate(next);
    setInstructors(null);
    setError(null);
  }

  function choose(id: number, status: RegisterStatus) {
    setChosen((m) => new Map(m).set(id, status));
  }

  const changed = [...chosen].filter(([id, s]) => saved.get(id) !== s);

  async function save() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('mark_instructor_attendance', {
      p_studio_id: studioId,
      p_date: date,
      p_entries: changed.map(([instructor_id, status]) => ({ instructor_id, status })),
    });
    setBusy(false);
    if (error) return setError(error.message);
    // What was saved is now what the database has.
    setSaved(new Map(chosen));
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Select
        label="Date"
        placeholder="Choose a date"
        options={dates.map((d, i) => ({ value: d, label: `${i === 0 ? 'Today · ' : i === 1 ? 'Yesterday · ' : ''}${dayLabel(d)}` }))}
        value={date}
        onChange={pickDate}
      />
      {instructors === null ? (
        !error && <Spinner />
      ) : instructors.length === 0 ? (
        <Muted>No active instructors yet.</Muted>
      ) : (
        <View style={{ marginHorizontal: -16 }}>
          {instructors.map((i) => (
            <Card key={i.id}>
              <Row>
                <Title>{i.full_name}</Title>
                {canManage ? (
                  <Select
                    compact
                    label={`${i.full_name} attendance`}
                    placeholder="Not marked"
                    options={REGISTER_CHOICES}
                    value={chosen.get(i.id) ?? null}
                    onChange={(s) => choose(i.id, s)}
                  />
                ) : (
                  <Muted>{saved.has(i.id) ? registerLabel(saved.get(i.id)!) : 'Not marked'}</Muted>
                )}
              </Row>
              {taught.has(i.id) && <Muted>Took {taught.get(i.id)!.join(', ')}</Muted>}
            </Card>
          ))}
        </View>
      )}
      <Muted>Taking a class marks an instructor present that day. Someone who took a class can&apos;t be marked absent or on leave.</Muted>
      {error && <ErrorText>{error}</ErrorText>}
      {canManage && (
        <>
          <Muted>{changed.length ? 'Not saved yet.' : 'Saved.'}</Muted>
          <Button label="Save attendance" onPress={save} busy={busy} disabled={changed.length === 0} />
        </>
      )}
    </ScrollView>
  );
}

function InstructorReport() {
  const studioId = useStudioId();
  // Recording salaries needs seeing what is due, so both permissions.
  const canRecordSalaries = useCan('instructor_salaries');
  const seesAllPay = useCan('see_all_pay');
  const canPay = canRecordSalaries && seesAllPay;
  const months = recentMonths(12);
  const [month, setMonth] = useState(months[0]);
  const [rows, setRows] = useState<InstructorMonth[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      fetchInstructorMonth(studioId, month).then(({ data, error }) => {
        if (!live) return;
        setError(error?.message ?? null);
        setRows(data);
      });
      return () => {
        live = false;
      };
    }, [studioId, month]),
  );

  function pickMonth(next: string) {
    if (next === month) return;
    setMonth(next);
    setRows(null);
    setVoidingId(null);
  }

  // Voiding a payment (with a reason), as for student payments.
  const [voidingId, setVoidingId] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function startVoid(id: number) {
    setVoidingId(id);
    setReason('');
    setActionError(null);
  }

  async function confirmVoid() {
    if (voidingId === null) return;
    if (!reason.trim()) return setActionError('Enter a reason.');
    setBusy(true);
    const { error } = await supabase.rpc('void_instructor_payment', { p_payment_id: voidingId, p_reason: reason.trim() });
    setBusy(false);
    if (error) return setActionError(error.message);
    setVoidingId(null);
    const fresh = await fetchInstructorMonth(studioId, month);
    setError(fresh.error?.message ?? null);
    setRows(fresh.data);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Select
        label="Month"
        placeholder="Choose a month"
        options={months.map((m) => ({ value: m, label: monthLabel(m) }))}
        value={month}
        onChange={pickMonth}
      />
      {error && <ErrorText>{error}</ErrorText>}
      {rows === null ? (
        !error && <Spinner />
      ) : rows.length === 0 ? (
        <Muted>No instructors yet.</Muted>
      ) : (
        <View style={{ marginHorizontal: -16 }}>
          {rows.map((r) => (
            <Card key={r.instructor_id}>
              <Row>
                <Title>{r.full_name}</Title>
                {!r.is_active && <Badge label="Archived" tone="neutral" />}
              </Row>
              <Muted>
                {r.sessions} {r.sessions === 1 ? 'class' : 'classes'} · Present {r.present} · Half day {r.half_day} · Leave {r.leave} · Absent{' '}
                {r.absent}
              </Muted>
              <Muted>{r.pay_type && r.pay_amount !== null ? `Pay: ${payLabel(r.pay_type, r.pay_amount)}` : 'No pay rate set'}</Muted>
              {r.unpriced_sessions > 0 && r.pay_type !== 'monthly' && (
                <Muted>
                  {r.unpriced_sessions} {r.unpriced_sessions === 1 ? 'class' : 'classes'} taken with no per-session rate in force (not included).
                </Muted>
              )}
              {r.due_total !== null && (
                <>
                  {!!r.brought_forward && (
                    <Row>
                      <Muted>{r.brought_forward < 0 ? 'Advance from earlier' : 'Brought forward'}</Muted>
                      <Title>{rupees(Math.abs(r.brought_forward))}</Title>
                    </Row>
                  )}
                  <Row>
                    <Muted>{r.pay_type === 'monthly' ? 'Salary for the month' : 'Earned for classes taken'}</Muted>
                    <Title>{rupees(r.amount_due ?? 0)}</Title>
                  </Row>
                  <Row>
                    <Muted>Due</Muted>
                    <Title>{rupees(r.due_total)}</Title>
                  </Row>
                  {r.payment_id !== null ? (
                    <>
                      <Row>
                        <Muted>
                          Paid {shortDate(r.paid_on)} · {PAYMENT_METHODS.find((m) => m.value === r.method)?.label ?? r.method}
                        </Muted>
                        <Title>{rupees(r.salary_paid ?? 0)}</Title>
                      </Row>
                      {!!r.bonus && <Muted>Bonus {rupees(r.bonus)}{r.bonus_note ? ` · ${r.bonus_note}` : ''}</Muted>}
                      {!!r.extra && <Muted>{rupees(r.extra)} above the due, as {r.excess_as === 'bonus' ? 'a bonus' : 'an advance'}</Muted>}
                      <Muted>{r.carried_forward ? `${balanceLabel(r.carried_forward)} into next month` : 'Settled'}</Muted>
                      {!canPay ? null : voidingId === r.payment_id ? (
                        <View style={{ gap: 8 }}>
                          <Field label="Reason for voiding" value={reason} onChangeText={setReason} placeholder="e.g. wrong amount" />
                          {actionError && <ErrorText>{actionError}</ErrorText>}
                          <Button label="Confirm void" onPress={confirmVoid} busy={busy} />
                          <Button label="Cancel" variant="plain" onPress={() => setVoidingId(null)} />
                        </View>
                      ) : (
                        <Button label="Void payment" variant="plain" onPress={() => startVoid(r.payment_id!)} />
                      )}
                    </>
                  ) : (
                    <>
                      {!!r.carried_forward && <Muted>Not paid yet: {balanceLabel(r.carried_forward).toLowerCase()} into next month</Muted>}
                      {canPay && (
                        <Button
                          label="Record payment"
                          variant="plain"
                          onPress={() => router.push({ pathname: '/instructor-payment', params: { instructorId: String(r.instructor_id), month } })}
                        />
                      )}
                    </>
                  )}
                </>
              )}
            </Card>
          ))}
        </View>
      )}
    </ScrollView>
  );
}
