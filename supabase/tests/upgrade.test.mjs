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

  // An old child that kept a phone can still be left alone, but fixing details forces the new rule.
  await db.exec(`set role authenticated`);
  await q(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: A, role: 'authenticated' })]);
  let error = null;
  try { await q(`select public.update_student($1, 'K3', '2014-01-01', '+919800000005', null, null)`, [k3]); } catch (e) { error = e.message; }
  check('editing an old child who still has a phone and no guardian is refused until fixed', /no phone of their own/.test(error ?? ''), String(error));
  error = null;
  try { await q(`select public.update_student($1, 'K3', '2014-01-01', null, null, $2::jsonb)`, [k3, JSON.stringify([{ name: 'Fixed', phone: '+919800000007' }])]); } catch (e) { error = e.message; }
  check('and it is accepted once a guardian is given and the phone removed', error === null, String(error));
  await db.exec(`reset role`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\nPASSED: ${passed}`);
if (failures.length) {
  console.log(`FAILED: ${failures.length}`);
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
console.log('UPGRADE CHECKS PASSED');
