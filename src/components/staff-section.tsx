import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Badge, Button, Card, Choices, ErrorText, Field, Muted, Row, SectionHeader, Select, Spinner, Title } from '@/components/ui';
import { INVITE_CODE_MINUTES } from '@/lib/auth-settings';
import { confirmAction } from '@/lib/confirm';
import { shortDate, studioDateOf } from '@/lib/format';
import { fetchInstructors, type Instructor } from '@/lib/instructors';
import { ALL_PERMISSIONS, PERMISSION_GROUPS, type Permission } from '@/lib/permissions';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { makeStyles, useAppTheme } from '@/lib/theme';

type RoleRow = { id: number; name: string; permissions: Permission[] };
type StaffRow = {
  user_id: string;
  email: string;
  role: 'owner' | 'staff';
  role_id: number | null;
  role_name: string | null;
  instructor_id: number | null;
  instructor_name: string | null;
  invited_at: string;
  last_sign_in_at: string | null;
};

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const NOT_AN_INSTRUCTOR = 0;

// The invite-staff Edge Function answers { email, code } or { error }; a refusal arrives as an HTTP error.
async function functionError(error: unknown) {
  const context = (error as { context?: Response }).context;
  if (context && typeof context.json === 'function') {
    const body = (await context.json().catch(() => null)) as { error?: string } | null;
    if (body?.error) return body.error;
  }
  return (error as { message?: string }).message ?? 'Something went wrong.';
}

// Registering a student also sells their first membership, so "register" always comes with "sell".
function toggle(perms: Permission[], key: Permission): Permission[] {
  if (perms.includes(key)) return perms.filter((p) => p !== key && !(key === 'sell' && p === 'register'));
  const next = [...perms, key];
  if (key === 'register' && !next.includes('sell')) next.push('sell');
  return ALL_PERMISSIONS.filter((p) => next.includes(p));
}

type Tab = 'roles' | 'invite';

// Manage → Team (owners only). Roles: what each role may do. Invite: inviting people, who can sign in, changing their
// role, removing access.
export function StaffSection() {
  const studioId = useStudioId();
  const [tab, setTab] = useState<Tab>('roles');
  const [roles, setRoles] = useState<RoleRow[] | null>(null);
  const [staff, setStaff] = useState<StaffRow[] | null>(null);
  const [instructors, setInstructors] = useState<Instructor[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [r, s, i] = await Promise.all([
      supabase.from('studio_roles').select('id, name, permissions').eq('studio_id', studioId).order('name'),
      supabase.rpc('staff_members', { p_studio_id: studioId }),
      fetchInstructors(studioId),
    ]);
    const failed = r.error ?? s.error ?? i.error;
    if (failed) return setError(failed.message);
    setError(null);
    setRoles(r.data as RoleRow[]);
    setStaff(s.data as StaffRow[]);
    setInstructors((i.data ?? []).filter((x) => x.is_active));
  }, [studioId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // An instructor profile can have one login.
  const linked = new Set((staff ?? []).flatMap((s) => (s.instructor_id === null ? [] : [s.instructor_id])));
  const instructorOptions = (keep: number | null) => [
    { value: NOT_AN_INSTRUCTOR, label: 'Not an instructor' },
    ...instructors.filter((i) => !linked.has(i.id) || i.id === keep).map((i) => ({ value: i.id, label: i.full_name })),
  ];
  // Both tabs stay mounted (the other one hidden), so an open form or a new invite code survives switching tabs.
  const page = (which: Tab) => ({
    contentContainerStyle: { padding: 16, gap: 14, paddingBottom: 40 },
    style: { display: tab === which ? ('flex' as const) : ('none' as const) },
    keyboardShouldPersistTaps: 'handled' as const,
    automaticallyAdjustKeyboardInsets: true,
  });

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
        <Choices
          options={[
            { value: 'roles', label: 'Roles' },
            { value: 'invite', label: 'Invite' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </View>
      {error ? (
        <View style={{ padding: 16 }}>
          <ErrorText>{error}</ErrorText>
        </View>
      ) : !roles || !staff ? (
        <Spinner />
      ) : (
        <>
          <ScrollView {...page('roles')}>
            <Roles studioId={studioId} roles={roles} staff={staff} onChanged={load} />
          </ScrollView>
          <ScrollView {...page('invite')}>
            <Invite studioId={studioId} roles={roles} staff={staff} instructors={instructors} instructorOptions={instructorOptions} onInvited={load} />
            <People studioId={studioId} roles={roles} staff={staff} instructorOptions={instructorOptions} onChanged={load} />
          </ScrollView>
        </>
      )}
    </View>
  );
}

function Roles({ studioId, roles, staff, onChanged }: { studioId: number; roles: RoleRow[]; staff: StaffRow[]; onChanged: () => Promise<void> }) {
  // null: nothing open; 'new': a new role; a number: editing that role.
  const [open, setOpen] = useState<'new' | number | null>(null);
  const [name, setName] = useState('');
  const [perms, setPerms] = useState<Permission[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Deleting is done from the list, so its error shows there rather than in an open form.
  const [listError, setListError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const peopleIn = (roleId: number) => staff.filter((s) => s.role_id === roleId).length;

  function start(role: RoleRow | null) {
    setOpen(role ? role.id : 'new');
    setName(role?.name ?? '');
    setPerms(role?.permissions ?? []);
    setError(null);
    setListError(null);
  }

  async function save() {
    setError(null);
    if (!name.trim()) return setError('Give the role a name.');
    setBusy(true);
    const { error } =
      open === 'new'
        ? await supabase.rpc('create_role', { p_studio_id: studioId, p_name: name.trim(), p_permissions: perms })
        : await supabase.rpc('update_role', { p_role_id: open, p_name: name.trim(), p_permissions: perms });
    setBusy(false);
    if (error) return setError(error.code === '23505' ? 'A role with this name already exists.' : error.message);
    setOpen(null);
    await onChanged();
  }

  async function remove(role: RoleRow) {
    const people = peopleIn(role.id);
    const ok = await confirmAction(
      `Delete the role "${role.name}"?`,
      people
        ? `${people} ${people === 1 ? 'person has' : 'people have'} this role and will lose access to the app. Everything they recorded stays.`
        : 'Nobody has this role.',
      'Delete role',
    );
    if (!ok) return;
    setListError(null);
    const { error } = await supabase.rpc('delete_role', { p_role_id: role.id });
    if (error) return setListError(error.message);
    await onChanged();
  }

  return (
    <>
      <Muted>A role is what people may change. Everyone can see the studio&apos;s data; owners can do everything.</Muted>
      {listError && <ErrorText>{listError}</ErrorText>}
      {roles.length === 0 && open !== 'new' && <Muted>No roles yet. Create one here before inviting someone.</Muted>}
      <View style={{ marginHorizontal: -16 }}>
        {roles.map((r) => {
          const people = peopleIn(r.id);
          return (
            <Card key={r.id}>
              <Row>
                <Title>{r.name}</Title>
                <Muted>
                  {r.permissions.length} of {ALL_PERMISSIONS.length} · {people} {people === 1 ? 'person' : 'people'}
                </Muted>
              </Row>
              {open === r.id ? (
                <RoleForm
                  name={name}
                  setName={setName}
                  perms={perms}
                  setPerms={setPerms}
                  note={people ? `Changes apply straight away to the ${people === 1 ? 'person' : `${people} people`} with this role.` : null}
                  error={error}
                  busy={busy}
                  onSave={save}
                  onCancel={() => setOpen(null)}
                />
              ) : (
                <Row>
                  <Button label="Edit" variant="plain" onPress={() => start(r)} />
                  <Button label="Delete" variant="plain" onPress={() => remove(r)} />
                </Row>
              )}
            </Card>
          );
        })}
        {open === 'new' && (
          <Card>
            <Title>New role</Title>
            <RoleForm name={name} setName={setName} perms={perms} setPerms={setPerms} note={null} error={error} busy={busy} onSave={save} onCancel={() => setOpen(null)} />
          </Card>
        )}
      </View>
      {open !== 'new' && <Button label="New role" variant="plain" onPress={() => start(null)} />}
    </>
  );
}

function RoleForm({
  name,
  setName,
  perms,
  setPerms,
  note,
  error,
  busy,
  onSave,
  onCancel,
}: {
  name: string;
  setName: (v: string) => void;
  perms: Permission[];
  setPerms: (v: Permission[]) => void;
  note: string | null;
  error: string | null;
  busy: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <View style={{ gap: 10 }}>
      <Field label="Role name" value={name} onChangeText={setName} placeholder="e.g. Senior instructor" />
      {PERMISSION_GROUPS.map((g) => (
        <View key={g.title} style={{ gap: 4 }}>
          <Text style={styles.group}>{g.title}</Text>
          {g.items.map((item) => {
            const on = perms.includes(item.key);
            return (
              <Pressable
                key={item.key}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={item.label}
                onPress={() => setPerms(toggle(perms, item.key))}
                style={({ pressed }) => [styles.check, pressed && { opacity: 0.7 }]}>
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? theme.accent : theme.muted} />
                <Text style={styles.checkText}>
                  {item.label}
                  {item.risky ? <Text style={styles.risky}> · use with care</Text> : null}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ))}
      {note && <Muted>{note}</Muted>}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Save role" onPress={onSave} busy={busy} />
      <Button label="Cancel" variant="plain" onPress={onCancel} />
    </View>
  );
}

function Invite({
  studioId,
  roles,
  staff,
  instructors,
  instructorOptions,
  onInvited,
}: {
  studioId: number;
  roles: RoleRow[];
  staff: StaffRow[];
  instructors: Instructor[];
  instructorOptions: (keep: number | null) => { value: number; label: string }[];
  onInvited: () => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [pickedRole, setRoleId] = useState<number | null>(null);
  // A role deleted after it was picked is no longer a choice.
  const roleId = roles.some((r) => r.id === pickedRole) ? pickedRole : null;
  const [instructorId, setInstructorId] = useState(NOT_AN_INSTRUCTOR);
  // existingRole: inviting someone who already has access only gives them a new code; their role stays.
  const [invite, setInvite] = useState<{ email: string; code: string; expiresAt: string; existingRole: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function pickInstructor(id: number) {
    setInstructorId(id);
    const profile = instructors.find((i) => i.id === id);
    if (profile?.email && !email.trim()) setEmail(profile.email);
  }

  async function send() {
    setError(null);
    setInvite(null);
    const clean = email.trim().toLowerCase();
    if (roleId === null) return setError('Choose a role.');
    if (!EMAIL.test(clean)) return setError('Enter a valid email.');
    const existing = staff.find((s) => s.email.toLowerCase() === clean);
    if (existing?.role === 'owner') return setError('This email is an owner of the studio.');
    setBusy(true);
    const { data, error } = await supabase.functions.invoke('invite-staff', {
      body: { studioId, email: clean, roleId, instructorId: instructorId === NOT_AN_INSTRUCTOR ? null : instructorId },
    });
    setBusy(false);
    if (error) return setError(await functionError(error));
    const result = data as { email?: string; code?: string; error?: string };
    if (result.error || !result.code) return setError(result.error ?? 'No code came back.');
    setInvite({
      email: result.email ?? clean,
      code: result.code,
      expiresAt: new Date(Date.now() + INVITE_CODE_MINUTES * 60_000).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
      existingRole: existing ? (existing.role_name ?? 'Staff') : null,
    });
    setEmail('');
    setInstructorId(NOT_AN_INSTRUCTOR);
    await onInvited();
  }

  return (
    <>
      {roles.length === 0 && <Muted>There are no roles yet. Create one in the Roles tab first.</Muted>}
      <Row>
        <Muted>Role</Muted>
        <Select compact label="Role" placeholder="Choose" options={roles.map((r) => ({ value: r.id, label: r.name }))} value={roleId} onChange={setRoleId} />
      </Row>
      <Select label="Which instructor is this? (if they teach)" placeholder="Not an instructor" options={instructorOptions(null)} value={instructorId} onChange={pickInstructor} />
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="Their email address" />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Create invite code" onPress={send} busy={busy} />
      {invite && (
        <View style={{ marginHorizontal: -16 }}>
          <Card>
            <Title>Invite code: {invite.code}</Title>
            <Muted>
              Share this with {invite.email}. In the app they tap &quot;I have an invite code&quot;, enter their email, this code and a new
              password.
            </Muted>
            <Muted>
              Invite code expires in {INVITE_CODE_MINUTES} minutes (at {invite.expiresAt}). After that, create a new one.
            </Muted>
            {invite.existingRole && (
              <Muted>
                They already had access, so only the code is new: their role ({invite.existingRole}) and instructor profile stay as
                they were. To change them, use &quot;Change role&quot; under Who can sign in.
              </Muted>
            )}
          </Card>
        </View>
      )}
    </>
  );
}

function People({
  studioId,
  roles,
  staff,
  instructorOptions,
  onChanged,
}: {
  studioId: number;
  roles: RoleRow[];
  staff: StaffRow[];
  instructorOptions: (keep: number | null) => { value: number; label: string }[];
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [editRole, setEditRole] = useState<number | null>(null);
  const [editInstructor, setEditInstructor] = useState(NOT_AN_INSTRUCTOR);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function start(s: StaffRow) {
    setEditing(s.user_id);
    setEditRole(s.role_id);
    setEditInstructor(s.instructor_id ?? NOT_AN_INSTRUCTOR);
    setError(null);
  }

  async function save(s: StaffRow) {
    setError(null);
    if (editRole === null) return setError('Choose a role.');
    setBusy(true);
    const { error } = await supabase.rpc('set_staff_role', {
      p_studio_id: studioId,
      p_user_id: s.user_id,
      p_role_id: editRole,
      p_instructor_id: editInstructor === NOT_AN_INSTRUCTOR ? null : editInstructor,
    });
    setBusy(false);
    if (error) return setError(error.message);
    setEditing(null);
    await onChanged();
  }

  async function removeAccess(s: StaffRow) {
    const ok = await confirmAction(
      `Remove ${s.email}?`,
      'They will no longer be able to use the app for this studio. Everything they recorded stays. You can invite them again later.',
      'Remove access',
    );
    if (!ok) return;
    setError(null);
    const { error } = await supabase.rpc('remove_staff_access', { p_studio_id: studioId, p_user_id: s.user_id });
    if (error) return setError(error.message);
    await onChanged();
  }

  return (
    <>
      <SectionHeader>Who can sign in</SectionHeader>
      {error && <ErrorText>{error}</ErrorText>}
      <View style={{ marginHorizontal: -16 }}>
        {staff.map((s) => (
          <Card key={s.user_id}>
            <Row>
              <Title>{s.email}</Title>
              <Badge label={s.role === 'owner' ? 'Owner' : (s.role_name ?? 'Staff')} tone={s.role === 'owner' ? 'gold' : 'neutral'} />
            </Row>
            {s.instructor_name && <Muted>Instructor: {s.instructor_name}</Muted>}
            <Muted>{s.last_sign_in_at ? `Last signed in ${shortDate(studioDateOf(s.last_sign_in_at))}` : 'Has not signed in yet'}</Muted>
            {s.role !== 'owner' &&
              (editing === s.user_id ? (
                <View style={{ gap: 10 }}>
                  <Row>
                    <Muted>Role</Muted>
                    <Select compact label="Role" placeholder="Choose" options={roles.map((r) => ({ value: r.id, label: r.name }))} value={editRole} onChange={setEditRole} />
                  </Row>
                  <Select
                    label="Which instructor is this? (if they teach)"
                    placeholder="Not an instructor"
                    options={instructorOptions(s.instructor_id)}
                    value={editInstructor}
                    onChange={setEditInstructor}
                  />
                  <Button label="Save" onPress={() => save(s)} busy={busy} />
                  <Button label="Cancel" variant="plain" onPress={() => setEditing(null)} />
                </View>
              ) : (
                <Row>
                  <Button label="Change role" variant="plain" onPress={() => start(s)} />
                  <Button label="Remove access" variant="plain" onPress={() => removeAccess(s)} />
                </Row>
              ))}
          </Card>
        ))}
      </View>
    </>
  );
}

const useStyles = makeStyles((t) => ({
  group: { fontSize: 13, fontWeight: '600', color: t.accent, marginTop: 6 },
  check: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
  checkText: { flex: 1, fontSize: 14, color: t.text },
  risky: { color: t.danger },
}));
