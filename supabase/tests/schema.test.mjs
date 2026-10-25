// Business-rule checks for the schema, run as Supabase's roles (owner A, owner B, anon, admin).
// Usage: node schema.test.mjs [migrations-dir]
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
  failures.push(`test stopped early: ${e.message}`);
  report();
});

function norm(row) {
  for (const k of Object.keys(row)) if (typeof row[k] === 'bigint') row[k] = Number(row[k]);
  return row;
}
async function q(sql, params) { return (await db.query(sql, params)).rows.map(norm); }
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

const instr = (await one(`insert into public.instructors (studio_id, full_name) values ($1, 'Asha') returning id`, [studioA])).id;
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
check('student inactive after window', (await one(`select status from public.student_overview where id = $1`, [stu5])).status === 'inactive');

const trial = (await one(`select public.book_trial($1, private.studio_today($2), 'Trial Kid', '+919844444444', p_source => 'instagram') as id`, [bolly, studioA])).id;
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
const sess = (await one(`select public.mark_attendance($1, private.studio_today($2), $3::jsonb) as id`, [bolly, studioA, entries])).id;
check('attendance rows written (2 students + 1 trial)', (await q(`select 1 from public.attendance where session_id = $1`, [sess])).length === 3);
check('today\'s classes shows attendance taken', (await one(`select attendance_taken from public.todays_classes where batch_id = $1`, [bolly])).attendance_taken === true);
check('trial attended moves lead to trial_attended', (await one(`select status from public.leads where id = $1`, [lead])).status === 'trial_attended');
roster = await q(`select * from public.attendance_roster($1, private.studio_today($2))`, [bolly, studioA]);
check('roster shows saved statuses', roster.length === 3 && roster.every(x => x.attendance_status !== null), JSON.stringify(roster));
await expectOk('re-marking updates status', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb)`, [bolly, studioA, JSON.stringify([{ student_id: stu3, status: 'present' }])]);
check('re-mark changed absent -> present', (await one(`select status from public.attendance where session_id = $1 and student_id = $2`, [sess, stu3])).status === 'present');
const outsider = await newStudent('Outsider');
await expectError('student not enrolled in batch rejected', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb)`, /invalid/, [bolly, studioA, JSON.stringify([{ student_id: outsider, status: 'present' }])]);
const riya = (await one(`select id from public.students where full_name = 'Riya'`)).id;
await expectError('student awaiting activation cannot be marked', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb)`, /invalid/, [bolly, studioA, JSON.stringify([{ student_id: riya, status: 'present' }])]);
await expectError('expired membership cannot be marked', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb)`, /invalid/, [hiphop, studioA, JSON.stringify([{ student_id: stu5, status: 'present' }])]);
await expectError('future date rejected', `select public.mark_attendance($1, private.studio_today($2) + 1, $3::jsonb)`, /future/, [bolly, studioA, entries]);
await expectError('duplicate entry rejected', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb)`, /only once/, [bolly, studioA, JSON.stringify([{ student_id: stu.id, status: 'present' }, { student_id: stu.id, status: 'absent' }])]);
await expectError('duplicate trial entry rejected', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb)`, /only once/, [bolly, studioA, JSON.stringify([{ trial_id: trial, status: 'present' }, { trial_id: trial, status: 'absent' }])]);
check('student #1 and trial #1 coexist in one session', trial === stu.id && (await q(`select 1 from public.attendance where session_id = $1 and (student_id = 1 or trial_id = 1)`, [sess])).length === 2);
await expectError('bad status rejected', `select public.mark_attendance($1, private.studio_today($2), $3::jsonb)`, /invalid/, [bolly, studioA, JSON.stringify([{ student_id: stu.id, status: 'late' }])]);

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
await expectOk('mark yesterday', `select public.mark_attendance($1, private.studio_today($2) - 1, $3::jsonb)`, [histBatch, studioA, JSON.stringify([{ student_id: histStu, status: 'absent' }])]);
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
await expectOk('restore them', `update public.students set archived_at = null where id = $1`, [stu5]);
check('restore does not reopen enrolment for expired memberships', (await q(`select 1 from public.enrollments where student_id = $1 and ended_on is null`, [stu5])).length === 0);

// ---- Student status matches membership expiry ----
const studentStatus = async (name) => (await one(`select status from public.student_overview where full_name = $1`, [name])).status;
check('student with a membership expiring soon shows expiring_soon', (await studentStatus('Status -22')) === 'expiring_soon');
check('student whose membership ends today shows expires_today', (await studentStatus('Status -29')) === 'expires_today');
check('student with a comfortably active membership shows active', (await studentStatus('Status -21')) === 'active');
const expiringM = (await one(`select m.id from public.memberships m join public.students s on s.id = m.student_id where s.full_name = 'Status -22'`)).id;
await expectOk('renew the expiring membership', cm(`p_student_id => (select student_id from public.memberships where id = $1), p_duration_id => $2, p_payment_rupees => 2500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => private.studio_today($4) + 8, p_renewed_from => $1`), [expiringM, d30, hiphop, studioA]);
check('renewed student no longer shows as expiring', (await studentStatus('Status -22')) === 'active');

await expectError('owner cannot write reminder logs directly', `insert into public.reminder_logs (studio_id, membership_id, recipient, phone, message, reminder_kind, outcome, platform)
  values ($1, $2, 'student', '+919876543210', 'x', 'expired', 'owner_confirmed_sent', 'ios')`, /permission denied/, [studioA, fullM]);
await expectError('reminder log edit blocked', `update public.reminder_logs set outcome = 'owner_confirmed_not_sent'`, /permission denied/);

// ---- Trials ----
const TODAY = `private.studio_today(${studioA})`;
const tBatch = (await one(`insert into public.batches (studio_id, name, capacity) values ($1, 'Trial Batch', 1) returning id`, [studioA])).id;
const closedBatch = (await one(`insert into public.batches (studio_id, name, is_active) values ($1, 'Closed Trial Batch', false) returning id`, [studioA])).id;
// Classes today and 3 days from now; nothing tomorrow and nothing on the other weekdays.
await q(`insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time) values
  ($1, $2, extract(isodow from ${TODAY})::int, '07:00', '08:00'),
  ($1, $2, extract(isodow from ${TODAY} + 3)::int, '07:00', '08:00'),
  ($1, $3, extract(isodow from ${TODAY})::int, '07:00', '08:00')`, [studioA, tBatch, closedBatch]);
const book = async (name, phone, dateSql, extra = '') =>
  (await one(`select public.book_trial($1, ${dateSql}, $2, $3${extra}) as id`, [tBatch, name, phone])).id;
const leadOf = async (trialId) => (await one(`select lead_id from public.trials where id = $1`, [trialId])).lead_id;
const overview = (leadId) => one(`select * from public.trial_overview where lead_id = $1`, [leadId]);

const leadsBefore = (await one(`select count(*)::int as n from public.leads`)).n;
const tToday = await book('  Dhana  ', '+919811111111', TODAY,
  `, p_email => 'dhana@example.com', p_guardian_name => ' Mother ', p_guardian_phone => '+919822222222', p_source => 'walk-in', p_notes => '  asked about weekdays '`);
const dhana = await one(`select * from public.leads where id = $1`, [await leadOf(tToday)]);
check('book_trial creates the lead with trimmed details and status', dhana.full_name === 'Dhana' && dhana.status === 'trial_scheduled' && dhana.guardian_name === 'Mother'
  && dhana.guardian_phone === '+919822222222' && dhana.email === 'dhana@example.com' && dhana.notes === 'asked about weekdays' && dhana.source === 'walk-in', JSON.stringify(dhana));
let dhanaRow = await overview(dhana.id);
check('a trial on its own day is in follow-up, with the batch shown', dhanaRow.stage === 'follow_up' && dhanaRow.batch_name === 'Trial Batch' && dhanaRow.trial_id === tToday && dhanaRow.attendance_status === null, JSON.stringify(dhanaRow));
const tToday2 = await book('Second Walk-in', '+919833333333', TODAY);
check('trials may exceed batch capacity (the app only warns)', (await q(`select 1 from public.trials where batch_id = $1 and not is_cancelled`, [tBatch])).length === 2);
const tFuture = await book('Future Fan', '+919844000001', `${TODAY} + 3`);
check('a future trial is booked, not yet follow-up', (await overview(await leadOf(tFuture))).stage === 'booked');
const tLast = await book('Last Week', '+919844000002', `${TODAY} - 7`);
check('a trial 7 days back is accepted and in follow-up', (await overview(await leadOf(tLast))).stage === 'follow_up');

await expectError('trial more than 7 days back rejected', `select public.book_trial($1, ${TODAY} - 8, 'Too Old', '+919844000003')`, /up to 7 days back/, [tBatch]);
await expectError('trial on a day the batch has no class rejected', `select public.book_trial($1, ${TODAY} + 1, 'Wrong Day', '+919844000003')`, /no class on that day/, [tBatch]);
await expectError('trial in an inactive batch rejected', `select public.book_trial($1, ${TODAY}, 'Closed', '+919844000003')`, /not active/, [closedBatch]);
await expectError('trial without a date rejected', `select public.book_trial($1, null, 'No Date', '+919844000003')`, /choose a trial date/, [tBatch]);
await expectError('trial in an unknown batch rejected', `select public.book_trial(999999, ${TODAY}, 'Nowhere', '+919844000003')`, /not authorised/);
await expectError('blank name rejected', `select public.book_trial($1, ${TODAY}, '   ', '+919844000003')`, /check constraint/, [tBatch]);
await expectError('missing name rejected', `select public.book_trial($1, ${TODAY}, null, '+919844000003')`, /null value/, [tBatch]);
await expectError('missing phone rejected', `select public.book_trial($1, ${TODAY}, 'No Phone', null)`, /null value/, [tBatch]);
await expectError('invalid phone rejected', `select public.book_trial($1, ${TODAY}, 'Bad Phone', 'abc')`, /check constraint/, [tBatch]);
await expectError('guardian name without phone rejected', `select public.book_trial($1, ${TODAY}, 'Half Guardian', '+919844000003', p_guardian_name => 'Mum')`, /check constraint/, [tBatch]);
await expectError('guardian phone without name rejected', `select public.book_trial($1, ${TODAY}, 'Half Guardian', '+919844000003', p_guardian_phone => '+919844000004')`, /check constraint/, [tBatch]);
await expectError('invalid guardian phone rejected', `select public.book_trial($1, ${TODAY}, 'Bad Guardian', '+919844000003', p_guardian_name => 'Mum', p_guardian_phone => '12345')`, /check constraint/, [tBatch]);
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
  && (await one(`select status from public.leads where id = $1`, [futureLead])).status === 'new' && (await overview(futureLead)).stage === 'no_trial');
await expectError('cancelling twice rejected', `select public.cancel_trial($1)`, /already cancelled/, [tFuture]);
await expectError('a trial that already took place cannot be cancelled', `select public.cancel_trial($1)`, /already taken place/, [tLast]);
await expectError('cancelling an unknown trial rejected', `select public.cancel_trial(999999)`, /not authorised/);
await expectError('rebook into a day with no class rejected', `select public.rebook_trial($1, $2, ${TODAY} + 1)`, /no class on that day/, [futureLead, tBatch]);
await expectError('rebook into an inactive batch rejected', `select public.rebook_trial($1, $2, ${TODAY})`, /not active/, [futureLead, closedBatch]);
const tRebook = (await one(`select public.rebook_trial($1, $2, ${TODAY} + 3) as id`, [futureLead, tBatch])).id;
check('rebooking after a cancellation works and reschedules the lead', (await overview(futureLead)).stage === 'booked' && (await one(`select status from public.leads where id = $1`, [futureLead])).status === 'trial_scheduled'
  && (await q(`select 1 from public.trials where lead_id = $1`, [futureLead])).length === 2);
check('the cancelled trial is not on the roster, the new one is', (await q(`select 1 from public.attendance_roster($1, ${TODAY} + 3) where full_name = 'Future Fan'`, [tBatch])).length === 1);

// Marking trial attendance (the shared mark_attendance function)
await expectOk('mark trial attendance today', `select public.mark_attendance($1, ${TODAY}, $2::jsonb)`, [tBatch, JSON.stringify([{ trial_id: tToday, status: 'present' }, { trial_id: tToday2, status: 'absent' }])]);
await expectOk('mark a past trial as a no-show', `select public.mark_attendance($1, ${TODAY} - 7, $2::jsonb)`, [tBatch, JSON.stringify([{ trial_id: tLast, status: 'absent' }])]);
dhanaRow = await overview(dhana.id);
check('trial attendance shows on the trial and moves the lead on', dhanaRow.attendance_status === 'present' && (await one(`select status from public.leads where id = $1`, [dhana.id])).status === 'trial_attended', JSON.stringify(dhanaRow));
check('a no-show is still in follow-up', (await overview(await leadOf(tLast))).attendance_status === 'absent' && (await overview(await leadOf(tLast))).stage === 'follow_up');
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
await expectError('a second live trial for one person is rejected by the database', `insert into public.trials (studio_id, lead_id, batch_id, trial_date) values ($1, $2, $3, ${TODAY} + 3)`, /duplicate key/, [studioA, lead14, tBatch]);
await expectError('a converted lead needs a student link', `update public.leads set status = 'converted' where id = $1`, /check constraint/, [lead14]);
await asUser(A);

check('14 days after the trial is the last follow-up day', (await overview(lead14)).stage === 'follow_up');
check('15 days after the trial is Trial Not Converted', (await overview(lead15)).stage === 'not_converted');
check('long-lapsed trials are Not Converted too', (await overview(lead40)).stage === 'not_converted');
check('a lead without a live trial shows as no_trial', (await overview(leadNone)).stage === 'no_trial');
check('the follow-up end date is the trial date plus 14', (await one(`select follow_up_ends_on = trial_date + 14 as ok from public.trial_overview where lead_id = $1`, [lead14])).ok === true);

// Reminders
const msg = 'Hi, thank you for trying Trial Batch. Would you like to join?';
const log1 = await one(`select public.log_trial_reminder($1, $2, true) as id`, [dhana.id, msg]);
const row1 = await one(`select * from public.trial_reminder_logs where id = $1`, [log1.id]);
check('reminder goes to the guardian when there is one, and records who wrote it', row1.recipient === 'guardian' && row1.phone === '+919822222222' && row1.outcome === 'owner_confirmed_sent' && row1.created_by === A && row1.trial_id === tToday, JSON.stringify(row1));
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
await expectError('a child has no phone of their own', `select public.create_student($1, 'Phoned', '2015-01-01', p_phone => '+919811000030', p_guardians => $2::jsonb)`, /no phone of their own/, [studioA, gj(['A', '+919811000021'])]);
await expectError('an adult has no guardians', `select public.create_student($1, 'Grownup', '1990-01-01', p_phone => '+919811000030', p_guardians => $2::jsonb)`, /adult has no guardians/, [studioA, gj(['A', '+919811000021'])]);
await expectError('an adult needs a phone', `select public.create_student($1, 'Grownup', '1990-01-01')`, /own phone/, [studioA]);
check('rejected students leave nothing behind', (await one(`select count(*)::int as n from public.students`)).n === studentCount && (await q(`select 1 from public.guardians where phone in ('+919811000021', '+919811000030')`)).length === 0);
await expectOk('an adult is saved with only their phone', `select public.create_student($1, 'Ritu', '1990-01-01', p_phone => '+919811000040')`, [studioA]);
await expectOk('a JSON null for the guardians means none (create)', `select public.create_student($1, 'Json Null', '1990-02-02', p_phone => '+919811000046', p_guardians => 'null'::jsonb)`, [studioA]);
await expectOk('a JSON null for the guardians means none (edit)', `select public.update_student((select id from public.students where full_name = 'Json Null'), 'Json Null', '1990-02-02', '+919811000046', null, 'null'::jsonb)`);
await expectError('direct guardian writes are blocked', `insert into public.guardians (studio_id, full_name, phone) values ($1, 'X', '+919811000050')`, /permission denied/, [studioA]);
await expectError('direct guardian links are blocked', `insert into public.student_guardians (studio_id, student_id, guardian_id, slot) values ($1, $2, $3, 2)`, /permission denied/, [studioA, aarav, await guardianId(DAD)]);
await expectError('direct guardian edits are blocked', `update public.guardians set full_name = 'Hacked'`, /permission denied/);
await expectError('a child cannot be given a phone directly', `update public.students set phone = '+919811000030' where id = $1`, /no phone of their own/, [aarav]);

// The 18th birthday: someone who turns 18 today is an adult, someone who turns 18 tomorrow is still a child.
await expectOk('turning 18 today makes an adult who needs a phone', `select public.create_student($1, 'Eighteen', (${TODAY} - interval '18 years')::date, p_phone => '+919811000041')`, [studioA]);
await expectError('an 18-year-old has no guardians', `select public.create_student($1, 'Eighteen B', (${TODAY} - interval '18 years')::date, p_phone => '+919811000042', p_guardians => $2::jsonb)`, /adult has no guardians/, [studioA, gj(['A', '+919811000021'])]);
await expectError('someone turning 18 tomorrow is still a child', `select public.create_student($1, 'Almost', (${TODAY} - interval '18 years' + interval '1 day')::date, p_phone => '+919811000043')`, /no phone of their own/, [studioA]);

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
await expectError('a date of birth corrected back needs the phone removed', `select public.update_student($1, 'Aarav K', '2014-09-09', '+919811000044', null, null)`, /no phone of their own/, [aarav]);
await expectOk('a corrected date of birth brings the guardians back', `select public.update_student($1, 'Aarav K', '2014-09-09', null, null, null)`, [aarav]);
check('the stored guardian shows again for the child', (await one(`select guardian1_phone, is_kid from public.student_overview where id = $1`, [aarav])).guardian1_phone === '+919811000004');
await expectError('an adult cannot become a child without a guardian', `select public.update_student($1, 'Ritu', '2015-01-01', null, null, null)`, /at least one guardian/, [(await one(`select id from public.students where full_name = 'Ritu'`)).id]);
await expectError('editing a missing student is rejected', `select public.update_student(999999, 'X', '2015-01-01', null, null, null)`, /not authorised/);
await expectError('creating a student in another studio is rejected', `select public.create_student($1, 'Spy', '1990-01-01', p_phone => '+919811000045')`, /not authorised/, [studioB]);

// ---- Paying for children: who paid ----
const dad = await guardianId(DAD);
const mom = await guardianId(MOM);
const neighbour = await guardianId(NEIGHBOUR);
const famBatch = async (name, prices) => {
  const id = (await one(`insert into public.batches (studio_id, name) values ($1, $2) returning id`, [studioA, name])).id;
  for (const [duration, price] of prices) await q(`insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values ($1, $2, $3, $4)`, [studioA, id, duration, price]);
  return id;
};
const fam1 = await famBatch('Family 1', [[d30, 1800], [d90, 5000]]);
const fam2 = await famBatch('Family 2', [[d30, 1800]]);
const fam3 = await famBatch('Family 3', [[d30, 1800]]);
const fam4 = await famBatch('Family 4', [[d30, 1800]]);
const kidMembership = (payer, extra = '') => cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1800, p_payment_method => 'upi', p_batch_id => $3, p_start_date => ${TODAY} - 20${payer ? ', p_payer_guardian_id => $4' : ''}${extra}`) + ' as id';

await expectError('a child\'s payment must say who paid', kidMembership(null), /choose which guardian paid/, [pranay, d30, fam1]);
await expectError('only a guardian of the child can pay', kidMembership(true), /not a guardian of this child/, [pranay, d30, fam1, neighbour]);
await expectError('a guardian of a sibling cannot pay for this child', kidMembership(true), /not a guardian of this child/, [pranaya, d30, fam1, dad]);
check('rejected payments left no membership behind', (await q(`select 1 from public.memberships where student_id in ($1, $2)`, [pranay, pranaya])).length === 0);
await expectError('an adult\'s payment cannot name a guardian', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY}, p_payer_guardian_id => $4`), /pays for themselves/, [stu.id, d30, salsa, dad]);
const pranayM1 = (await one(kidMembership(true), [pranay, d30, fam1, dad])).id;
const m1Pay = await one(`select * from public.payment_history where membership_id = $1`, [pranayM1]);
check('a child\'s payment records the paying guardian', m1Pay.payer_guardian_id === dad && m1Pay.payer_name === 'Dad' && m1Pay.payer_phone === DAD && m1Pay.transaction_id !== null && m1Pay.student_name === 'Pranay', JSON.stringify(m1Pay));
const adultPay = await one(`select * from public.payment_history where membership_id = $1`, [fullM]);
check('an adult\'s payment names nobody', adultPay.payer_guardian_id === null && adultPay.transaction_id !== null, JSON.stringify(adultPay));
const partialKid = await one(`select public.create_membership($1, $2, 500, 'cash', p_batch_id => $3, p_activate => false, p_payer_guardian_id => $4) as id`, [aarav, d30, fam4, await guardianId('+919811000004')]);
await expectError('a balance payment for a child must say who paid', `select public.record_payment($1, 100, 'cash')`, /choose which guardian paid/, [partialKid.id]);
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
const mkMem = async (studentId, startOffset, payer = null) =>
  (await one(cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + $4::int${payer ? ', p_payer_guardian_id => $5' : ''}`) + ' as id',
    payer ? [studentId, d30, salsa, startOffset, payer] : [studentId, d30, salsa, startOffset])).id;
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
await expectOk('renew the sister (paid by the mom)', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 1500, p_payment_method => 'cash', p_batch_id => $3, p_start_date => ${TODAY} + 3, p_renewed_from => $4, p_payer_guardian_id => $5`), [sisKid, d30, salsa, sisM, sibMom]);
await remindFails('a renewed membership gets no more reminders', /does not need a renewal reminder/, sisM, sibMom);
await expectOk('the brother is still reminded', `select public.log_membership_reminder($1, $2, 'Hi again', false, 'web')`, [broM, sibMom]);

const archKid = await probe(-22);
await expectOk('archive the child', `update public.students set archived_at = now() where id = $1`, [archKid.kid]);
await remindFails('an archived student gets no reminder', /archived/, archKid.membership, archKid.guardian);

// ---- Trial members with two guardians ----
const kidTrial = await book('Kid Trial', '+919866000001', TODAY, `, p_guardian_name => 'G One', p_guardian_phone => '+919866000002', p_guardian2_name => 'G Two', p_guardian2_phone => '+919866000003'`);
const kidLead = await leadOf(kidTrial);
const kidLeadRow = await overview(kidLead);
check('a trial member keeps both guardians', kidLeadRow.guardian_name === 'G One' && kidLeadRow.guardian_phone === '+919866000002' && kidLeadRow.guardian2_name === 'G Two' && kidLeadRow.guardian2_phone === '+919866000003', JSON.stringify(kidLeadRow));
await expectError('a second guardian needs the first', `select public.book_trial($1, ${TODAY}, 'Odd Trial', '+919866000010', p_guardian2_name => 'G Two', p_guardian2_phone => '+919866000003')`, /check constraint/, [tBatch]);
await expectError('the two trial guardians need different numbers', `select public.book_trial($1, ${TODAY}, 'Twin Trial', '+919866000011', p_guardian_name => 'A', p_guardian_phone => '+919866000002', p_guardian2_name => 'B', p_guardian2_phone => '+919866000002')`, /check constraint/, [tBatch]);
await expectError('a second guardian needs a name and phone', `select public.book_trial($1, ${TODAY}, 'Half Trial', '+919866000012', p_guardian_name => 'A', p_guardian_phone => '+919866000002', p_guardian2_name => 'B')`, /check constraint/, [tBatch]);
const reminderTo = async (lead, slot) => one(`select phone, recipient from public.trial_reminder_logs where id = (select max(id) from public.trial_reminder_logs where lead_id = $1)`, [lead]);
await expectOk('remind the primary guardian by default', `select public.log_trial_reminder($1, $2, true)`, [kidLead, msg]);
check('the default is the primary guardian', (await reminderTo(kidLead)).phone === '+919866000002');
await expectOk('remind the secondary guardian', `select public.log_trial_reminder($1, $2, true, 2)`, [kidLead, msg]);
check('slot 2 goes to the secondary guardian', (await reminderTo(kidLead)).phone === '+919866000003' && (await reminderTo(kidLead)).recipient === 'guardian');
await expectError('slot 3 is rejected', `select public.log_trial_reminder($1, $2, true, 3)`, /primary or the secondary guardian/, [kidLead, msg]);
await expectError('a missing slot is rejected', `select public.log_trial_reminder($1, $2, true, null)`, /primary or the secondary guardian/, [kidLead, msg]);
const oneGuardianLead = await leadOf(await book('One Guardian', '+919866000020', TODAY, `, p_guardian_name => 'Only', p_guardian_phone => '+919866000021'`));
await expectError('there may be no secondary guardian to remind', `select public.log_trial_reminder($1, $2, true, 2)`, /no secondary guardian/, [oneGuardianLead, msg]);
const noGuardianLead = await leadOf(await book('No Guardian', '+919866000030', TODAY));
await expectError('a trial member with no guardian has no secondary one either', `select public.log_trial_reminder($1, $2, true, 2)`, /no secondary guardian/, [noGuardianLead, msg]);
const convKid = (await one(`select public.convert_lead_to_student($1, '2016-06-06', p_guardians => $2::jsonb) as id`, [kidLead, gj(['G One', '+919866000002'], ['G Two', '+919866000003'])])).id;
check('a trial child converts with both guardians and no phone', (await linksOf(convKid)).length === 2 && (await one(`select phone from public.students where id = $1`, [convKid])).phone === null);
await expectError('converting an adult with guardians is rejected', `select public.convert_lead_to_student($1, '1990-06-06', p_phone => '+919866000030', p_guardians => $2::jsonb)`, /adult has no guardians/, [noGuardianLead, gj(['A', '+919866000002'])]);
check('the failed conversion left the lead alone', (await q(`select 1 from public.trial_overview where lead_id = $1`, [noGuardianLead])).length === 1);
await expectError('converting a child with a phone is rejected', `select public.convert_lead_to_student($1, '2016-06-06', p_phone => '+919866000030', p_guardians => $2::jsonb)`, /no phone of their own/, [noGuardianLead, gj(['A', '+919866000002'])]);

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

const rA = await newStudent('Renewed A');
const a = await mkRenewal(rA, rn1, -40, -3);
check('the old membership still reads Expired and is flagged renewed', JSON.stringify(await memberState(a.first)) === JSON.stringify({ status: 'expired', is_renewed: true, recently_renewed: false }), JSON.stringify(await memberState(a.first)));
check('a renewal that started 3 days ago is recently renewed', (await memberState(a.renewal)).recently_renewed === true && (await memberState(a.renewal)).status === 'active');
check('the student shows as recently renewed', (await studentState(rA)) === 'recently_renewed');

const rB = await newStudent('Renewed B');
const b7 = await mkRenewal(rB, rn1, -45, -7);
check('7 days after the renewal started is still recently renewed', (await memberState(b7.renewal)).recently_renewed === true && (await studentState(rB)) === 'recently_renewed');
const rB8 = await newStudent('Renewed B8');
const b8 = await mkRenewal(rB8, rn1, -46, -8);
check('8 days after it is no longer recent: the student is just active', (await memberState(b8.renewal)).recently_renewed === false && (await studentState(rB8)) === 'active');

const rC = await newStudent('Renewed C');
const c = await mkRenewal(rC, rn1, -20, 10);
check('a renewal that has not started yet is not recently renewed', (await memberState(c.renewal)).recently_renewed === false && (await studentState(rC)) === 'active');

const rD2 = await newStudent('Renewed D2');
const first2 = (await one(cmSimple(rn1, `${TODAY} - 20`), [rD2, d30, rn1])).id;
await expectOk('renew with a part payment that waits', cm(`p_student_id => $1, p_duration_id => $2, p_payment_rupees => 500, p_payment_method => 'cash', p_batch_id => $3, p_activate => false, p_renewed_from => $4`), [rD2, d30, rn1, first2]);
check('a renewal still awaiting activation is not recently renewed', (await studentState(rD2)) === 'active');

const rE = await newStudent('Renewed E');
const e = await mkRenewal(rE, rn1, -40, -3);
await expectOk('cancel the renewal', `select public.cancel_membership($1, 'wrong batch')`, [e.renewal]);
check('a cancelled renewal is no longer recently renewed and the old one reads expired again', (await memberState(e.renewal)).recently_renewed === false
  && (await memberState(e.first)).is_renewed === false && (await studentState(rE)) === 'inactive', await studentState(rE));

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
const h3 = (await one(cmSimple(rn1, `${TODAY}`, 1000, ', p_renewed_from => $4'), [rH, d30, rn1, h2])).id;
check('renewing twice: only the latest one is recently renewed', (await memberState(h2)).recently_renewed === false && (await memberState(h2)).is_renewed === true && (await memberState(h3)).recently_renewed === true && (await studentState(rH)) === 'recently_renewed');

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
await expectError('a paused student cannot be marked present', `select public.mark_attendance($1, ${TODAY}, $2::jsonb)`, /invalid/, [pzBatch, entriesPaused]);
await expectOk('the others in the list can be marked', `select public.mark_attendance($1, ${TODAY}, $2::jsonb)`, [pzBatch, JSON.stringify([{ student_id: pzMate, status: 'present' }])]);
check('nothing was saved for the paused student', (await q(`select 1 from public.attendance where student_id = $1`, [dhanaP])).length === 0);
await expectError('a paused student cannot be marked absent either', `select public.mark_attendance($1, ${TODAY}, $2::jsonb)`, /invalid/, [pzBatch, JSON.stringify([{ student_id: dhanaP, status: 'absent' }, { student_id: pzMate, status: 'present' }])]);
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
await expectError('B cannot mark A\'s attendance', `select public.mark_attendance($1, current_date, $2::jsonb)`, /not authorised/, [bolly, entries]);
await expectError('B cannot convert A\'s lead', `select public.convert_lead_to_student($1, '2015-01-01', p_phone => '+919800000009')`, /not authorised/, [lead]);
await expectError('B cannot book a trial in A\'s batch', `select public.book_trial($1, current_date, 'Spy', '+919800000010')`, /not authorised/, [tBatch]);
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
await expectError('anon cannot call trial functions', `select public.book_trial($1, current_date, 'x', '+919800000010')`, /permission denied/, [tBatch]);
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

report();
