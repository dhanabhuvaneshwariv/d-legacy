// Applies the guardians migration to a database that already holds data from the earlier migrations.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDatabase, MIGRATIONS_DIR } from './lib/supabase-standin.mjs';

const NEW = readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith('20261012'));
const dir = mkdtempSync(join(tmpdir(), 'dlegacy-upgrade-'));
cpSync(MIGRATIONS_DIR, dir, { recursive: true });
// The starting point is everything before the guardians migration; later migrations are applied afterwards.
const later = readdirSync(dir).filter((f) => f >= NEW);
for (const f of later) rmSync(join(dir, f));

let passed = 0;
const failures = [];
const check = (name, cond, detail = '') => (cond ? passed++ : failures.push(`${name}${detail ? ' :: ' + detail : ''}`));

try {
  const db = await createDatabase(dir);
  const q = async (sql, params) => (await db.query(sql, params)).rows;
  const A = '11111111-1111-1111-1111-111111111111';
  const B = '22222222-2222-2222-2222-222222222222';
  await q(`insert into auth.users (id) values ($1), ($2)`, [A, B]);
  const studioA = (await q(`select private.admin_create_studio('A', $1) as id`, [A]))[0].id;
  const studioB = (await q(`select private.admin_create_studio('B', $1) as id`, [B]))[0].id;

  const student = async (studio, name, dob, phone, gName, gPhone) =>
    (await q(`insert into public.students (studio_id, full_name, date_of_birth, phone, guardian_name, guardian_phone)
      values ($1, $2, $3, $4, $5, $6) returning id`, [studio, name, dob, phone, gName, gPhone]))[0].id;
  const k1 = await student(studioA, 'K1', '2015-01-01', null, 'Mum One', '+919800000001');
  const k2 = await student(studioA, 'K2', '2016-01-01', null, 'Mother of K', '+919800000001');
  const k3 = await student(studioA, 'K3', '2014-01-01', '+919800000005', null, null);
  const adult = await student(studioA, 'Adult', '1990-01-01', '+919800000006', null, null);
  const k4 = await student(studioB, 'K4', '2015-01-01', null, 'B Mum', '+919800000001');

  // An old-style payment made before the migration.
  await db.exec(`set role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: A, role: 'authenticated' })]);
  const d30 = (await q(`select id from public.durations where studio_id = $1 and days = 30`, [studioA]))[0].id;
  const batch = (await q(`insert into public.batches (studio_id, name) values ($1, 'Old Batch') returning id`, [studioA]))[0].id;
  await q(`insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, 1500)`, [studioA, batch, d30]);
  const oldM = (await q(`select public.create_membership(p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4)) as id`, [adult, d30, batch, studioA]))[0].id;
  await db.exec(`reset role`);

  for (const f of later) await db.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));

  const guardians = await q(`select * from public.guardians order by studio_id, phone`);
  check('one guardian per phone per studio', guardians.length === 2 && guardians.filter((g) => g.studio_id === studioA).length === 1 && guardians.filter((g) => g.studio_id === studioB).length === 1, JSON.stringify(guardians));
  check('siblings sharing a phone share the guardian, named from the first child', guardians.find((g) => g.studio_id === studioA).full_name === 'Mum One');
  check('the other studio keeps its own guardian name', guardians.find((g) => g.studio_id === studioB).full_name === 'B Mum');
  const links = await q(`select student_id, guardian_id, slot from public.student_guardians order by student_id`);
  check('every child with a guardian is linked as guardian 1', links.length === 3 && links.every((l) => l.slot === 1) && [k1, k2, k4].every((id) => links.some((l) => l.student_id === id)), JSON.stringify(links));
  check('the two siblings point at the same guardian', links.find((l) => l.student_id === k1).guardian_id === links.find((l) => l.student_id === k2).guardian_id);
  check('children and adults without a guardian get no link', !links.some((l) => l.student_id === k3 || l.student_id === adult));
  const cols = await q(`select column_name from information_schema.columns where table_name = 'students' and column_name like 'guardian%'`);
  check('the old guardian columns are gone', cols.length === 0);
  const overview = await q(`select id, is_kid, guardian1_name, guardian1_phone from public.student_overview where studio_id = $1 order by id`, [studioA]);
  check('student overview works for migrated students', overview.length === 4 && overview.find((s) => s.id === k1).guardian1_phone === '+919800000001' && overview.find((s) => s.id === adult).is_kid === false);
  const oldPay = await q(`select * from public.payment_history where membership_id = $1`, [oldM]);
  check('an earlier payment keeps working with no transaction or payer', oldPay.length === 1 && oldPay[0].transaction_id === null && oldPay[0].payer_guardian_id === null && oldPay[0].amount_rupees === 1500);
  check('the earlier membership still shows as paid', (await q(`select outstanding_rupees from public.membership_overview where id = $1`, [oldM]))[0].outstanding_rupees === 0);

  const oldOverview = (await q(`select o.status, o.pause_from, m.pause_days, (m.end_date = m.start_date + (m.duration_days - 1)) as end_is_unchanged from public.membership_overview o join public.memberships m on m.id = o.id where o.id = $1`, [oldM]))[0];
  check('an earlier membership has no pause and keeps its end date after the pause migration', oldOverview.pause_days === 0 && oldOverview.status !== 'paused' && oldOverview.pause_from === null && oldOverview.end_is_unchanged === true, JSON.stringify(oldOverview));
  check('and it has no pause records', (await q(`select 1 from public.membership_pauses`)).length === 0);

  const rules = await q(`select days, compensation_rule from public.durations where studio_id = $1 order by days`, [studioA]);
  check('existing durations get the compensation rule for their length', rules.length > 0
    && rules.every((d) => d.compensation_rule === (d.days <= 31 ? 'one_extra_class' : 'per_miss_until_end')), JSON.stringify(rules));
  const oldCredits = (await q(`select m.compensation_rule as stored, c.rule, c.balance from public.compensation_credits($1) c join public.memberships m on m.id = c.membership_id`, [adult]))[0];
  check('an earlier membership takes its compensation rule from its length', oldCredits?.stored === null && oldCredits.rule === 'one_extra_class' && oldCredits.balance === 0, JSON.stringify(oldCredits));

  // Roles: the existing owner keeps full access after the roles migration.
  await db.exec(`set role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: A, role: 'authenticated' })]);
  const ownerRole = (await q(`select role from public.studio_members where user_id = $1`, [A]))[0]?.role;
  check('an existing owner is still the owner after the roles migration', ownerRole === 'owner', String(ownerRole));
  let ownerError = null;
  try { await q(`select public.pause_membership($1, 2, 'days')`, [oldM]); } catch (e) { ownerError = e.message; }
  check('and can still do owner-only things', ownerError === null, String(ownerError));
  await db.exec(`reset role`);

  // An old child that kept a phone can still be left alone, but fixing details forces the new rule.
  await db.exec(`set role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: A, role: 'authenticated' })]);
  let error = null;
  try { await q(`select public.update_student($1, 'K3', '2014-01-01', '+919800000005', null, null)`, [k3]); } catch (e) { error = e.message; }
  check('editing an old child who has a phone but no guardian is refused until a guardian is given', /at least one guardian/.test(error ?? ''), String(error));
  error = null;
  try { await q(`select public.update_student($1, 'K3', '2014-01-01', null, null, $2::jsonb)`, [k3, JSON.stringify([{ name: 'Fixed', phone: '+919800000007' }])]); } catch (e) { error = e.message; }
  check('and it is accepted once a guardian is given and the phone removed', error === null, String(error));
  await db.exec(`reset role`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}


// Owner-defined roles: logins that had the fixed instructor / receptionist roles move to the starter roles.
const ROLES = readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith('20261030'));
const rolesDir = mkdtempSync(join(tmpdir(), 'dlegacy-upgrade-roles-'));
cpSync(MIGRATIONS_DIR, rolesDir, { recursive: true });
const rolesLater = readdirSync(rolesDir).filter((f) => f >= ROLES);
for (const f of rolesLater) rmSync(join(rolesDir, f));
try {
  const db = await createDatabase(rolesDir);
  const q = async (sql, params) => (await db.query(sql, params)).rows;
  const O = '11111111-1111-1111-1111-111111111111';
  const I = '22222222-2222-2222-2222-222222222222';
  const R = '33333333-3333-3333-3333-333333333333';
  await q(`insert into auth.users (id) values ($1), ($2), ($3)`, [O, I, R]);
  const studio = (await q(`select private.admin_create_studio('Roles', $1) as id`, [O]))[0].id;
  const profile = (await q(`insert into public.instructors (studio_id, full_name, phone, date_of_birth, joined_on) values ($1, 'Old Instructor', '+919800000101', '1990-01-01', '2026-01-01') returning id`, [studio]))[0].id;
  await q(`insert into public.studio_members (studio_id, user_id, role, instructor_id) values ($1, $2, 'instructor', $3)`, [studio, I, profile]);
  await q(`insert into public.studio_members (studio_id, user_id, role) values ($1, $2, 'receptionist')`, [studio, R]);

  for (const f of rolesLater) await db.exec(readFileSync(join(MIGRATIONS_DIR, f), 'utf8'));

  const members = await q(`select m.user_id, m.role, m.instructor_id, r.name from public.studio_members m left join public.studio_roles r on r.id = m.role_id where m.studio_id = $1`, [studio]);
  const of = (u) => members.find((m) => m.user_id === u);
  check('the owner stays the owner', of(O)?.role === 'owner' && of(O).name === null, JSON.stringify(of(O)));
  check('an instructor login moves to the starter Instructor role and keeps its profile', of(I)?.role === 'staff' && of(I).name === 'Instructor' && Number(of(I).instructor_id) === Number(profile), JSON.stringify(of(I)));
  check('a receptionist login moves to the starter Receptionist role', of(R)?.role === 'staff' && of(R).name === 'Receptionist', JSON.stringify(of(R)));
  const can = async (user, action) => {
    await db.exec(`set role authenticated`);
    await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: user, role: 'authenticated' })]);
    const r = (await q(`select private.can($1, $2) as ok`, [studio, action]))[0].ok;
    await db.exec(`reset role`);
    return r;
  };
  check('they keep exactly the access they had', (await can(I, 'attendance')) && !(await can(I, 'membership_reminders'))
    && (await can(R, 'membership_reminders')) && !(await can(R, 'manage_batches')) && (await can(O, 'manage_batches')));
} finally {
  rmSync(rolesDir, { recursive: true, force: true });
}

console.log(`\nPASSED: ${passed}`);
if (failures.length) {
  console.log(`FAILED: ${failures.length}`);
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
console.log('UPGRADE CHECKS PASSED');
