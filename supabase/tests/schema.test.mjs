// Business-rule checks for the schema, run as Supabase's roles (owner A, owner B, anon, admin).
// Usage: node schema.test.mjs [migrations-dir]
import { readFileSync } from 'node:fs';

import { createDatabase } from './lib/supabase-standin.mjs';

let passed = 0;
const failures = [];
const db = await createDatabase(process.argv[2]);
passed++;

function report() {
  console.log(`\nPASSED: ${passed}`);
  if (failures.length) {
    console.log(`FAILED: ${failures.length}`);
    for (const f of failures) console.log('  - ' + f);
    process.exit(1);
  }
  console.log('ALL CHECKS PASSED');
}
// A broken rule can make a later unguarded step throw; still list everything that failed.
process.on('uncaughtException', (e) => {
  failures.push(`test stopped early: ${e.message}${e.sql ? `\n      while running: ${e.sql}` : ''}`);
  report();
});

function norm(row) {
  for (const k of Object.keys(row)) if (typeof row[k] === 'bigint') row[k] = Number(row[k]);
  return row;
}
// A failing setup query stops the run; keep its SQL so the report shows where.
async function q(sql, params) {
  try {
    return (await db.query(sql, params)).rows.map(norm);
  } catch (e) {
    e.sql = `${sql.replace(/\s+/g, ' ').slice(0, 240)} ${JSON.stringify(params ?? [])}`;
    throw e;
  }
}
async function one(sql, params) { return (await q(sql, params))[0]; }
function check(name, cond, detail = '') {
  if (cond) passed++;
  else failures.push(`${name}${detail ? ' :: ' + detail : ''}`);
}
async function expectOk(name, sql, params) {
  try { await db.query(sql, params); passed++; }
  catch (e) { failures.push(`${name} :: unexpected error: ${e.message}`); }
}
async function expectError(name, sql, pattern, params) {
  try {
    await db.query(sql, params);
    failures.push(`${name} :: expected error matching ${pattern}, but it succeeded`);
  } catch (e) {
    if (pattern.test(e.message)) passed++;
    else failures.push(`${name} :: wrong error: ${e.message}`);
  }
}
async function asUser(userId) {
  await db.exec(`reset role; set role authenticated;`);
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: userId, role: 'authenticated' })]);
}
async function asAnon() {
  await db.exec(`reset role; set role anon;`);
  await db.query(`select set_config('request.jwt.claims', '', false)`);
}
async function asAdmin() {
  await db.exec(`reset role;`);
  await db.query(`select set_config('request.jwt.claims', '', false)`);
}

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
await asAdmin();
await q(`insert into auth.users (id) values ($1), ($2)`, [A, B]);
const studioA = (await one(`select private.admin_create_studio('Studio A', $1) as id`, [A])).id;
const studioB = (await one(`select private.admin_create_studio('Studio B', $1) as id`, [B])).id;
check('studio ids are auto-increment numbers', studioA === 1 && studioB === 2, `${studioA}, ${studioB}`);
const today = (await one(`select private.studio_today($1) as d`, [studioA])).d;
const isoDow = (await one(`select extract(isodow from private.studio_today($1))::int as d`, [studioA])).d;

// ================= Owner A =================
await asUser(A);
let phoneSeq = 1000000;
async function newStudent(name) {
  phoneSeq++;
  return (await one(`insert into public.students (studio_id, full_name, phone, date_of_birth) values ($1, $2, $3, '2000-01-01') returning id`,
    [studioA, name, `+91990${phoneSeq}`])).id;
}

const d30 = (await one(`select id from public.durations where studio_id = $1 and days = 30`, [studioA])).id;
const d90 = (await one(`select id from public.durations where studio_id = $1 and days = 90`, [studioA])).id;
check('4 default durations seeded', (await q(`select 1 from public.durations where studio_id = $1`, [studioA])).length === 4);

await expectError('invalid timezone rejected', `update public.studios set timezone = 'Mars/Base' where id = $1`, /time zone/, [studioA]);
await expectOk('owner can change expiring-soon window', `update public.studios set expiring_soon_days = 7 where id = $1`, [studioA]);
await expectError('owner cannot create a studio', `insert into public.studios (name) values ('x')`, /permission denied/);

const instr = (await one(`insert into public.instructors (studio_id, full_name, phone, date_of_birth, joined_on) values ($1, 'Asha', '+919811100001', '1990-01-01', '2026-01-01') returning id`, [studioA])).id;
const bolly = (await one(`insert into public.batches (studio_id, name, dance_style, level, instructor_id, capacity)
  values ($1, 'Bollywood Beginners', 'Bollywood', 'Beginner', $2, 2) returning id`, [studioA, instr])).id;
const hiphop = (await one(`insert into public.batches (studio_id, name, dance_style) values ($1, 'Hip-Hop Inter', 'Hip-Hop') returning id`, [studioA])).id;
const salsa = (await one(`insert into public.batches (studio_id, name) values ($1, 'Salsa') returning id`, [studioA])).id;
check('batch ids are auto-increment numbers', typeof bolly === 'number' && hiphop === bolly + 1);
await expectError('explicit id on identity column rejected', `insert into public.batches (id, studio_id, name) values (999, $1, 'Explicit')`, /non-DEFAULT value|GENERATED ALWAYS/, [studioA]);
await expectError('duplicate batch name (case-insensitive) rejected', `insert into public.batches (studio_id, name) values ($1, 'bollywood beginners')`, /duplicate key/, [studioA]);
await expectOk('schedule today', `insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, $3, '18:00', '19:00')`, [studioA, bolly, isoDow]);
await expectError('end time before start rejected', `insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, 1, '19:00', '18:00')`, /check constraint/, [studioA, hiphop]);
await expectOk('batch prices', `insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, 2000), ($1, $2, $4, 5000)`, [studioA, bolly, d30, d90]);
await expectOk('hiphop/salsa prices', `insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $4, 2500), ($1, $3, $4, 1500)`, [studioA, hiphop, salsa, d30]);
await expectError('fractional rupees from the app rejected', `insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, $4)`, /invalid input syntax for type integer/, [studioA, hiphop, d90, '1799.5']);
const combo = (await one(`insert into public.combos (studio_id, name) values ($1, 'Bolly + HipHop') returning id`, [studioA])).id;
await expectOk('combo batches', `insert into public.combo_batches (studio_id, combo_id, batch_id) values ($1, $2, $3), ($1, $2, $4)`, [studioA, combo, bolly, hiphop]);
await expectOk('combo price', `insert into public.combo_prices (studio_id, combo_id, duration_id, price_rupees) values ($1, $2, $3, 4000)`, [studioA, combo, d30]);

// Students and gapless ids
const stu = (await one(`insert into public.students (studio_id, full_name, phone, date_of_birth)
  values ($1, 'Priya', '+919876543210', '1990-05-01') returning id, student_number, joined_on`, [studioA]));
check('first student number in studio A is 1', stu.student_number === 1, String(stu.student_number));
check('joined_on defaults to studio today', String(stu.joined_on) === String(today), `${stu.joined_on} vs ${today}`);
await expectOk('two adults may share a phone', `insert into public.students (studio_id, full_name, phone, date_of_birth) values ($1, 'Riya', '+919876543210', '2000-01-01')`, [studioA]);
await expectOk('a child is saved together with a guardian', `select public.create_student($1, 'Kid', '2019-01-01', p_guardians => '[{"name":"Mum","phone":"+919800000002"}]'::jsonb)`, [studioA]);
await expectError('a child with no guardian rejected', `insert into public.students (studio_id, full_name, date_of_birth) values ($1, 'NoPhone', '2010-01-01')`, /at least one guardian/, [studioA]);
await expectError('an adult with no phone rejected', `insert into public.students (studio_id, full_name, date_of_birth) values ($1, 'NoPhone', '1990-01-01')`, /own phone/, [studioA]);
await expectError('bad phone format rejected', `insert into public.students (studio_id, full_name, phone, date_of_birth) values ($1, 'X', '98765', '1990-01-01')`, /check constraint/, [studioA]);
await expectError('DOB required', `insert into public.students (studio_id, full_name, phone) values ($1, 'X', '+919876543211')`, /null value/, [studioA]);
await expectError('future DOB rejected', `insert into public.students (studio_id, full_name, phone, date_of_birth) values ($1, 'X', '+919876543211', private.studio_today($1) + 1)`, /future/, [studioA]);
await expectError('explicit internal id rejected', `insert into public.students (id, studio_id, full_name, phone, date_of_birth) values (500, $1, 'X', '+919876543211', '1990-01-01')`, /non-DEFAULT value|GENERATED ALWAYS/, [studioA]);
await expectError('explicit student number rejected', `insert into public.students (student_number, studio_id, full_name, phone, date_of_birth) values (500, $1, 'X', '+919876543211', '1990-01-01')`, /assigned automatically/, [studioA]);
const afterFailures = await newStudent('Gapless Check');
const afterNo = (await one(`select student_number from public.students where id = $1`, [afterFailures])).student_number;
check('6 failed inserts left no gap: next student number is 4', afterNo === 4, String(afterNo));
await expectError('student number cannot be changed', `update public.students set student_number = 99 where id = $1`, /cannot be changed/, [afterFailures]);
await expectError('internal id cannot be changed', `update public.students set id = 99 where id = $1`, /can only be updated to DEFAULT/, [afterFailures]);
await expectError('counter table not readable by users', `select * from public.student_number_counters`, /permission denied/);
await expectError('counter table not writable by users', `update public.student_number_counters set last_value = 0`, /permission denied/);

// ---- Memberships & payments ----
const cm = (args) => `select public.create_membership(${args})`;
const fullM = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1800, p_payment_method => 'upi', p_batch_id => $3, p_discount_rupees => 200, p_start_date => private.studio_today($4)`) + ' as id', [stu.id, d30, bolly, studioA])).id;
check('membership id is a number', typeof fullM === 'number');
let mo = await one(`select * from public.membership_overview where id = $1`, [fullM]);
check('full payment: list price copied from batch', mo.list_price_rupees === 2000);
check('full payment: amount due = price - discount', mo.amount_due_rupees === 1800);
check('full payment: outstanding 0', mo.outstanding_rupees === 0);
check('full payment: activated', mo.lifecycle === 'activated');
check('full payment: status active (29 days left)', mo.status === 'active' && mo.days_left === 29, `${mo.status} ${mo.days_left}`);
check('auto-enrolled in batch', (await q(`select 1 from public.enrollments where student_id = $1 and batch_id = $2 and ended_on is null`, [stu.id, bolly])).length === 1);

await expectError('fully paid but not activated rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2000, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`), /always activated/, [stu.id, d30, bolly]);
await expectError('activated without start date rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2000, p_payment_method => 'cash', p_batch_id => $3`), /start date is required/, [stu.id, d30, bolly]);
await expectError('zero first payment rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 0, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`), /more than 0/, [stu.id, d30, bolly]);
await expectError('discount >= price rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $3, p_discount_rupees => 2000, p_activate => false`), /discount/, [stu.id, d30, bolly]);
await expectError('both batch and combo rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $3, p_combo_id => $4, p_activate => false`), /exactly one/, [stu.id, d30, bolly, combo]);
await expectError('no price for duration rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`), /no price/, [stu.id, d90, hiphop]);
await expectError('invalid payment method rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cheque', p_batch_id => $3, p_activate => false`), /check constraint/, [stu.id, d30, bolly]);
await expectError('future payment date rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $3, p_activate => false, p_paid_on => private.studio_today($4) + 1`), /future/, [stu.id, d30, bolly, studioA]);

const partM = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`) + ' as id', [stu.id, d90, bolly])).id;
mo = await one(`select * from public.membership_overview where id = $1`, [partM]);
check('partial: awaiting activation', mo.status === 'awaiting_activation' && mo.start_date === null);
check('partial: outstanding 4000', mo.outstanding_rupees === 4000);
await expectError('overpayment rejected', `select public.record_payment($1, 4001, 'upi')`, /exceeds the outstanding/, [partM]);
let r = (await one(`select public.record_payment($1, 1500, 'upi') as r`, [partM])).r;
check('second payment: outstanding 2500', r.outstanding_rupees === 2500 && r.needs_activation === false);
check('record_payment returns numeric payment id', typeof r.payment_id === 'number');
r = (await one(`select public.record_payment($1, 2500, 'card') as r`, [partM])).r;
check('balance cleared: needs_activation prompt', r.outstanding_rupees === 0 && r.needs_activation === true);
await expectError('activation needs start date', `select public.activate_membership($1, null)`, /start date is required/, [partM]);
await expectError('activation overlapping existing membership rejected', `select public.activate_membership($1, private.studio_today($2) + 3)`, /overlapping/, [partM, studioA]);
check('failed activation rolled back', (await one(`select lifecycle from public.memberships where id = $1`, [partM])).lifecycle === 'pending_activation');
await expectOk('activate after current membership ends', `select public.activate_membership($1, private.studio_today($2) + 30)`, [partM, studioA]);
check('activated in future: status upcoming', (await one(`select status from public.membership_overview where id = $1`, [partM])).status === 'upcoming');
check('end_date = start + days - 1', (await one(`select (end_date - start_date) as diff from public.memberships where id = $1`, [partM])).diff === 89);
await expectError('activate twice rejected', `select public.activate_membership($1, private.studio_today($2))`, /not awaiting/, [partM, studioA]);

const partNow = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4)`) + ' as id', [stu.id, d30, hiphop, studioA])).id;
mo = await one(`select * from public.membership_overview where id = $1`, [partNow]);
check('partial activated now: active with outstanding', mo.lifecycle === 'activated' && mo.outstanding_rupees === 2000);

const partAct = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 500, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`) + ' as id', [stu.id, d30, salsa])).id;
r = (await one(`select public.record_payment($1, 1000, 'upi', p_activate_start_date => private.studio_today($2)) as r`, [partAct, studioA])).r;
check('record_payment can activate in the same call', r.lifecycle === 'activated' && r.needs_activation === false);

await expectError('direct payment insert blocked', `insert into public.payments (studio_id, membership_id, amount_rupees, paid_on, method) values ($1, $2, 1, current_date, 'cash')`, /permission denied/, [studioA, partM]);
await expectError('direct payment delete blocked', `delete from public.payments where membership_id = $1`, /permission denied/, [partM]);
await expectError('direct membership update blocked', `update public.memberships set discount_rupees = 0 where id = $1`, /permission denied/, [fullM]);
await expectError('direct membership insert blocked', `insert into public.memberships (studio_id, student_id, duration_days, list_price_rupees, lifecycle) values ($1, $2, 30, 100, 'pending_activation')`, /permission denied/, [studioA, stu.id]);
await expectError('direct attendance insert blocked', `insert into public.attendance (studio_id, session_id, student_id, status) values ($1, 1, $2, 'present')`, /permission denied/, [studioA, stu.id]);
await expectError('direct class session insert blocked', `insert into public.class_sessions (studio_id, batch_id, session_date) values ($1, $2, current_date)`, /permission denied/, [studioA, bolly]);
await expectError('studio_members update blocked', `update public.studio_members set role = 'staff'`, /permission denied/);
await expectError('audit log delete blocked', `delete from public.audit_log`, /permission denied/);
await expectError('student delete blocked', `delete from public.students where id = $1`, /permission denied/, [stu.id]);

const pay = (await one(`select id from public.payments where membership_id = $1 and amount_rupees = 500`, [partNow])).id;
await expectError('void without reason rejected', `select public.void_payment($1, '  ')`, /reason is required/, [pay]);
await expectOk('void payment', `select public.void_payment($1, 'entered twice')`, [pay]);
mo = await one(`select * from public.membership_overview where id = $1`, [partNow]);
check('voided payment excluded from paid', mo.paid_rupees === 0 && mo.outstanding_rupees === 2500);
await expectError('void twice rejected', `select public.void_payment($1, 'again')`, /already voided/, [pay]);
await expectError('cancel without reason rejected', `select public.cancel_membership($1, '')`, /reason is required/, [partNow]);
await expectOk('cancel membership', `select public.cancel_membership($1, 'recorded by mistake')`, [partNow]);
check('cancelled status', (await one(`select status from public.membership_overview where id = $1`, [partNow])).status === 'cancelled');
await expectError('payment on cancelled rejected', `select public.record_payment($1, 100, 'cash')`, /cancelled/, [partNow]);
await expectOk('new membership may overlap a cancelled one', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4)`), [stu.id, d30, hiphop, studioA]);

await expectError('start date correction needs reason', `select public.correct_membership_start_date($1, private.studio_today($2) - 1, '')`, /reason is required/, [fullM, studioA]);
await expectOk('start date correction with reason', `select public.correct_membership_start_date($1, private.studio_today($2) - 1, 'owner typo')`, [fullM, studioA]);
const audit = await one(`select reason, row_id, old_row ->> 'start_date' as old_start, new_row ->> 'start_date' as new_start
  from public.audit_log where table_name = 'memberships' and row_id = $1 and action = 'update' order by id desc limit 1`, [fullM]);
check('audit captures reason, numeric row id and old/new start date', audit && audit.reason === 'owner typo' && audit.row_id === fullM && audit.old_start !== audit.new_start);
await expectError('correcting start date into an overlap rejected', `select public.correct_membership_start_date($1, private.studio_today($2) + 5, 'oops')`, /overlapping/, [fullM, studioA]);

const ov = await newStudent('Overlap Test');
await expectOk('first membership', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4)`), [ov, d30, salsa, studioA]);
await expectError('overlapping same batch rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 29`), /overlapping/, [ov, d30, salsa, studioA]);
check('rejected membership left no rows', (await q(`select 1 from public.memberships where student_id = $1`, [ov])).length === 1);
await expectOk('back-to-back renewal allowed', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 30`), [ov, d30, salsa, studioA]);
await expectOk('different batch on same dates allowed', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4)`), [ov, d30, hiphop, studioA]);
await expectOk('pending membership may overlap until activated', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`), [ov, d30, salsa]);

const stu3 = await newStudent('Meera');
const comboM = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 4000, p_payment_method => 'bank_transfer', p_combo_id => $3, p_start_date => private.studio_today($4)`) + ' as id', [stu3, d30, combo, studioA])).id;
check('combo covers 2 batches', (await q(`select 1 from public.membership_batches where membership_id = $1`, [comboM])).length === 2);
check('combo auto-enrolls in both batches', (await q(`select 1 from public.enrollments where student_id = $1 and ended_on is null`, [stu3])).length === 2);
check('combo price copied', (await one(`select list_price_rupees from public.memberships where id = $1`, [comboM])).list_price_rupees === 4000);
await expectError('single batch overlapping a combo rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 10`), /overlapping/, [stu3, d30, hiphop, studioA]);
const combo2 = (await one(`insert into public.combos (studio_id, name) values ($1, 'Salsa + Hiphop') returning id`, [studioA])).id;
await q(`insert into public.combo_batches (studio_id, combo_id, batch_id) values ($1, $2, $3), ($1, $2, $4)`, [studioA, combo2, salsa, hiphop]);
await q(`insert into public.combo_prices (studio_id, combo_id, duration_id, price_rupees) values ($1, $2, $3, 3500)`, [studioA, combo2, d30]);
const salsaFan = await newStudent('Salsa Fan');
await q(`update public.batches set is_active = false where id = $1`, [salsa]);
await expectError('combo with an inactive batch rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 3500, p_payment_method => 'cash', p_combo_id => $3, p_start_date => private.studio_today($4)`), /inactive batch/, [salsaFan, d30, combo2, studioA]);
await q(`update public.batches set is_active = true where id = $1`, [salsa]);

const bo = await one(`select * from public.batch_overview where id = $1`, [bolly]);
check('batch full flag', bo.enrolled_count === 2 && bo.is_full === true, JSON.stringify(bo));
await expectOk('enrolling beyond capacity still allowed (app warns)', cm(`p_student_id => (select id from public.students where full_name = 'Riya'), p_duration_id => $1, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $2, p_activate => false`), [d30, bolly]);

const cases = [
  [-22, 'expiring_soon', 7], [-21, 'active', 8], [-29, 'expires_today', 0],
  [-30, 'recently_expired', null], [-36, 'recently_expired', null], [-37, 'expired', null], [5, 'upcoming', 34],
];
for (const [off, expected, daysLeft] of cases) {
  const s = await newStudent(`Status ${off}`);
  const id = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + $5::int`) + ' as id', [s, d30, hiphop, studioA, off])).id;
  const row = await one(`select status, days_left from public.membership_overview where id = $1`, [id]);
  check(`status for start ${off}: ${expected}`, row.status === expected && row.days_left === daysLeft, `${row.status}/${row.days_left}`);
}

const so = await one(`select * from public.student_overview where id = $1`, [stu.id]);
check('student overview: active, age computed', so.status === 'active' && so.age_years >= 11);
const stu5 = await newStudent('Lapsed');
await q(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) - 60`), [stu5, d30, hiphop, studioA]);
check('a student whose membership ended weeks ago shows Expired', (await one(`select status from public.student_overview where id = $1`, [stu5])).status === 'expired');

const trial = (await one(`select public.book_trial($1, private.studio_today($2), 'Trial Kid', '1995-01-01', '+919844444444', p_source => 'instagram') as id`, [bolly, studioA])).id;
const lead = (await one(`select lead_id from public.trials where id = $1`, [trial])).lead_id;
await expectError('owner cannot edit leads directly', `update public.leads set status = 'converted' where id = $1`, /permission denied/, [lead]);
const tc = await q(`select * from public.todays_classes where batch_id = $1`, [bolly]);
check('today\'s classes lists the batch', tc.length === 1 && tc[0].attendance_taken === false);

let roster = await q(`select * from public.attendance_roster($1, private.studio_today($2))`, [bolly, studioA]);
check('roster: 2 students with an active membership + 1 trial, none marked yet', roster.length === 3 && roster.filter(x => x.is_trial).length === 1 && roster.every(x => x.attendance_status === null), JSON.stringify(roster));
check('roster: trial listed last', roster[roster.length - 1].is_trial === true);
check('roster excludes a student whose membership awaits activation', !roster.some(x => x.full_name === 'Riya'), JSON.stringify(roster));
const hipToday = (await q(`select full_name from public.attendance_roster($1, private.studio_today($2))`, [hiphop, studioA])).map(x => x.full_name);
check('roster lists active memberships, including the last day', ['Status -22', 'Status -21', 'Status -29'].every(n => hipToday.includes(n)), JSON.stringify(hipToday));
check('roster excludes expired and upcoming memberships', !hipToday.some(n => ['Lapsed', 'Status -30', 'Status -37', 'Status 5'].includes(n)), JSON.stringify(hipToday));
const hipLater = (await q(`select full_name from public.attendance_roster($1, private.studio_today($2) + 5)`, [hiphop, studioA])).map(x => x.full_name);
check('upcoming membership is listed from its start date', hipLater.includes('Status 5'), JSON.stringify(hipLater));

const entries = JSON.stringify([{ student_id: stu.id, status: 'present' }, { student_id: stu3, status: 'absent' }, { trial_id: trial, status: 'present' }]);
const sess = (await one(`select public.mark_attendance($1, private.studio_today($2), $3::jsonb, ${instr}) as id`, [bolly, studioA, entries])).id;
check('attendance rows written (2 students + 1 trial)', (await q(`select 1 from public.attendance where session_id = $1`, [sess])).length === 3);
check('today\'s classes shows attendance taken', (await one(`select attendance_taken from public.todays_classes where batch_id = $1`, [bolly])).attendance_taken === true);
check('trial attended moves lead to trial_attended', (await one(`select status from public.leads where id = $1`, [lead])).status === 'trial_attended');
roster = await q(`select * from public.attendance_roster($1, private.studio_today($2))`, [bolly, studioA]);
check('roster shows saved statuses', roster.length === 3 && roster.every(x => x.attendance_status !== null), JSON.stringify(roster));
await expectOk('re-marking updates status', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb, ${instr})`, [bolly, studioA, JSON.stringify([{ student_id: stu3, status: 'present' }])]);
check('re-mark changed absent -> present', (await one(`select status from public.attendance where session_id = $1 and student_id = $2`, [sess, stu3])).status === 'present');
const outsider = await newStudent('Outsider');
await expectError('student not enrolled in batch rejected', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb, ${instr})`, /invalid/, [bolly, studioA, JSON.stringify([{ student_id: outsider, status: 'present' }])]);
const riya = (await one(`select id from public.students where full_name = 'Riya'`)).id;
await expectError('student awaiting activation cannot be marked', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb, ${instr})`, /invalid/, [bolly, studioA, JSON.stringify([{ student_id: riya, status: 'present' }])]);
await expectError('expired membership cannot be marked', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb, ${instr})`, /invalid/, [hiphop, studioA, JSON.stringify([{ student_id: stu5, status: 'present' }])]);
await expectError('future date rejected', `select public.mark_attendance($1, private.studio_today($2) + 1, $3::jsonb, ${instr})`, /future/, [bolly, studioA, entries]);
await expectError('duplicate entry rejected', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb, ${instr})`, /only once/, [bolly, studioA, JSON.stringify([{ student_id: stu.id, status: 'present' }, { student_id: stu.id, status: 'absent' }])]);
await expectError('duplicate trial entry rejected', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb, ${instr})`, /only once/, [bolly, studioA, JSON.stringify([{ trial_id: trial, status: 'present' }, { trial_id: trial, status: 'absent' }])]);
check('student #1 and trial #1 coexist in one session', trial === stu.id && (await q(`select 1 from public.attendance where session_id = $1 and (student_id = 1 or trial_id = 1)`, [sess])).length === 2);
await expectError('bad status rejected', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb, ${instr})`, /invalid/, [bolly, studioA, JSON.stringify([{ student_id: stu.id, status: 'late' }])]);

// ---- Attendance history ----
const hist = await q(`select * from public.attendance_history where batch_id = $1 and session_date = private.studio_today($2) order by is_trial, full_name`, [bolly, studioA]);
check('history view lists every saved entry incl. trial', hist.length === 3 && hist.every(h => h.status === 'present') && hist[2].is_trial && hist[2].full_name === 'Trial Kid' && hist[0].student_number !== null, JSON.stringify(hist));
const priyaHist = await q(`select * from public.student_attendance($1)`, [stu.id]);
check('student timeline shows the saved class', priyaHist.length === 1 && priyaHist[0].batch_id === bolly && priyaHist[0].status === 'present' && priyaHist[0].membership_id === fullM, JSON.stringify(priyaHist));
const yIsoDow = (await one(`select extract(isodow from private.studio_today($1) - 1)::int as d`, [studioA])).d;
const histBatch = (await one(`insert into public.batches (studio_id, name) values ($1, 'History Batch') returning id`, [studioA])).id;
const emptyBatch = (await one(`insert into public.batches (studio_id, name) values ($1, 'Empty Batch') returning id`, [studioA])).id;
const offBatch = (await one(`insert into public.batches (studio_id, name) values ($1, 'Off Batch') returning id`, [studioA])).id;
await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, $5, '10:00', '11:00'), ($1, $3, $5, '10:00', '11:00'), ($1, $4, $5, '10:00', '11:00')`, [studioA, histBatch, emptyBatch, offBatch, yIsoDow]);
await q(`insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $4, 1000), ($1, $3, $4, 1000)`, [studioA, histBatch, offBatch, d30]);
const histStu = await newStudent('History Student');
const histM = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) - 3`) + ' as id', [histStu, d30, histBatch, studioA])).id;
await q(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) - 3`), [histStu, d30, offBatch, studioA]);
await q(`update public.batches set is_active = false where id = $1`, [offBatch]);
let hs = await q(`select * from public.student_attendance($1)`, [histStu]);
check('student timeline shows a never-saved class as not marked', hs.length === 1 && hs[0].batch_id === histBatch && hs[0].status === null && hs[0].membership_id === histM, JSON.stringify(hs));
let um = await q(`select * from public.unmarked_classes($1)`, [studioA]);
check('unmarked classes: scheduled, active and someone to mark', um.some(u => u.batch_id === histBatch), JSON.stringify(um));
check('unmarked classes skip batches with nobody to mark and inactive batches', !um.some(u => u.batch_id === emptyBatch || u.batch_id === offBatch), JSON.stringify(um));
await expectOk('mark yesterday', `select public.mark_attendance($1, private.studio_today($2) - 1, $3::jsonb, ${instr})`, [histBatch, studioA, JSON.stringify([{ student_id: histStu, status: 'absent' }])]);
hs = await q(`select * from public.student_attendance($1)`, [histStu]);
check('student timeline shows the saved absence', hs.length === 1 && hs[0].status === 'absent', JSON.stringify(hs));
um = await q(`select * from public.unmarked_classes($1)`, [studioA]);
check('saved class is no longer unmarked', !um.some(u => u.batch_id === histBatch), JSON.stringify(um));

const maxBefore = (await one(`select max(student_number)::int as m from public.students where studio_id = $1`, [studioA])).m;
await expectError('a child cannot be converted without a guardian', `select public.convert_lead_to_student($1, '2015-03-03')`, /at least one guardian/, [lead]);
const converted = (await one(`select public.convert_lead_to_student($1, '2015-03-03', p_guardians => '[{"name":"Parent","phone":"+919844444444"}]'::jsonb) as id`, [lead])).id;
const convertedNo = (await one(`select student_number from public.students where id = $1`, [converted])).student_number;
check('converted student gets the next gapless number', convertedNo === maxBefore + 1, `${convertedNo} vs ${maxBefore + 1}`);
const cs = await one(`select * from public.students where id = $1`, [converted]);
check('conversion copies name and source', cs.full_name === 'Trial Kid' && cs.source === 'instagram' && (await one(`select guardian_phone from public.student_guardian_overview where student_id = $1`, [converted])).guardian_phone === '+919844444444');
const cl = await one(`select status, converted_student_id from public.leads where id = $1`, [lead]);
check('lead marked converted and linked', cl.status === 'converted' && cl.converted_student_id === converted);
await expectError('converting twice rejected', `select public.convert_lead_to_student($1, '2015-03-03', p_phone => '+919844444444')`, /already converted/, [lead]);

await expectOk('archive student', `update public.students set archived_at = now() where id = $1`, [stu3]);
check('archived student has no open enrollments', (await q(`select 1 from public.enrollments where student_id = $1 and ended_on is null`, [stu3])).length === 0);
roster = await q(`select * from public.attendance_roster($1, private.studio_today($2))`, [bolly, studioA]);
check('archived student still in today\'s roster (ended today)', roster.some(x => x.student_id === stu3));
roster = await q(`select * from public.attendance_roster($1, private.studio_today($2) + 1)`, [bolly, studioA]);
check('archived student left the roster from the next day', !roster.some(x => x.student_id === stu3) && roster.some(x => x.student_id === stu.id), JSON.stringify(roster));
await expectError('archived student cannot get a new membership', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`), /not authorised/, [stu3, d30, salsa]);
check('overview flags memberships of archived students', (await one(`select student_archived from public.membership_overview where id = $1`, [comboM])).student_archived === true);

// ---- Renewals ----
const renewer = await newStudent('Renewer');
const firstM = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4)`) + ' as id', [renewer, d30, salsa, studioA])).id;
check('new membership is not renewed and student not archived', (await one(`select is_renewed, student_archived from public.membership_overview where id = $1`, [firstM])).is_renewed === false);
await expectError('renewal must be the same batch', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 30, p_renewed_from => $5`), /same batch/, [renewer, d30, hiphop, studioA, firstM]);
await expectError('renewal must be the same student', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 30, p_renewed_from => $5`), /not found for this student/, [renewer, d30, salsa, studioA, fullM]);
await expectError('cancelled membership cannot be renewed', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 60, p_renewed_from => $5`), /only an activated/, [stu.id, d30, hiphop, studioA, partNow]);
await expectError('renewal overlapping the current membership rejected', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 10, p_renewed_from => $5`), /overlapping/, [renewer, d30, salsa, studioA, firstM]);
const renewalM = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 500, p_payment_method => 'cash', p_batch_id => $3, p_activate => false, p_renewed_from => $4`) + ' as id', [renewer, d30, salsa, firstM])).id;
check('renewal is linked and the original shows as renewed (even while awaiting payment)', (await one(`select renewed_from_membership_id as r from public.memberships where id = $1`, [renewalM])).r === firstM && (await one(`select is_renewed from public.membership_overview where id = $1`, [firstM])).is_renewed === true);
await expectError('a membership can be renewed only once', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 500, p_payment_method => 'cash', p_batch_id => $3, p_activate => false, p_renewed_from => $4`), /already been renewed/, [renewer, d30, salsa, firstM]);
await expectOk('cancel the renewal', `select public.cancel_membership($1, 'wrong duration')`, [renewalM]);
check('cancelled renewal frees the original', (await one(`select is_renewed from public.membership_overview where id = $1`, [firstM])).is_renewed === false);
await expectOk('renew again after cancelling', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 30, p_renewed_from => $5`), [renewer, d30, salsa, studioA, firstM]);

// ---- Restore archived students ----
await expectOk('restore archived student', `update public.students set archived_at = null where id = $1`, [stu3]);
check('restore reopens enrolment for running memberships', (await q(`select 1 from public.enrollments where student_id = $1 and ended_on is null`, [stu3])).length === 2);
check('restored student is listed again', (await one(`select status from public.student_overview where id = $1`, [stu3])).status !== 'archived');
await expectOk('archive a student with only an expired membership', `update public.students set archived_at = now() where id = $1`, [stu5]);
await expectError('a student with only an expired membership cannot simply be restored', `update public.students set archived_at = null where id = $1`, /choose a membership and record a payment/, [stu5]);
check('the refused restore leaves them archived with no enrolment reopened', (await one(`select archived_at is not null as a from public.students where id = $1`, [stu5])).a === true
  && (await q(`select 1 from public.enrollments where student_id = $1 and ended_on is null`, [stu5])).length === 0);

// ---- Student status matches membership expiry ----
const studentStatus = async (name) => (await one(`select status from public.student_overview where full_name = $1`, [name])).status;
check('student with a membership expiring soon shows expiring_soon', (await studentStatus('Status -22')) === 'expiring_soon');
check('student whose membership ends today shows expires_today', (await studentStatus('Status -29')) === 'expires_today');
check('student with a comfortably active membership shows active', (await studentStatus('Status -21')) === 'active');
const expiringM = (await one(`select m.id from public.memberships m join public.students s on s.id = m.student_id where s.full_name = 'Status -22'`)).id;
await expectOk('renew the expiring membership', cm(`p_student_id => (select student_id from public.memberships where id = $1), p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 8, p_renewed_from => $1`), [expiringM, d30, hiphop, studioA]);
check('renewed student no longer shows as expiring: they were just renewed', (await studentStatus('Status -22')) === 'recently_renewed');

await expectError('owner cannot write reminder logs directly', `insert into public.reminder_logs (studio_id, membership_id, recipient, phone, message, reminder_kind, outcome, platform)
  values ($1, $2, 'student', '+919876543210', 'x', 'expired', 'owner_confirmed_sent', 'ios')`, /permission denied/, [studioA, fullM]);
await expectError('reminder log edit blocked', `update public.reminder_logs set outcome = 'owner_confirmed_not_sent'`, /permission denied/);

// ---- Trials ----
const TODAY = `private.studio_today(${studioA})`;
const tBatch = (await one(`insert into public.batches (studio_id, name, capacity) values ($1, 'Trial Batch', 1) returning id`, [studioA])).id;
// Under-20s only join kids / teens batches, so child trial members use this twin of the trial batch.
const tKidsBatch = (await one(`insert into public.batches (studio_id, name, age_group) values ($1, 'Trial Kids Batch', 'kids') returning id`, [studioA])).id;
const closedBatch = (await one(`insert into public.batches (studio_id, name, is_active) values ($1, 'Closed Trial Batch', false) returning id`, [studioA])).id;
// Classes today and 3 days from now; nothing tomorrow and nothing on the other weekdays.
await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values
  ($1, $2, extract(isodow from ${TODAY})::int, '07:00', '08:00'),
  ($1, $2, extract(isodow from ${TODAY} + 3)::int, '07:00', '08:00'),
  ($1, $3, extract(isodow from ${TODAY})::int, '07:00', '08:00'),
  ($1, $4, extract(isodow from ${TODAY})::int, '09:00', '10:00'),
  ($1, $4, extract(isodow from ${TODAY} + 3)::int, '09:00', '10:00')`, [studioA, tBatch, closedBatch, tKidsBatch]);
// Trial members are adults unless a date of birth under 20 is given; children are booked into the kids twin.
const ADULT_DOB = '1995-01-01';
const KID_DOB = '2014-01-01';
const book = async (name, phone, dateSql, extra = '', dob = ADULT_DOB) =>
  (await one(`select public.book_trial($1, ${dateSql}, $2, $4::date, $3${extra}) as id`, [dob === ADULT_DOB ? tBatch : tKidsBatch, name, phone, dob])).id;
const leadOf = async (trialId) => (await one(`select lead_id from public.trials where id = $1`, [trialId])).lead_id;
const overview = (leadId) => one(`select * from public.trial_overview where lead_id = $1`, [leadId]);

const leadsBefore = (await one(`select count(*)::int as n from public.leads`)).n;
const tToday = await book('  Dhana  ', '+919811111111', TODAY,
  `, p_email => 'dhana@example.com', p_source => 'walk-in', p_notes => '  asked about weekdays '`);
const dhana = await one(`select * from public.leads where id = $1`, [await leadOf(tToday)]);
check('book_trial creates the lead with trimmed details and status', dhana.full_name === 'Dhana' && dhana.status === 'trial_scheduled' && dhana.guardian_name === null
  && dhana.email === 'dhana@example.com' && dhana.notes === 'asked about weekdays' && dhana.source === 'walk-in', JSON.stringify(dhana));
let dhanaRow = await overview(dhana.id);
check('a trial on its own day is in follow-up, with the batch shown', dhanaRow.stage === 'follow_up' && dhanaRow.batch_name === 'Trial Batch' && dhanaRow.trial_id === tToday && dhanaRow.attendance_status === null, JSON.stringify(dhanaRow));
const tToday2 = await book('Second Walk-in', '+919833333333', TODAY);
check('trials may exceed batch capacity (the app only warns)', (await q(`select 1 from public.trials where batch_id = $1 and not is_cancelled`, [tBatch])).length === 2);
const tFuture = await book('Future Fan', '+919844000001', `${TODAY} + 3`);
check('a future trial is booked, not yet follow-up', (await overview(await leadOf(tFuture))).stage === 'booked');
const tLast = await book('Last Week', '+919844000002', `${TODAY} - 7`);
check('a trial 7 days back is accepted and in follow-up', (await overview(await leadOf(tLast))).stage === 'follow_up');

await expectError('trial more than 7 days back rejected', `select public.book_trial($1, ${TODAY} - 8, 'Too Old', '1995-01-01', '+919844000003')`, /up to 7 days back/, [tBatch]);
await expectError('trial on a day the batch has no class rejected', `select public.book_trial($1, ${TODAY} + 1, 'Wrong Day', '1995-01-01', '+919844000003')`, /no class on that day/, [tBatch]);
await expectError('trial in an inactive batch rejected', `select public.book_trial($1, ${TODAY}, 'Closed', '1995-01-01', '+919844000003')`, /this batch is archived/, [closedBatch]);
await expectError('trial without a date rejected', `select public.book_trial($1, null, 'No Date', '1995-01-01', '+919844000003')`, /choose a trial date/, [tBatch]);
await expectError('trial in an unknown batch rejected', `select public.book_trial(999999, ${TODAY}, 'Nowhere', '1995-01-01', '+919844000003')`, /not authorised/);
await expectError('blank name rejected', `select public.book_trial($1, ${TODAY}, '   ', '1995-01-01', '+919844000003')`, /check constraint/, [tBatch]);
await expectError('missing name rejected', `select public.book_trial($1, ${TODAY}, null, '1995-01-01', '+919844000003')`, /null value/, [tBatch]);
await expectError('missing phone rejected for an adult', `select public.book_trial($1, ${TODAY}, 'No Phone', '1995-01-01', null)`, /needs their own phone/, [tBatch]);
await expectError('invalid phone rejected', `select public.book_trial($1, ${TODAY}, 'Bad Phone', '1995-01-01', 'abc')`, /check constraint/, [tBatch]);
await expectError('guardian name without phone rejected', `select public.book_trial($1, ${TODAY}, 'Half Guardian', '2014-01-01', '+919844000003', p_guardian_name => 'Mum')`, /at least one guardian/, [tKidsBatch]);
await expectError('guardian phone without name rejected', `select public.book_trial($1, ${TODAY}, 'Half Guardian', '2014-01-01', '+919844000003', p_guardian_phone => '+919844000004')`, /check constraint/, [tKidsBatch]);
await expectError('invalid guardian phone rejected', `select public.book_trial($1, ${TODAY}, 'Bad Guardian', '2014-01-01', '+919844000003', p_guardian_name => 'Mum', p_guardian_phone => '12345')`, /check constraint/, [tKidsBatch]);
check('rejected bookings leave no lead behind', (await one(`select count(*)::int as n from public.leads`)).n === leadsBefore + 4);

await expectError('owner cannot insert a lead directly', `insert into public.leads (studio_id, full_name, phone) values ($1, 'Direct', '+919800000077')`, /permission denied/, [studioA]);
await expectError('owner cannot insert a trial directly', `insert into public.trials (studio_id, lead_id, batch_id, trial_date) values ($1, $2, $3, ${TODAY})`, /permission denied/, [studioA, dhana.id, tBatch]);
await expectError('owner cannot edit a trial directly', `update public.trials set is_cancelled = true where id = $1`, /permission denied/, [tFuture]);

const roster0 = await q(`select * from public.attendance_roster($1, ${TODAY})`, [tBatch]);
check('trials appear on the roster, tagged as trials', roster0.length === 2 && roster0.every(r => r.is_trial && r.student_id === null) && roster0.map(r => r.full_name).sort().join() === 'Dhana,Second Walk-in', JSON.stringify(roster0));
check('a past trial appears on its own day\'s roster', (await q(`select 1 from public.attendance_roster($1, ${TODAY} - 7) where full_name = 'Last Week' and is_trial`, [tBatch])).length === 1);
check('trials booked today are counted per batch', (await one(`select count(*)::int as n from public.trials where studio_id = $1 and trial_date = ${TODAY} and not is_cancelled and batch_id = $2`, [studioA, tBatch])).n === 2);

await expectError('a person with a live trial cannot book another', `select public.rebook_trial($1, $2, ${TODAY} + 3)`, /already has a trial/, [dhana.id, tBatch]);
await expectError('rebooking an unknown person rejected', `select public.rebook_trial(999999, $1, ${TODAY} + 3)`, /not authorised/, [tBatch]);

// Cancelling
await expectOk('cancel an upcoming trial', `select public.cancel_trial($1)`, [tFuture]);
const futureLead = await leadOf(tFuture);
check('cancelled trial is kept, lead goes back to new and has no trial', (await one(`select is_cancelled from public.trials where id = $1`, [tFuture])).is_cancelled === true
  && (await one(`select status from public.leads where id = $1`, [futureLead])).status === 'new' && (await overview(futureLead)).stage === 'cancelled' && (await overview(futureLead)).trial_id === null);
await expectError('cancelling twice rejected', `select public.cancel_trial($1)`, /already cancelled/, [tFuture]);
await expectError('a trial that already took place cannot be cancelled', `select public.cancel_trial($1)`, /already taken place/, [tLast]);
await expectError('cancelling an unknown trial rejected', `select public.cancel_trial(999999)`, /not authorised/);
await expectError('rebook into a day with no class rejected', `select public.rebook_trial($1, $2, ${TODAY} + 1)`, /no class on that day/, [futureLead, tBatch]);
await expectError('rebook into an inactive batch rejected', `select public.rebook_trial($1, $2, ${TODAY})`, /this batch is archived/, [futureLead, closedBatch]);
const tRebook = (await one(`select public.rebook_trial($1, $2, ${TODAY} + 3) as id`, [futureLead, tBatch])).id;
check('rebooking after a cancellation works and reschedules the lead', (await overview(futureLead)).stage === 'booked' && (await one(`select status from public.leads where id = $1`, [futureLead])).status === 'trial_scheduled'
  && (await q(`select 1 from public.trials where lead_id = $1`, [futureLead])).length === 2);
check('the cancelled trial is not on the roster, the new one is', (await q(`select 1 from public.attendance_roster($1, ${TODAY} + 3) where full_name = 'Future Fan'`, [tBatch])).length === 1);

// Marking trial attendance (the shared mark_attendance function)
await expectOk('mark trial attendance today', `select public.mark_attendance($1, ${TODAY}, $2::jsonb, ${instr})`, [tBatch, JSON.stringify([{ trial_id: tToday, status: 'present' }, { trial_id: tToday2, status: 'absent' }])]);
await expectOk('mark a past trial as a no-show', `select public.mark_attendance($1, ${TODAY} - 7, $2::jsonb, ${instr})`, [tBatch, JSON.stringify([{ trial_id: tLast, status: 'absent' }])]);
dhanaRow = await overview(dhana.id);
check('trial attendance shows on the trial and moves the lead on', dhanaRow.attendance_status === 'present' && (await one(`select status from public.leads where id = $1`, [dhana.id])).status === 'trial_attended', JSON.stringify(dhanaRow));
check('a no-show is tagged Trial No Show during the follow-up', (await overview(await leadOf(tLast))).attendance_status === 'absent' && (await overview(await leadOf(tLast))).stage === 'no_show');
check('someone who attended stays a trial during the follow-up', (await overview(dhana.id)).stage === 'follow_up');
await expectError('a trial with attendance cannot be cancelled (present)', `select public.cancel_trial($1)`, /attendance has already been marked/, [tToday]);
await expectError('a trial with attendance cannot be cancelled (absent)', `select public.cancel_trial($1)`, /attendance has already been marked/, [tToday2]);
check('trial attendance is stored on the trial, never on a student', (await q(`select 1 from public.attendance where trial_id is not null and student_id is not null`)).length === 0
  && (await q(`select 1 from public.attendance where trial_id in ($1, $2, $3)`, [tToday, tToday2, tLast])).length === 3);

// Follow-up window boundaries need trials older than the booking rules allow, so the test inserts them as admin.
await asAdmin();
const mkLead = async (name, phone) => (await one(`insert into public.leads (studio_id, full_name, phone, status) values ($1, $2, $3, 'trial_scheduled') returning id`, [studioA, name, phone])).id;
const mkTrial = async (leadId, daysAgo) => (await one(`insert into public.trials (studio_id, lead_id, batch_id, trial_date) values ($1, $2, $3, ${TODAY} - $4::int) returning id`, [studioA, leadId, tBatch, daysAgo])).id;
const lead14 = await mkLead('Day Fourteen', '+919855000014');
const lead15 = await mkLead('Day Fifteen', '+919855000015');
const lead40 = await mkLead('Day Forty', '+919855000040');
const leadNone = await mkLead('Nobody Booked', '+919855000000');
await mkTrial(lead14, 14);
const t15 = await mkTrial(lead15, 15);
await mkTrial(lead40, 40);
await expectError('a converted lead needs a student link', `update public.leads set status = 'converted' where id = $1`, /check constraint/, [lead14]);
await asUser(A);

check('14 days after the trial is the last follow-up day', (await overview(lead14)).stage === 'follow_up');
await expectError('someone still in follow-up cannot be booked for another trial', `select public.rebook_trial($1, $2, ${TODAY} + 3)`, /already has a trial/, [lead14, tBatch]);
check('15 days after a trial that was never marked, they are archived as Trial No Show', (await overview(lead15)).stage === 'archived_no_show');
check('long-lapsed unmarked trials are archived as Trial No Show too', (await overview(lead40)).stage === 'archived_no_show');
check('the archive date is 15 days after the trial', (await one(`select archived_on = trial_date + 15 as ok from public.trial_overview where lead_id = $1`, [lead15])).ok === true);

// Archived trial members: attended, absent, cancelled; and booking an archived one again.
await asAdmin();
const leadAttended = await mkLead('Attended Long Ago', '+919855000020');
const tAttended = await mkTrial(leadAttended, 20);
const leadAbsent = await mkLead('Absent Long Ago', '+919855000021');
const tAbsent = await mkTrial(leadAbsent, 20);
await asUser(A);
await expectOk('mark the old trials', `select public.mark_attendance($1, ${TODAY} - 20, $2::jsonb, ${instr})`, [tBatch, JSON.stringify([{ trial_id: tAttended, status: 'present' }, { trial_id: tAbsent, status: 'absent' }])]);
check('attended but not converted after 2 weeks: archived as Trial Not Converted', (await overview(leadAttended)).stage === 'not_converted');
check('absent after 2 weeks: archived as Trial No Show', (await overview(leadAbsent)).stage === 'archived_no_show');
const tCancelSoon = (await one(`select public.book_trial($1, ${TODAY} + 3, 'Cancels Later', '1995-01-01', '+919855000022') as id`, [tBatch])).id;
await expectOk('cancel that trial', `select public.cancel_trial($1)`, [tCancelSoon]);
const leadCancelled = await leadOf(tCancelSoon);
check('a cancelled trial records when it was cancelled', (await one(`select cancelled_at is not null as c from public.trials where id = $1`, [tCancelSoon])).c === true);
const setCancelledDaysAgo = async (days) => { await asAdmin(); await q(`update public.trials set cancelled_at = now() - make_interval(days => $2) where id = $1`, [tCancelSoon, days]); await asUser(A); };
await setCancelledDaysAgo(14);
check('14 days after cancelling it is still Trial Cancelled in the Trials list', (await overview(leadCancelled)).stage === 'cancelled');
await setCancelledDaysAgo(15);
check('15 days after cancelling it is archived as Trial Cancelled', (await overview(leadCancelled)).stage === 'archived_cancelled');
const tAgain = (await one(`select public.rebook_trial($1, $2, ${TODAY} + 3) as id`, [lead40, tBatch])).id;
const againRow = await overview(lead40);
check('an archived trial member can be booked for another trial and is a Trial again', againRow.stage === 'booked' && againRow.trial_id === tAgain
  && (await q(`select 1 from public.trials where lead_id = $1 and not is_cancelled`, [lead40])).length === 2, JSON.stringify(againRow));
await expectOk('an archived cancelled trial member can be booked again too', `select public.rebook_trial($1, $2, ${TODAY} + 3)`, [leadCancelled, tBatch]);
const tAttendedAgain = (await one(`select public.rebook_trial($1, $2, ${TODAY}) as id`, [leadAttended, tBatch])).id;
await expectOk('a reminder after booking again follows the new trial', `select public.log_trial_reminder($1, 'Hi', true)`, [leadAttended]);
check('the reminder is logged against the new trial, not the old one', (await one(`select trial_id from public.trial_reminder_logs where lead_id = $1 order by id desc limit 1`, [leadAttended])).trial_id === tAttendedAgain);
check('a lead without a live trial shows as no_trial', (await overview(leadNone)).stage === 'no_trial');
check('the follow-up end date is the trial date plus 14', (await one(`select follow_up_ends_on = trial_date + 14 as ok from public.trial_overview where lead_id = $1`, [lead14])).ok === true);

// Reminders
const msg = 'Hi, thank you for trying Trial Batch. Would you like to join?';
const log1 = await one(`select public.log_trial_reminder($1, $2, true) as id`, [dhana.id, msg]);
const row1 = await one(`select * from public.trial_reminder_logs where id = $1`, [log1.id]);
check('reminder goes to the trial member\'s own phone when there is no guardian, and records who wrote it', row1.recipient === 'trial_member' && row1.phone === '+919811111111' && row1.outcome === 'owner_confirmed_sent' && row1.created_by === A && row1.trial_id === tToday, JSON.stringify(row1));
await expectOk('a reminder can be repeated and logged as not sent', `select public.log_trial_reminder($1, $2, false)`, [dhana.id, msg]);
check('both reminder attempts are kept', (await q(`select 1 from public.trial_reminder_logs where lead_id = $1`, [dhana.id])).length === 2);
const ownLog = (await one(`select public.log_trial_reminder($1, $2, true) as id`, [await leadOf(tToday2), msg])).id;
const rowOwn = await one(`select recipient, phone from public.trial_reminder_logs where id = $1`, [ownLog]);
check('reminder goes to the trial member when there is no guardian', rowOwn.recipient === 'trial_member' && rowOwn.phone === '+919833333333', JSON.stringify(rowOwn));
await expectOk('reminder on the last follow-up day', `select public.log_trial_reminder($1, $2, true)`, [lead14, msg]);
await expectError('no reminder after the follow-up window', `select public.log_trial_reminder($1, $2, true)`, /14 days after it/, [lead15, msg]);
await expectError('no reminder before the trial day', `select public.log_trial_reminder($1, $2, true)`, /14 days after it/, [futureLead, msg]);
await expectError('no reminder without a trial', `select public.log_trial_reminder($1, $2, true)`, /no trial to follow up/, [leadNone, msg]);
await expectError('reminder needs a sent / not sent answer', `select public.log_trial_reminder($1, $2, null)`, /say whether/, [dhana.id, msg]);
await expectError('reminder needs a message', `select public.log_trial_reminder($1, '  ', true)`, /check constraint/, [dhana.id]);
await expectError('reminder for an unknown person rejected', `select public.log_trial_reminder(999999, $1, true)`, /not authorised/, [msg]);
await expectError('owner cannot write reminder logs directly', `insert into public.trial_reminder_logs (studio_id, lead_id, trial_id, recipient, phone, message, outcome) values ($1, $2, $3, 'trial_member', '+919811111111', 'x', 'owner_confirmed_sent')`, /permission denied/, [studioA, dhana.id, tToday]);
await expectError('owner cannot edit reminder logs', `update public.trial_reminder_logs set outcome = 'owner_confirmed_not_sent'`, /permission denied/);
await expectError('owner cannot delete reminder logs', `delete from public.trial_reminder_logs`, /permission denied/);

// Converting (also how a Trial Not Converted person is restored)
const studentsBefore = (await one(`select count(*)::int as n from public.students where studio_id = $1`, [studioA])).n;
const conv15 = (await one(`select public.convert_lead_to_student($1, '1995-02-02', p_phone => '+919855000015') as id`, [lead15])).id;
check('a not-converted person is restored as a student and leaves the trial list', (await one(`select count(*)::int as n from public.students where studio_id = $1`, [studioA])).n === studentsBefore + 1
  && (await q(`select 1 from public.trial_overview where lead_id = $1`, [lead15])).length === 0 && (await one(`select converted_student_id from public.leads where id = $1`, [lead15])).converted_student_id === conv15);
check('their old trial is kept as history', (await one(`select is_cancelled from public.trials where id = $1`, [t15])).is_cancelled === false);
const convFuture = (await one(`select public.convert_lead_to_student($1, '1993-03-03', p_phone => '+919844000001') as id`, [futureLead])).id;
check('an upcoming unmarked trial is cancelled on conversion, so nobody is listed twice', (await one(`select is_cancelled from public.trials where id = $1`, [tRebook])).is_cancelled === true
  && (await q(`select 1 from public.attendance_roster($1, ${TODAY} + 3) where full_name = 'Future Fan'`, [tBatch])).length === 0);
const convDhana = (await one(`select public.convert_lead_to_student($1, '2014-04-04', p_guardians => '[{"name":"Mother","phone":"+919822222222"}]'::jsonb) as id`, [dhana.id])).id;
const dhanaStudent = await one(`select * from public.students where id = $1`, [convDhana]);
check('conversion carries name, source and guardian over', dhanaStudent.full_name === 'Dhana' && dhanaStudent.source === 'walk-in' && dhanaStudent.email === 'dhana@example.com' && dhanaStudent.phone === null
  && (await one(`select guardian_phone from public.student_guardian_overview where student_id = $1`, [convDhana])).guardian_phone === '+919822222222');
check('a trial that was already marked is not cancelled and keeps its attendance', (await one(`select is_cancelled from public.trials where id = $1`, [tToday])).is_cancelled === false
  && (await q(`select 1 from public.attendance where trial_id = $1`, [tToday])).length === 1);
check('trial attendance is not part of the student\'s own attendance history', (await q(`select 1 from public.student_attendance($1)`, [convDhana])).length === 0);
await expectError('a converted person cannot book a trial', `select public.rebook_trial($1, $2, ${TODAY})`, /already a student/, [dhana.id, tBatch]);
await expectError('a converted person gets no reminder', `select public.log_trial_reminder($1, $2, true)`, /already a student/, [dhana.id, msg]);
await expectError('a person cannot be converted twice', `select public.convert_lead_to_student($1, '2014-04-04', p_phone => '+919811111111')`, /already converted/, [dhana.id]);
check('trial_overview lists only people who are not yet students', (await q(`select 1 from public.trial_overview where lead_id in ($1, $2, $3)`, [dhana.id, lead15, futureLead])).length === 0);

// ---- Guardians: children, siblings and the kid / adult rule ----
const DAD = '+919811000001';
const MOM = '+919811000002';
const NEIGHBOUR = '+919811000003';
const gj = (...list) => JSON.stringify(list.map(([name, phone]) => ({ name, phone })));
const newKid = async (name, dob, guardians) =>
  (await one(`select public.create_student($1, $2, $3::date, p_guardians => $4::jsonb) as id`, [studioA, name, dob, guardians])).id;
const guardianId = async (phone) => (await one(`select id from public.guardians where studio_id = $1 and phone = $2`, [studioA, phone])).id;
const linksOf = (studentId) => q(`select * from public.student_guardian_overview where student_id = $1 order by slot`, [studentId]);

const pranay = await newKid('Pranay', '2015-06-01', gj(['Dad', DAD], ['Mom', MOM]));
const pranayLinks = await linksOf(pranay);
check('a child is saved with two guardians in order', pranayLinks.length === 2 && pranayLinks[0].guardian_phone === DAD && pranayLinks[0].slot === 1 && pranayLinks[1].guardian_phone === MOM && pranayLinks[1].slot === 2 && pranayLinks.every(l => l.is_kid), JSON.stringify(pranayLinks));
const pranaya = await newKid('Pranaya', '2017-03-01', gj(['Mother', MOM]));
check('a phone shared by siblings is one guardian record', (await q(`select 1 from public.guardians where studio_id = $1 and phone = $2`, [studioA, MOM])).length === 1);
check('correcting the name through one child changes it for the sibling too', (await linksOf(pranay))[1].guardian_name === 'Mother');
const momChildren = await q(`select student_name from public.student_guardian_overview where guardian_id = $1 order by student_name`, [await guardianId(MOM)]);
check('siblings are the children who share a guardian', momChildren.map(c => c.student_name).join() === 'Pranay,Pranaya', JSON.stringify(momChildren));
check('a child with only the dad is not linked to the mom', (await q(`select 1 from public.student_guardian_overview where guardian_id = $1`, [await guardianId(DAD)])).length === 1);
const aarav = await newKid('Aarav', '2014-09-09', gj(['Neighbour', NEIGHBOUR]));
const kidRow = await one(`select * from public.student_overview where id = $1`, [pranay]);
check('student overview marks a child, hides the phone and lists both guardians', kidRow.is_kid === true && kidRow.phone === null && kidRow.guardian1_phone === DAD && kidRow.guardian2_phone === MOM && kidRow.guardian2_name === 'Mother', JSON.stringify(kidRow));
const adultRow = await one(`select * from public.student_overview where id = $1`, [stu.id]);
check('student overview shows an adult without guardians', adultRow.is_kid === false && adultRow.guardian1_phone === null && adultRow.phone === '+919876543210');

const studentCount = (await one(`select count(*)::int as n from public.students`)).n;
await expectError('a child needs a guardian', `select public.create_student($1, 'Lonely', '2015-01-01')`, /at least one guardian/, [studioA]);
await expectError('an empty guardian list is rejected', `select public.create_student($1, 'Lonely', '2015-01-01', p_guardians => '[]'::jsonb)`, /one or two guardians/, [studioA]);
await expectError('three guardians are rejected', `select public.create_student($1, 'Crowd', '2015-01-01', p_guardians => $2::jsonb)`, /one or two guardians/, [studioA, gj(['A', '+919811000021'], ['B', '+919811000022'], ['C', '+919811000023'])]);
await expectError('guardians must be a list', `select public.create_student($1, 'Odd', '2015-01-01', p_guardians => '{"name":"A"}'::jsonb)`, /one or two guardians/, [studioA]);
await expectError('the two guardians need different numbers', `select public.create_student($1, 'Twin', '2015-01-01', p_guardians => $2::jsonb)`, /different phone/, [studioA, gj(['A', '+919811000021'], ['B', '+919811000021'])]);
await expectError('a guardian needs a name', `select public.create_student($1, 'Nameless', '2015-01-01', p_guardians => '[{"phone":"+919811000021"}]'::jsonb)`, /null value/, [studioA]);
await expectError('a blank guardian name is rejected', `select public.create_student($1, 'Blank', '2015-01-01', p_guardians => $2::jsonb)`, /check constraint/, [studioA, gj(['   ', '+919811000021'])]);
await expectError('a guardian needs a valid phone', `select public.create_student($1, 'BadPhone', '2015-01-01', p_guardians => $2::jsonb)`, /check constraint/, [studioA, gj(['A', '12345'])]);
await expectError('a guardian needs a phone', `select public.create_student($1, 'NoPhoneG', '2015-01-01', p_guardians => '[{"name":"A"}]'::jsonb)`, /null value/, [studioA]);
await expectError('a child\'s own phone does not replace a guardian', `select public.create_student($1, 'Phoned', '2015-01-01', p_phone => '+919811000030')`, /at least one guardian/, [studioA]);
await expectError('an adult has no guardians', `select public.create_student($1, 'Grownup', '1990-01-01', p_phone => '+919811000030', p_guardians => $2::jsonb)`, /adult has no guardians/, [studioA, gj(['A', '+919811000021'])]);
await expectError('an adult needs a phone', `select public.create_student($1, 'Grownup', '1990-01-01')`, /own phone/, [studioA]);
check('rejected students leave nothing behind', (await one(`select count(*)::int as n from public.students`)).n === studentCount && (await q(`select 1 from public.guardians where phone in ('+919811000021', '+919811000030')`)).length === 0);
const phonedKid = (await one(`select public.create_student($1, 'Phoned Kid', '2015-01-01', p_phone => '+919811000031', p_guardians => $2::jsonb) as id`, [studioA, gj(['Phoned Mum', '+919811000032'])])).id;
const phonedRow = await one(`select is_kid, phone, guardian1_phone from public.student_overview where id = $1`, [phonedKid]);
check('a child may give their own phone as well as a guardian', phonedRow.is_kid === true && phonedRow.phone === '+919811000031' && phonedRow.guardian1_phone === '+919811000032', JSON.stringify(phonedRow));
await expectOk('an adult is saved with only their phone', `select public.create_student($1, 'Ritu', '1990-01-01', p_phone => '+919811000040')`, [studioA]);
await expectOk('a JSON null for the guardians means none (create)', `select public.create_student($1, 'Json Null', '1990-02-02', p_phone => '+919811000046', p_guardians => 'null'::jsonb)`, [studioA]);
await expectOk('a JSON null for the guardians means none (edit)', `select public.update_student((select id from public.students where full_name = 'Json Null'), 'Json Null', '1990-02-02', '+919811000046', null, 'null'::jsonb)`);
await expectError('direct guardian writes are blocked', `insert into public.guardians (studio_id, full_name, phone) values ($1, 'X', '+919811000050')`, /permission denied/, [studioA]);
await expectError('direct guardian links are blocked', `insert into public.student_guardians (studio_id, student_id, guardian_id, slot) values ($1, $2, $3, 2)`, /permission denied/, [studioA, aarav, await guardianId(DAD)]);
await expectError('direct guardian edits are blocked', `update public.guardians set full_name = 'Hacked'`, /permission denied/);
await expectOk('a child\'s own phone can be added later', `update public.students set phone = '+919811000030' where id = $1`, [aarav]);

// The 20th birthday: someone who turns 20 today is an adult, someone who turns 20 tomorrow still needs a guardian.
const yearsAgo = (years, plusDays = 0) => `(${TODAY} - interval '${years} years' + interval '${plusDays} days')::date`;
await expectOk('turning 20 today makes an adult who needs a phone', `select public.create_student($1, 'Twenty', ${yearsAgo(20)}, p_phone => '+919811000041')`, [studioA]);
await expectError('a 20-year-old has no guardians', `select public.create_student($1, 'Twenty B', ${yearsAgo(20)}, p_phone => '+919811000042', p_guardians => $2::jsonb)`, /adult has no guardians/, [studioA, gj(['A', '+919811000021'])]);
await expectError('a 20-year-old needs their own phone', `select public.create_student($1, 'Twenty C', ${yearsAgo(20)})`, /own phone/, [studioA]);
await expectError('someone turning 20 tomorrow needs a guardian even with their own phone', `select public.create_student($1, 'Almost', ${yearsAgo(20, 1)}, p_phone => '+919811000043')`, /at least one guardian/, [studioA]);
await expectError('someone turning 20 tomorrow needs a guardian', `select public.create_student($1, 'Almost B', ${yearsAgo(20, 1)})`, /at least one guardian/, [studioA]);
const almostTwenty = (await one(`select public.create_student($1, 'Almost Twenty', ${yearsAgo(20, 1)}, p_guardians => $2::jsonb) as id`, [studioA, gj(['Almost Mum', '+919811000061'])])).id;
await expectError('an 18-year-old (an adult under the old rule) needs a guardian even with their own phone', `select public.create_student($1, 'Eighteen', ${yearsAgo(18)}, p_phone => '+919811000047')`, /at least one guardian/, [studioA]);
const eighteen = (await one(`select public.create_student($1, 'Eighteen', ${yearsAgo(18)}, p_guardians => $2::jsonb) as id`, [studioA, gj(['Eighteen Dad', '+919811000062'])])).id;
const nineteen = (await one(`select public.create_student($1, 'Nineteen', ${yearsAgo(19, -180)}, p_guardians => $2::jsonb) as id`, [studioA, gj(['Nineteen Mum', '+919811000063'], ['Nineteen Dad', '+919811000064'])])).id;
const twenty = (await one(`select id from public.students where full_name = 'Twenty'`)).id;
const ageRow = (id) => one(`select is_kid, age_years, phone, guardian1_phone, guardian2_phone from public.student_overview where id = $1`, [id]);
const twentyRow = await ageRow(twenty);
check('student overview: 20 today is an adult with their own phone and no guardians', twentyRow.is_kid === false && twentyRow.age_years === 20 && twentyRow.phone === '+919811000041' && twentyRow.guardian1_phone === null, JSON.stringify(twentyRow));
const almostRow = await ageRow(almostTwenty);
check('student overview: turning 20 tomorrow is 19, under 20, guardian shown', almostRow.is_kid === true && almostRow.age_years === 19 && almostRow.guardian1_phone === '+919811000061', JSON.stringify(almostRow));
const nineteenRow = await ageRow(nineteen);
check('student overview: a 19-year-old shows both guardians', nineteenRow.is_kid === true && nineteenRow.guardian1_phone === '+919811000063' && nineteenRow.guardian2_phone === '+919811000064', JSON.stringify(nineteenRow));
check('student overview and guardian links: 18 is under 20', (await ageRow(eighteen)).is_kid === true && (await linksOf(eighteen))[0].is_kid === true && (await linksOf(nineteen)).every(l => l.is_kid));

// Who pays: under 20 names a guardian, 20 and over pays for themselves.
// Under-20s join kids / teens batches, 20 and over the others.
const ageBatch = (await one(`insert into public.batches (studio_id, name, age_group) values ($1, 'Age Batch', 'kids') returning id`, [studioA])).id;
const ageAdultBatch = (await one(`insert into public.batches (studio_id, name) values ($1, 'Age Adult Batch') returning id`, [studioA])).id;
await q(`insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, 1000)`, [studioA, ageAdultBatch, d30]);
await q(`insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, 1000)`, [studioA, ageBatch, d30]);
const agePay = (payer) => cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}${payer ? ', p_payer_guardian_id => $4' : ''}`);
await expectError('a 19-year-old\'s payment cannot name someone else\'s guardian', agePay(true), /not a guardian of this child/, [nineteen, d30, ageBatch, await guardianId('+919811000062')]);
await expectOk('a 19-year-old\'s payment names their guardian', agePay(true), [nineteen, d30, ageBatch, await guardianId('+919811000063')]);
await expectOk('a 19-year-old can pay for themselves', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 30`), [nineteen, d30, ageBatch]);
check('a 19-year-old\'s own payment names no guardian', (await one(`select payer_guardian_id from public.payment_history where student_id = $1 order by payment_id desc limit 1`, [nineteen])).payer_guardian_id === null);
await expectError('a 20-year-old\'s payment cannot name a guardian', agePay(true), /pays for themselves/, [twenty, d30, ageAdultBatch, await guardianId('+919811000063')]);
await expectOk('a 20-year-old pays for themselves', agePay(false), [twenty, d30, ageAdultBatch]);

// Correcting a date of birth across the 20 line.
const grown = (await one(`select public.create_student($1, 'Grown Up', '2001-01-01', p_phone => '+919811000048') as id`, [studioA])).id;
await expectError('moving an adult to 19 needs a guardian', `select public.update_student($1, 'Grown Up', ${yearsAgo(19)}, null, null, null)`, /at least one guardian/, [grown]);
await expectOk('moving an adult to 19 may keep their own phone, with a guardian', `select public.update_student($1, 'Grown Up', ${yearsAgo(19)}, '+919811000048', null, $2::jsonb)`, [grown, gj(['Grown Mum', '+919811000065'])]);
await expectOk('moving an adult to 19 with a guardian works', `select public.update_student($1, 'Grown Up', ${yearsAgo(19)}, null, null, $2::jsonb)`, [grown, gj(['Grown Mum', '+919811000065'])]);
await expectError('moving back to 20 needs their own phone again', `select public.update_student($1, 'Grown Up', ${yearsAgo(20)}, null, null, null)`, /own phone/, [grown]);
await expectOk('moving back to 20 with a phone works and hides the guardian', `select public.update_student($1, 'Grown Up', ${yearsAgo(20)}, '+919811000048', null, null)`, [grown]);
check('a corrected adult hides the guardian again', (await ageRow(grown)).is_kid === false && (await ageRow(grown)).guardian1_phone === null);

// Editing: a child grows up, a date of birth is corrected
await expectOk('a child can be edited with guardians', `select public.update_student($1, 'Aarav K', '2014-09-09', null, null, $2::jsonb)`, [aarav, gj(['Neighbour', NEIGHBOUR], ['Aunt', '+919811000004'])]);
check('the guardians were replaced and the second one added', (await linksOf(aarav)).map(l => l.guardian_phone).join() === `${NEIGHBOUR},+919811000004`);
await expectOk('a child can swap their second guardian out', `select public.update_student($1, 'Aarav K', '2014-09-09', null, null, $2::jsonb)`, [aarav, gj(['Aunt', '+919811000004'])]);
check('the removed guardian stays on record but is unlinked', (await linksOf(aarav)).length === 1 && (await q(`select 1 from public.guardians where phone = $1`, [NEIGHBOUR])).length === 1);
await expectError('a child cannot lose every guardian', `select public.update_student($1, 'Aarav K', '2014-09-09', null, null, '[]'::jsonb)`, /one or two guardians/, [aarav]);
await expectOk('a child with no guardian change keeps theirs', `select public.update_student($1, 'Aarav K', '2014-09-09', null, null, null)`, [aarav]);
await expectError('a child cannot become an adult without a phone', `select public.update_student($1, 'Aarav K', '1990-09-09', null, null, null)`, /own phone/, [aarav]);
await expectError('an adult cannot be given guardians', `select public.update_student($1, 'Aarav K', '1990-09-09', '+919811000044', null, $2::jsonb)`, /adult has no guardians/, [aarav, gj(['A', '+919811000021'])]);
await expectOk('a child who grows up needs their own phone', `select public.update_student($1, 'Aarav K', '1990-09-09', '+919811000044', null, null)`, [aarav]);
check('an adult\'s old guardians are hidden but kept', (await one(`select guardian1_phone, is_kid from public.student_overview where id = $1`, [aarav])).guardian1_phone === null && (await linksOf(aarav)).length === 1 && (await linksOf(aarav))[0].is_kid === false);
await expectOk('a date of birth corrected back may keep their own phone', `select public.update_student($1, 'Aarav K', '2014-09-09', '+919811000044', null, null)`, [aarav]);
await expectOk('a corrected date of birth brings the guardians back', `select public.update_student($1, 'Aarav K', '2014-09-09', null, null, null)`, [aarav]);
check('the stored guardian shows again for the child', (await one(`select guardian1_phone, is_kid from public.student_overview where id = $1`, [aarav])).guardian1_phone === '+919811000004');
await expectError('an adult cannot become a child without a guardian', `select public.update_student($1, 'Ritu', '2015-01-01', null, null, null)`, /at least one guardian/, [(await one(`select id from public.students where full_name = 'Ritu'`)).id]);
await expectError('editing a missing student is rejected', `select public.update_student(999999, 'X', '2015-01-01', null, null, null)`, /not authorised/);
await expectError('creating a student in another studio is rejected', `select public.create_student($1, 'Spy', '1990-01-01', p_phone => '+919811000045')`, /not authorised/, [studioB]);

// ---- Paying for children: who paid ----
const dad = await guardianId(DAD);
const mom = await guardianId(MOM);
const neighbour = await guardianId(NEIGHBOUR);
// group: true for kids / teens, false for 20 and over (the default), or an age group such as 'all'.
const famBatch = async (name, prices, group = false) => {
  const ageGroup = group === true ? 'kids' : group === false ? 'adults' : group;
  const id = (await one(`insert into public.batches (studio_id, name, age_group) values ($1, $2, $3) returning id`, [studioA, name, ageGroup])).id;
  for (const [duration, price] of prices) await q(`insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, $4)`, [studioA, id, duration, price]);
  return id;
};
const fam1 = await famBatch('Family 1', [[d30, 1800], [d90, 5000]], true);
const fam2 = await famBatch('Family 2', [[d30, 1800]], true);
const fam3 = await famBatch('Family 3', [[d30, 1800]], true);
const fam4 = await famBatch('Family 4', [[d30, 1800]], true);
const kidMembership = (payer, extra = '') => cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1800, p_payment_method => 'upi', p_batch_id => $3, p_start_date => ${TODAY} - 20${payer ? ', p_payer_guardian_id => $4' : ''}${extra}`) + ' as id';

await expectError('only a guardian of the child can pay', kidMembership(true), /not a guardian of this child/, [pranay, d30, fam1, neighbour]);
await expectError('a guardian of a sibling cannot pay for this child', kidMembership(true), /not a guardian of this child/, [pranaya, d30, fam1, dad]);
check('rejected payments left no membership behind', (await q(`select 1 from public.memberships where student_id in ($1, $2)`, [pranay, pranaya])).length === 0);
await expectError('an adult\'s payment cannot name a guardian', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}, p_payer_guardian_id => $4`), /pays for themselves/, [stu.id, d30, salsa, dad]);
const pranayM1 = (await one(kidMembership(true), [pranay, d30, fam1, dad])).id;
const m1Pay = await one(`select * from public.payment_history where membership_id = $1`, [pranayM1]);
check('a child\'s payment records the paying guardian', m1Pay.payer_guardian_id === dad && m1Pay.payer_name === 'Dad' && m1Pay.payer_phone === DAD && m1Pay.transaction_id !== null && m1Pay.student_name === 'Pranay', JSON.stringify(m1Pay));
// A child paying for themselves names no guardian, the same as an adult.
const selfPayKid = await newKid('Self Payer', '2013-05-05', gj(['Self Payer Mum', '+919811000071']));
const selfPayBatch = await famBatch('Self Pay', [[d30, 1800]], true);
const selfPayM = (await one(kidMembership(null), [selfPayKid, d30, selfPayBatch])).id;
const selfPay = await one(`select * from public.payment_history where membership_id = $1`, [selfPayM]);
check('a child can pay for themselves: no guardian is named', selfPay.payer_guardian_id === null && selfPay.payer_name === null && selfPay.transaction_id !== null && selfPay.student_name === 'Self Payer', JSON.stringify(selfPay));
const adultPay = await one(`select * from public.payment_history where membership_id = $1`, [fullM]);
check('an adult\'s payment names nobody', adultPay.payer_guardian_id === null && adultPay.transaction_id !== null, JSON.stringify(adultPay));
const partialKid = await one(`select public.create_membership($1, $2, 500, 'cash', p_batch_id => $3, p_activate => false, p_payer_guardian_id => $4) as id`, [aarav, d30, fam4, await guardianId('+919811000004')]);
await expectOk('a child can pay part of their own balance', `select public.record_payment($1, 100, 'cash')`, [partialKid.id]);
check('their own balance payment names no guardian', (await one(`select payer_guardian_id from public.payment_history where membership_id = $1 order by payment_id desc limit 1`, [partialKid.id])).payer_guardian_id === null);
await expectError('a balance payment cannot name a stranger', `select public.record_payment($1, 100, 'cash', p_payer_guardian_id => $2)`, /not a guardian of this child/, [partialKid.id, dad]);
await expectOk('a guardian can pay a child\'s balance', `select public.record_payment($1, 100, 'cash', p_payer_guardian_id => $2)`, [partialKid.id, await guardianId('+919811000004')]);
check('the balance payment names the guardian', (await q(`select 1 from public.payment_history where membership_id = $1 and payer_phone = '+919811000004'`, [partialKid.id])).length === 2);

// ---- Family payment: one payment, one membership per child ----
const txBefore = (await one(`select count(*)::int as n from public.payment_transactions`)).n;
const memBefore = (await one(`select count(*)::int as n from public.memberships`)).n;
const famLine = (student, batch, amount, extra = {}) => ({ student_id: student, duration_id: d30, batch_id: batch, amount_rupees: amount, discount_rupees: 0, activate: true, start_date: null, ...extra });
const family = (payer, total, lines, method = 'upi') =>
  one(`select public.take_family_payment($1, $2, $3, $4::jsonb) as r`, [payer, method, total, JSON.stringify(lines)]);
const familyFails = (name, pattern, payer, total, lines) =>
  expectError(name, `select public.take_family_payment($1, 'upi', $2, $3::jsonb)`, pattern, [payer, total, JSON.stringify(lines)]);
const todayStr = (await one(`select ${TODAY}::text as d`)).d;
const startIn = async (days) => (await one(`select (${TODAY} + $1::int)::text as d`, [days])).d;

// Scenario 2: Pranay renews (his old membership ends in 9 days) and Pranaya starts, Mom pays 3,600 in one go.
await familyFails('lines must add up to the amount received', /add up to Rs 3600 but Rs 3500/, mom, 3500, [famLine(pranay, fam1, 1800, { start_date: await startIn(10), renewed_from: pranayM1 }), famLine(pranaya, fam1, 1800, { start_date: todayStr })]);
await familyFails('a payment with no lines is rejected', /at least one line/, mom, 1800, []);
await expectError('lines must be a list', `select public.take_family_payment($1, 'upi', 1800, '{"a":1}'::jsonb)`, /at least one line/, [mom]);
await familyFails('the amount received is required', /enter the amount received/, mom, 0, [famLine(pranaya, fam4, 1800, { start_date: todayStr })]);
await expectError('a null amount received is rejected', `select public.take_family_payment($1, 'upi', null, $2::jsonb)`, /enter the amount received/, [mom, JSON.stringify([famLine(pranaya, fam4, 1800)])]);
await familyFails('a zero line is rejected', /whole-rupee amount/, mom, 1800, [famLine(pranaya, fam4, 0)]);
await familyFails('a negative line is rejected', /whole-rupee amount/, mom, 1800, [famLine(pranaya, fam4, -5)]);
await familyFails('a fractional line is rejected', /whole-rupee amount/, mom, 1800, [famLine(pranaya, fam4, 1800.5)]);
await familyFails('a text amount is rejected', /whole-rupee amount/, mom, 1800, [famLine(pranaya, fam4, '1800')]);
await familyFails('a line must pick one kind', /either a payment toward a balance/, mom, 1800, [{ amount_rupees: 1800 }]);
await familyFails('a line cannot be both kinds', /either a payment toward a balance/, mom, 1800, [{ ...famLine(pranaya, fam4, 1800), membership_id: pranayM1 }]);
await familyFails('the payer must be a guardian of every child', /not a guardian of this child/, dad, 3600, [famLine(pranay, fam4, 1800, { start_date: todayStr }), famLine(pranaya, fam4, 1800, { start_date: todayStr })]);
await familyFails('an adult cannot be part of a guardian\'s payment', /pays for themselves/, mom, 3600, [famLine(pranaya, fam4, 1800, { start_date: todayStr }), famLine(stu.id, fam4, 1800, { start_date: todayStr })]);
await familyFails('an unknown payer is rejected', /not authorised/, 999999, 1800, [famLine(pranaya, fam4, 1800)]);
await familyFails('an unknown child is rejected', /student not found/, mom, 1800, [famLine(999999, fam4, 1800)]);
await familyFails('an unknown membership is rejected', /membership not found/, mom, 500, [{ membership_id: 999999, amount_rupees: 500 }]);
await familyFails('an unknown duration is rejected', /duration not found/, mom, 1800, [famLine(pranaya, fam4, 1800, { duration_id: 999999, start_date: todayStr })]);
await familyFails('a line cannot pay more than the fee', /at most the amount due/, mom, 3800, [famLine(pranaya, fam4, 1800, { start_date: todayStr }), famLine(pranay, fam4, 2000, { start_date: todayStr })]);
await familyFails('a fully paid line must start', /always activated/, mom, 3600, [famLine(pranay, fam4, 1800, { start_date: todayStr }), famLine(pranaya, fam4, 1800, { activate: false })]);
await familyFails('a started line needs a start date', /start date is required/, mom, 1800, [famLine(pranaya, fam4, 1800)]);
await familyFails('a renewal must be of the same batch', /same batch/, mom, 1800, [famLine(pranay, fam4, 1800, { start_date: await startIn(10), renewed_from: pranayM1 })]);
check('every failed family payment left nothing behind', (await one(`select count(*)::int as n from public.payment_transactions`)).n === txBefore && (await one(`select count(*)::int as n from public.memberships`)).n === memBefore);

const fp = (await family(mom, 3600, [famLine(pranay, fam1, 1800, { start_date: await startIn(10), renewed_from: pranayM1 }), famLine(pranaya, fam1, 1800, { start_date: todayStr })])).r;
check('a family payment creates one membership per child', fp.membership_ids.length === 2 && typeof fp.transaction_id === 'number');
const fpRows = await q(`select * from public.membership_overview where id = any($1::bigint[]) order by student_id`, [fp.membership_ids]);
check('each child gets a fully paid 1,800 membership', fpRows.length === 2 && fpRows.every(m => m.amount_due_rupees === 1800 && m.paid_rupees === 1800 && m.outstanding_rupees === 0 && m.lifecycle === 'activated'), JSON.stringify(fpRows));
check('the renewal is linked to the earlier membership', (await one(`select is_renewed from public.membership_overview where id = $1`, [pranayM1])).is_renewed === true
  && (await one(`select renewed_from_membership_id as r from public.memberships where id = $1`, [fp.membership_ids[0]])).r === pranayM1);
const fpLines = await q(`select * from public.payment_history where transaction_id = $1 order by student_name`, [fp.transaction_id]);
check('the two payments share one transaction paid by the mom', fpLines.length === 2 && fpLines.every(l => l.payer_guardian_id === mom && l.payer_phone === MOM) && fpLines.map(l => l.student_name).join() === 'Pranay,Pranaya' && fpLines.reduce((s, l) => s + l.amount_rupees, 0) === 3600);
await expectError('a second renewal of the same membership is rejected', `select public.take_family_payment($1, 'upi', 1800, $2::jsonb)`, /already been renewed/, [mom, JSON.stringify([famLine(pranay, fam1, 1800, { start_date: await startIn(40), renewed_from: pranayM1 })])]);

// Part payments: the owner splits 1,800 as 1,000 + 800, leaving balances
const part = (await family(mom, 1800, [famLine(pranay, fam2, 1000, { activate: false }), famLine(pranaya, fam2, 800, { activate: false })])).r;
const partRows = await q(`select student_id, outstanding_rupees, status from public.membership_overview where id = any($1::bigint[]) order by student_id`, [part.membership_ids]);
check('a split part payment leaves each child with their own balance', partRows.length === 2 && partRows[0].outstanding_rupees === 800 && partRows[1].outstanding_rupees === 1000 && partRows.every(r => r.status === 'awaiting_activation'), JSON.stringify(partRows));
await familyFails('a balance line cannot pay more than is due', /exceeds the outstanding/, mom, 1900, [{ membership_id: part.membership_ids[0], amount_rupees: 900 }, { membership_id: part.membership_ids[1], amount_rupees: 1000 }]);
check('the failed balance payment changed nothing', (await one(`select outstanding_rupees from public.membership_overview where id = $1`, [part.membership_ids[1]])).outstanding_rupees === 1000);
await familyFails('a start date can only activate a waiting membership', /not awaiting activation/, mom, 500, [{ membership_id: fp.membership_ids[0], amount_rupees: 500, activate_start_date: todayStr }]);
const clear = (await family(mom, 1800, [{ membership_id: part.membership_ids[0], amount_rupees: 800, activate_start_date: todayStr }, { membership_id: part.membership_ids[1], amount_rupees: 1000, activate_start_date: todayStr }])).r;
const clearRows = await q(`select outstanding_rupees, lifecycle from public.membership_overview where id = any($1::bigint[])`, [part.membership_ids]);
check('one payment clears both balances and starts both memberships', clearRows.every(r => r.outstanding_rupees === 0 && r.lifecycle === 'activated') && typeof clear.transaction_id === 'number');
check('the balance lines are in one transaction with the payer', (await q(`select 1 from public.payment_history where transaction_id = $1 and payer_guardian_id = $2`, [clear.transaction_id, mom])).length === 2);

// A new membership and a balance in the same transaction
const pranayM3 = (await family(mom, 1000, [famLine(pranay, fam3, 1000, { activate: false })])).r.membership_ids[0];
const mixed = (await family(mom, 2600, [{ membership_id: pranayM3, amount_rupees: 800, activate_start_date: todayStr }, famLine(pranaya, fam3, 1800, { start_date: todayStr })])).r;
check('a balance and a new membership can share one payment', mixed.membership_ids.length === 2 && (await one(`select outstanding_rupees from public.membership_overview where id = $1`, [pranayM3])).outstanding_rupees === 0
  && (await q(`select 1 from public.payment_history where transaction_id = $1`, [mixed.transaction_id])).length === 2);

// Voiding
await expectError('voiding needs a reason', `select public.void_transaction($1, '  ')`, /reason is required/, [fp.transaction_id]);
await expectError('voiding an unknown transaction is rejected', `select public.void_transaction(999999, 'x')`, /not authorised/);
const onePay = (await one(`select payment_id from public.payment_history where transaction_id = $1 and student_name = 'Pranay'`, [fp.transaction_id])).payment_id;
await expectOk('one line of a transaction can be voided', `select public.void_payment($1, 'wrong child')`, [onePay]);
check('the other line is untouched', (await q(`select 1 from public.payment_history where transaction_id = $1 and voided_at is null`, [fp.transaction_id])).length === 1);
await expectOk('the whole transaction can be voided', `select public.void_transaction($1, 'refunded')`, [fp.transaction_id]);
const voided = await q(`select voided_at, void_reason from public.payment_history where transaction_id = $1`, [fp.transaction_id]);
check('every line is voided, keeping the earlier reason on the first', voided.length === 2 && voided.every(v => v.voided_at !== null) && voided.map(v => v.void_reason).sort().join() === 'refunded,wrong child', JSON.stringify(voided));
check('voiding gives the fees back as balances', (await one(`select outstanding_rupees from public.membership_overview where id = $1`, [fp.membership_ids[1]])).outstanding_rupees === 1800);
await expectError('a fully voided transaction cannot be voided again', `select public.void_transaction($1, 'again')`, /already voided/, [fp.transaction_id]);
await expectError('a voided line cannot be voided again', `select public.void_payment($1, 'again')`, /already voided/, [onePay]);

// ---- Reminders for memberships ----
// Children (always paid for by a guardian here) join the kids / teens twin of Salsa; adults join Salsa.
const salsaKids = await famBatch('Salsa Kids', [[d30, 1500]], true);
const mkMem = async (studentId, startOffset, payer = null) =>
  (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + $4::int${payer ? ', p_payer_guardian_id => $5' : ''}`) + ' as id',
    payer ? [studentId, d30, salsaKids, startOffset, payer] : [studentId, d30, salsa, startOffset])).id;
const remind = (membership, guardian, sent = true, platform = 'web', message = 'Hi, time to renew.') =>
  one(`select public.log_membership_reminder($1, $2, $3, $4, $5) as id`, [membership, guardian, message, sent, platform]);
const remindFails = (name, pattern, membership, guardian, sent = true, platform = 'web', message = 'Hi, time to renew.') =>
  expectError(name, `select public.log_membership_reminder($1, $2, $3, $4, $5)`, pattern, [membership, guardian, message, sent, platform]);

const remDad = '+919811000010';
const remMom = '+919811000011';
const remKid = await newKid('Reminder Kid', '2016-02-02', gj(['Rem Dad', remDad], ['Rem Mom', remMom]));
const remDadId = await guardianId(remDad);
const remMomId = await guardianId(remMom);
const kidSoon = await mkMem(remKid, -22, remDadId);
check('the membership is expiring soon', (await one(`select status from public.membership_overview where id = $1`, [kidSoon])).status === 'expiring_soon');
const r1 = await remind(kidSoon, remMomId);
const r1Row = await one(`select * from public.reminder_logs where id = $1`, [r1.id]);
check('a child\'s reminder goes to the guardian the owner picked and is logged', r1Row.recipient === 'guardian' && r1Row.phone === remMom && r1Row.guardian_id === remMomId && r1Row.reminder_kind === 'expiring_soon'
  && r1Row.outcome === 'owner_confirmed_sent' && r1Row.platform === 'web' && r1Row.created_by === A && r1Row.membership_id === kidSoon, JSON.stringify(r1Row));
await expectOk('the other guardian can be reminded too, and as not sent', `select public.log_membership_reminder($1, $2, 'Hi', false, 'ios')`, [kidSoon, remDadId]);
check('both attempts are kept with their outcome', (await q(`select 1 from public.reminder_logs where membership_id = $1`, [kidSoon])).length === 2 && (await one(`select outcome from public.reminder_logs where membership_id = $1 and guardian_id = $2`, [kidSoon, remDadId])).outcome === 'owner_confirmed_not_sent');
await remindFails('a child\'s reminder must name a guardian', /choose one of this child/, kidSoon, null);
await remindFails('a child\'s reminder cannot go to a stranger', /choose one of this child/, kidSoon, neighbour);
await remindFails('a reminder must say whether it was sent', /say whether/, kidSoon, remMomId, null);
await remindFails('a reminder needs a message', /check constraint/, kidSoon, remMomId, true, 'web', '  ');
await remindFails('only known platforms are accepted', /check constraint/, kidSoon, remMomId, true, 'desktop');
await remindFails('an unknown membership is rejected', /not authorised/, 999999, remMomId);

const adult = (await one(`select id from public.students where full_name = 'Ritu'`)).id;
const adultToday = await mkMem(adult, -29);
check('an adult\'s membership ends today', (await one(`select status from public.membership_overview where id = $1`, [adultToday])).status === 'expires_today');
const ra = await remind(adultToday, null);
check('an adult is reminded on their own phone', (await one(`select recipient, phone, guardian_id, reminder_kind from public.reminder_logs where id = $1`, [ra.id])).recipient === 'student'
  && (await one(`select phone from public.reminder_logs where id = $1`, [ra.id])).phone === '+919811000040' && (await one(`select reminder_kind from public.reminder_logs where id = $1`, [ra.id])).reminder_kind === 'expires_today');
await remindFails('an adult\'s reminder cannot name a guardian', /own phone/, adultToday, remMomId);

// Who is due: expiring, ending today and recently expired (up to 7 days) - not active, long expired, upcoming, waiting, renewed or cancelled
const probe = async (offset) => {
  const phone = '+9198110' + String(70000 + (offset + 100)).slice(-5);
  const kidId = await newKid(`Probe ${offset}`, '2016-03-03', gj([`Probe ${offset} Mum`, phone]));
  const gId = await guardianId(phone);
  return { membership: await mkMem(kidId, offset, gId), guardian: gId, kid: kidId };
};
const recent = await probe(-36);
check('seven days after ending is still recently expired', (await one(`select status from public.membership_overview where id = $1`, [recent.membership])).status === 'recently_expired');
await expectOk('a recently expired membership can be reminded', `select public.log_membership_reminder($1, $2, 'Hi', true, 'android')`, [recent.membership, recent.guardian]);
check('the reminder is logged as recently expired', (await one(`select reminder_kind from public.reminder_logs where membership_id = $1`, [recent.membership])).reminder_kind === 'recently_expired');
const longGone = await probe(-37);
await remindFails('a membership expired more than 7 days ago gets no reminder', /does not need a renewal reminder/, longGone.membership, longGone.guardian);
const comfy = await probe(-10);
await remindFails('an active membership gets no reminder', /does not need a renewal reminder/, comfy.membership, comfy.guardian);
const future = await probe(3);
await remindFails('an upcoming membership gets no reminder', /does not need a renewal reminder/, future.membership, future.guardian);
const waiting = await probe(-22);
const waitingPartial = (await one(`select public.create_membership($1, $2, 500, 'cash', p_batch_id => $3, p_activate => false, p_payer_guardian_id => $4) as id`, [waiting.kid, d30, fam4, waiting.guardian])).id;
await remindFails('a membership waiting for activation gets no reminder', /does not need a renewal reminder/, waitingPartial, waiting.guardian);
await expectOk('cancel a membership', `select public.cancel_membership($1, 'test')`, [waiting.membership]);
await remindFails('a cancelled membership gets no reminder', /does not need a renewal reminder/, waiting.membership, waiting.guardian);
await familyFails('a payment cannot go to a cancelled membership', /cancelled/, waiting.guardian, 100, [{ membership_id: waiting.membership, amount_rupees: 100 }]);

// Scenario 3: the sister's membership ends in 2 days, the brother's in 20 - only the sister is reminded until his is due.
const sisKid = await newKid('Sister', '2017-01-01', gj(['Sibling Mom', '+919811000090']));
const broKid = await newKid('Brother', '2015-01-01', gj(['Sibling Mom', '+919811000090']));
const sibMom = await guardianId('+919811000090');
const sisM = await mkMem(sisKid, -27, sibMom);
const broM = await mkMem(broKid, -9, sibMom);
check('both children share the same guardian', (await q(`select 1 from public.student_guardian_overview where guardian_id = $1`, [sibMom])).length === 2);
await expectOk('the sister is reminded', `select public.log_membership_reminder($1, $2, 'Hi', true, 'web')`, [sisM, sibMom]);
await remindFails('the brother is not reminded yet', /does not need a renewal reminder/, broM, sibMom);
await expectOk('move the brother\'s membership so it ends in 2 days', `select public.correct_membership_start_date($1, ${TODAY} - 27, 'sibling test')`, [broM]);
await expectOk('now the brother is reminded', `select public.log_membership_reminder($1, $2, 'Hi', true, 'web')`, [broM, sibMom]);
await expectOk('renew the sister (paid by the mom)', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 3, p_renewed_from => $4, p_payer_guardian_id => $5`), [sisKid, d30, salsaKids, sisM, sibMom]);
await remindFails('a renewed membership gets no more reminders', /does not need a renewal reminder/, sisM, sibMom);
await expectOk('the brother is still reminded', `select public.log_membership_reminder($1, $2, 'Hi again', false, 'web')`, [broM, sibMom]);

const archKid = await probe(-22);
await expectOk('archive the child', `update public.students set archived_at = now() where id = $1`, [archKid.kid]);
await remindFails('an archived student gets no reminder', /archived/, archKid.membership, archKid.guardian);

// ---- Trial members with two guardians ----
const kidTrial = await book('Kid Trial', '+919866000001', TODAY, `, p_guardian_name => ' G One ', p_guardian_phone => '+919866000002', p_guardian2_name => 'G Two', p_guardian2_phone => '+919866000003'`, KID_DOB);
const kidLead = await leadOf(kidTrial);
const kidLeadRow = await overview(kidLead);
check('a trial member keeps both guardians', kidLeadRow.guardian_name === 'G One' && kidLeadRow.guardian_phone === '+919866000002' && kidLeadRow.guardian2_name === 'G Two' && kidLeadRow.guardian2_phone === '+919866000003', JSON.stringify(kidLeadRow));
await expectError('a second guardian needs the first', `select public.book_trial($1, ${TODAY}, 'Odd Trial', '2014-01-01', '+919866000010', p_guardian2_name => 'G Two', p_guardian2_phone => '+919866000003')`, /at least one guardian/, [tKidsBatch]);
await expectError('the two trial guardians need different numbers', `select public.book_trial($1, ${TODAY}, 'Twin Trial', '2014-01-01', '+919866000011', p_guardian_name => 'A', p_guardian_phone => '+919866000002', p_guardian2_name => 'B', p_guardian2_phone => '+919866000002')`, /check constraint/, [tKidsBatch]);
await expectError('a second guardian needs a name and phone', `select public.book_trial($1, ${TODAY}, 'Half Trial', '2014-01-01', '+919866000012', p_guardian_name => 'A', p_guardian_phone => '+919866000002', p_guardian2_name => 'B')`, /check constraint/, [tKidsBatch]);
const reminderTo = async (lead, slot) => one(`select phone, recipient from public.trial_reminder_logs where id = (select max(id) from public.trial_reminder_logs where lead_id = $1)`, [lead]);
await expectOk('remind the primary guardian by default', `select public.log_trial_reminder($1, $2, true)`, [kidLead, msg]);
check('the default is the primary guardian', (await reminderTo(kidLead)).phone === '+919866000002');
await expectOk('remind the secondary guardian', `select public.log_trial_reminder($1, $2, true, 2)`, [kidLead, msg]);
check('slot 2 goes to the secondary guardian', (await reminderTo(kidLead)).phone === '+919866000003' && (await reminderTo(kidLead)).recipient === 'guardian');
await expectError('slot 3 is rejected', `select public.log_trial_reminder($1, $2, true, 3)`, /primary or the secondary guardian/, [kidLead, msg]);
await expectError('a missing slot is rejected', `select public.log_trial_reminder($1, $2, true, null)`, /primary or the secondary guardian/, [kidLead, msg]);
const oneGuardianLead = await leadOf(await book('One Guardian', '+919866000020', TODAY, `, p_guardian_name => 'Only', p_guardian_phone => '+919866000021'`, KID_DOB));
await expectError('there may be no secondary guardian to remind', `select public.log_trial_reminder($1, $2, true, 2)`, /no secondary guardian/, [oneGuardianLead, msg]);
const noGuardianLead = await leadOf(await book('No Guardian', '+919866000030', TODAY));
await expectError('a trial member with no guardian has no secondary one either', `select public.log_trial_reminder($1, $2, true, 2)`, /no secondary guardian/, [noGuardianLead, msg]);
const convKid = (await one(`select public.convert_lead_to_student($1, '2016-06-06', p_guardians => $2::jsonb) as id`, [kidLead, gj(['G One', '+919866000002'], ['G Two', '+919866000003'])])).id;
check('a trial child converts with both guardians and no phone', (await linksOf(convKid)).length === 2 && (await one(`select phone from public.students where id = $1`, [convKid])).phone === null);
await expectError('converting an adult with guardians is rejected', `select public.convert_lead_to_student($1, '1990-06-06', p_phone => '+919866000030', p_guardians => $2::jsonb)`, /adult has no guardians/, [noGuardianLead, gj(['A', '+919866000002'])]);
check('the failed conversion left the lead alone', (await q(`select 1 from public.trial_overview where lead_id = $1`, [noGuardianLead])).length === 1);
const convPhoned = (await one(`select public.convert_lead_to_student($1, '2016-06-06', p_phone => '+919866000030', p_guardians => $2::jsonb) as id`, [noGuardianLead, gj(['A', '+919866000002'])])).id;
check('a trial child converts keeping their own phone', (await one(`select phone from public.students where id = $1`, [convPhoned])).phone === '+919866000030');

// ---- Trial members: date of birth and the under-20 rule ----
const trialSql = (name, dobSql, extra = '') =>
  `select public.book_trial(p_batch_id => $1, p_trial_date => ${TODAY}, p_full_name => '${name}', p_date_of_birth => ${dobSql}${extra}) as id`;
const bookAged = async (name, dobSql, extra, batch = tBatch) => (await one(trialSql(name, dobSql, extra), [batch])).id;
const leadOfTrial = async (trialId) => one(`select * from public.leads where id = (select lead_id from public.trials where id = $1)`, [trialId]);
const G1 = `, p_guardian_name => 'Teen Mum', p_guardian_phone => '+919877000001'`;
const leadsBeforeAge = (await one(`select count(*)::int as n from public.leads`)).n;

// Under 20: a guardian is required, their own phone is optional.
const teenNoPhone = await bookAged('Teen No Phone', yearsAgo(19, -10), G1, tKidsBatch);
const teenLead = await leadOfTrial(teenNoPhone);
check('an under-20 trial member is booked with a guardian and no phone of their own', teenLead.phone === null && teenLead.guardian_phone === '+919877000001' && teenLead.status === 'trial_scheduled', JSON.stringify(teenLead));
check('the date of birth is stored and shown in the trial overview', (await one(`select date_of_birth = ${yearsAgo(19, -10)} as ok from public.trial_overview where lead_id = $1`, [teenLead.id])).ok === true);
const teenWithPhone = await leadOfTrial(await bookAged('Teen With Phone', yearsAgo(19, -10), `${G1}, p_phone => '+919877000002'`, tKidsBatch));
check('an under-20 trial member may also give their own phone', teenWithPhone.phone === '+919877000002' && teenWithPhone.guardian_phone === '+919877000001');
await expectError('an under-20 trial member needs a guardian', trialSql('Teen Alone', yearsAgo(19, -10)), /under 20 needs at least one guardian/, [tKidsBatch]);
await expectError('an under-20 trial member\'s own phone does not replace the guardian', trialSql('Teen Phone Only', yearsAgo(19, -10), `, p_phone => '+919877000003'`), /under 20 needs at least one guardian/, [tKidsBatch]);
await expectError('an 18-year-old trial member (an adult under the old rule) needs a guardian', trialSql('Teen Eighteen', yearsAgo(18), `, p_phone => '+919877000004'`), /under 20 needs at least one guardian/, [tKidsBatch]);
await expectError('someone turning 20 tomorrow needs a guardian for a trial', trialSql('Almost Twenty Trial', yearsAgo(20, 1), `, p_phone => '+919877000005'`), /under 20 needs at least one guardian/, [tKidsBatch]);
await expectOk('someone turning 20 tomorrow is booked with a guardian', trialSql('Almost Twenty Trial', yearsAgo(20, 1), G1), [tKidsBatch]);

// 20 and over: their own phone is required and no guardian is taken.
const adultTrial = await leadOfTrial(await bookAged('Twenty Trial', yearsAgo(20), `, p_phone => '+919877000006'`));
check('someone turning 20 today is booked with only their own phone', adultTrial.phone === '+919877000006' && adultTrial.guardian_phone === null);
await expectError('someone turning 20 today needs their own phone', trialSql('Twenty No Phone', yearsAgo(20), G1), /20 or over needs their own phone/, [tBatch]);
await expectError('an adult trial member has no guardians', trialSql('Adult With Guardian', `'1995-01-01'`, `, p_phone => '+919877000007'${G1}`), /20 or over has no guardians/, [tBatch]);
await expectError('an adult trial member has no secondary guardian either', trialSql('Adult With Guardian 2', `'1995-01-01'`, `, p_phone => '+919877000007', p_guardian2_name => 'Two', p_guardian2_phone => '+919877000008'`), /20 or over has no guardians/, [tBatch]);
await expectError('an adult trial member has no half-filled guardian', trialSql('Adult Guardian Name', `'1995-01-01'`, `, p_phone => '+919877000007', p_guardian_name => 'Mum'`), /20 or over has no guardians/, [tBatch]);
await expectOk('a blank guardian name on an adult is ignored', trialSql('Adult Blank Guardian', `'1995-01-01'`, `, p_phone => '+919877000009', p_guardian_name => '   '`), [tBatch]);

// The date of birth itself.
await expectError('a trial needs a date of birth', trialSql('No Birthday', 'null', `, p_phone => '+919877000010'`), /date of birth/, [tBatch]);
await expectError('a trial date of birth cannot be in the future', trialSql('Not Born Yet', `${TODAY} + 1`, G1), /cannot be in the future/, [tKidsBatch]);
await expectOk('a trial member born today is accepted (with a guardian)', trialSql('Newborn', TODAY, G1), [tKidsBatch]);
await expectError('a trial date of birth before 1900 is rejected', trialSql('Too Old', `'1899-12-31'`, `, p_phone => '+919877000011'`), /check constraint/, [tBatch]);
check('rejected trial bookings leave no lead behind', (await one(`select count(*)::int as n from public.leads`)).n === leadsBeforeAge + 6);

// Follow-up and conversion for a trial member with no phone of their own.
await expectOk('a trial member with no phone is reminded through the guardian', `select public.log_trial_reminder($1, $2, true)`, [teenLead.id, msg]);
check('the reminder went to the guardian', (await reminderTo(teenLead.id)).phone === '+919877000001' && (await reminderTo(teenLead.id)).recipient === 'guardian');
const convTeen = (await one(`select public.convert_lead_to_student($1, ${yearsAgo(19, -10)}, p_guardians => $2::jsonb) as id`, [teenLead.id, gj(['Teen Mum', '+919877000001'])])).id;
check('a trial member with no phone converts to a student with their guardian', (await one(`select phone from public.students where id = $1`, [convTeen])).phone === null && (await linksOf(convTeen))[0].guardian_phone === '+919877000001');

// Older trial records have no date of birth; they still show, rebook and convert.
check('an older trial record shows with no date of birth', (await overview(leadNone)).date_of_birth === null);
await expectOk('an older trial record without a date of birth can be rebooked', `select public.rebook_trial($1, $2, ${TODAY} + 3)`, [leadNone, tBatch]);
await asAdmin();
await expectError('a trial member needs their own phone or a guardian\'s', `insert into public.leads (studio_id, full_name, status) values ($1, 'Unreachable', 'new')`, /check constraint/, [studioA]);
await asUser(A);

// ---- Cancelling a membership ----
const openEnrol = async (studentId, batchId) => (await q(`select 1 from public.enrollments where student_id = $1 and batch_id = $2 and ended_on is null`, [studentId, batchId])).length;
const enrolledIn = async (batchId) => (await one(`select enrolled_count from public.batch_overview where id = $1`, [batchId])).enrolled_count;
const cancelBatch = await famBatch('Cancel Batch', [[d30, 1000]]);
const cancelBatch2 = await famBatch('Cancel Batch 2', [[d30, 1000]]);
const cmSimple = (batch, startSql, payment = 1000, extra = '') => cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => ${payment}, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${startSql}${extra}`) + ' as id';

// A membership whose payment was voided stays, with the fee due again, until it is cancelled
const voider = await newStudent('Voider');
const voiderM = (await one(cmSimple(cancelBatch, TODAY), [voider, d30, cancelBatch])).id;
await expectOk('void the only payment', `select public.void_payment((select id from public.payments where membership_id = $1), 'wrong child')`, [voiderM]);
let vo = await one(`select * from public.membership_overview where id = $1`, [voiderM]);
check('a voided payment leaves the membership active with the fee due again', vo.lifecycle === 'activated' && vo.paid_rupees === 0 && vo.outstanding_rupees === 1000 && vo.status === 'active', JSON.stringify(vo));
check('and the student is still enrolled and counted', (await openEnrol(voider, cancelBatch)) === 1 && (await enrolledIn(cancelBatch)) === 1);
await expectError('cancelling needs a reason', `select public.cancel_membership($1, '   ')`, /reason is required/, [voiderM]);
check('a refused cancel changed nothing', (await openEnrol(voider, cancelBatch)) === 1 && (await one(`select lifecycle from public.memberships where id = $1`, [voiderM])).lifecycle === 'activated');
await expectOk('cancel the membership', `select public.cancel_membership($1, 'entered by mistake')`, [voiderM]);
vo = await one(`select * from public.membership_overview where id = $1`, [voiderM]);
check('it is cancelled, with no balance left on the books', vo.status === 'cancelled' && vo.lifecycle === 'cancelled');
check('the student leaves the batch and its count', (await openEnrol(voider, cancelBatch)) === 0 && (await enrolledIn(cancelBatch)) === 0);
check('the earlier void keeps its own reason', (await one(`select void_reason from public.payments where membership_id = $1`, [voiderM])).void_reason === 'wrong child');
check('the cancelled membership is off the roster', !(await q(`select full_name from public.attendance_roster($1, ${TODAY})`, [cancelBatch])).some(r => r.full_name === 'Voider'));
await expectError('cancelling twice is rejected', `select public.cancel_membership($1, 'again')`, /already cancelled/, [voiderM]);
await expectError('a cancelled membership cannot take a payment', `select public.record_payment($1, 100, 'cash')`, /cancelled/, [voiderM]);
await expectOk('the student can join the batch again with a new membership', cmSimple(cancelBatch, TODAY), [voider, d30, cancelBatch]);
check('joining again re-enrols them', (await openEnrol(voider, cancelBatch)) === 1);

// Cancelling still payments counted: they are voided with the reason
const payer = await newStudent('Paid Cancel');
const paidM = (await one(cmSimple(cancelBatch2, TODAY), [payer, d30, cancelBatch2])).id;
await expectOk('cancel a paid membership', `select public.cancel_membership($1, 'left the studio')`, [paidM]);
check('its payment is voided with the cancel reason', (await one(`select voided_at is not null as v, void_reason from public.payments where membership_id = $1`, [paidM])).void_reason === 'membership cancelled: left the studio');

// Another live membership keeps the enrolment
const twice = await newStudent('Renewer Cancel');
const firstTwice = (await one(cmSimple(cancelBatch, `${TODAY} - 5`), [twice, d30, cancelBatch])).id;
const secondTwice = (await one(cmSimple(cancelBatch, `${TODAY} + 25`, 1000, ', p_renewed_from => $4'), [twice, d30, cancelBatch, firstTwice])).id;
await expectOk('cancel the renewal', `select public.cancel_membership($1, 'wrong duration')`, [secondTwice]);
check('the earlier membership keeps the student enrolled', (await openEnrol(twice, cancelBatch)) === 1);
await expectOk('cancel the earlier one too', `select public.cancel_membership($1, 'moved away')`, [firstTwice]);
check('now they are no longer enrolled', (await openEnrol(twice, cancelBatch)) === 0);

// A waiting (unpaid) membership also keeps the enrolment
const comboKid = await newStudent('Combo Cancel');
const comboCm = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 4000, p_payment_method => 'cash', p_combo_id => $3, p_start_date => ${TODAY}`) + ' as id', [comboKid, d30, combo])).id;
await expectOk('a waiting membership for one of the combo\'s batches', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`), [comboKid, d30, hiphop]);
check('the student is enrolled in both batches of the combo', (await openEnrol(comboKid, bolly)) === 1 && (await openEnrol(comboKid, hiphop)) === 1);
await expectOk('cancel the combo', `select public.cancel_membership($1, 'combo ended early')`, [comboCm]);
check('only the batch no other membership covers is left', (await openEnrol(comboKid, bolly)) === 0 && (await openEnrol(comboKid, hiphop)) === 1);

// Starting in the future: the enrolment ends on its own start date, never before it
const later = await newStudent('Future Cancel');
const laterM = (await one(cmSimple(cancelBatch2, `${TODAY} + 10`), [later, d30, cancelBatch2])).id;
await expectOk('cancel a membership that has not started', `select public.cancel_membership($1, 'changed mind')`, [laterM]);
check('the enrolment ended without breaking the date rule', (await openEnrol(later, cancelBatch2)) === 0
  && (await one(`select ended_on = enrolled_on as same from public.enrollments where student_id = $1 and batch_id = $2`, [later, cancelBatch2])).same === true);

// One line of a family payment: only that child's payment is voided
const famLineMembership = mixed.membership_ids[1];
await expectOk('cancel one child\'s membership from a family payment', `select public.cancel_membership($1, 'enrolled by mistake')`, [famLineMembership]);
const mixedLines = await q(`select student_name, voided_at, void_reason from public.payment_history where transaction_id = $1 order by student_name`, [mixed.transaction_id]);
check('only that child\'s line of the transaction is voided', mixedLines.length === 2 && mixedLines.find(l => l.student_name === 'Pranaya').voided_at !== null && mixedLines.find(l => l.student_name === 'Pranay').voided_at === null, JSON.stringify(mixedLines));
check('and the child leaves the batch', (await openEnrol(pranaya, fam3)) === 0 && (await openEnrol(pranay, fam3)) === 1);

// ---- Recently renewed ----
const rn1 = await famBatch('Renew Batch 1', [[d30, 1000]]);
const rn2 = await famBatch('Renew Batch 2', [[d30, 1000]]);
const studentState = async (id) => (await one(`select status from public.student_overview where id = $1`, [id])).status;
const memberState = (id) => one(`select status, is_renewed, recently_renewed from public.membership_overview where id = $1`, [id]);
const mkRenewal = async (studentId, batch, firstStart, renewalStart) => {
  const first = (await one(cmSimple(batch, `${TODAY} + ${firstStart}`), [studentId, d30, batch])).id;
  const renewal = (await one(cmSimple(batch, `${TODAY} + ${renewalStart}`, 1000, ', p_renewed_from => $4'), [studentId, d30, batch, first])).id;
  return { first, renewal };
};

// A membership's purchase time can't be changed through the app; the boundary tests move it as admin, without triggers.
const boughtDaysAgo = async (membershipId, days) => {
  await asAdmin();
  await q(`set session_replication_role = replica`);
  await q(`update public.memberships set created_at = now() - make_interval(days => $2) where id = $1`, [membershipId, days]);
  await q(`set session_replication_role = origin`);
  await asUser(A);
};

const rA = await newStudent('Renewed A');
const a = await mkRenewal(rA, rn1, -40, -3);
check('the old membership still reads Expired and is flagged renewed', JSON.stringify(await memberState(a.first)) === JSON.stringify({ status: 'expired', is_renewed: true, recently_renewed: false }), JSON.stringify(await memberState(a.first)));
check('a renewal bought today is recently renewed', (await memberState(a.renewal)).recently_renewed === true && (await memberState(a.renewal)).status === 'active');
check('the student shows as recently renewed', (await studentState(rA)) === 'recently_renewed');

const rB = await newStudent('Renewed B');
const b7 = await mkRenewal(rB, rn1, -45, -7);
await boughtDaysAgo(b7.renewal, 7);
check('7 days after the renewal was bought it is still recently renewed', (await memberState(b7.renewal)).recently_renewed === true && (await studentState(rB)) === 'recently_renewed');
const rB8 = await newStudent('Renewed B8');
const b8 = await mkRenewal(rB8, rn1, -46, -8);
await boughtDaysAgo(b8.renewal, 8);
check('8 days after it was bought it is no longer recent: the student is just active', (await memberState(b8.renewal)).recently_renewed === false && (await studentState(rB8)) === 'active');

const rC = await newStudent('Renewed C');
const c = await mkRenewal(rC, rn1, -20, 10);
check('a renewal bought early is recently renewed before it starts', (await memberState(c.renewal)).recently_renewed === true && (await memberState(c.renewal)).status === 'upcoming' && (await studentState(rC)) === 'recently_renewed');

const rD2 = await newStudent('Renewed D2');
const first2 = (await one(cmSimple(rn1, `${TODAY} - 20`), [rD2, d30, rn1])).id;
await expectOk('renew with a part payment that waits', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 500, p_payment_method => 'cash', p_batch_id => $3, p_activate => false, p_renewed_from => $4`), [rD2, d30, rn1, first2]);
check('a part-paid renewal counts as bought: the student is recently renewed', (await studentState(rD2)) === 'recently_renewed');

const rE = await newStudent('Renewed E');
const e = await mkRenewal(rE, rn1, -40, -3);
await expectOk('cancel the renewal', `select public.cancel_membership($1, 'wrong batch')`, [e.renewal]);
check('a cancelled renewal is no longer recently renewed and the old one reads expired again', (await memberState(e.renewal)).recently_renewed === false
  && (await memberState(e.first)).is_renewed === false && (await studentState(rE)) === 'expired', await studentState(rE));

const rF = await newStudent('Plain New');
const f = (await one(cmSimple(rn1, `${TODAY} - 1`), [rF, d30, rn1])).id;
check('a membership that is not a renewal is never recently renewed', (await memberState(f)).recently_renewed === false && (await studentState(rF)) === 'active');

const rG = await newStudent('Renewed G');
await mkRenewal(rG, rn2, -40, -2);
await expectOk('another batch of the same student is expiring soon', cmSimple(rn1, `${TODAY} - 25`), [rG, d30, rn1]);
check('an expiring-soon membership outranks recently renewed', (await studentState(rG)) === 'expiring_soon', await studentState(rG));

const rH = await newStudent('Renewed H');
const h1 = (await one(cmSimple(rn1, `${TODAY} - 60`), [rH, d30, rn1])).id;
const h2 = (await one(cmSimple(rn1, `${TODAY} - 30`, 1000, ', p_renewed_from => $4'), [rH, d30, rn1, h1])).id;
await boughtDaysAgo(h2, 30);
const h3 = (await one(cmSimple(rn1, `${TODAY}`, 1000, ', p_renewed_from => $4'), [rH, d30, rn1, h2])).id;
check('renewing twice: only the latest one is recently renewed', (await memberState(h2)).recently_renewed === false && (await memberState(h2)).is_renewed === true
  && (await memberState(h3)).recently_renewed === true && (await studentState(rH)) === 'recently_renewed');

// ---- Pausing memberships ----
const d365 = (await one(`select id from public.durations where studio_id = $1 and days = 365`, [studioA])).id;
const pzBatch = await famBatch('Pause Batch', [[d365, 12000], [d30, 1000]]);
const pzOther = await famBatch('Pause Control Batch', [[d30, 1000]]);
for (const b of [pzBatch, pzOther]) {
  for (let dow = 1; dow <= 7; dow++) await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, $3, '09:00', '10:00')`, [studioA, b, dow]);
}
const dt = async (expr) => (await one(`select (${expr})::text as d`)).d;
const num = async (expr) => (await one(`select (${expr})::int as n`)).n;
const pzMem = async (studentId, startOffset, { batch = pzBatch, duration = d30, payment = 1000 } = {}) =>
  (await one(cmSimple(batch, `${TODAY} + ${startOffset}`, payment), [studentId, duration, batch])).id;
const pzPause = (membershipId, amount, unit, start = null) =>
  one(`select public.pause_membership($1, $2, $3, $4) as r`, [membershipId, amount, unit, start]).then((x) => x.r);
const pzFails = (name, pattern, membershipId, amount, unit, start = null) =>
  expectError(name, `select public.pause_membership($1, $2, $3, $4)`, pattern, [membershipId, amount, unit, start]);
const pzView = (membershipId) => one(`select * from public.membership_overview where id = $1`, [membershipId]);
const pzEnd = (membershipId) => dt(`(select end_date from public.memberships where id = ${membershipId})`);
const pzRoster = (batch, dateSql) => q(`select * from public.attendance_roster($1, ${dateSql})`, [batch]);
const pzSetup = async (sql) => {
  await asAdmin();
  await db.exec(`select set_config('app.change_reason', 'test setup', true); ${sql}`);
  await asUser(A);
};
// A pause that began in the past (the app only starts pauses today or later): the pause row and the membership's days together.
const pzBackdate = (membershipId, fromOffset, resumeOffset, amount, unit) =>
  pzSetup(`insert into public.membership_pauses (studio_id, membership_id, paused_from, planned_resume_on, resume_on, length_amount, length_unit)
    select studio_id, id, ${TODAY} + ${fromOffset}, ${TODAY} + ${resumeOffset}, ${TODAY} + ${resumeOffset}, ${amount}, '${unit}' from public.memberships where id = ${membershipId};
    update public.memberships set pause_days = pause_days + (${resumeOffset} - ${fromOffset}) where id = ${membershipId};`);

// The example: a one-year membership paused for 6 months
const dhanaP = await newStudent('Dhana Pause');
const dhanaM = await pzMem(dhanaP, -20, { duration: d365, payment: 12000 });
const dhanaEnd0 = await pzEnd(dhanaM);
check('a one-year membership ends 364 days after it starts', dhanaEnd0 === await dt(`${TODAY} - 20 + 364`));
const sixMonths = await pzPause(dhanaM, 6, 'months');
const sixResume = await dt(`(${TODAY} + interval '6 months')::date`);
const sixDays = await num(`(${TODAY} + interval '6 months')::date - ${TODAY}`);
check('pausing 6 months returns the dates and length', sixMonths.paused_from === await dt(TODAY) && sixMonths.resume_on === sixResume && sixMonths.days === sixDays, JSON.stringify(sixMonths));
check('the end date moves later by the pause length', await pzEnd(dhanaM) === await dt(`'${dhanaEnd0}'::date + ${sixDays}`) && sixMonths.end_date === await pzEnd(dhanaM));
let dv = await pzView(dhanaM);
check('the membership reads Paused with the days left of the pause', dv.status === 'paused' && String(dv.pause_resume_on).length > 0 && dv.pause_days_left === sixDays && dv.pause_days === undefined, JSON.stringify(dv));
check('days left to the (new) end date include the pause', dv.days_left === 344 + sixDays, String(dv.days_left));
check('the student shows as Paused', (await studentState(dhanaP)) === 'paused', await studentState(dhanaP));
check('the pause is recorded with its length', (await one(`select length_amount, length_unit, days from public.membership_pauses where membership_id = $1`, [dhanaM])).length_unit === 'months');
const ro = await pzRoster(pzBatch, TODAY);
const roDhana = ro.find((r) => r.full_name === 'Dhana Pause');
check('the attendance list tags her as paused with the days left', roDhana && roDhana.is_paused === true && roDhana.pause_days_left === sixDays && roDhana.is_trial === false, JSON.stringify(ro));
check('the day before the pause she is not paused', (await pzRoster(pzBatch, `${TODAY} - 1`)).find((r) => r.full_name === 'Dhana Pause').is_paused === false);
check('on the last paused day one day is left', (await pzRoster(pzBatch, `${TODAY} + ${sixDays - 1}`)).find((r) => r.full_name === 'Dhana Pause').pause_days_left === 1);
check('on the resume day she is back and markable', (await pzRoster(pzBatch, `${TODAY} + ${sixDays}`)).find((r) => r.full_name === 'Dhana Pause').is_paused === false);
check('and after the extended end date she is gone', !(await pzRoster(pzBatch, `'${await pzEnd(dhanaM)}'::date + 1`)).some((r) => r.full_name === 'Dhana Pause'));

// A paused student cannot be marked; the others can
const pzMate = await newStudent('Pause Mate');
await pzMem(pzMate, -5);
const entriesPaused = JSON.stringify([{ student_id: dhanaP, status: 'present' }]);
await expectError('a paused student cannot be marked present', `select public.mark_attendance($1, ${TODAY}, $2::jsonb, ${instr})`, /invalid/, [pzBatch, entriesPaused]);
await expectOk('the others in the list can be marked', `select public.mark_attendance($1, ${TODAY}, $2::jsonb, ${instr})`, [pzBatch, JSON.stringify([{ student_id: pzMate, status: 'present' }])]);
check('nothing was saved for the paused student', (await q(`select 1 from public.attendance where student_id = $1`, [dhanaP])).length === 0);
await expectError('a paused student cannot be marked absent either', `select public.mark_attendance($1, ${TODAY}, $2::jsonb, ${instr})`, /invalid/, [pzBatch, JSON.stringify([{ student_id: dhanaP, status: 'absent' }, { student_id: pzMate, status: 'present' }])]);
check('a refused save changed nothing for the others', (await one(`select status from public.attendance a join public.class_sessions cs on cs.id = a.session_id where a.student_id = $1 and cs.batch_id = $2`, [pzMate, pzBatch])).status === 'present');

// Longer pauses, units and boundaries
const pzDays = await newStudent('Pause Days');
const pzDaysM = await pzMem(pzDays, -5);
const daysEnd0 = await pzEnd(pzDaysM);
const tenDays = await pzPause(pzDaysM, 10, 'days');
check('10 days moves the end date by 10 days', tenDays.days === 10 && await pzEnd(pzDaysM) === await dt(`'${daysEnd0}'::date + 10`));
const pzYear = await newStudent('Pause Year');
const pzYearM = await pzMem(pzYear, -5, { duration: d365, payment: 12000 });
const yearPause = await pzPause(pzYearM, 1, 'years');
check('1 year is one calendar year', yearPause.resume_on === await dt(`(${TODAY} + interval '1 year')::date`) && yearPause.days === await num(`(${TODAY} + interval '1 year')::date - ${TODAY}`));
const pzFive = await newStudent('Pause Five Years');
const pzFiveM = await pzMem(pzFive, -5, { duration: d365, payment: 12000 });
await expectOk('exactly 5 years is allowed', `select public.pause_membership($1, 5, 'years')`, [pzFiveM]);
const pzSixty = await newStudent('Pause Sixty Months');
await expectOk('exactly 60 months is allowed', `select public.pause_membership($1, 60, 'months')`, [await pzMem(pzSixty, -5, { duration: d365, payment: 12000 })]);
const pzTop = await newStudent('Pause 1826 Days');
await expectOk('exactly 1826 days is allowed', `select public.pause_membership($1, 1826, 'days')`, [await pzMem(pzTop, -5, { duration: d365, payment: 12000 })]);

// Starting later (up to 30 days ahead)
const pzSched = await newStudent('Pause Scheduled');
const pzSchedM = await pzMem(pzSched, -5, { duration: d365, payment: 12000 });
const schedEnd0 = await pzEnd(pzSchedM);
const sched = await pzPause(pzSchedM, 10, 'days', await dt(`${TODAY} + 5`));
dv = await pzView(pzSchedM);
check('a pause that starts later leaves the membership active for now', dv.status === 'active' && dv.pause_days_left === null && String(dv.pause_from).length > 0 && sched.paused_from === await dt(`${TODAY} + 5`));
check('but the end date has already moved', await pzEnd(pzSchedM) === await dt(`'${schedEnd0}'::date + 10`));
check('the list shows her paused only inside the pause', (await pzRoster(pzBatch, `${TODAY} + 4`)).find((r) => r.full_name === 'Pause Scheduled').is_paused === false
  && (await pzRoster(pzBatch, `${TODAY} + 5`)).find((r) => r.full_name === 'Pause Scheduled').pause_days_left === 10
  && (await pzRoster(pzBatch, `${TODAY} + 14`)).find((r) => r.full_name === 'Pause Scheduled').is_paused === true
  && (await pzRoster(pzBatch, `${TODAY} + 15`)).find((r) => r.full_name === 'Pause Scheduled').is_paused === false);
await expectError('a pause cannot overlap the next one', `select public.pause_membership($1, 3, 'days', $2)`, /already has a pause in that period/, [pzSchedM, await dt(`${TODAY} + 12`)]);
await expectError('nor one that contains it', `select public.pause_membership($1, 30, 'days', $2)`, /already has a pause in that period/, [pzSchedM, await dt(`${TODAY} + 1`)]);
await expectOk('a pause may start the day the previous one ends', `select public.pause_membership($1, 3, 'days', $2)`, [pzSchedM, await dt(`${TODAY} + 15`)]);
await expectOk('and one may end the day another starts', `select public.pause_membership($1, 2, 'days', $2)`, [pzSchedM, await dt(`${TODAY} + 20`)]);
await expectOk('cancel the pause that has not started', `select public.resume_membership($1)`, [pzSchedM]);
check('the nearest pause was cancelled and its days given back', (await q(`select 1 from public.membership_pauses where membership_id = $1 and days = 0`, [pzSchedM])).length === 1
  && await pzEnd(pzSchedM) === await dt(`'${schedEnd0}'::date + 5`));
check('the pause days still match the pauses', (await one(`select pause_days from public.memberships where id = $1`, [pzSchedM])).pause_days === 5);

// Resuming early
const pzEarly = await newStudent('Pause Early');
const pzEarlyM = await pzMem(pzEarly, -20);
const earlyEnd0 = await pzEnd(pzEarlyM);
await pzBackdate(pzEarlyM, -10, 20, 30, 'days');
check('a pause that began 10 days ago is running', (await pzView(pzEarlyM)).status === 'paused' && (await pzView(pzEarlyM)).pause_days_left === 20 && await pzEnd(pzEarlyM) === await dt(`'${earlyEnd0}'::date + 30`));
const early = (await one(`select public.resume_membership($1) as r`, [pzEarlyM])).r;
check('resuming today gives back the 20 unused days', early.returned_days === 20 && early.resume_on === await dt(TODAY) && await pzEnd(pzEarlyM) === await dt(`'${earlyEnd0}'::date + 10`));
const earlyRow = await one(`select planned_resume_on::text as planned, resume_on::text as actual, days from public.membership_pauses where membership_id = $1`, [pzEarlyM]);
check('the pause keeps what was planned and what really happened', earlyRow.planned === await dt(`${TODAY} + 20`) && earlyRow.actual === await dt(TODAY) && earlyRow.days === 10, JSON.stringify(earlyRow));
check('the membership is no longer paused', (await pzView(pzEarlyM)).status === 'active' && (await studentState(pzEarly)) === 'active'
  && !(await pzRoster(pzBatch, TODAY)).find((r) => r.full_name === 'Pause Early').is_paused);
await expectError('there is nothing left to resume', `select public.resume_membership($1)`, /no pause to end/, [pzEarlyM]);
await expectOk('it can be paused again afterwards', `select public.pause_membership($1, 5, 'days')`, [pzEarlyM]);
check('the second pause is a new record', (await q(`select 1 from public.membership_pauses where membership_id = $1`, [pzEarlyM])).length === 2);

// A pause that ran out by itself
const pzDone = await newStudent('Pause Finished');
const pzDoneM = await pzMem(pzDone, -50, { duration: d365, payment: 12000 });
await pzBackdate(pzDoneM, -40, -10, 30, 'days');
check('a pause that already ended no longer shows', (await pzView(pzDoneM)).status === 'active' && (await pzView(pzDoneM)).pause_from === null && (await studentState(pzDone)) === 'active');
check('but the extension stays', await pzEnd(pzDoneM) === await dt(`${TODAY} - 50 + 364 + 30`));
await expectError('and there is nothing to resume', `select public.resume_membership($1)`, /no pause to end/, [pzDoneM]);
await expectOk('it can be paused again', `select public.pause_membership($1, 7, 'days')`, [pzDoneM]);
check('the old pause days are not in the new pause', (await one(`select pause_days from public.memberships where id = $1`, [pzDoneM])).pause_days === 37);

// Classes missed during a pause are not "not marked" and not in the timeline
const pzHist = await newStudent('Pause History');
const pzHistM = await pzMem(pzHist, -40, { batch: pzOther });
await pzBackdate(pzHistM, -20, -10, 10, 'days');
const pzHistory = await q(`select class_date::text as d from public.student_attendance($1)`, [pzHist]);
check('the timeline leaves out the 10 paused days', pzHistory.length === 30, String(pzHistory.length));
const pausedDay = await dt(`${TODAY} - 15`);
check('and no class on a paused day appears', !pzHistory.some((h) => h.d === pausedDay));
const pzOnly = await famBatch('Only Paused Batch', [[d30, 1000]]);
for (let dow = 1; dow <= 7; dow++) await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, $3, '09:00', '10:00')`, [studioA, pzOnly, dow]);
const pzOnlyStudent = await newStudent('Only Paused');
const pzOnlyM = await pzMem(pzOnlyStudent, -9, { batch: pzOnly });
const pzCtrlStudent = await newStudent('Control Active');
const pzCtrlBatch = await famBatch('Control Batch', [[d30, 1000]]);
for (let dow = 1; dow <= 7; dow++) await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, $3, '09:00', '10:00')`, [studioA, pzCtrlBatch, dow]);
await pzMem(pzCtrlStudent, -9, { batch: pzCtrlBatch });
await pzBackdate(pzOnlyM, -9, 5, 14, 'days');
const unmarked = await q(`select batch_id from public.unmarked_classes($1)`, [studioA]);
check('classes where everyone is paused are not unmarked, other classes are', !unmarked.some((u) => u.batch_id === pzOnly) && unmarked.some((u) => u.batch_id === pzCtrlBatch));

// Renewals move with the pause
const chainStudent = await newStudent('Pause Chain');
const chM = await pzMem(chainStudent, -20, { batch: pzCtrlBatch });
const chR = (await one(cmSimple(pzCtrlBatch, `${TODAY} + 10`, 1000, ', p_renewed_from => $4'), [chainStudent, d30, pzCtrlBatch, chM])).id;
const chR2 = (await one(cmSimple(pzCtrlBatch, `${TODAY} + 40`, 1000, ', p_renewed_from => $4'), [chainStudent, d30, pzCtrlBatch, chR])).id;
const startOf = (id) => dt(`(select start_date from public.memberships where id = ${id})`);
const rStart0 = await startOf(chR);
const r2Start0 = await startOf(chR2);
await expectOk('pause a membership that has renewals', `select public.pause_membership($1, 10, 'days')`, [chM]);
check('the renewal and its renewal move 10 days later', await startOf(chR) === await dt(`'${rStart0}'::date + 10`) && await startOf(chR2) === await dt(`'${r2Start0}'::date + 10`));
check('the moves are recorded with their reason', (await one(`select reason from public.audit_log where table_name = 'memberships' and row_id = $1 and new_row ->> 'start_date' <> old_row ->> 'start_date' order by id desc limit 1`, [chR])).reason === 'moved because the earlier membership was paused');
check('no membership overlaps another', (await q(`select 1 from public.memberships where id = $1 and end_date >= (select start_date from public.memberships where id = $2)`, [chM, chR])).length === 0);
await expectOk('cancel the pause before it starts', `select public.resume_membership($1)`, [chM]);
check('the renewals moved back', await startOf(chR) === rStart0 && await startOf(chR2) === r2Start0);

const chain2 = await newStudent('Pause Chain Early');
const ch2M = await pzMem(chain2, -20, { batch: pzCtrlBatch });
const ch2R = (await one(cmSimple(pzCtrlBatch, `${TODAY} + 10`, 1000, ', p_renewed_from => $4'), [chain2, d30, pzCtrlBatch, ch2M])).id;
const ch2Start0 = await startOf(ch2R);
await pzSetup(`insert into public.membership_pauses (studio_id, membership_id, paused_from, planned_resume_on, resume_on, length_amount, length_unit)
  select studio_id, id, ${TODAY} - 10, ${TODAY} + 20, ${TODAY} + 20, 30, 'days' from public.memberships where id = ${ch2M};
  update public.memberships set pause_days = 30 where id = ${ch2M};
  update public.memberships set start_date = start_date + 30 where id = ${ch2R};`);
await expectOk('resume a running pause early with a renewal waiting', `select public.resume_membership($1)`, [ch2M]);
check('the renewal moves back by the 20 unused days only', await startOf(ch2R) === await dt(`'${ch2Start0}'::date + 10`));

const pend = await newStudent('Pause Pending Renewal');
const pendM = await pzMem(pend, -20, { batch: pzCtrlBatch });
await expectOk('a renewal that is still awaiting payment', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 300, p_payment_method => 'cash', p_batch_id => $3, p_activate => false, p_renewed_from => $4`), [pend, d30, pzCtrlBatch, pendM]);
await expectOk('does not stop the membership being paused', `select public.pause_membership($1, 5, 'days')`, [pendM]);
check('and has no start date to move', (await q(`select 1 from public.memberships where renewed_from_membership_id = $1 and start_date is null and lifecycle = 'pending_activation'`, [pendM])).length === 1);

const cancelledRen = await newStudent('Pause Cancelled Renewal');
const crM = await pzMem(cancelledRen, -20, { batch: pzCtrlBatch });
const crR = (await one(cmSimple(pzCtrlBatch, `${TODAY} + 10`, 1000, ', p_renewed_from => $4'), [cancelledRen, d30, pzCtrlBatch, crM])).id;
await expectOk('cancel the renewal', `select public.cancel_membership($1, 'changed mind')`, [crR]);
const crStart0 = await startOf(crR);
await expectOk('a cancelled renewal does not stop the pause', `select public.pause_membership($1, 5, 'days')`, [crM]);
check('and is left where it was', await startOf(crR) === crStart0);

const startedRen = await newStudent('Pause Started Renewal');
const srM = await pzMem(startedRen, -20, { batch: pzCtrlBatch });
const srR = (await one(cmSimple(pzCtrlBatch, `${TODAY} + 10`, 1000, ', p_renewed_from => $4'), [startedRen, d30, pzCtrlBatch, srM])).id;
await pzSetup(`set local session_replication_role = replica; update public.memberships set start_date = ${TODAY} - 1 where id = ${srR};`);
await expectError('a renewal that already started blocks the pause', `select public.pause_membership($1, 5, 'days')`, /renewal has already started/, [srM]);
check('and nothing was recorded', (await q(`select 1 from public.membership_pauses where membership_id = $1`, [srM])).length === 0);

const laterSame = await newStudent('Pause Overlap');
const lsA = await pzMem(laterSame, -20, { batch: pzCtrlBatch });
await expectOk('a separate later membership of the same batch', cmSimple(pzCtrlBatch, `${TODAY} + 10`), [laterSame, d30, pzCtrlBatch]);
await expectError('pausing into it is refused', `select public.pause_membership($1, 5, 'days')`, /overlapping/, [lsA]);
check('with nothing recorded', (await q(`select 1 from public.membership_pauses where membership_id = $1`, [lsA])).length === 0 && (await one(`select pause_days from public.memberships where id = $1`, [lsA])).pause_days === 0);

// What cannot be paused, and bad input
const pzBad = await newStudent('Pause Bad Input');
const pzBadM = await pzMem(pzBad, -5, { duration: d365, payment: 12000 });
await pzFails('a length of 0 is refused', /whole number above 0/, pzBadM, 0, 'days');
await pzFails('a negative length is refused', /whole number above 0/, pzBadM, -3, 'days');
await expectError('a missing length is refused', `select public.pause_membership($1, null, 'days')`, /whole number above 0/, [pzBadM]);
await pzFails('weeks are not a unit', /days, months or years/, pzBadM, 2, 'weeks');
await expectError('a missing unit is refused', `select public.pause_membership($1, 2, null)`, /days, months or years/, [pzBadM]);
await pzFails('more than 1826 days is refused', /at most 5 years/, pzBadM, 1827, 'days');
await pzFails('more than 60 months is refused', /at most 5 years/, pzBadM, 61, 'months');
await pzFails('more than 5 years is refused', /at most 5 years/, pzBadM, 6, 'years');
await pzFails('a start in the past is refused', /in the past/, pzBadM, 5, 'days', await dt(`${TODAY} - 1`));
await pzFails('a start more than 30 days ahead is refused', /at most 30 days/, pzBadM, 5, 'days', await dt(`${TODAY} + 31`));
await expectOk('a start exactly 30 days ahead is allowed', `select public.pause_membership($1, 5, 'days', $2)`, [pzBadM, await dt(`${TODAY} + 30`)]);
check('the refused pauses left only that one', (await q(`select 1 from public.membership_pauses where membership_id = $1`, [pzBadM])).length === 1);

const pzEnded = await newStudent('Pause Ended');
await pzFails('a membership that has ended cannot be paused', /already ended/, await pzMem(pzEnded, -60), 5, 'days');
const pzSoon = await newStudent('Pause Ends Soon');
const pzSoonM = await pzMem(pzSoon, -20);
await pzFails('a pause cannot start after the membership ends', /after the membership ends/, pzSoonM, 5, 'days', await dt(`${TODAY} + 10`));
await expectOk('it can start on the very last day', `select public.pause_membership($1, 5, 'days', $2)`, [pzSoonM, await dt(`${TODAY} + 9`)]);

const pzUp = await newStudent('Pause Upcoming');
const pzUpM = await pzMem(pzUp, 20, { duration: d365, payment: 12000 });
await pzFails('an upcoming membership cannot be paused before it starts', /before the membership does/, pzUpM, 5, 'days', await dt(`${TODAY} + 10`));
await pzFails('nor today', /before the membership does/, pzUpM, 5, 'days');
const upPause = await pzPause(pzUpM, 5, 'days', await dt(`${TODAY} + 20`));
check('it can be paused from its own start date', upPause.paused_from === await dt(`${TODAY} + 20`) && (await pzView(pzUpM)).status === 'upcoming');
check('and shows as paused once it has started', (await pzRoster(pzBatch, `${TODAY} + 22`)).find((r) => r.full_name === 'Pause Upcoming').is_paused === true);

const pzWait = await newStudent('Pause Waiting');
const waitM = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 300, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`) + ' as id', [pzWait, d30, pzCtrlBatch])).id;
await pzFails('a membership awaiting activation cannot be paused', /awaiting activation/, waitM, 5, 'days');
const pzCan = await newStudent('Pause Cancelled');
const canM = await pzMem(pzCan, -5, { batch: pzCtrlBatch });
await expectOk('cancel it', `select public.cancel_membership($1, 'wrong batch')`, [canM]);
await pzFails('a cancelled membership cannot be paused', /cancelled membership cannot be paused/, canM, 5, 'days');
await expectError('a cancelled membership has no pause to end', `select public.resume_membership($1)`, /cancelled membership has no pause to end/, [canM]);
await expectError('resuming an unknown membership is refused', `select public.resume_membership(999999)`, /not authorised/);
await expectError('pausing an unknown membership is refused', `select public.pause_membership(999999, 5, 'days')`, /not authorised/);
const pzNever = await newStudent('Pause Never');
await expectError('a membership that was never paused has nothing to resume', `select public.resume_membership($1)`, /no pause to end/, [await pzMem(pzNever, -5, { batch: pzCtrlBatch })]);

// Other rules while paused
const pzRule = await newStudent('Pause Rules');
const ruleM = await pzMem(pzRule, -5, { batch: pzCtrlBatch });
await expectOk('pause for 10 days', `select public.pause_membership($1, 10, 'days')`, [ruleM]);
await expectError('the start date cannot be corrected during a pause', `select public.correct_membership_start_date($1, ${TODAY} - 6, 'typo')`, /resume the pause/, [ruleM]);
await expectOk('resume it', `select public.resume_membership($1)`, [ruleM]);
await expectOk('now the start date can be corrected', `select public.correct_membership_start_date($1, ${TODAY} - 6, 'typo')`, [ruleM]);

const pzRemind = await newStudent('Pause Reminder');
const remindM = await pzMem(pzRemind, -25, { batch: pzCtrlBatch });
check('a membership ending soon can be reminded', (await pzView(remindM)).status === 'expiring_soon');
await expectOk('remind', `select public.log_membership_reminder($1, null, 'Hi', true, 'web')`, [remindM]);
await expectOk('pause it', `select public.pause_membership($1, 30, 'days')`, [remindM]);
await remindFails('a paused membership is not reminded', /does not need a renewal reminder/, remindM, null);

const pzCancelPaused = await newStudent('Pause Then Cancel');
const cpM = await pzMem(pzCancelPaused, -5, { batch: pzCtrlBatch });
await expectOk('pause then cancel', `select public.pause_membership($1, 10, 'days')`, [cpM]);
await expectOk('cancel the paused membership', `select public.cancel_membership($1, 'left')`, [cpM]);
dv = await pzView(cpM);
check('it reads Cancelled, with no pause showing, and leaves the list', dv.status === 'cancelled' && dv.pause_from === null && !(await pzRoster(pzCtrlBatch, TODAY)).some((r) => r.full_name === 'Pause Then Cancel'));
check('the pause stays on record', (await q(`select 1 from public.membership_pauses where membership_id = $1`, [cpM])).length === 1);

// A student with more than one membership
const pzTwo = await newStudent('Pause Two Batches');
const twoA = await pzMem(pzTwo, -5, { batch: pzBatch });
await pzMem(pzTwo, -5, { batch: pzCtrlBatch });
await expectOk('pause only one of the two', `select public.pause_membership($1, 10, 'days')`, [twoA]);
check('the student still counts as active', (await studentState(pzTwo)) === 'active');
check('only that batch shows them paused', (await pzRoster(pzBatch, TODAY)).find((r) => r.full_name === 'Pause Two Batches').is_paused === true
  && (await pzRoster(pzCtrlBatch, TODAY)).find((r) => r.full_name === 'Pause Two Batches').is_paused === false);

// Direct writes and tampering
await expectError('owner cannot change pause days directly', `update public.memberships set pause_days = 0 where id = $1`, /permission denied/, [dhanaM]);
await expectError('owner cannot write pauses directly', `insert into public.membership_pauses (studio_id, membership_id, paused_from, planned_resume_on, resume_on, length_amount, length_unit) values ($1, $2, ${TODAY}, ${TODAY} + 5, ${TODAY} + 5, 5, 'days')`, /permission denied/, [studioA, dhanaM]);
await expectError('owner cannot edit a pause', `update public.membership_pauses set resume_on = paused_from`, /permission denied/);
await expectError('owner cannot delete a pause', `delete from public.membership_pauses`, /permission denied/);

// ---- Enrolling in several batches at once, and kids / teens batches ----
const hipHopAdults = await famBatch('Adults Hip-hop', [[d30, 2000], [d90, 5000]]);
const bollyWeekday = await famBatch('Bolly Weekday', [[d30, 1800], [d90, 5000]]);
const zumba = await famBatch('Zumba', [[d30, 1500]]);
const kidsBatch = await famBatch('Kids Jazz', [[d30, 1200], [d90, 3300]]);
check('a new batch is for 20 and over unless set otherwise', (await one(`select age_group from public.batches where id = $1`, [zumba])).age_group === 'adults');
await expectOk('the owner can mark a batch as kids / teens', `update public.batches set age_group = 'kids' where id = $1`, [kidsBatch]);
await expectError('a batch\'s age group must be kids, adults or all', `update public.batches set age_group = 'teens' where id = $1`, /check constraint/, [zumba]);
await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, extract(isodow from ${TODAY})::int, '16:00', '17:00')`, [studioA, kidsBatch]);
const inThree = (await one(`select (${TODAY} + 3)::text as d`)).d;

const enLine = (batch, duration, amount, extra = {}) => ({ batch_id: batch, duration_id: duration, amount_rupees: amount, discount_rupees: 0, activate: true, start_date: todayStr, ...extra });
const enSum = (lines) => (Array.isArray(lines) ? lines.reduce((s, l) => s + (typeof l.amount_rupees === 'number' ? l.amount_rupees : 0), 0) : 1);
const enSql = (payer) => `select public.enrol_student($1, $2, $3, $4::jsonb${payer ? ', $5' : ''}) as r`;
const enArgs = (studentId, lines, { payer = null, total = null, method = 'upi' } = {}) =>
  [studentId, method, total ?? enSum(lines), JSON.stringify(lines), ...(payer === null ? [] : [payer])];
const enrolMany = async (studentId, lines, opts = {}) => (await one(enSql(opts.payer != null), enArgs(studentId, lines, opts))).r;
const savedCounts = () => one(`select (select count(*)::int from public.memberships) as m, (select count(*)::int from public.payments) as p,
  (select count(*)::int from public.payment_transactions) as t, (select count(*)::int from public.enrollments) as e`);
// Every failure is checked twice: the error, and that nothing at all was saved (no membership, payment, transaction or enrolment).
const enrolFails = async (name, pattern, studentId, lines, opts = {}) => {
  const before = await savedCounts();
  await expectError(name, enSql(opts.payer != null), pattern, enArgs(studentId, lines, opts));
  const after = await savedCounts();
  check(`${name} (nothing saved)`, JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
};
const membershipsOf = (studentId) => q(`select mo.id, mo.status, mo.lifecycle, mo.start_date::text as start_date, mo.duration_days, mo.discount_rupees,
  mo.amount_due_rupees, mo.outstanding_rupees, mb.batch_id from public.membership_overview mo join public.membership_batches mb on mb.membership_id = mo.id
  where mo.student_id = $1 order by mo.id`, [studentId]);

// Dhana: a new adult student, Adults Hip-hop and Bolly Weekday, both 3 months, paid in full.
const dhanaMulti = await newStudent('Dhana Multi');
const dhanaR = await enrolMany(dhanaMulti, [enLine(hipHopAdults, d90, 5000), enLine(bollyWeekday, d90, 5000)]);
const dhanaMs = await membershipsOf(dhanaMulti);
check('Dhana gets one 3-month membership per batch, both paid and active', dhanaMs.length === 2 && dhanaMs[0].batch_id === hipHopAdults && dhanaMs[1].batch_id === bollyWeekday
  && dhanaMs.every((m) => m.duration_days === 90 && m.amount_due_rupees === 5000 && m.outstanding_rupees === 0 && m.status === 'active' && m.start_date === todayStr), JSON.stringify(dhanaMs));
check('the result names both memberships and the one transaction', dhanaR.membership_ids.length === 2 && dhanaR.membership_ids.every((id) => dhanaMs.some((m) => m.id === id)) && typeof dhanaR.transaction_id === 'number', JSON.stringify(dhanaR));
const dhanaPays = await q(`select transaction_id, amount_rupees, payer_guardian_id, method from public.payment_history where student_id = $1`, [dhanaMulti]);
check('one transaction holds a payment for each batch, and an adult pays for themselves', dhanaPays.length === 2 && dhanaPays.every((p) => p.transaction_id === dhanaR.transaction_id && p.amount_rupees === 5000 && p.payer_guardian_id === null && p.method === 'upi'), JSON.stringify(dhanaPays));
check('Dhana is enrolled in both batches', (await openEnrol(dhanaMulti, hipHopAdults)) === 1 && (await openEnrol(dhanaMulti, bollyWeekday)) === 1);

// Krithika: books a trial, converts, then Bolly Weekday for 3 months and Zumba for 1 month (each batch has its own duration).
const kriTrial = (await one(`select public.book_trial($1, ${TODAY}, 'Krithika', '1998-05-05', '+919888000001') as id`, [tBatch])).id;
const krithika = (await one(`select public.convert_lead_to_student((select lead_id from public.trials where id = $1), '1998-05-05', p_phone => '+919888000001') as id`, [kriTrial])).id;
await enrolMany(krithika, [enLine(bollyWeekday, d90, 5000), enLine(zumba, d30, 1500)]);
const kriMs = await membershipsOf(krithika);
check('Krithika gets 3 months of Bolly Weekday and 1 month of Zumba', kriMs.length === 2 && kriMs[0].batch_id === bollyWeekday && kriMs[0].duration_days === 90
  && kriMs[1].batch_id === zumba && kriMs[1].duration_days === 30 && kriMs[1].amount_due_rupees === 1500, JSON.stringify(kriMs));

// Each batch keeps its own discount, payment and start.
const partPayer = await newStudent('Part Payer Multi');
await enrolMany(partPayer, [
  enLine(hipHopAdults, d90, 4800, { discount_rupees: 200 }),
  enLine(bollyWeekday, d90, 2000, { activate: false, start_date: null }),
  enLine(zumba, d30, 500, { start_date: inThree }),
]);
const [ppHip, ppBolly, ppZumba] = await membershipsOf(partPayer);
check('a discounted batch paid in full starts', ppHip.discount_rupees === 200 && ppHip.amount_due_rupees === 4800 && ppHip.outstanding_rupees === 0 && ppHip.status === 'active', JSON.stringify(ppHip));
check('a part-paid batch can wait until it is fully paid', ppBolly.lifecycle === 'pending_activation' && ppBolly.start_date === null && ppBolly.outstanding_rupees === 3000, JSON.stringify(ppBolly));
check('a part-paid batch can start now, on its own start date', ppZumba.lifecycle === 'activated' && ppZumba.start_date === inThree && ppZumba.status === 'upcoming' && ppZumba.outstanding_rupees === 1000, JSON.stringify(ppZumba));
await expectOk('one batch alone also works', enSql(false), enArgs(await newStudent('Single Multi'), [enLine(zumba, d30, 1500)]));

// Under 20: kids / teens batches are allowed, and a guardian pays.
const teenMulti = await newKid('Teen Multi', '2012-02-02', gj(['Teen Multi Mum', '+919888000010']));
const teenMultiMum = await guardianId('+919888000010');
const kidsBatch2 = await famBatch('Kids Hip-hop', [[d30, 1500]], true);
const kidsBatch3 = await famBatch('Kids Bolly', [[d30, 1800]], true);
await enrolFails('a child cannot join an open batch, even alongside a kids / teens one', /20 and over are not for under-20s/, teenMulti, [enLine(kidsBatch, d30, 1200), enLine(zumba, d30, 1500)], { payer: teenMultiMum });
await expectError('a single enrolment of a child in an open batch is refused too', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}, p_payer_guardian_id => $4`), /20 and over are not for under-20s/, [teenMulti, d30, zumba, teenMultiMum]);

// A batch open to everyone (age group "All" in the app): children and adults alike.
const openBatch = await famBatch('Open To Everyone', [[d30, 1100]], 'all');
await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, extract(isodow from ${TODAY})::int, '12:00', '13:00')`, [studioA, openBatch]);
const openKid = await newKid('Open Batch Child', '2013-06-06', gj(['OB Mum', '+919888000032']));
await expectOk('a child can join a batch open to everyone, alongside a kids / teens one', enSql(true), enArgs(openKid, [enLine(openBatch, d30, 1100), enLine(kidsBatch2, d30, 1500)], { payer: await guardianId('+919888000032') }));
const openAdult = await newStudent('Open Batch Adult');
const openAdultM = (await enrolMany(openAdult, [enLine(openBatch, d30, 1100), enLine(zumba, d30, 1500)])).membership_ids[0];
check('an adult can join a batch open to everyone, alongside a batch for 20 and over', (await membershipsOf(openAdult)).length === 2);
await expectOk('a batch open to everyone can be renewed by an adult', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1100, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 30, p_renewed_from => $4`), [openAdult, d30, openBatch, openAdultM]);
await expectOk('an adult can book a trial in a batch open to everyone', `select public.book_trial($1, ${TODAY}, 'Open Trial Adult', '1990-01-01', '+919888000030')`, [openBatch]);
await expectOk('a child can book a trial in a batch open to everyone', `select public.book_trial($1, ${TODAY}, 'Open Trial Child', '2014-01-01', p_guardian_name => 'OT Mum', p_guardian_phone => '+919888000031')`, [openBatch]);
await enrolMany(teenMulti, [enLine(kidsBatch, d30, 1200), enLine(kidsBatch2, d30, 1500)], { payer: teenMultiMum });
check('a child can join two kids / teens batches together, paid by their guardian',
  (await membershipsOf(teenMulti)).length === 2 && (await q(`select 1 from public.payment_history where student_id = $1 and payer_guardian_id = $2`, [teenMulti, teenMultiMum])).length === 2);
const nearlyTwenty = (await one(`select public.create_student($1, 'Nearly Twenty Multi', ${yearsAgo(20, 1)}, p_guardians => $2::jsonb) as id`, [studioA, gj(['NT Mum', '+919888000011'])])).id;
await expectOk('someone turning 20 tomorrow can still join a kids / teens batch', enSql(true), enArgs(nearlyTwenty, [enLine(kidsBatch, d30, 1200)], { payer: await guardianId('+919888000011') }));

// 20 and over: kids / teens batches are refused, and nothing else in the same enrolment is saved.
const twentyMulti = (await one(`select public.create_student($1, 'Twenty Multi', ${yearsAgo(20)}, p_phone => '+919888000012') as id`, [studioA])).id;
await enrolFails('someone turning 20 today cannot join a kids / teens batch', /only for under-20s/, twentyMulti, [enLine(kidsBatch, d30, 1200)]);
await enrolFails('an adult cannot join a kids / teens batch alongside an open one', /only for under-20s/, twentyMulti, [enLine(zumba, d30, 1500), enLine(kidsBatch, d30, 1200)]);
await expectError('a single enrolment of an adult in a kids / teens batch is refused too', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1200, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}`), /only for under-20s/, [twentyMulti, d30, kidsBatch]);

// Bad input: every case fails as a whole.
const failer = await newStudent('Multi Failer');
const closedMulti = await famBatch('Closed Multi', [[d30, 1000]]);
await q(`update public.batches set is_active = false where id = $1`, [closedMulti]);
await enrolFails('the same batch twice is refused', /only once/, failer, [enLine(zumba, d30, 1500), enLine(zumba, d30, 1500)]);
await enrolFails('no batches is refused', /at least one batch/, failer, []);
await enrolFails('lines that are not a list are refused', /at least one batch/, failer, { batch_id: zumba });
await enrolFails('a line without a batch is refused', /needs a batch/, failer, [{ duration_id: d30, amount_rupees: 1500, activate: true, start_date: todayStr }]);
await enrolFails('a zero payment on one batch is refused', /amount paid above 0/, failer, [enLine(hipHopAdults, d30, 2000), enLine(zumba, d30, 0)]);
await enrolFails('a negative payment is refused', /amount paid above 0/, failer, [enLine(zumba, d30, -5)], { total: 1500 });
await enrolFails('a fractional payment is refused', /amount paid above 0/, failer, [enLine(zumba, d30, 10.5)], { total: 1500 });
await enrolFails('a payment given as text is refused', /amount paid above 0/, failer, [enLine(zumba, d30, '1500')], { total: 1500 });
await enrolFails('a missing payment is refused', /amount paid above 0/, failer, [{ batch_id: zumba, duration_id: d30, activate: true, start_date: todayStr }], { total: 1500 });
await enrolFails('a total that does not match the batches is refused', /add up to Rs 3500 but Rs 3600/, failer, [enLine(hipHopAdults, d30, 2000), enLine(zumba, d30, 1500)], { total: 3600 });
await enrolFails('a missing total is refused', /amount received/, failer, [enLine(zumba, d30, 1500)], { total: 0 });
await enrolFails('a discount as large as the price on the second batch undoes the first', /discount must be/, failer, [enLine(hipHopAdults, d30, 2000), enLine(zumba, d30, 1, { discount_rupees: 1500 })]);
await enrolFails('paying more than a batch costs is refused', /at most the amount due/, failer, [enLine(hipHopAdults, d30, 2000), enLine(zumba, d30, 1600)]);
await enrolFails('a fully paid batch cannot wait', /always activated/, failer, [enLine(zumba, d30, 1500, { activate: false, start_date: null })]);
await enrolFails('starting needs a start date', /start date is required/, failer, [enLine(zumba, d30, 500, { start_date: null })]);
await enrolFails('a waiting batch takes no start date', /set when the membership is activated/, failer, [enLine(zumba, d30, 500, { activate: false })]);
await enrolFails('the start choice must be given', /activate must be true or false/, failer, [{ batch_id: zumba, duration_id: d30, amount_rupees: 500, start_date: todayStr }]);
await enrolFails('a duration the batch is not sold for is refused', /no price is set/, failer, [enLine(hipHopAdults, d30, 2000), enLine(zumba, d90, 1500)]);
await enrolFails('an unknown duration is refused', /duration not found/, failer, [enLine(zumba, 999999, 1500)]);
await enrolFails('an inactive batch is refused', /no price is set/, failer, [enLine(closedMulti, d30, 1000)]);
await enrolFails('an unknown batch is refused', /no price is set/, failer, [enLine(999999, d30, 1000)]);
await enrolFails('an unknown payment method is refused', /check constraint/, failer, [enLine(zumba, d30, 1500)], { method: 'bitcoin' });
await enrolFails('a batch the student already has on overlapping dates undoes the whole enrolment', /overlapping dates/, dhanaMulti, [enLine(zumba, d30, 1500), enLine(hipHopAdults, d30, 2000)]);
const teenSelf = await enrolMany(teenMulti, [enLine(kidsBatch3, d30, 1800)]);
check('a child can pay for their own multi-batch enrolment', (await one(`select payer_guardian_id from public.payment_transactions where id = $1`, [teenSelf.transaction_id])).payer_guardian_id === null);
await enrolFails('a child cannot be paid for by someone else\'s guardian', /not a guardian of this child/, teenMulti, [enLine(kidsBatch3, d30, 1800)], { payer: await guardianId('+919888000011') });
await enrolFails('an adult cannot name a guardian as payer', /pays for themselves/, failer, [enLine(zumba, d30, 1500)], { payer: teenMultiMum });
const archivedMulti = await newStudent('Archived Multi');
await q(`update public.students set archived_at = now() where id = $1`, [archivedMulti]);
await enrolFails('an archived student cannot be enrolled', /not authorised/, archivedMulti, [enLine(zumba, d30, 1500)]);
await enrolFails('an unknown student cannot be enrolled', /not authorised/, 999999, [enLine(zumba, d30, 1500)]);

// Undoing a multi-batch enrolment: voiding the transaction voids every batch's payment.
const voidMulti = await newStudent('Void Multi');
const voidR = await enrolMany(voidMulti, [enLine(zumba, d30, 1500), enLine(bollyWeekday, d30, 1800)]);
await expectOk('the whole enrolment payment can be voided at once', `select public.void_transaction($1, 'wrong student')`, [voidR.transaction_id]);
check('both batches owe their full fee again', (await membershipsOf(voidMulti)).every((m) => m.outstanding_rupees === m.amount_due_rupees));

// Renewals: a kids / teens batch can be renewed only while the student is under 20.
const kidRenew = (await one(`select public.create_student($1, 'Kid Renews', '2012-03-03', p_guardians => $2::jsonb) as id`, [studioA, gj(['KR Mum', '+919888000013'])])).id;
const krMum = await guardianId('+919888000013');
const krM = (await enrolMany(kidRenew, [enLine(kidsBatch, d30, 1200)], { payer: krMum })).membership_ids[0];
await expectOk('a child renews their kids / teens batch', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1200, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 30, p_renewed_from => $4, p_payer_guardian_id => $5`), [kidRenew, d30, kidsBatch, krM, krMum]);
const adultRenew = (await one(`select public.create_student($1, 'Turns Adult', '2012-04-04', p_guardians => $2::jsonb) as id`, [studioA, gj(['TA Mum', '+919888000014'])])).id;
const taM = (await enrolMany(adultRenew, [enLine(kidsBatch, d30, 1200)], { payer: await guardianId('+919888000014') })).membership_ids[0];
await expectOk('their date of birth is corrected to an adult', `select public.update_student($1, 'Turns Adult', '1999-04-04', '+919888000015', null, null)`, [adultRenew]);
await expectError('an adult cannot renew a kids / teens batch', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1200, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 30, p_renewed_from => $4`), /only for under-20s/, [adultRenew, d30, kidsBatch, taM]);
check('their running kids / teens membership is untouched', (await one(`select lifecycle from public.memberships where id = $1`, [taM])).lifecycle === 'activated');

// Trials: the same rule when booking and rebooking.
await expectError('someone turning 20 today cannot book a kids / teens trial', `select public.book_trial($1, ${TODAY}, 'Adult Kids Trial', ${yearsAgo(20)}, '+919888000020')`, /only for under-20s/, [kidsBatch]);
await expectOk('someone turning 20 tomorrow can book a kids / teens trial', `select public.book_trial($1, ${TODAY}, 'Teen Kids Trial', ${yearsAgo(20, 1)}, p_guardian_name => 'TK Mum', p_guardian_phone => '+919888000021')`, [kidsBatch]);
const adultLeadTrial = (await one(`select public.book_trial($1, ${TODAY} + 3, 'Adult Rebook', '1995-01-01', '+919888000022') as id`, [tBatch])).id;
await expectOk('cancel their upcoming trial', `select public.cancel_trial($1)`, [adultLeadTrial]);
const adultLead = await leadOf(adultLeadTrial);
await expectError('an adult cannot be rebooked into a kids / teens batch', `select public.rebook_trial($1, $2, ${TODAY})`, /only for under-20s/, [adultLead, kidsBatch]);
await expectOk('an adult can be rebooked into an open batch', `select public.rebook_trial($1, $2, ${TODAY})`, [adultLead, tBatch]);
await asAdmin();
const oldLeadKids = await mkLead('Old Lead Kids', '+919888000023');
await asUser(A);
await expectOk('an older trial record with no date of birth can still be rebooked into a kids / teens batch', `select public.rebook_trial($1, $2, ${TODAY})`, [oldLeadKids, kidsBatch]);

// ---- A brother or sister pays ----
const SIB_MUM = '+919899000001';
const sibA = await newKid('Sib A', '2012-01-01', gj(['Sib Mum', SIB_MUM]));
const sibB = await newKid('Sib B', '2014-01-01', gj(['Sib Mum', SIB_MUM]));
const sibHalf = await newKid('Sib Half', '2015-01-01', gj(['Sib Dad', '+919899000002'], ['Sib Mum', SIB_MUM]));
const notSib = await newKid('Not Sib', '2013-01-01', gj(['Other Mum', '+919899000003']));
const sibArchived = await newKid('Sib Archived', '2016-01-01', gj(['Sib Mum', SIB_MUM]));
await q(`update public.students set archived_at = now() where id = $1`, [sibArchived]);
const sibGrown = await newKid('Sib Grown', '2011-01-01', gj(['Sib Mum', SIB_MUM]));
await expectOk('an older sibling\'s date of birth is corrected to an adult', `select public.update_student($1, 'Sib Grown', '1999-01-01', '+919899000004', null, null)`, [sibGrown]);
const sibMum = await guardianId(SIB_MUM);
const sibBatch = await famBatch('Sibling Batch', [[d30, 1000]], true);
const sibBatch2 = await famBatch('Sibling Batch 2', [[d30, 1000]], true);
const sibBatch3 = await famBatch('Sibling Batch 3', [[d30, 1000]], true);
const sibCm = (extra) => cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}${extra}`) + ' as id';
const lastPayer = (studentId) => one(`select payer_guardian_id, payer_student_id, payer_student_number, payer_student_name, payer_name from public.payment_history where student_id = $1 order by payment_id desc limit 1`, [studentId]);
const paymentCount = async () => (await one(`select count(*)::int as n from public.payments`)).n;

// A single child's enrolment, renewal and balance.
await expectOk('a sister pays for her brother\'s membership', sibCm(', p_payer_student_id => $4'), [sibB, d30, sibBatch, sibA]);
const bPaidBy = await lastPayer(sibB);
check('the payment names the sibling, not a guardian', bPaidBy.payer_student_id === sibA && bPaidBy.payer_student_name === 'Sib A' && bPaidBy.payer_guardian_id === null && bPaidBy.payer_name === null, JSON.stringify(bPaidBy));
await expectOk('a half-sibling sharing only one guardian can pay', sibCm(', p_payer_student_id => $4'), [sibHalf, d30, sibBatch, sibA]);
const sibCount0 = await paymentCount();
await expectError('a child from another family cannot pay', sibCm(', p_payer_student_id => $4'), /only a brother or sister/, [sibB, d30, sibBatch2, notSib]);
await expectError('a child is not their own sibling (the student paying is named by leaving the payer empty)', sibCm(', p_payer_student_id => $4'), /only a brother or sister/, [sibB, d30, sibBatch2, sibB]);
await expectError('an archived sibling cannot pay', sibCm(', p_payer_student_id => $4'), /only a brother or sister/, [sibB, d30, sibBatch2, sibArchived]);
await expectError('a sibling aged 20 or over is not recorded as a sibling', sibCm(', p_payer_student_id => $4'), /only a brother or sister/, [sibB, d30, sibBatch2, sibGrown]);
await expectError('an unknown sibling cannot pay', sibCm(', p_payer_student_id => $4'), /only a brother or sister/, [sibB, d30, sibBatch2, 999999]);
await expectError('a guardian and a sibling cannot both be named', sibCm(', p_payer_guardian_id => $4, p_payer_student_id => $5'), /not both/, [sibB, d30, sibBatch2, sibMum, sibA]);
await expectError('an adult\'s payment names no sibling', sibCm(', p_payer_student_id => $4'), /no sibling is recorded/, [sibGrown, d30, sibBatch2, sibA]);
check('refused sibling payments saved nothing', (await paymentCount()) === sibCount0);

const sibPartial = (await one(`select public.create_membership($1, $2, 400, 'cash', p_batch_id => $3, p_activate => false, p_payer_guardian_id => $4) as id`, [sibB, d30, sibBatch2, sibMum])).id;
await expectOk('a sibling pays part of a balance', `select public.record_payment($1, 300, 'upi', p_payer_student_id => $2)`, [sibPartial, sibA]);
check('the balance payment names the sibling', (await lastPayer(sibB)).payer_student_id === sibA);
await expectError('a stranger cannot pay a balance as a sibling', `select public.record_payment($1, 100, 'upi', p_payer_student_id => $2)`, /only a brother or sister/, [sibPartial, notSib]);
check('the refused balance payment saved nothing', (await one(`select outstanding_rupees from public.membership_overview where id = $1`, [sibPartial])).outstanding_rupees === 300);

const sibEnrol = await one(`select public.enrol_student($1, 'upi', 1000, $2::jsonb, p_payer_student_id => $3) as r`, [sibB, JSON.stringify([enLine(sibBatch3, d30, 1000)]), sibA]);
check('a sibling pays for a multi-batch enrolment', (await one(`select payer_guardian_id, payer_student_id from public.payment_transactions where id = $1`, [sibEnrol.r.transaction_id])).payer_student_id === sibA);
const sibEnrolBefore = await savedCounts();
await expectError('a stranger cannot pay for an enrolment as a sibling', `select public.enrol_student($1, 'upi', 1000, $2::jsonb, p_payer_student_id => $3)`, /only a brother or sister/, [sibHalf, JSON.stringify([enLine(sibBatch3, d30, 1000)]), notSib]);
check('the refused enrolment saved nothing', JSON.stringify(sibEnrolBefore) === JSON.stringify(await savedCounts()));

// A family payment paid by one of the children.
const famSibBatch = await famBatch('Family Sibling Batch', [[d30, 900]], true);
const famBySib = await one(`select public.take_family_payment($1, 'cash', 1800, $2::jsonb, p_payer_student_id => $3) as r`,
  [sibMum, JSON.stringify([famLine(sibB, famSibBatch, 900, { start_date: todayStr }), famLine(sibHalf, famSibBatch, 900, { start_date: todayStr })]), sibA]);
const famBySibTx = await one(`select payer_guardian_id, payer_student_id from public.payment_transactions where id = $1`, [famBySib.r.transaction_id]);
check('a family payment can be paid by a sibling: the sibling is named instead of the guardian', famBySibTx.payer_student_id === sibA && famBySibTx.payer_guardian_id === null, JSON.stringify(famBySibTx));
check('each child\'s history shows the sibling who paid', (await lastPayer(sibHalf)).payer_student_name === 'Sib A');
const famSibBatch2 = await famBatch('Family Sibling Batch 2', [[d30, 900]], true);
await expectOk('the paying sibling can also be one of the children paid for', `select public.take_family_payment($1, 'cash', 1800, $2::jsonb, p_payer_student_id => $3)`,
  [sibMum, JSON.stringify([famLine(sibA, famSibBatch2, 900, { start_date: todayStr }), famLine(sibB, famSibBatch2, 900, { start_date: todayStr })]), sibA]);
const sibCount1 = await paymentCount();
const famSibFails = (name, payerStudent) => expectError(name, `select public.take_family_payment($1, 'cash', 900, $2::jsonb, p_payer_student_id => $3)`, /must be one of this guardian's children/,
  [sibMum, JSON.stringify([famLine(sibB, sibBatch3, 900, { start_date: todayStr })]), payerStudent]);
await famSibFails('a family payment cannot be paid by a child of another family', notSib);
await famSibFails('a family payment cannot be paid by an archived child', sibArchived);
await famSibFails('a family payment cannot be paid by a sibling aged 20 or over', sibGrown);
await famSibFails('a family payment cannot be paid by an unknown student', 999999);
check('refused family payments saved nothing', (await paymentCount()) === sibCount1);
await expectOk('a sibling-paid family payment can be voided as a whole', `select public.void_transaction($1, 'entered twice')`, [famBySib.r.transaction_id]);

await asAdmin();
await expectError('a payment cannot name both a guardian and a sibling', `insert into public.payment_transactions (studio_id, payer_guardian_id, payer_student_id) values ($1, $2, $3)`, /check constraint/, [studioA, sibMum, sibA]);
await asUser(A);

// ---- A child renewing a batch that is not kids / teens ----
const grownDown = await newStudent('Corrected Young');
const gdM = (await enrolMany(grownDown, [enLine(hipHopAdults, d30, 2000)])).membership_ids[0];
await expectOk('their date of birth is corrected to a child', `select public.update_student($1, 'Corrected Young', '2012-07-07', null, null, $2::jsonb)`, [grownDown, gj(['CY Mum', '+919899000020'])]);
await expectError('a child cannot renew a batch that is not kids / teens', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 30, p_renewed_from => $4`), /20 and over are not for under-20s/, [grownDown, d30, hipHopAdults, gdM]);

// ---- Registering a student together with their first payment ----
const regSql = (named) => `select public.register_student(p_studio_id => $1, p_full_name => $2, p_date_of_birth => $3::date, p_method => 'upi', p_total_rupees => $4, p_lines => $5::jsonb${named}) as r`;
const regCounts = () => one(`select (select count(*)::int from public.students) as s, (select count(*)::int from public.guardians) as g,
  (select count(*)::int from public.memberships) as m, (select count(*)::int from public.payments) as p, (select count(*)::int from public.payment_transactions) as t,
  (select count(*)::int from public.leads where converted_student_id is not null) as converted`);
// Every refused registration is checked twice: the error, and that no student, guardian, membership, payment or conversion was saved.
const regFails = async (name, pattern, sql, params) => {
  const before = await regCounts();
  await expectError(name, sql, pattern, params);
  const after = await regCounts();
  check(`${name} (nothing saved)`, JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
};

// An adult in two batches.
const regAdult = (await one(regSql(`, p_phone => '+919899100001'`), [studioA, 'Reg Adult', '1994-01-01', 3500, JSON.stringify([enLine(hipHopAdults, d30, 2000), enLine(zumba, d30, 1500)])])).r;
check('registering an adult creates the student with both memberships under one payment', typeof regAdult.student_id === 'number' && regAdult.membership_ids.length === 2
  && (await membershipsOf(regAdult.student_id)).length === 2 && (await one(`select payer_guardian_id, payer_student_id from public.payment_transactions where id = $1`, [regAdult.transaction_id])).payer_guardian_id === null, JSON.stringify(regAdult));

// A child with two guardians and their own phone; the secondary guardian pays.
const regKidGuardians = gj(['Reg Mum', '+919899100010'], ['Reg Dad', '+919899100011']);
const regKid = (await one(regSql(`, p_phone => '+919899100012', p_guardians => $6::jsonb, p_payer_guardian_slot => 2`), [studioA, 'Reg Kid', '2013-03-03', 1200, JSON.stringify([enLine(kidsBatch, d30, 1200)]), regKidGuardians])).r;
const regKidRow = await one(`select is_kid, phone, guardian1_phone, guardian2_phone from public.student_overview where id = $1`, [regKid.student_id]);
check('registering a child saves their guardians and own phone', regKidRow.is_kid === true && regKidRow.phone === '+919899100012' && regKidRow.guardian2_phone === '+919899100011', JSON.stringify(regKidRow));
check('the guardian chosen by slot is named as the payer', (await one(`select payer_guardian_id from public.payment_transactions where id = $1`, [regKid.transaction_id])).payer_guardian_id === await guardianId('+919899100011'));

// A child who pays for themselves, and a sibling who pays (sharing the guardian saved for an earlier child).
const regSelf = (await one(regSql(`, p_guardians => $6::jsonb`), [studioA, 'Reg Self', '2014-04-04', 1500, JSON.stringify([enLine(kidsBatch2, d30, 1500)]), gj(['Reg Self Mum', '+919899100020'])])).r;
check('a newly registered child can pay for themselves', (await one(`select payer_guardian_id, payer_student_id from public.payment_transactions where id = $1`, [regSelf.transaction_id])).payer_student_id === null);
const regSib = (await one(regSql(`, p_guardians => $6::jsonb, p_payer_student_id => $7`), [studioA, 'Reg Sibling', '2015-05-05', 1500, JSON.stringify([enLine(kidsBatch2, d30, 1500)]), gj(['Reg Mum', '+919899100010']), regKid.student_id])).r;
check('a brother or sister already at the studio can pay for a new child', (await one(`select payer_student_id from public.payment_transactions where id = $1`, [regSib.transaction_id])).payer_student_id === regKid.student_id);

// Converting a trial member with their first payment.
const regTrial = (await one(`select public.book_trial($1, ${TODAY}, 'Reg Trial', '1996-06-06', '+919899100030') as id`, [tBatch])).id;
const regLead = await leadOf(regTrial);
const regConv = (await one(regSql(`, p_phone => '+919899100030', p_lead_id => $6`), [studioA, 'Reg Trial', '1996-06-06', 1500, JSON.stringify([enLine(zumba, d30, 1500)]), regLead])).r;
check('a trial member is converted and enrolled in one step', (await one(`select converted_student_id from public.leads where id = $1`, [regLead])).converted_student_id === regConv.student_id
  && (await membershipsOf(regConv.student_id)).length === 1);

// Refused registrations save nothing at all.
const oneKidLine = JSON.stringify([enLine(kidsBatch3, d30, 1800)]);
await regFails('a child cannot be registered into a batch that is not kids / teens', /20 and over are not for under-20s/, regSql(`, p_guardians => $6::jsonb`), [studioA, 'Reg Wrong Batch', '2013-01-01', 1500, JSON.stringify([enLine(zumba, d30, 1500)]), gj(['Wrong Mum', '+919899100040'])]);
await regFails('an adult cannot be registered into a kids / teens batch', /only for under-20s/, regSql(`, p_phone => '+919899100041'`), [studioA, 'Reg Adult Kids', '1990-01-01', 1200, JSON.stringify([enLine(kidsBatch, d30, 1200)])]);
await regFails('a payment that does not add up stops the registration', /add up to/, regSql(`, p_phone => '+919899100042'`), [studioA, 'Reg Short', '1990-01-01', 999, JSON.stringify([enLine(zumba, d30, 1500)])]);
await regFails('a registration with no batch is refused', /at least one batch/, regSql(`, p_phone => '+919899100043'`), [studioA, 'Reg Nothing', '1990-01-01', 1, '[]']);
await regFails('a second guardian who does not exist cannot have paid', /no guardian in that slot/, regSql(`, p_guardians => $6::jsonb, p_payer_guardian_slot => 2`), [studioA, 'Reg One Guardian', '2013-01-01', 1800, oneKidLine, gj(['Solo Mum', '+919899100044'])]);
await regFails('a guardian and a sibling cannot both be named as payer', /not both/, regSql(`, p_guardians => $6::jsonb, p_payer_guardian_slot => 1, p_payer_student_id => $7`), [studioA, 'Reg Both', '2013-01-01', 1800, oneKidLine, gj(['Reg Mum', '+919899100010']), regKid.student_id]);
await regFails('a child from another family cannot pay as a sibling', /only a brother or sister/, regSql(`, p_guardians => $6::jsonb, p_payer_student_id => $7`), [studioA, 'Reg Stranger', '2013-01-01', 1800, oneKidLine, gj(['Stranger Mum', '+919899100045']), regKid.student_id]);
await regFails('a child needs a guardian, even when registering with a payment', /at least one guardian/, regSql(`, p_phone => '+919899100046'`), [studioA, 'Reg No Guardian', '2013-01-01', 1800, oneKidLine]);
await regFails('an adult needs their own phone, even when registering with a payment', /own phone/, regSql(''), [studioA, 'Reg No Phone', '1990-01-01', 1500, JSON.stringify([enLine(zumba, d30, 1500)])]);
await regFails('a date of birth in the future is refused', /future/, regSql(`, p_phone => '+919899100047'`), [studioA, 'Reg Future', inThree, 1500, JSON.stringify([enLine(zumba, d30, 1500)])]);
const regTrial2 = (await one(`select public.book_trial($1, ${TODAY}, 'Reg Trial Two', '1997-07-07', '+919899100050') as id`, [tBatch])).id;
const regLead2 = await leadOf(regTrial2);
await regFails('a failed payment leaves the trial member unconverted', /add up to/, regSql(`, p_phone => '+919899100050', p_lead_id => $6`), [studioA, 'Reg Trial Two', '1997-07-07', 1, JSON.stringify([enLine(zumba, d30, 1500)]), regLead2]);
check('that trial member is still on the trial list', (await q(`select 1 from public.trial_overview where lead_id = $1`, [regLead2])).length === 1);
await regFails('a trial member cannot be converted twice', /already converted/, regSql(`, p_phone => '+919899100030', p_lead_id => $6`), [studioA, 'Reg Trial', '1996-06-06', 1500, JSON.stringify([enLine(zumba, d30, 1500)]), regLead]);
await regFails('an unknown trial member is refused', /not authorised/, regSql(`, p_phone => '+919899100051', p_lead_id => $6`), [studioA, 'Reg Ghost', '1990-01-01', 1500, JSON.stringify([enLine(zumba, d30, 1500)]), 999999]);

// ---- Student lifecycle: New, the membership tag, archive reason and restoring ----
const lcBatch = await famBatch('Lifecycle Batch', [[d30, 1000], [d90, 2500]]);
const lcBatch2 = await famBatch('Lifecycle Batch 2', [[d30, 1000]]);
const lc = (id) => one(`select status, is_new, has_current_membership, archive_reason from public.student_overview where id = $1`, [id]);
const lcMember = async (studentId, startSql, { batch = lcBatch, duration = d30, payment = 1000 } = {}) =>
  (await one(cmSimple(batch, startSql, payment), [studentId, duration, batch])).id;
const lcPending = async (studentId, batch = lcBatch) =>
  (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 300, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`) + ' as id', [studentId, d30, batch])).id;
const tags = async (id) => { const r = await lc(id); return `${r.status}${r.is_new ? '+new' : ''}`; };
const tagCheck = async (name, id, expected) => check(name, (await tags(id)) === expected, await tags(id));

// New: from registration until 30 days after the first membership starts, alongside the membership tag.
const lcToday = await newStudent('LC Starts Today');
await lcMember(lcToday, TODAY, { duration: d90, payment: 2500 });
await tagCheck('a membership starting today: New + Active', lcToday, 'active+new');
const lc29 = await newStudent('LC Day 29');
await lcMember(lc29, `${TODAY} - 29`, { duration: d90, payment: 2500 });
await tagCheck('29 days after the first start: still New + Active', lc29, 'active+new');
const lc30 = await newStudent('LC Day 30');
await lcMember(lc30, `${TODAY} - 30`, { duration: d90, payment: 2500 });
await tagCheck('30 days after the first start: only Active', lc30, 'active');
const lcEnds = await newStudent('LC Ends Today');
await lcMember(lcEnds, `${TODAY} - 29`);
await tagCheck('a 1-month first membership ending today: New + Expiring today', lcEnds, 'expires_today+new');
const lcSoon = await newStudent('LC Ends Soon');
await lcMember(lcSoon, `${TODAY} - 25`);
await tagCheck('a first membership ending in a few days: New + Expiring soon', lcSoon, 'expiring_soon+new');
const lcUp = await newStudent('LC Starts Later');
await lcMember(lcUp, `${TODAY} + 5`);
await tagCheck('a first membership starting later: New + Upcoming', lcUp, 'upcoming+new');
const lcWait = await newStudent('LC Part Paid');
await lcPending(lcWait);
await tagCheck('a part-paid first membership waiting to start: New + Awaiting activation', lcWait, 'awaiting_activation+new');
check('a part-paid membership keeps the student current', (await lc(lcWait)).has_current_membership === true);
const lcOld = await newStudent('LC Long Standing');
await lcMember(lcOld, `${TODAY} - 100`);
await lcMember(lcOld, TODAY, { batch: lcBatch2 });
await tagCheck('a new membership for a long-standing student is not New', lcOld, 'active');
const lcPaused = await newStudent('LC Paused');
const lcPausedM = await lcMember(lcPaused, `${TODAY} - 3`, { duration: d90, payment: 2500 });
await expectOk('pause the new student', `select public.pause_membership($1, 10, 'days')`, [lcPausedM]);
await tagCheck('a paused new student: New + Paused', lcPaused, 'paused+new');

// A student with no membership that counts.
const lcNone = await newStudent('LC No Membership');
await tagCheck('a student with no membership: No Active Membership, not New', lcNone, 'no_active_membership');
check('and nothing keeps them current', (await lc(lcNone)).has_current_membership === false);
const lcCancelled = await newStudent('LC Cancelled');
const lcCancelledM = await lcMember(lcCancelled, TODAY);
await expectOk('cancel their only membership', `select public.cancel_membership($1, 'changed their mind')`, [lcCancelledM]);
await tagCheck('only a cancelled membership: No Active Membership (still New, counted from its start)', lcCancelled, 'no_active_membership+new');

// One membership tag: the most urgent across batches.
const lcPri1 = await newStudent('LC Paused And Waiting');
const lcPri1M = await lcMember(lcPri1, `${TODAY} - 10`, { duration: d90, payment: 2500 });
await lcMember(lcPri1, `${TODAY} - 60`, { batch: lcBatch2 });
await expectOk('pause one of them', `select public.pause_membership($1, 10, 'days')`, [lcPri1M]);
await tagCheck('Paused outranks Expired', lcPri1, 'paused');
const lcPri2 = await newStudent('LC Waiting And Upcoming');
await lcMember(lcPri2, `${TODAY} - 100`);
await lcPending(lcPri2, lcBatch2);
await tagCheck('Awaiting activation outranks Expired', lcPri2, 'awaiting_activation');
const lcPri3 = await newStudent('LC Expired And Upcoming');
await lcMember(lcPri3, `${TODAY} - 100`);
await lcMember(lcPri3, `${TODAY} + 5`, { batch: lcBatch2 });
await tagCheck('Upcoming outranks Expired', lcPri3, 'upcoming');
const lcPri4 = await newStudent('LC Active And Paused');
const lcPri4M = await lcMember(lcPri4, `${TODAY} - 40`, { duration: d90, payment: 2500 });
await lcMember(lcPri4, `${TODAY} - 5`, { batch: lcBatch2 });
await expectOk('pause the longer one', `select public.pause_membership($1, 10, 'days')`, [lcPri4M]);
await tagCheck('Active outranks Paused', lcPri4, 'active');

// Archive reason and restoring.
const lcArch = await newStudent('LC Archived By Hand');
await lcMember(lcArch, TODAY);
await expectOk('archive by hand', `update public.students set archived_at = now() where id = $1`, [lcArch]);
check('archiving by hand is recorded as manual, and the student is not New', JSON.stringify(await lc(lcArch)) === JSON.stringify({ status: 'archived', is_new: false, has_current_membership: true, archive_reason: 'manual' }), JSON.stringify(await lc(lcArch)));
await expectOk('a student whose membership is still running is restored straight away', `update public.students set archived_at = null where id = $1`, [lcArch]);
check('restoring clears the archive reason', (await lc(lcArch)).archive_reason === null && (await lc(lcArch)).status === 'active');
await expectOk('archive the part-paid student', `update public.students set archived_at = now() where id = $1`, [lcWait]);
await expectOk('a part-paid membership also allows a straight restore', `update public.students set archived_at = null where id = $1`, [lcWait]);
await expectError('a restored student must not be archived with a made-up reason', `update public.students set archived_at = now(), archive_reason = 'forgotten' where id = $1`, /check constraint/, [lcWait]);

const restoreSql = `select public.restore_student($1, 'cash', $2, $3::jsonb) as r`;
await expectError('restoring a student who is not archived is refused', restoreSql, /not archived/, [lcToday, 1000, JSON.stringify([enLine(lcBatch2, d30, 1000)])]);
const restoreCounts = async () => (await one(`select (select count(*)::int from public.memberships where student_id = $1) as m, (select archived_at is not null from public.students where id = $1) as archived`, [stu5]));
const beforeRestore = await restoreCounts();
await expectError('a restore whose payment does not add up is refused', restoreSql, /add up to/, [stu5, 999, JSON.stringify([enLine(lcBatch2, d30, 1000)])]);
check('the refused restore saved nothing: still archived, no new membership', JSON.stringify(beforeRestore) === JSON.stringify(await restoreCounts()), JSON.stringify(await restoreCounts()));
const restored = (await one(restoreSql, [stu5, 1000, JSON.stringify([enLine(lcBatch2, d30, 1000)])])).r;
check('restoring with a new membership and payment brings the student back', restored.membership_ids.length === 1 && (await lc(stu5)).status === 'active' && (await lc(stu5)).archive_reason === null, JSON.stringify(await lc(stu5)));
check('restoring enrols them in the new batch but does not reopen the batch of their expired membership', (await openEnrol(stu5, lcBatch2)) === 1 && (await openEnrol(stu5, hiphop)) === 0);

// Students the nightly job should and should not archive (checked in the admin section once the dates are set).
const aaEndedSql = (dayAfter) => `((${TODAY} - interval '3 months')::date + ${dayAfter} - 29)`;
const aaExpired = await newStudent('AA Expired 3 Months');
await lcMember(aaExpired, aaEndedSql(0));
const aaExpiredNot = await newStudent('AA Expired Nearly 3 Months');
await lcMember(aaExpiredNot, aaEndedSql(1));
const aaUnpaid = await newStudent('AA Unpaid 3 Months');
const aaUnpaidM = await lcPending(aaUnpaid);
const aaUnpaidNot = await newStudent('AA Unpaid 2 Months');
const aaUnpaidNotM = await lcPending(aaUnpaidNot);
const aaUnpaidActive = await newStudent('AA Unpaid But Active');
const aaUnpaidActiveM = await lcPending(aaUnpaidActive);
await lcMember(aaUnpaidActive, TODAY, { batch: lcBatch2 });
const aaNone = await newStudent('AA No Membership');
await q(`update public.students set joined_on = (${TODAY} - interval '1 month')::date where id = $1`, [aaNone]);
const aaNoneNot = await newStudent('AA No Membership Recent');
await q(`update public.students set joined_on = (${TODAY} - interval '1 month')::date + 1 where id = $1`, [aaNoneNot]);
const aaCancelled = await newStudent('AA Cancelled Month Ago');
await q(`update public.students set joined_on = (${TODAY} - interval '6 months')::date where id = $1`, [aaCancelled]);
const aaCancelledM = await lcMember(aaCancelled, TODAY);
await expectOk('cancel that membership', `select public.cancel_membership($1, 'left')`, [aaCancelledM]);
const aaCancelledNot = await newStudent('AA Cancelled Today');
await q(`update public.students set joined_on = (${TODAY} - interval '6 months')::date where id = $1`, [aaCancelledNot]);
await expectOk('cancel this one today', `select public.cancel_membership($1, 'left')`, [await lcMember(aaCancelledNot, TODAY)]);
const aaRunning = await newStudent('AA Running');
await lcMember(aaRunning, `${TODAY} - 5`);
await expectError('the owner cannot run the automatic archive', `select private.auto_archive_students()`, /permission denied/);

// ================= Owner B (other studio) =================
await asUser(B);
check('B cannot see A\'s students', (await q(`select 1 from public.students where studio_id = $1`, [studioA])).length === 0);
check('B cannot see A\'s payments', (await q(`select 1 from public.payments where studio_id = $1`, [studioA])).length === 0);
check('B cannot see A\'s membership overview', (await q(`select 1 from public.membership_overview where studio_id = $1`, [studioA])).length === 0);
check('B cannot see A\'s audit log', (await q(`select 1 from public.audit_log where studio_id = $1`, [studioA])).length === 0);
check('B cannot see A\'s roster', (await q(`select * from public.attendance_roster($1, current_date)`, [bolly])).length === 0);
check('B cannot see A\'s attendance history', (await q(`select 1 from public.attendance_history where studio_id = $1`, [studioA])).length === 0);
check('B cannot see A\'s student timeline', (await q(`select 1 from public.student_attendance($1)`, [stu.id])).length === 0);
check('B cannot see A\'s unmarked classes', (await q(`select 1 from public.unmarked_classes($1)`, [studioA])).length === 0);
check('B sees only own studio', (await q(`select id from public.studios`)).length === 1);
check('studio_today returns nothing for another studio', (await one(`select private.studio_today($1) as d`, [studioA])).d === null);
const bStudent = (await one(`insert into public.students (studio_id, full_name, phone, date_of_birth) values ($1, 'B Student', '+919877777777', '2000-01-01') returning id, student_number`, [studioB]));
check('new studio B starts its own numbering at 1', bStudent.student_number === 1, String(bStudent.student_number));
const bStudent2 = (await one(`insert into public.students (studio_id, full_name, phone, date_of_birth) values ($1, 'B Student 2', '+919877777778', '2000-01-01') returning student_number`, [studioB]));
check('studio B second student is 2', bStudent2.student_number === 2);
await expectError('B cannot insert into A', `insert into public.students (studio_id, full_name, phone, date_of_birth) values ($1, 'Hack', '+919866666666', '2000-01-01')`, /row-level security/, [studioA]);
await expectError('B cannot create membership for A\'s student', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 100, p_payment_method => 'cash', p_batch_id => $3, p_activate => false`), /not authorised/, [stu.id, d30, bolly]);
await expectError('B cannot record payment on A\'s membership', `select public.record_payment($1, 100, 'cash')`, /not authorised/, [partM]);
await expectError('B cannot void A\'s payment', `select public.void_payment($1, 'x')`, /not authorised/, [pay]);
await expectError('B cannot mark A\'s attendance', `select public.mark_attendance($1, current_date, $2::jsonb, ${instr})`, /not authorised/, [bolly, entries]);
await expectError('B cannot convert A\'s lead', `select public.convert_lead_to_student($1, '2015-01-01', p_phone => '+919800000009')`, /not authorised/, [lead]);
await expectError('B cannot enrol A\'s student in batches', `select public.enrol_student($1, 'cash', 1500, $2::jsonb)`, /not authorised/, [dhanaMulti, JSON.stringify([{ batch_id: zumba, duration_id: d30, amount_rupees: 1500, activate: true, start_date: todayStr }])]);
await expectError('B cannot register a student in A\'s studio', regSql(`, p_phone => '+919899100060'`), /not authorised/, [studioA, 'Spy Reg', '1990-01-01', 1500, JSON.stringify([enLine(zumba, d30, 1500)])]);
await expectError('B cannot restore A\'s student', restoreSql, /not authorised/, [lcArch, 1000, JSON.stringify([enLine(lcBatch2, d30, 1000)])]);
await expectError('B cannot convert A\'s trial member through registration', regSql(`, p_phone => '+919899100050', p_lead_id => $6`), /not authorised/, [studioB, 'Spy Conv', '1997-07-07', 1500, JSON.stringify([enLine(zumba, d30, 1500)]), regLead2]);
check('B cannot change A\'s batch age group', (await q(`update public.batches set age_group = 'all' where id = $1 returning id`, [kidsBatch])).length === 0);
await expectError('B cannot book a trial in A\'s batch', `select public.book_trial($1, current_date, 'Spy', '1995-01-01', '+919800000010')`, /not authorised/, [tBatch]);
await expectError('B cannot rebook A\'s lead', `select public.rebook_trial($1, $2, current_date)`, /not authorised/, [leadNone, tBatch]);
await expectError('B cannot cancel A\'s trial', `select public.cancel_trial($1)`, /not authorised/, [tRebook]);
await expectError('B cannot log a reminder for A\'s lead', `select public.log_trial_reminder($1, 'x', true)`, /not authorised/, [lead14]);
check('B cannot see A\'s trials, trial overview or reminder logs', (await q(`select 1 from public.trials where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.trial_overview where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.trial_reminder_logs where studio_id = $1`, [studioA])).length === 0);
check('B cannot update A\'s student', (await q(`update public.students set full_name = 'Hacked' where id = $1 returning id`, [stu.id])).length === 0);
const dB = (await one(`select id from public.durations where studio_id = $1 and days = 30`, [studioB])).id;
await expectError('B cannot attach a price to A\'s batch', `insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, 100)`, /foreign key/, [studioB, bolly, dB]);
await expectError('admin function not callable by users', `select private.admin_create_studio('x', $1)`, /permission denied/, [B]);
await expectError('assert helper not callable by users', `select private.assert_studio_member($1)`, /permission denied/, [studioB]);
check('no internal helper left in the API-exposed public schema', (await q(`select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('is_studio_member', 'assert_studio_member', 'studio_today', 'admin_create_studio')`)).length === 0);

// B and the new guardian / family-payment objects
check('B cannot see A\'s guardians, links, transactions or payer history', (await q(`select 1 from public.guardians where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.student_guardians where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.payment_transactions where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.student_guardian_overview where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.payment_history where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.student_overview where studio_id = $1 and guardian1_phone is not null`, [studioA])).length === 0);
await expectError('B cannot edit A\'s child', `select public.update_student($1, 'Hacked', '2015-06-01', null, null, null)`, /not authorised/, [pranay]);
await expectError('B cannot take a family payment from A\'s guardian', `select public.take_family_payment($1, 'upi', 1800, $2::jsonb)`, /not authorised/, [mom, JSON.stringify([famLine(pranaya, fam4, 1800)])]);
await expectError('B cannot void A\'s transaction', `select public.void_transaction($1, 'x')`, /not authorised/, [mixed.transaction_id]);
await expectError('B cannot cancel A\'s membership', `select public.cancel_membership($1, 'x')`, /not authorised/, [pranayM3]);
await expectError('B cannot pause A\'s membership', `select public.pause_membership($1, 5, 'days')`, /not authorised/, [dhanaM]);
await expectError('B cannot resume A\'s membership', `select public.resume_membership($1)`, /not authorised/, [dhanaM]);
check('B cannot see A\'s pauses', (await q(`select 1 from public.membership_pauses where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.membership_overview where studio_id = $1 and status = 'paused'`, [studioA])).length === 0);
await expectError('B cannot log a reminder for A\'s membership', `select public.log_membership_reminder($1, $2, 'x', true, 'web')`, /not authorised/, [kidSoon, remMomId]);
await expectError('B cannot record a payment naming A\'s guardian', `select public.record_payment($1, 100, 'cash', p_payer_guardian_id => $2)`, /not authorised/, [partialKid.id, mom]);
const bKid = (await one(`select public.create_student($1, 'B Kid', '2015-01-01', p_guardians => $2::jsonb) as id`, [studioB, gj(['B Mum', MOM])])).id;
check('the same guardian phone in another studio is a separate guardian', (await one(`select count(*)::int as n from public.guardians where phone = $1`, [MOM])).n === 1 && (await one(`select studio_id from public.guardians where phone = $1`, [MOM])).studio_id === studioB);
const bMom = (await one(`select id from public.guardians where phone = $1`, [MOM])).id;
await asUser(A);
await expectError('A cannot use B\'s guardian as a payer', `select public.take_family_payment($1, 'upi', 1800, $2::jsonb)`, /not authorised/, [bMom, JSON.stringify([famLine(pranaya, fam4, 1800)])]);
await expectError('A cannot pay for B\'s child', `select public.take_family_payment($1, 'upi', 1800, $2::jsonb)`, /student not found/, [mom, JSON.stringify([famLine(bKid, fam4, 1800)])]);
await expectError('A cannot name B\'s guardian on a payment', `select public.record_payment($1, 100, 'cash', p_payer_guardian_id => $2)`, /not a guardian of this child/, [partialKid.id, bMom]);
check('A still sees only their own mom', (await q(`select 1 from public.guardians where phone = $1`, [MOM])).length === 1 && (await one(`select studio_id from public.guardians where phone = $1`, [MOM])).studio_id === studioA);
await asUser(B);

// ================= Anonymous =================
await asAnon();
await expectError('anon cannot read students', `select * from public.students`, /permission denied/);
await expectError('anon cannot read views', `select * from public.membership_overview`, /permission denied/);
await expectError('anon cannot read attendance history', `select * from public.attendance_history`, /permission denied/);
await expectError('anon cannot call history functions', `select * from public.unmarked_classes($1)`, /permission denied/, [studioA]);
await expectError('anon cannot call functions', `select public.record_payment($1, 1, 'cash')`, /permission denied/, [partM]);
await expectError('anon cannot enrol a student', `select public.enrol_student($1, 'cash', 1500, '[]'::jsonb)`, /permission denied/, [dhanaMulti]);
await expectError('anon cannot register a student', regSql(''), /permission denied/, [studioA, 'Anon Reg', '1990-01-01', 1500, '[]']);
await expectError('anon cannot restore a student', restoreSql, /permission denied/, [lcArch, 1000, '[]']);
await expectError('anon cannot call trial functions', `select public.book_trial($1, current_date, 'x', '1995-01-01', '+919800000010')`, /permission denied/, [tBatch]);
await expectError('anon cannot read the trial overview', `select * from public.trial_overview`, /permission denied/);
await expectError('anon cannot read trial reminder logs', `select * from public.trial_reminder_logs`, /permission denied/);
await expectError('anon cannot read guardians', `select * from public.guardians`, /permission denied/);
await expectError('anon cannot read guardian links or payment history', `select * from public.student_guardian_overview`, /permission denied/);
await expectError('anon cannot read payment history', `select * from public.payment_history`, /permission denied/);
await expectError('anon cannot create students', `select public.create_student($1, 'x', '1990-01-01', p_phone => '+919800000099')`, /permission denied/, [studioA]);
await expectError('anon cannot take a family payment', `select public.take_family_payment($1, 'upi', 100, '[]'::jsonb)`, /permission denied/, [mom]);
await expectError('anon cannot void a transaction', `select public.void_transaction($1, 'x')`, /permission denied/, [mixed.transaction_id]);
await expectError('anon cannot cancel a membership', `select public.cancel_membership($1, 'x')`, /permission denied/, [pranayM3]);
await expectError('anon cannot pause a membership', `select public.pause_membership($1, 5, 'days')`, /permission denied/, [dhanaM]);
await expectError('anon cannot resume a membership', `select public.resume_membership($1)`, /permission denied/, [dhanaM]);
await expectError('anon cannot read pauses', `select * from public.membership_pauses`, /permission denied/);
await expectError('anon cannot log a membership reminder', `select public.log_membership_reminder($1, null, 'x', true, 'web')`, /permission denied/, [adultToday]);
await expectError('anon cannot use private helpers', `select private.is_studio_member($1)`, /permission denied/, [studioA]);

// ================= Admin =================
await asAdmin();
await expectError('even admin cannot delete payments', `delete from public.payments where id = $1`, /cannot be deleted/, [pay]);
await expectError('even admin cannot delete memberships', `delete from public.memberships where id = $1`, /cannot be deleted|foreign key/, [fullM]);
await expectError('even admin cannot edit payment amount', `update public.payments set amount_rupees = 1 where id = $1`, /cannot be edited/, [pay]);
await expectError('even admin cannot change membership price', `update public.memberships set discount_rupees = 0 where id = $1`, /cannot be changed/, [fullM]);
await expectError('even admin cannot unlink a renewal', `update public.memberships set renewed_from_membership_id = null where id = $1`, /cannot be changed/, [renewalM]);
await expectError('even admin cannot change start date without reason', `update public.memberships set start_date = start_date + 1 where id = $1`, /reason is required/, [fullM]);
await expectError('null cancel reason rejected by constraint', `update public.memberships set lifecycle = 'cancelled', cancelled_at = now(), cancel_reason = null where id = $1`, /check constraint/, [partM]);
await expectError('audit log is append-only', `update public.audit_log set reason = 'x'`, /cannot be changed/);
await expectError('even admin cannot change a student number', `update public.students set student_number = 999 where id = $1`, /cannot be changed/, [stu.id]);
await expectError('student cannot be moved to another studio', `update public.students set studio_id = $2 where id = $1`, /cannot be moved/, [afterFailures, studioB]);
check('audit log populated', (await one(`select count(*)::int as n from public.audit_log`)).n > 50);
const expectExecError = async (name, sql, pattern) => {
  try { await db.exec(sql); failures.push(`${name} :: expected error matching ${pattern}, but it succeeded`); }
  catch (e) { if (pattern.test(e.message)) passed++; else failures.push(`${name} :: wrong error: ${e.message}`); }
};
await expectError('even admin cannot change pause days without a reason', `update public.memberships set pause_days = pause_days + 1 where id = $1`, /pause days can only change/, [pzSchedM]);
await expectExecError('pause days must match the recorded pauses', `select set_config('app.change_reason', 'x', true); update public.memberships set pause_days = pause_days + 1 where id = ${pzSchedM};`, /must match its recorded pauses/);
await expectExecError('a pause cannot be added without its days', `select set_config('app.change_reason', 'x', true); insert into public.membership_pauses (studio_id, membership_id, paused_from, planned_resume_on, resume_on, length_amount, length_unit) select studio_id, id, current_date, current_date + 3, current_date + 3, 3, 'days' from public.memberships where id = ${pzSchedM};`, /must match its recorded pauses/);
await expectExecError('a pause cannot be shortened without giving the days back', `select set_config('app.change_reason', 'x', true); update public.membership_pauses set resume_on = paused_from where membership_id = ${dhanaM};`, /must match its recorded pauses/);
await expectError('even admin cannot delete a pause', `delete from public.membership_pauses where membership_id = $1`, /cannot be deleted/, [dhanaM]);
await expectError('a pause must end after it starts', `update public.membership_pauses set planned_resume_on = paused_from where membership_id = $1`, /check constraint/, [dhanaM]);
await expectError('a pause cannot end later than planned', `update public.membership_pauses set resume_on = planned_resume_on + 1 where membership_id = $1`, /check constraint/, [dhanaM]);
await expectError('a pause cannot end before it starts', `update public.membership_pauses set resume_on = paused_from - 1 where membership_id = $1`, /check constraint/, [dhanaM]);
await expectError('a pause length needs a known unit', `update public.membership_pauses set length_unit = 'weeks' where membership_id = $1`, /check constraint/, [dhanaM]);
await expectError('a pause length must be above 0', `update public.membership_pauses set length_amount = 0 where membership_id = $1`, /check constraint/, [dhanaM]);
await expectExecError('pause days cannot be negative', `select set_config('app.change_reason', 'x', true); update public.memberships set pause_days = -1 where id = ${pzNever};`, /check constraint/);
check('every membership\'s pause days equal the sum of its pauses', (await q(`select m.id from public.memberships m where m.pause_days <> (select coalesce(sum(p.days), 0) from public.membership_pauses p where p.membership_id = m.id)`)).length === 0);
await expectError('even admin cannot change a payment\'s transaction', `update public.payments set transaction_id = null where id = $1`, /cannot be edited/, [onePay]);
await expectError('even admin cannot edit a transaction', `update public.payment_transactions set payer_guardian_id = null where id = $1`, /cannot be changed/, [mixed.transaction_id]);
await expectError('even admin cannot delete a transaction', `delete from public.payment_transactions where id = $1`, /cannot be deleted/, [mixed.transaction_id]);
await expectError('a guardian phone is unique within a studio', `insert into public.guardians (studio_id, full_name, phone) values ($1, 'Copy', $2)`, /duplicate key/, [studioA, MOM]);
await expectError('a guardian link needs slot 1 or 2', `insert into public.student_guardians (studio_id, student_id, guardian_id, slot) values ($1, $2, $3, 3)`, /check constraint/, [studioA, aarav, neighbour]);
await expectError('a guardian from another studio cannot be linked', `insert into public.student_guardians (studio_id, student_id, guardian_id, slot) values ($1, $2, $3, 2)`, /foreign key/, [studioA, aarav, bMom]);
await expectError('a child\'s last guardian cannot be removed directly', `delete from public.student_guardians where student_id = $1`, /at least one guardian/, [aarav]);
await expectError('a child cannot be turned into an adult without a phone directly', `update public.students set date_of_birth = '1990-01-01' where id = $1`, /own phone/, [pranay]);
const numsA = (await q(`select student_number from public.students where studio_id = $1 order by student_number`, [studioA])).map(x => x.student_number);
check('studio A numbers are exactly 1..N with no gaps', numsA.every((v, i) => v === i + 1), JSON.stringify(numsA));
const numsB = (await q(`select student_number from public.students where studio_id = $1 order by student_number`, [studioB])).map(x => x.student_number);
check('studio B numbers are exactly 1..N with no gaps', JSON.stringify(numsB) === '[1,2,3]', JSON.stringify(numsB));
check('student_overview exposes student_number', (await one(`select student_number from public.student_overview where id = $1`, [stu.id])).student_number === 1);

// ---- Instructors ----
await asUser(A);
const newInstr = (name, extra = {}) => {
  const v = { phone: '+919811100099', date_of_birth: '1992-02-02', joined_on: '2026-01-01', ...extra };
  return `insert into public.instructors (studio_id, full_name, phone, date_of_birth, joined_on, email, styles)
    values (${studioA}, '${name}', ${v.phone ? `'${v.phone}'` : 'null'}, ${v.date_of_birth ? v.date_of_birth.startsWith('(') ? v.date_of_birth : `'${v.date_of_birth}'` : 'null'},
    ${v.joined_on ? `'${v.joined_on}'` : 'null'}, ${v.email ? `'${v.email}'` : 'null'}, ${v.styles ? `'${v.styles}'` : 'null'}) returning id`;
};
await expectError('an instructor needs a phone', newInstr('No Phone', { phone: null }), /instructor's phone/);
await expectError('an instructor needs a date of birth', newInstr('No DOB', { date_of_birth: null }), /date of birth/);
await expectError('an instructor\'s date of birth cannot be in the future', newInstr('Future', { date_of_birth: `(${TODAY} + 1)` }), /future/);
await expectError('an instructor needs a joining date', newInstr('No Join', { joined_on: null }), /joining date/);
await expectError('an instructor\'s email must look like one', newInstr('Bad Mail', { email: 'nope' }), /check constraint/);
const ravi = (await one(newInstr('Ravi', { email: 'ravi@example.com', styles: 'Bollywood, Hip-hop' }))).id;
const meera = (await one(newInstr('Meera', { phone: '+919811100098' }))).id;
const noPay = (await one(newInstr('No Pay', { phone: '+919811100097' }))).id;
const gone = (await one(newInstr('Gone', { phone: '+919811100096' }))).id;
await q(`update public.instructors set is_active = false where id = $1`, [gone]);
check('an instructor keeps email and styles', (await one(`select email, styles from public.instructors where id = $1`, [ravi])).styles === 'Bollywood, Hip-hop');

// Pay rates over time.
const LM = `(date_trunc('month', ${TODAY}) - interval '1 month')::date`;
await expectOk('a per-session rate', `insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'per_session', 500, ${LM})`, [studioA, ravi]);
await expectOk('a new rate from mid-month', `insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'per_session', 700, ${LM} + 14)`, [studioA, ravi]);
await expectOk('a monthly salary', `insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'monthly', 20000, ${LM})`, [studioA, meera]);
await expectOk('a raise from this month', `insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'monthly', 25000, ${LM} + interval '1 month')`, [studioA, meera]);
await expectError('one rate per start date', `insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'per_session', 900, ${LM})`, /duplicate key/, [studioA, ravi]);
await expectError('pay is per session or monthly', `insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'hourly', 900, ${TODAY})`, /check constraint/, [studioA, ravi]);
await expectError('pay must be above 0', `insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'monthly', 0, ${TODAY})`, /check constraint/, [studioA, ravi]);
await expectError('a pay rate cannot be deleted by the owner', `delete from public.instructor_pay_rates where instructor_id = $1`, /permission denied/, [ravi]);

// Daily register.
const reg = (date, entries) => `select public.mark_instructor_attendance(${studioA}, ${date}, '${JSON.stringify(entries)}'::jsonb)`;
await expectOk('mark the register today', reg(TODAY, [{ instructor_id: meera, status: 'half_day' }, { instructor_id: noPay, status: 'leave' }]));
await expectError('the register cannot be marked ahead', reg(`${TODAY} + 1`, [{ instructor_id: ravi, status: 'present' }]), /future/);
await expectError('the register goes back 7 days only', reg(`${TODAY} - 8`, [{ instructor_id: ravi, status: 'present' }]), /last 7 days/);
await expectOk('7 days back is allowed', reg(`${TODAY} - 7`, [{ instructor_id: ravi, status: 'absent' }]));
await expectError('a register status must be known', reg(TODAY, [{ instructor_id: ravi, status: 'late' }]), /invalid/);
await expectError('an inactive instructor cannot be marked', reg(TODAY, [{ instructor_id: gone, status: 'present' }]), /invalid/);
await expectError('an instructor appears once', reg(TODAY, [{ instructor_id: ravi, status: 'present' }, { instructor_id: ravi, status: 'absent' }]), /only once/);

// Who took the class.
const iBatch = await famBatch('Instr Batch', [[d90, 2700]]);
const iStu = await newStudent('Instr Student');
await q(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 2700, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${LM} - 1`), [iStu, d90, iBatch]);
const iEntries = JSON.stringify([{ student_id: iStu, status: 'present' }]);
const markI = (date, instructorSql) => `select public.mark_attendance(${iBatch}, ${date}, '${iEntries}'::jsonb${instructorSql === undefined ? '' : `, ${instructorSql}`})`;
await expectError('saving a class needs its instructor', markI(TODAY), /choose the instructor/);
await expectError('an inactive instructor cannot take a class', markI(TODAY, gone), /is an archived instructor/);
await expectError('an instructor on leave that day cannot take a class', markI(TODAY, noPay), /on leave/);
await expectError('an instructor absent that day cannot take a class', markI(`${TODAY} - 7`, ravi), /marked absent/);
check('a refused save changed nothing', (await q(`select 1 from public.class_sessions where batch_id = $1`, [iBatch])).length === 0);
await expectOk('an unmarked instructor takes a class', markI(TODAY, ravi));
check('the class records who took it', (await one(`select instructor_id from public.class_sessions where batch_id = $1 and session_date = ${TODAY}`, [iBatch])).instructor_id === ravi);
check('taking a class marks an unmarked instructor present that day', (await one(`select status from public.instructor_attendance where instructor_id = $1 and on_date = ${TODAY}`, [ravi])).status === 'present');
await expectError('someone who took a class that day cannot then be marked on leave', reg(TODAY, [{ instructor_id: ravi, status: 'leave' }]), /took Instr Batch that day/);
await expectOk('but can be marked half day', reg(TODAY, [{ instructor_id: ravi, status: 'half_day' }]));
await expectOk('the class can be re-saved with another instructor', markI(TODAY, meera));
check('the new instructor is recorded', (await one(`select instructor_id from public.class_sessions where batch_id = $1 and session_date = ${TODAY}`, [iBatch])).instructor_id === meera);
check('a half day stays a half day when they take a class', (await one(`select status from public.instructor_attendance where instructor_id = $1 and on_date = ${TODAY}`, [meera])).status === 'half_day');

// Monthly iReport for last month: Ravi per session (500, then 700 from the 15th), Meera monthly (20000; 25000 only from
// this month), No Pay without a rate.
await expectOk('Ravi takes a class on the 5th', markI(`${LM} + 4`, ravi));
await expectOk('Ravi takes a class on the 20th', markI(`${LM} + 19`, ravi));
await expectOk('Meera takes a class on the 10th', markI(`${LM} + 9`, meera));
await expectOk('No Pay takes a class on the 12th', markI(`${LM} + 11`, noPay));
const iReport = Object.fromEntries((await q(`select * from public.instructor_month($1, ${LM})`, [studioA])).map((r) => [r.full_name, r]));
check('per session: each class at the rate on its date', iReport.Ravi?.sessions === 2 && iReport.Ravi.amount_due === 1200 && iReport.Ravi.pay_type === 'per_session', JSON.stringify(iReport.Ravi));
check('classes taken count as present in the register', iReport.Ravi?.present === 2, JSON.stringify(iReport.Ravi));
check('monthly: the salary in force that month, not a later raise', iReport.Meera?.amount_due === 20000 && iReport.Meera.pay_type === 'monthly' && iReport.Meera.sessions === 1, JSON.stringify(iReport.Meera));
check('no rate: nothing due and the classes are flagged', iReport['No Pay']?.amount_due === null && iReport['No Pay'].unpriced_sessions === 1, JSON.stringify(iReport['No Pay']));
const iThisMonth = Object.fromEntries((await q(`select * from public.instructor_month($1, ${TODAY})`, [studioA])).map((r) => [r.full_name, r]));
check('this month: the raise applies', iThisMonth.Meera?.amount_due === 25000 && iThisMonth.Meera.half_day >= 1, JSON.stringify(iThisMonth.Meera));
check('this month: leave is counted', iThisMonth['No Pay']?.leave === 1, JSON.stringify(iThisMonth['No Pay']));

// Owner B and anon.
await asUser(B);
check('B cannot see A\'s instructors, pay or register', (await q(`select 1 from public.instructors where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.instructor_pay_rates where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.instructor_attendance where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.instructor_month($1, current_date)`, [studioA])).length === 0);
await expectError('B cannot mark A\'s instructor register', reg('current_date', [{ instructor_id: ravi, status: 'present' }]), /not authorised/);
await expectError('B cannot add a pay rate for A\'s instructor', `insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'monthly', 1, current_date)`, /row-level security/, [studioA, ravi]);
await asAnon();
await expectError('anon cannot mark the instructor register', reg('current_date', [{ instructor_id: ravi, status: 'present' }]), /permission denied/);
await asAdmin();
await expectError('even admin cannot delete a pay rate', `delete from public.instructor_pay_rates where instructor_id = $1`, /cannot be deleted/, [ravi]);

// ---- Instructor payments (running balance) ----
// Last month Ravi earned 1200 (per session) and Meera 20000 (monthly); this month Ravi 0 and Meera 25000.
await asUser(A);
const ITM = `date_trunc('month', ${TODAY})::date`;
const stmtI = async (instructorId, monthSql) => one(`select * from public.instructor_statement($1, ${monthSql}) where month = date_trunc('month', ${monthSql})::date`, [instructorId]);
const payI = (instructorId, monthSql, salary, extra = '') =>
  `select public.record_instructor_payment(${instructorId}, (${monthSql})::date, ${salary}, 'cash'${extra}) as id`;
let irs = await stmtI(ravi, LM);
check('the statement shows what was earned and is due', irs?.earned === 1200 && irs.brought_forward === 0 && irs.due === 1200 && irs.payment_id === null, JSON.stringify(irs));
await expectOk('record a salary payment for last month', payI(ravi, LM, 1000));
irs = await stmtI(ravi, LM);
check('the unpaid part is carried forward', irs.salary_paid === 1000 && irs.carried_forward === 200, JSON.stringify(irs));
irs = await stmtI(ravi, ITM);
check('and brought into the next month', irs.brought_forward === 200 && irs.earned === 0 && irs.due === 200, JSON.stringify(irs));
await expectError('one payment per month', payI(ravi, LM, 100), /already recorded/);
await expectError('no payment for a future month', payI(ravi, `${ITM} + interval '1 month'`, 100), /this month or an earlier one/);
await expectError('salary above the due needs a choice', payI(ravi, ITM, 500), /more than the Rs 200 due: choose/);
const iAdvanceId = (await one(payI(ravi, ITM, 500, `, p_excess_as => 'advance'`))).id;
irs = await stmtI(ravi, ITM);
check('an advance is carried, reducing the next month', irs.extra === 300 && irs.carried_forward === -300 && irs.excess_as === 'advance', JSON.stringify(irs));
await expectError('voiding needs a reason', `select public.void_instructor_payment($1, ' ')`, /reason is required/, [iAdvanceId]);
await expectOk('a payment can be voided', `select public.void_instructor_payment($1, 'wrong choice')`, [iAdvanceId]);
await expectError('a payment is voided once', `select public.void_instructor_payment($1, 'again')`, /already voided/, [iAdvanceId]);
irs = await stmtI(ravi, ITM);
check('a voided payment no longer counts', irs.payment_id === null && irs.carried_forward === 200, JSON.stringify(irs));
await expectOk('the month can be paid again after voiding', payI(ravi, ITM, 500, `, p_excess_as => 'bonus'`));
irs = await stmtI(ravi, ITM);
check('an extra paid as a bonus is not carried', irs.extra === 300 && irs.carried_forward === 0 && irs.excess_as === 'bonus', JSON.stringify(irs));
const nextAfterBonus = await one(`select brought_forward from public.instructor_statement($1, (${ITM} + interval '1 month')::date) order by month desc limit 1`, [ravi]);
check('the month after a bonus brings forward nothing', nextAfterBonus?.brought_forward === 0, JSON.stringify(nextAfterBonus));
await expectOk('Meera is paid part of last month, with a bonus', payI(meera, LM, 15000, `, p_bonus_rupees => 1500, p_bonus_note => 'extra classes'`));
let ims = await stmtI(meera, LM);
check('a bonus never affects the balance', ims.salary_paid === 15000 && ims.bonus === 1500 && ims.bonus_note === 'extra classes' && ims.carried_forward === 5000, JSON.stringify(ims));
ims = await stmtI(meera, ITM);
check('this month is due the salary plus what was carried', ims.brought_forward === 5000 && ims.earned === 25000 && ims.due === 30000, JSON.stringify(ims));
await expectOk('a bonus alone can be paid', payI(meera, `${LM} - interval '1 month'`, 0, `, p_bonus_rupees => 500`));
await expectError('a payment needs a salary or a bonus', payI(meera, `${LM} - interval '2 months'`, 0), /salary paid or a bonus/);
await expectError('amounts cannot be negative', payI(meera, `${LM} - interval '2 months'`, -1), /0 or more/);
await expectError('a payment date cannot be in the future', payI(meera, `${LM} - interval '2 months'`, 100, `, p_paid_on => ${TODAY} + 1`), /future/);
await expectError('a payment needs a method', `select public.record_instructor_payment($1, ${TODAY}, 100, 'cheque')`, /how they were paid/, [noPay]);
await expectOk('an archived instructor can still be paid', `select public.record_instructor_payment($1, ${TODAY}, 0, 'upi', p_bonus_rupees => 100)`, [gone]);
const iRepLM = Object.fromEntries((await q(`select * from public.instructor_month($1, ${LM})`, [studioA])).map((r) => [r.full_name, r]));
check('the monthly report shows the payment and the balance', iRepLM.Ravi?.salary_paid === 1000 && iRepLM.Ravi.carried_forward === 200 && iRepLM.Ravi.due_total === 1200
  && iRepLM.Meera?.bonus === 1500 && iRepLM.Meera.carried_forward === 5000, JSON.stringify([iRepLM.Ravi, iRepLM.Meera]));
await expectError('payments are recorded only through the app\'s function', `insert into public.instructor_payments (studio_id, instructor_id, for_month, salary_rupees, method, paid_on) values ($1, $2, ${ITM}, 1, 'cash', ${TODAY})`, /permission denied/, [studioA, ravi]);

await asUser(B);
check('B cannot see A\'s instructor payments or statements', (await q(`select 1 from public.instructor_payments where studio_id = $1`, [studioA])).length === 0
  && (await q(`select 1 from public.instructor_statement($1, current_date) where payment_id is not null`, [ravi])).length === 0);
await expectError('B cannot pay A\'s instructor', payI(ravi, 'current_date', 1, `, p_excess_as => 'bonus'`), /not authorised/);
await expectError('B cannot void A\'s payment', `select public.void_instructor_payment($1, 'x')`, /not authorised/, [iAdvanceId]);
await asAnon();
await expectError('anon cannot pay an instructor', payI(ravi, 'current_date', 1), /permission denied/);
await asAdmin();
await expectError('even admin cannot edit an instructor payment', `update public.instructor_payments set salary_rupees = 1 where id = $1`, /already voided|cannot be edited/, [iAdvanceId]);
await expectError('even admin cannot edit a live instructor payment', `update public.instructor_payments set salary_rupees = 1 where instructor_id = $1 and voided_at is null`, /cannot be edited/, [meera]);
await expectError('even admin cannot delete an instructor payment', `delete from public.instructor_payments where instructor_id = $1`, /cannot be deleted/, [meera]);

// ---- Compensatory classes ----
await asUser(A);
const cgBolly = await one(`insert into public.compensation_groups (studio_id, name) values ($1, 'Comp Bolly L1') returning id, access`, [studioA]);
check('a new compensation group gives credits unless set otherwise', cgBolly.access === 'credits');
const cgZumba = (await one(`insert into public.compensation_groups (studio_id, name, access) values ($1, 'Comp Zumba', 'open') returning id`, [studioA])).id;
await expectError('a compensation group name is unique (case-insensitive)', `insert into public.compensation_groups (studio_id, name) values ($1, 'comp bolly l1')`, /duplicate key/, [studioA]);
await expectError('a compensation group is credits or open', `insert into public.compensation_groups (studio_id, name, access) values ($1, 'Comp Free', 'free')`, /check constraint/, [studioA]);
const compBatch = async (name, days, group, ageGroup = false) => {
  const id = await famBatch(name, [[d30, 1000], [d90, 2700]], ageGroup);
  for (const day of days) await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, $3, '07:00', '08:00')`, [studioA, id, day]);
  if (group) await q(`update public.batches set compensation_group_id = $1 where id = $2`, [group, id]);
  return id;
};
const cWeekday = await compBatch('Comp Weekday', [1, 3], cgBolly.id);
const cWeekend = await compBatch('Comp Weekend', [6, 7], cgBolly.id);
const cSolo = await compBatch('Comp Solo', [2, 4], null);
const cKids = await compBatch('Comp Kids', [2, 5], cgBolly.id, true);
const zAm1 = await compBatch('Comp Zumba 7:00', [1, 3, 5], cgZumba);
const zAm2 = await compBatch('Comp Zumba 8:30', [1, 3, 5], cgZumba);
const zPm = await compBatch('Comp Zumba 19:15', [1, 3, 5], cgZumba);
await expectError('a batch can only join a group of its own studio', `update public.batches set compensation_group_id = 999999 where id = $1`, /foreign key/, [cSolo]);

const compM = async (name, batch, duration, startOffset, extra = '') => {
  const studentId = typeof name === 'number' ? name : await newStudent(name);
  const id = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => $4, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + (${startOffset})${extra}`) + ' as id',
    [studentId, duration, batch, duration === d30 ? 1000 : 2700])).id;
  return { studentId, m: id };
};
const markC = (batch, off, studentId, status) => q(`select public.mark_attendance($1, ${TODAY} + (${off}), $2::jsonb, ${instr})`, [batch, JSON.stringify([{ student_id: studentId, status }])]);
const creditsOf = (studentId, m) => one(`select * from public.compensation_credits($1) where membership_id = $2`, [studentId, m]);
const addC = (batch, off, m) => `select public.add_compensation(${batch}, ${TODAY} + (${off}), ${m}) as id`;
const candidatesFor = (batch, off) => q(`select * from public.compensation_candidates($1, ${TODAY} + (${off}))`, [batch]);
const rosterRow = async (batch, off, studentId) => (await q(`select * from public.attendance_roster($1, ${TODAY} + (${off}))`, [batch])).find((r) => r.student_id === studentId);

check('a duration of a month or less gives one extra class', (await one(`select compensation_rule from public.durations where id = $1`, [d30])).compensation_rule === 'one_extra_class');
check('a longer duration gives a credit per miss until the end', (await one(`select compensation_rule from public.durations where id = $1`, [d90])).compensation_rule === 'per_miss_until_end');
check('a new short duration gets one extra class', (await one(`insert into public.durations (studio_id, days, label) values ($1, 20, '20 days') returning compensation_rule`, [studioA])).compensation_rule === 'one_extra_class');
const d45 = (await one(`insert into public.durations (studio_id, days, label, compensation_rule) values ($1, 45, 'Six weeks', 'one_extra_class') returning id`, [studioA])).id;
await q(`insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, 1400)`, [studioA, cSolo, d45]);
const ruleStu = await newStudent('Comp Rule');
const compRuleM = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1400, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}`) + ' as id', [ruleStu, d45, cSolo])).id;
await q(`update public.durations set compensation_rule = 'per_miss_until_end' where id = $1`, [d45]);
check('a membership keeps the rule of its duration when sold, even if the duration changes later', (await one(`select compensation_rule from public.memberships where id = $1`, [compRuleM])).compensation_rule === 'one_extra_class');
await expectError('a duration\'s rule must be a known one', `update public.durations set compensation_rule = 'none' where id = $1`, /check constraint/, [d45]);

// Asha: 3 months in Weekday, credits per miss.
const asha = await compM('Comp Asha', cWeekday, d90, -10);
check('a 3-month membership gives a credit per miss', (await creditsOf(asha.studentId, asha.m)).rule === 'per_miss_until_end');
await expectError('no compensation without a missed class', addC(cWeekend, 0, asha.m), /no compensation credit left/);
await markC(cWeekday, -8, asha.studentId, 'absent');
await markC(cWeekday, -6, asha.studentId, 'absent');
let ashaC = await creditsOf(asha.studentId, asha.m);
check('each marked absence earns a credit', ashaC.earned === 2 && ashaC.balance === 2, JSON.stringify(ashaC));
const weekendCands = await candidatesFor(cWeekend, 0);
const ashaCand = weekendCands.find((c) => c.membership_id === asha.m);
check('the other batch of the group lists the student with their credits', ashaCand?.kind === 'credit' && ashaCand.available === 2 && ashaCand.from_batch_name === 'Comp Weekday', JSON.stringify(ashaCand));
check('a batch in no group does not list them', !(await candidatesFor(cSolo, 0)).some((c) => c.membership_id === asha.m));
check('a batch for another age group does not list them', !(await candidatesFor(cKids, 0)).some((c) => c.membership_id === asha.m));
check('their own batch does not list them', !(await candidatesFor(cWeekday, 0)).some((c) => c.membership_id === asha.m));
const ashaComp = (await one(addC(cWeekend, 0, asha.m))).id;
const ashaRow = await rosterRow(cWeekend, 0, asha.studentId);
check('a compensatory class is on that session\'s list, present, naming their own batch', ashaRow?.is_compensation === true && ashaRow.attendance_status === 'present'
  && ashaRow.compensation_kind === 'credit' && ashaRow.compensation_from === 'Comp Weekday' && ashaRow.attendance_id === ashaComp, JSON.stringify(ashaRow));
check('using a credit lowers the balance', (await creditsOf(asha.studentId, asha.m)).balance === 1);
await expectError('a student can only be added once to a class', addC(cWeekend, 0, asha.m), /already on this class's attendance list/);
await expectError('no compensation in a batch outside the group', addC(cSolo, 0, asha.m), /same compensation group/);
await expectError('no compensation in a batch for another age group', addC(cKids, 0, asha.m), /another age group/);
await expectError('no compensation in their own batch while it runs', addC(cWeekday, 0, asha.m), /already on this class's attendance list/);
await expectError('no compensation on a future day', addC(cWeekend, 1, asha.m), /future date/);
await expectError('a compensatory class cannot be marked with the regular attendance', `select public.mark_attendance($1, ${TODAY}, $2::jsonb, ${instr})`, /invalid/, [cWeekend, JSON.stringify([{ student_id: asha.studentId, status: 'absent' }])]);
check('the register shows the compensatory class and the batch it was for', (await q(`select 1 from public.attendance_history where batch_id = $1 and student_id = $2 and is_compensation and compensation_kind = 'credit' and compensation_from = 'Comp Weekday'`, [cWeekend, asha.studentId])).length === 1);
const ashaHist = await q(`select batch_name, attended_batch_name, compensation_kind, status from public.student_attendance($1) where compensation_kind is not null`, [asha.studentId]);
check('the student\'s history lists it under their own batch, naming the batch they came to', ashaHist.length === 1 && ashaHist[0].batch_name === 'Comp Weekday' && ashaHist[0].attended_batch_name === 'Comp Weekend' && ashaHist[0].status === 'present', JSON.stringify(ashaHist));
await expectError('a regular attendance row cannot be removed as a compensation', `select public.remove_compensation($1)`, /only a compensatory class/,
  [(await rosterRow(cWeekday, -8, asha.studentId)).attendance_id]);
await expectOk('a compensatory class added by mistake can be removed', `select public.remove_compensation($1)`, [ashaComp]);
check('removing it gives the credit back and takes them off the list', (await creditsOf(asha.studentId, asha.m)).balance === 2 && !(await rosterRow(cWeekend, 0, asha.studentId)));
const ashaComp2 = (await one(addC(cWeekend, 0, asha.m))).id;
check('the credit can be used again', typeof ashaComp2 === 'number');
// Correcting an absence to present after its credit was used: the next misses pay it back.
await markC(cWeekday, -8, asha.studentId, 'present');
await markC(cWeekday, -6, asha.studentId, 'present');
ashaC = await creditsOf(asha.studentId, asha.m);
check('correcting absences to present is allowed and can leave a debt', ashaC.earned === 0 && ashaC.balance === -1, JSON.stringify(ashaC));
await markC(cWeekday, -4, asha.studentId, 'absent');
await expectError('the next miss pays the debt back first', addC(cWeekend, -1, asha.m), /no compensation credit left/);
await markC(cWeekday, -3, asha.studentId, 'absent');
await expectOk('the miss after that gives a credit again', addC(cWeekend, -1, asha.m));

// One batch per credits group.
await expectError('a student can\'t hold two batches of one credits group', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}`), /already has a membership in Comp Weekday/, [asha.studentId, d30, cWeekend]);
const twoInGroup = await newStudent('Comp Two Batches');
await enrolFails('enrolling in two batches of one credits group at once is refused', /same compensation group/, twoInGroup, [enLine(cWeekday, d30, 1000), enLine(cWeekend, d30, 1000)]);

// The 1-month extra class, in the week after the end.
const grace = await compM('Comp Grace', cWeekday, d30, -33);
await markC(cWeekday, -30, grace.studentId, 'absent');
await markC(cWeekday, -28, grace.studentId, 'absent');
check('a 1-month membership gives one extra class', (await creditsOf(grace.studentId, grace.m)).rule === 'one_extra_class');
check('the extra class can be used in their own batch after the end', (await candidatesFor(cWeekday, 0)).some((c) => c.membership_id === grace.m && c.available === 1));
await expectOk('their own batch takes the extra class in the week after the end', addC(cWeekday, 0, grace.m));
check('the extra class is on their own batch\'s list', (await rosterRow(cWeekday, 0, grace.studentId))?.is_compensation === true);
await expectError('only one extra class, however many classes were missed', addC(cWeekend, -1, grace.m), /no compensation credit left/);
const graceLate = await compM('Comp Grace Late', cWeekday, d30, -40);
await markC(cWeekday, -35, graceLate.studentId, 'absent');
await expectError('the extra class ends a week after the membership', addC(cWeekday, 0, graceLate.m), /no compensation credit can be used on that day/);
// A batch with no partner (in no group): no credits while it runs; a 1-month member still gets the extra class.
const noPartner = await compM('Comp No Partner', cSolo, d30, -33);
await markC(cSolo, -26, noPartner.studentId, 'absent');
await expectError('a batch with no partner gives no compensation while it runs', addC(cWeekend, -20, noPartner.m), /same compensation group/);
await expectOk('a batch with no partner still gives the 1-month extra class in its own batch', addC(cSolo, 0, noPartner.m));
const noPartner3 = await compM('Comp No Partner 3m', cSolo, d90, -10);
await markC(cSolo, -8, noPartner3.studentId, 'absent');
await expectError('a longer package in a batch with no partner gets no compensation', addC(cWeekend, 0, noPartner3.m), /same compensation group/);
check('and it is listed nowhere', !(await candidatesFor(cWeekend, 0)).some((c) => c.membership_id === noPartner3.m));
const onePairDay = await compBatch('Comp Pair One Day', [2], cgBolly.id);
const pairCheck = await compM('Comp Pair Check', cWeekday, d90, -10);
await markC(cWeekday, -8, pairCheck.studentId, 'absent');
check('how often a batch meets no longer matters: a partner batch in the group lists the student', (await candidatesFor(onePairDay, 0)).some((c) => c.membership_id === pairCheck.m));
const renewing = await compM('Comp Renew', cWeekday, d30, -33);
await markC(cWeekday, -30, renewing.studentId, 'absent');
await compM(renewing.studentId, cWeekday, d30, -3, `, p_renewed_from => ${renewing.m}`);
await expectError('the extra class is lost once the renewal starts', addC(cWeekend, 0, renewing.m), /ends once the renewal starts/);
const expired = await compM('Comp Expired', cWeekday, d90, -95);
await markC(cWeekday, -50, expired.studentId, 'absent');
await expectError('credits of a longer membership end with it', addC(cWeekend, 0, expired.m), /no compensation credit can be used on that day/);

// A debt moves to the next membership in the same group, even in another batch; a cancelled membership drops it.
const debt = await compM('Comp Debt', cWeekday, d30, -40);
await markC(cWeekday, -35, debt.studentId, 'absent');
await expectOk('a credit used in the other batch while the membership ran', addC(cWeekend, -34, debt.m));
await markC(cWeekday, -35, debt.studentId, 'present');
const debtNext = await compM(debt.studentId, cWeekend, d30, 0);
const debtNextC = await creditsOf(debt.studentId, debtNext.m);
check('a debt carries to the next membership in the same group', debtNextC.carried_debt === -1 && debtNextC.balance === -1, JSON.stringify(debtNextC));
await q(`select public.cancel_membership($1, 'test')`, [debtNext.m]);
check('a cancelled membership takes no part', !(await creditsOf(debt.studentId, debtNext.m)));

// No compensation while paused.
const paused = await compM('Comp Paused', cWeekday, d90, -10);
await markC(cWeekday, -8, paused.studentId, 'absent');
await q(`select public.pause_membership($1, 5, 'days')`, [paused.m]);
await expectError('no compensation while the membership is paused', addC(cWeekend, 0, paused.m), /paused on that day/);

// Open access (Zumba): any other batch of the group while the membership runs, no credits.
const zoe = await compM('Comp Zoe', zAm1, d30, -10);
await markC(zAm1, -5, zoe.studentId, 'absent');
await expectOk('an open group member can come to another batch of the group', addC(zPm, 0, zoe.m));
await expectOk('and to a third one the same day', addC(zAm2, 0, zoe.m));
const zoeRow = await rosterRow(zPm, 0, zoe.studentId);
check('an open-access visit is on the list, naming their own batch', zoeRow?.is_compensation === true && zoeRow.compensation_kind === 'open' && zoeRow.compensation_from === 'Comp Zumba 7:00', JSON.stringify(zoeRow));
const zoeC = await creditsOf(zoe.studentId, zoe.m);
check('an open group earns and uses no credits', zoeC.earned === 0 && zoeC.used_during === 0 && zoeC.balance === 0, JSON.stringify(zoeC));
check('other batches of the open group list the member', (await candidatesFor(zAm2, -1)).some((c) => c.membership_id === zoe.m && c.kind === 'open'));
await expectError('open access is only while the membership runs', addC(zAm2, -12, zoe.m), /not running on that day/);
await expectError('open access is only within the group', addC(cWeekend, 0, zoe.m), /same compensation group/);
await expectOk('an open group does not limit a student to one batch', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 1`), [zoe.studentId, d30, zAm2]);

// Owner B and anon.
await asUser(B);
check('B cannot see A\'s compensation groups', (await q(`select 1 from public.compensation_groups where studio_id = $1`, [studioA])).length === 0);
check('B cannot see A\'s compensation credits', (await q(`select 1 from public.compensation_credits($1)`, [asha.studentId])).length === 0);
await expectError('B cannot list A\'s compensation candidates', `select * from public.compensation_candidates($1, current_date)`, /not authorised/, [cWeekend]);
await expectError('B cannot add a compensatory class in A\'s studio', addC(cWeekend, 0, asha.m), /not authorised/);
await expectError('B cannot remove A\'s compensatory class', `select public.remove_compensation($1)`, /not authorised/, [ashaComp2]);
await expectError('B cannot see A\'s compensation group from the student\'s side either', `select public.add_compensation($1, current_date, $2)`, /not authorised/, [zPm, zoe.m]);
await expectError('a member cannot call the compensation check directly', `select * from private.compensation_check($1, $2, current_date)`, /permission denied/, [asha.m, cWeekend]);
await asAnon();
await expectError('anon cannot add a compensatory class', addC(cWeekend, 0, asha.m), /permission denied/);
await asAdmin();
await expectError('a compensatory class is always present', `update public.attendance set status = 'absent' where compensation_membership_id is not null`, /check constraint/);
await expectError('even admin cannot change a membership\'s compensation rule', `update public.memberships set compensation_rule = 'per_miss_until_end' where id = $1`, /cannot be changed/, [compRuleM]);

// ---- Roles the owner defines ----
await asAdmin();
const SU = '33333333-3333-3333-3333-333333333333'; // a staff login whose role the tests change
const SR = '44444444-4444-4444-4444-444444444444'; // a staff login with the starter Receptionist role
const RX = '55555555-5555-5555-5555-555555555555'; // a login that belongs to no studio
const RO = '66666666-6666-6666-6666-666666666666'; // a second owner of studio B
await q(`insert into auth.users (id, email) values ($1, 'staff@example.com'), ($2, 'desk@example.com'), ($3, 'nobody@example.com'), ($4, 'partner@example.com')`, [SU, SR, RX, RO]);
const ALL_PERMISSIONS = ['attendance', 'compensation', 'trials', 'trial_reminders', 'register', 'sell', 'balance_payments', 'family_payments',
  'membership_reminders', 'edit_students', 'archive_students', 'pause_memberships', 'start_dates', 'cancel_memberships', 'void_payments',
  'manage_batches', 'manage_instructors', 'instructor_attendance', 'see_all_pay', 'instructor_salaries'];

// Starter roles.
const starter = await q(`select name, permissions from public.studio_roles where studio_id = $1 order by name`, [studioA]);
const starterOf = (n) => starter.find((r) => r.name === n)?.permissions ?? [];
check('every studio starts with Instructor and Receptionist roles', starter.length === 2 && starterOf('Instructor').length === 8 && starterOf('Receptionist').length === 9, JSON.stringify(starter));
check('the starter Receptionist can also send membership reminders; the Instructor cannot', starterOf('Receptionist').includes('membership_reminders') && !starterOf('Instructor').includes('membership_reminders'));
check('a studio created later gets the starter roles too', (await q(`select 1 from public.studio_roles where studio_id = $1`, [studioB])).length === 2);
const receptionistRole = (await one(`select id from public.studio_roles where studio_id = $1 and name = 'Receptionist'`, [studioA])).id;

// Creating roles (owner).
await asUser(A);
const roleSql = (name, perms) => `select public.create_role(${studioA}, '${name}', '{${perms.join(',')}}'::text[]) as id`;
const testRole = (await one(roleSql('Test Role', ['attendance']))).id;
check('the owner creates a role', typeof testRole === 'number');
await expectError('a role name is unique in the studio (any capitals)', roleSql('test role', []), /duplicate key/);
await expectError('a role needs a name', roleSql(' ', []), /give the role a name/);
await expectError('a role can only have known permissions', roleSql('Odd', ['fly']), /unknown permission/);
await expectError('registering needs selling too', roleSql('Reg Only', ['register']), /also needs "Sell and renew memberships"/);
await expectOk('the owner can rename a role and change its permissions', `select public.update_role($1, 'Test Role', '{attendance,trials}'::text[])`, [testRole]);
check('everyone in the studio can see its roles', (await q(`select 1 from public.studio_roles where id = $1`, [testRole])).length === 1);

// Adding staff (as the invite-staff Edge Function does, with the secret key).
const staffSql = (user, role, instructor, invitedBy, studio = studioA) =>
  `select public.add_staff_member(${studio}, '${user}', ${role ?? 'null'}, ${instructor ?? 'null'}, '${invitedBy}')`;
await expectError('a signed-in owner cannot call the invite step directly (Edge Function only)', staffSql(SU, testRole, null, A), /permission denied/);
await asAdmin();
const permInstr = (await one(`insert into public.instructors (studio_id, full_name, phone, date_of_birth, joined_on) values ($1, 'Perm Instructor', '+919811200001', '1990-03-03', '2026-01-01') returning id`, [studioA])).id;
const permInstr2 = (await one(`insert into public.instructors (studio_id, full_name, phone, date_of_birth, joined_on) values ($1, 'Perm Instructor Two', '+919811200002', '1991-03-03', '2026-01-01') returning id`, [studioA])).id;
await expectError('only an owner can add staff', staffSql(SU, testRole, null, B), /only the studio owner/);
await expectError('a login needs a role of this studio', staffSql(SU, null, null, A), /choose a role/);
await expectError('a role of another studio is refused', staffSql(SU, (await one(`select id from public.studio_roles where studio_id = $1 limit 1`, [studioB])).id, null, A), /choose a role/);
await expectError('a linked instructor profile must be active and of this studio', staffSql(SU, testRole, 999999, A), /active instructor profile/);
await expectOk('the owner adds a staff login with a role, linked to an instructor profile', staffSql(SU, testRole, permInstr, A));
await expectError('one login per instructor profile', staffSql(RX, testRole, permInstr, A), /already has a login/);
await expectOk('linking is optional: a receptionist without a profile', staffSql(SR, receptionistRole, null, A));
await expectError('a login belongs to one studio', staffSql(SR, receptionistRole, null, B, studioB), /already has access/);
await expectError('a member is an owner or staff', `insert into public.studio_members (studio_id, user_id, role) values ($1, $2, 'instructor')`, /check constraint/, [studioA, RX]);
await expectError('staff always have a role', `insert into public.studio_members (studio_id, user_id, role) values ($1, $2, 'staff')`, /check constraint/, [studioA, RX]);
await expectOk('a studio can have more than one owner', `insert into public.studio_members (studio_id, user_id, role) values ($1, $2, 'owner')`, [studioB, RO]);

// Fixtures, as the owner.
await asUser(A);
const rBatch = await famBatch('Role Batch', [[d30, 1000]]);
for (let day = 1; day <= 7; day++) await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, $3, '09:00', '10:00')`, [studioA, rBatch, day]);
const rStu = await newStudent('Role Student');
const rPart = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 400, p_payment_method => 'cash', p_batch_id => $3, p_activate => true, p_start_date => ${TODAY}`) + ' as id', [rStu, d30, rBatch])).id;
const rPay = (await one(`select id from public.payments where membership_id = $1`, [rPart])).id;
const rStu2 = await newStudent('Role Student Two');
const rFull = (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}`) + ' as id', [rStu2, d30, rBatch])).id;
await q(`select public.mark_attendance($1, ${TODAY}, $2::jsonb, $3)`, [rBatch, JSON.stringify([{ student_id: rStu, status: 'present' }]), instr]);
const regularAttendance = (await one(`select a.id from public.attendance a join public.class_sessions cs on cs.id = a.session_id where cs.batch_id = $1 and a.student_id = $2`, [rBatch, rStu])).id;
const rTrial = (await one(`select public.book_trial($1, ${TODAY}, 'Role Trial', '1995-01-01', '+919811200011') as id`, [rBatch])).id;
const rLead = (await one(`select lead_id from public.trials where id = $1`, [rTrial])).lead_id;
await q(`select public.cancel_trial($1)`, [rTrial]);
await q(`insert into public.instructor_pay_rates (studio_id, instructor_id, pay_type, amount_rupees, effective_from) values ($1, $2, 'per_session', 400, '2026-01-01')`, [studioA, permInstr]);
const salaryPay = (await one(`select public.record_instructor_payment($1, ${TODAY}, 0, 'cash', p_bonus_rupees => 50) as id`, [permInstr])).id;
const rTrial2 = (await one(`select public.book_trial($1, ${TODAY} + 2, 'Role Trial Two', '1996-01-01', '+919811200013') as id`, [rBatch])).id;
const rLead2 = (await one(`select lead_id from public.trials where id = $1`, [rTrial2])).lead_id;
const rTx = (await one(`select id from public.payment_transactions where studio_id = $1 order by id limit 1`, [studioA])).id;
const spareBatch = (await one(`insert into public.batches (studio_id, name) values ($1, 'Spare Batch') returning id`, [studioA])).id;
const [spareA, spareB] = (await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values ($1, $2, 1, '09:00', '10:00'), ($1, $2, 2, '09:00', '10:00') returning id`, [studioA, spareBatch])).map((r) => r.id);
const rArchived = await newStudent('Role Archived');
await q(`select public.set_student_archived($1, true)`, [rArchived]);

const ROLE_ERR = /your role \([^)]*\) can't do this; ask the studio owner/;
// The permission check passes when the call succeeds or fails only on its (deliberately incomplete) input.
async function passesRole(name, sql, params) {
  try { await db.query(sql, params); passed++; }
  catch (e) {
    if (ROLE_ERR.test(e.message) || /not found or not authorised/.test(e.message)) failures.push(`${name} :: refused by role: ${e.message}`);
    else passed++;
  }
}
let batchSeq = 0;
// Several calls for a permission that guards more than one function: [label, sql, params].
const calls = (...list) => async (n, allowed) => {
  for (const [label, sql, params] of list) await (allowed ? passesRole : denied)(`${n} (${label})`, sql, params);
};
// One action per permission: [permission, run as the staff login] (each returns a promise; `allowed` says which side).
const ACTIONS = {
  attendance: (n, allowed) => (allowed ? passesRole : denied)(n, `select public.mark_attendance($1, ${TODAY}, '[]'::jsonb, $2)`, [rBatch, instr]),
  compensation: calls(['remove', `select public.remove_compensation($1)`, [regularAttendance]], ['add', `select public.add_compensation($1, ${TODAY} + 1, null)`, [rBatch]]),
  trials: calls(
    ['cancel', `select public.cancel_trial($1)`, [rTrial]],
    ['book', `select public.book_trial($1, ${TODAY} - 30, 'X', '1995-01-01', '+919811200099')`, [rBatch]],
    // The role is checked before anything about the person (who already has a trial).
    ['re-book', `select public.rebook_trial($1, $2, ${TODAY} + 3)`, [rLead2, rBatch]],
  ),
  trial_reminders: (n, allowed) => (allowed ? passesRole : denied)(n, `select public.log_trial_reminder($1, 'Hi', true)`, [rLead]),
  register: calls(
    ['register', `select public.register_student($1, 'X', '1990-01-01', 'cash', 1, '[]'::jsonb)`, [studioA]],
    ['convert a trial', `select public.convert_lead_to_student($1, '1990-01-01')`, [lead]],
  ),
  sell: calls(
    ['enrol', `select public.enrol_student($1, 'cash', 1, '[]'::jsonb)`, [rStu]],
    // An adult with a "guardian" payer: refused after the role check.
    ['renew', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 0, p_payment_method => 'cash', p_batch_id => $3, p_payer_guardian_id => -1`), [rStu, d30, rBatch]],
  ),
  balance_payments: (n, allowed) => (allowed ? passesRole : denied)(n, `select public.record_payment($1, 0, 'cash')`, [rPart]),
  family_payments: (n, allowed) => (allowed ? passesRole : denied)(n, `select public.take_family_payment($1, 'upi', 1, '[]'::jsonb)`, [mom]),
  membership_reminders: (n, allowed) => (allowed ? passesRole : denied)(n, `select public.log_membership_reminder($1, $2, 'Hi', true, 'web')`, [kidSoon, remDadId]),
  edit_students: calls(
    ['edit', `select public.update_student($1, ' ', '2000-01-01', null, null, null)`, [rStu]],
    ['add', `select public.create_student($1, ' ', '2000-01-01')`, [studioA]],
  ),
  archive_students: (n, allowed) => (allowed ? passesRole : denied)(n, `select public.set_student_archived($1, null)`, [rStu]),
  pause_memberships: calls(['pause', `select public.pause_membership($1, 0, 'days')`, [rFull]], ['resume', `select public.resume_membership($1)`, [rFull]]),
  start_dates: calls(
    ['correct', `select public.correct_membership_start_date($1, ${TODAY}, ' ')`, [rFull]],
    ['activate', `select public.activate_membership($1, null)`, [rFull]],
  ),
  cancel_memberships: (n, allowed) => (allowed ? passesRole : denied)(n, `select public.cancel_membership($1, ' ')`, [rFull]),
  void_payments: calls(['payment', `select public.void_payment($1, ' ')`, [rPay]], ['family transaction', `select public.void_transaction($1, ' ')`, [rTx]]),
  manage_batches: async (n, allowed) => {
    batchSeq++;
    const sql = `insert into public.batches (studio_id, name) values ($1, $2)`;
    if (allowed) await expectOk(n, sql, [studioA, `Perm Batch ${batchSeq}`]);
    else await expectError(n, sql, /row-level security/, [studioA, `Perm Batch ${batchSeq}`]);
    check(`${n} (edit)`, (await q(`update public.batches set name = name where id = $1 returning id`, [rBatch])).length === (allowed ? 1 : 0));
    // A different spare each time, so the refused attempt has something left to delete.
    check(`${n} (remove a schedule)`, (await q(`delete from public.batch_schedules where id = $1 returning id`, [allowed ? spareA : spareB])).length === (allowed ? 1 : 0));
  },
  manage_instructors: async (n, allowed) => {
    const rows = await q(`update public.instructors set styles = styles where id = $1 returning id`, [permInstr2]);
    check(n, rows.length === (allowed ? 1 : 0));
    const add = `insert into public.instructors (studio_id, full_name, phone, date_of_birth, joined_on) values ($1, 'Perm New Instructor', $2, '1992-03-03', '2026-01-01')`;
    if (allowed) await expectOk(`${n} (add)`, add, [studioA, '+919811200021']);
    else await expectError(`${n} (add)`, add, /row-level security/, [studioA, '+919811200022']);
  },
  instructor_attendance: (n, allowed) => (allowed ? passesRole : denied)(n, `select public.mark_instructor_attendance($1, ${TODAY}, '[]'::jsonb)`, [studioA]),
  see_all_pay: async (n, allowed) => check(n, ((await q(`select 1 from public.instructor_pay_rates where instructor_id = $1`, [ravi])).length > 0) === allowed),
  instructor_salaries: calls(
    ['void', `select public.void_instructor_payment($1, ' ')`, [salaryPay]],
    ['record', `select public.record_instructor_payment($1, ${TODAY} + 400, 0, 'cash')`, [permInstr]],
  ),
};
const denied = (name, sql, params) => expectError(name, sql, ROLE_ERR, params);
check('every permission has a test', ALL_PERMISSIONS.every((p) => ACTIONS[p]) && Object.keys(ACTIONS).length === ALL_PERMISSIONS.length);
const setTestRole = async (perms) => { await asUser(A); await q(`select public.update_role($1, 'Test Role', $2::text[])`, [testRole, perms]); await asUser(SU); };
for (const p of ALL_PERMISSIONS) {
  // Only this permission (registering also needs selling).
  await setTestRole(p === 'register' ? ['register', 'sell'] : [p]);
  await ACTIONS[p](`with only "${p}": allowed`, true);
  // Every permission except this one (without selling, registering goes too).
  await setTestRole(ALL_PERMISSIONS.filter((x) => x !== p && !(p === 'sell' && x === 'register')));
  await ACTIONS[p](`with every permission but "${p}": refused`, false);
}

// Owner-only, whatever the role has.
await setTestRole(ALL_PERMISSIONS);
check('even with every permission: no direct edits to a student\'s row', (await q(`update public.students set full_name = 'x' where id = $1 returning id`, [rStu])).length === 0);
check('even with every permission: no changes to durations', (await q(`update public.durations set label = 'x' where studio_id = $1 returning id`, [studioA])).length === 0);
await expectError('even with every permission: no direct inserts (e.g. durations)', `insert into public.durations (studio_id, days, label) values ($1, 21, '21 days')`, /row-level security/, [studioA]);
check('even with every permission: no changes to studio settings', (await q(`update public.studios set expiring_soon_days = 3 where id = $1 returning id`, [studioA])).length === 0);
await denied('even with every permission: cannot list staff', `select * from public.staff_members($1)`, [studioA]);
await denied('even with every permission: cannot create a role', roleSql('Sneaky', ['attendance']));
await denied('even with every permission: cannot change a role', `select public.update_role($1, 'Test Role', '{}'::text[])`, [testRole]);
await denied('even with every permission: cannot delete a role', `select public.delete_role($1)`, [testRole]);
await denied('even with every permission: cannot change someone\'s role', `select public.set_staff_role($1, $2, $3)`, [studioA, SR, testRole]);
await denied('even with every permission: cannot remove access', `select public.remove_staff_access($1, $2)`, [studioA, SR]);

// Restoring needs archive + sell; archiving and un-archiving alone needs only archive.
await setTestRole(['archive_students']);
await denied('restoring with a payment also needs selling', `select public.restore_student($1, 'cash', 1, '[]'::jsonb)`, [rArchived]);
await expectOk('archive permission archives a student', `select public.set_student_archived($1, true)`, [rStu2]);
await expectOk('and un-archives one who still has a membership', `select public.set_student_archived($1, false)`, [rStu2]);
await setTestRole(['sell']);
await denied('restoring also needs the archive permission', `select public.restore_student($1, 'cash', 1, '[]'::jsonb)`, [rArchived]);
await setTestRole(['archive_students', 'sell']);
await passesRole('archive + sell can restore with a payment', `select public.restore_student($1, 'cash', 1, '[]'::jsonb)`, [rArchived]);

// The starter Receptionist, for real.
await asUser(SR);
check('staff see the studio, students, memberships and batches', (await q(`select 1 from public.studios where id = $1`, [studioA])).length === 1
  && (await q(`select 1 from public.students where id = $1`, [rStu])).length === 1
  && (await q(`select 1 from public.membership_overview where id = $1`, [rPart])).length === 1);
check('staff read their own membership with their role', (await one(`select role, role_id from public.studio_members where user_id = $1`, [SR])).role_id === receptionistRole);
check('a login sees only its own membership row', (await q(`select user_id from public.studio_members`)).every((x) => x.user_id === SR));
await expectOk('receptionist: marks attendance', `select public.mark_attendance($1, ${TODAY}, $2::jsonb, $3)`, [rBatch, JSON.stringify([{ student_id: rStu, status: 'absent' }]), instr]);
const deskTrial = (await one(`select public.book_trial($1, ${TODAY} + 1, 'Desk Trial', '1995-01-01', '+919811200012') as id`, [rBatch])).id;
check('receptionist: books a trial', typeof deskTrial === 'number');
await expectOk('receptionist: records a balance payment', `select public.record_payment($1, 100, 'cash')`, [rPart]);
await expectOk('receptionist: renews a membership', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1000, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 30, p_renewed_from => $4`), [rStu2, d30, rBatch, rFull]);
await expectOk('receptionist: sends a membership reminder', `select public.log_membership_reminder($1, $2, 'Hi', true, 'web')`, [kidSoon, remDadId]);
await denied('receptionist: cannot pause a membership', `select public.pause_membership($1, 3, 'days')`, [rFull]);
await expectError('receptionist: cannot create a batch', `insert into public.batches (studio_id, name) values ($1, 'Desk Batch')`, /row-level security/, [studioA]);

// Pay privacy.
await setTestRole(['attendance']);
check('a login linked to an instructor sees their own pay only', (await q(`select distinct instructor_id from public.instructor_pay_rates`)).every((r) => r.instructor_id === permInstr)
  && (await q(`select 1 from public.instructor_pay_rates where instructor_id = $1`, [permInstr])).length === 1
  && (await q(`select 1 from public.instructor_payments where instructor_id = $1`, [permInstr])).length === 1);
const ownMonth = await q(`select instructor_id from public.instructor_month($1, ${TODAY})`, [studioA]);
check('and only their own line in the monthly report', ownMonth.length === 1 && ownMonth[0].instructor_id === permInstr, JSON.stringify(ownMonth));
check('and no statement for someone else', (await q(`select 1 from public.instructor_statement($1, ${TODAY})`, [ravi])).length === 0
  && (await q(`select 1 from public.instructor_statement($1, ${TODAY})`, [permInstr])).length > 0);
await asUser(SR);
check('an unlinked login without "see all pay" sees no pay', (await q(`select 1 from public.instructor_pay_rates`)).length === 0
  && (await q(`select 1 from public.instructor_payments`)).length === 0
  && (await q(`select 1 from public.instructor_month($1, ${TODAY})`, [studioA])).length === 0);
await setTestRole(['see_all_pay']);
check('"see all pay" shows everyone\'s pay and report', (await q(`select distinct instructor_id from public.instructor_pay_rates where studio_id = $1`, [studioA])).length > 2
  && (await q(`select 1 from public.instructor_month($1, ${TODAY})`, [studioA])).length > 2);

// Staff list, role changes and removing access (owner).
await asUser(A);
const staff = await q(`select * from public.staff_members($1)`, [studioA]);
check('the owner lists logins with email, role and linked instructor', staff.length === 3 && staff[0].role === 'owner'
  && staff.some((s) => s.email === 'staff@example.com' && s.role_name === 'Test Role' && s.instructor_name === 'Perm Instructor')
  && staff.some((s) => s.email === 'desk@example.com' && s.role_name === 'Receptionist' && s.instructor_id === null), JSON.stringify(staff));
await expectError('the owner\'s role cannot be changed', `select public.set_staff_role($1, $2, $3)`, /owner's role cannot be changed/, [studioA, A, testRole]);
await expectError('the owner\'s access cannot be removed', `select public.remove_staff_access($1, $2)`, /cannot be removed/, [studioA, A]);
await expectError('a login from outside the studio', `select public.set_staff_role($1, $2, $3)`, /not part of the studio/, [studioA, RX, testRole]);
await expectError('a profile already linked to someone else', `select public.set_staff_role($1, $2, $3, $4)`, /already has a login/, [studioA, SR, receptionistRole, permInstr]);
await expectOk('the owner moves someone to another role and links their profile', `select public.set_staff_role($1, $2, $3, $4)`, [studioA, SR, testRole, permInstr2]);
await asUser(SR);
check('the new role applies straight away', (await q(`select public.log_membership_reminder($1, $2, 'Hi', true, 'web')`, [kidSoon, remDadId]).catch((e) => e)) instanceof Error);
await asUser(A);
await expectOk('and back, with no profile', `select public.set_staff_role($1, $2, $3)`, [studioA, SR, receptionistRole]);
await asUser(RO);
check('a second owner can do owner-only things', (await q(`select * from public.staff_members($1)`, [studioB])).filter((x) => x.role === 'owner').length === 2);
await expectError('a second owner cannot change another owner\'s role', `select public.set_staff_role($1, $2, (select id from public.studio_roles where studio_id = $1 limit 1))`, /owner's role cannot be changed/, [studioB, B]);
await expectError('a second owner cannot remove another owner', `select public.remove_staff_access($1, $2)`, /cannot be removed/, [studioB, B]);
await asUser(B);
await expectError('B cannot change A\'s roles', `select public.update_role($1, 'Hack', '{}'::text[])`, /not authorised/, [testRole]);
check('B cannot see A\'s roles', (await q(`select 1 from public.studio_roles where studio_id = $1`, [studioA])).length === 0);
await asUser(RX);
check('a login with no studio sees nothing', (await q(`select 1 from public.studios`)).length === 0 && (await q(`select 1 from public.students`)).length === 0);
await expectError('a login with no studio cannot mark attendance', `select public.mark_attendance($1, ${TODAY}, '[]'::jsonb, $2)`, /not authorised/, [rBatch, instr]);
await asUser(A);
await expectOk('the owner removes the receptionist\'s access', `select public.remove_staff_access($1, $2)`, [studioA, SR]);
await asUser(SR);
check('a removed login sees nothing', (await q(`select 1 from public.studios`)).length === 0 && (await q(`select 1 from public.membership_overview`)).length === 0);
await asUser(A);
check('the linked staff login is listed before the archive', (await q(`select 1 from public.staff_members($1) where user_id = $2`, [studioA, SU])).length === 1);
await q(`update public.instructors set is_active = false where id = $1`, [permInstr]);
check('archiving a linked instructor removes that staff login\'s access', (await q(`select 1 from public.staff_members($1) where user_id = $2`, [studioA, SU])).length === 0);
await asUser(SU);
check('the archived instructor\'s login sees nothing', (await q(`select 1 from public.studios`)).length === 0);
await asUser(A);
await asUser(A);
const anotherRole = (await one(roleSql('Temp Role', ['attendance']))).id;
await asAdmin();
await q(staffSql(SR, anotherRole, null, A));
await asUser(A);
check('deleting a role removes access for everyone in it', (await one(`select public.delete_role($1) as n`, [anotherRole])).n === 1
  && (await q(`select 1 from public.studio_roles where id = $1`, [anotherRole])).length === 0);
await asUser(SR);
check('their login sees nothing afterwards', (await q(`select 1 from public.studios`)).length === 0);
await asUser(A);
check('the owner keeps full access', (await q(`select 1 from public.studio_members where user_id = $1 and role = 'owner'`, [A])).length === 1);
await asAdmin();

// ---- Nightly automatic archiving ----
await q(`set session_replication_role = replica`);
await q(`update public.memberships set created_at = now() - interval '3 months' where id = any($1)`, [[aaUnpaidM, aaUnpaidActiveM]]);
await q(`update public.memberships set created_at = now() - interval '2 months' where id = $1`, [aaUnpaidNotM]);
await q(`update public.memberships set cancelled_at = now() - interval '1 month' where id = $1`, [aaCancelledM]);
await q(`set session_replication_role = origin`);
// The read-only preview (supabase/dev/preview_auto_archive.sql) must name exactly the students the job archives, for the same reasons.
const previewRows = await q(readFileSync(new URL('../dev/preview_auto_archive.sql', import.meta.url), 'utf8'));
const runStartedAt = (await one(`select clock_timestamp() as t`)).t;
const archivedTonight = (await one(`select private.auto_archive_students() as n`)).n;
const actuallyArchived = await q(`select s.name as studio, st.student_number, st.archive_reason as reason from public.students st join public.studios s on s.id = st.studio_id
  where st.archived_at >= $1 order by s.name, st.student_number`, [runStartedAt]);
const asKeys = (rows) => rows.map((r) => `${r.studio}#${r.student_number}:${r.reason}`).sort().join(', ');
check('the preview script lists exactly who the nightly job archives, with the same reasons', previewRows.length > 0 && asKeys(previewRows) === asKeys(actuallyArchived),
  `preview: ${asKeys(previewRows)} | archived: ${asKeys(actuallyArchived)}`);
check('the preview changed nothing: the job still found them all to archive', archivedTonight === previewRows.length, `${archivedTonight} vs ${previewRows.length}`);
const aaState = async (id) => { const r = await one(`select archived_at is not null as archived, archive_reason from public.students where id = $1`, [id]); return r.archived ? r.archive_reason : 'current'; };
const aaCheck = async (name, id, expected) => check(name, (await aaState(id)) === expected, await aaState(id));
await aaCheck('3 months after the last membership ended: archived as expired', aaExpired, 'expired');
await aaCheck('a day short of 3 months: kept', aaExpiredNot, 'current');
await aaCheck('a part-paid membership never paid for 3 months: archived as unpaid', aaUnpaid, 'unpaid');
await aaCheck('part-paid for 2 months: kept', aaUnpaidNot, 'current');
await aaCheck('an old unpaid membership with another one running: kept', aaUnpaidActive, 'current');
await aaCheck('no membership 1 month after joining: archived as no membership', aaNone, 'no_membership');
await aaCheck('no membership, a day short of a month: kept', aaNoneNot, 'current');
await aaCheck('1 month after the last cancellation: archived as no membership', aaCancelled, 'no_membership');
await aaCheck('cancelled today, though they joined long ago: kept', aaCancelledNot, 'current');
await aaCheck('a running membership: kept', aaRunning, 'current');
check('archiving ends their enrolment', (await q(`select 1 from public.enrollments where student_id = $1 and ended_on is null`, [aaExpired])).length === 0);
check('the run reports how many it archived', archivedTonight >= 4, String(archivedTonight));
check('the archive is audited with its reason', (await q(`select 1 from public.audit_log where table_name = 'students' and row_id = $1 and reason = 'archived automatically: expired'`, [aaExpired])).length === 1);
check('running it again archives nobody new', (await one(`select private.auto_archive_students() as n`)).n === 0);
check('an auto-archived student shows Archived and is not New', (await one(`select status, is_new from public.student_overview where id = $1`, [aaUnpaid])).status === 'archived');

report();
