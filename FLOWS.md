# DLegacy — five end-to-end flows, and how to change them

Five end-to-end flows through the app and the database, with notes on where to make common changes. Paths are relative to the repository root.

## 0. Mental model (read this first)

There is no backend server. The app has three layers:

| Layer | Where | Job |
|---|---|---|
| Screens | `src/app/**` (Expo Router; every file is a route) | Collect input, show friendly validation errors, call Supabase |
| Client | `src/lib/supabase.ts` | One supabase-js client. `loggingFetch` logs every request with its timing |
| Database | `supabase/migrations/*.sql` | **The source of truth.** Reads go to *views*. Writes for people, money and attendance go through *RPC functions*. Triggers enforce the rules that can never break |

**Rules of thumb**
- **The DB enforces every rule. The app repeats some of them only to give nicer messages.** If you change a rule, change the SQL first, then the TS mirror. The mirrored spots are marked with comments like "Must match…" or "Same rule as the database". They are:
  - `PHONE` and `PAYMENT_METHODS` in `src/lib/format.ts`
  - `isKidDob` in `src/lib/guardians.ts`
  - `TrialStage` in `src/lib/trials.ts`
  - `MAX` and `PAUSABLE` in `src/components/pause-controls.tsx`
  - `REMINDABLE` in `src/app/(app)/(tabs)/memberships.tsx`
- **Statuses are calculated, not stored.** The chain is: `membership_overview.status` (SQL CASE), then the `student_overview.status` roll-up, then the labels and colours in `STATUS` in `format.ts`.
- **Money history is never deleted.** Payments are *voided*, memberships *cancelled*, and students, batches and instructors *archived* (for batches and instructors that is `is_active = false`). Triggers (`tg_block_delete` / `tg_block_update`) stop deletes, even by the service role.
- **Security model:**
  - Each studio-owned row carries `studio_id`.
  - RLS select policies use `private.is_studio_member(studio_id)`.
  - Direct insert and update are granted only on master data: batches, schedules, prices, durations, students, enrollments, leads and trials.
  - Everything else is written through `security definer` RPCs. Each one starts with `perform private.assert_studio_member(...)`, or `private.assert_can(..., '<permission>')` when it changes data (see "Roles" below).
  - Direct table writes are checked the same way: batches and their schedules, prices, combos and compensation groups use `private.can(studio_id, 'manage_batches')`; instructors and pay rates `'manage_instructors'`; durations, students, enrollments, leads, trials and studio settings `'manage'` (owners only).
- **`app.change_reason`:**
  - Every RPC sets it with `set_config('app.change_reason', '...', true)` before writing.
  - `tg_audit` copies it into `audit_log.reason`.
  - `tg_memberships_before_update` *refuses* a change to `start_date` or `pause_days` unless it is set.
- **Later migrations redefine functions, and the last file wins.** To find the live version, run `grep -n "function public.<name>" supabase/migrations/*.sql` and read the last match.

### Roles: who can do what
The owner defines the roles. Logins are `studio_members` rows with `role` `'owner'` or `'staff'`; a staff row has `role_id` (a `studio_roles` row: a name and a `permissions` array) and optionally `instructor_id` (the person's instructor profile). A studio can have several owners. Every studio gets two editable starter roles (`private.add_starter_roles`, also run by a trigger on new studios).

| Permission | What it allows (database check) | Instructor | Receptionist |
|---|---|---|---|
| `attendance` | `mark_attendance` | ✓ | ✓ |
| `compensation` | `add_compensation`, `remove_compensation` | ✓ | ✓ |
| `trials` | `book_trial` (via `private.assert_trial_slot`), `cancel_trial`, `rebook_trial` | ✓ | ✓ |
| `trial_reminders` | `log_trial_reminder` | ✓ | ✓ |
| `register` (needs `sell`) | `register_student`, `convert_lead_to_student` | ✓ | ✓ |
| `sell` | `create_membership`, `enrol_student` | ✓ | ✓ |
| `balance_payments` | `record_payment` | ✓ | ✓ |
| `family_payments` | `take_family_payment` | ✓ | ✓ |
| `membership_reminders` | `log_membership_reminder`, `reminder_logs` insert | – | ✓ |
| `edit_students` | `update_student`, `create_student` | – | – |
| `archive_students` | `set_student_archived`; `restore_student` (also needs `sell`, through `enrol_student`) | – | – |
| `pause_memberships` | `pause_membership`, `resume_membership` | – | – |
| `start_dates` | `activate_membership`, `correct_membership_start_date` | – | – |
| `cancel_memberships` | `cancel_membership` | – | – |
| `void_payments` | `void_payment`, `void_transaction` | – | – |
| `manage_batches` | table writes: batches, schedules, prices, combos, compensation groups | – | – |
| `manage_instructors` | table writes: instructors, pay rates | – | – |
| `instructor_attendance` | `mark_instructor_attendance` | – | – |
| `see_all_pay` | everyone's rows in `instructor_pay_rates`, `instructor_payments`, `instructor_month`, `instructor_statement` (without it: only the linked instructor's own) | – | – |
| `instructor_salaries` | `record_instructor_payment`, `void_instructor_payment` | – | – |

Owners only (never in a role): roles (`create_role`, `update_role`, `delete_role`), inviting (`add_staff_member`, through the Edge Function), `staff_members`, `set_staff_role`, `remove_staff_access`, and the `'manage'` table writes (durations, students, enrollments, leads, trials, studio settings). Everyone in the studio can read its data.

- **Database:** `private.can(studio, permission)`: owners → true; staff → `'manage'` / `'manage_staff'` false, otherwise the permission is in their role's `permissions`. `private.assert_can` refuses with "your role (Receptionist) can't do this; ask the studio owner" (errcode 42501); someone outside the studio still gets "not found or not authorised". A role's `permissions` may only hold the 20 keys (a check constraint, and `create_role` / `update_role`), and `register` needs `sell`.
- **Changes apply straight away:** editing a role changes what everyone in it can do; `delete_role` removes access for everyone in it (returns how many); archiving a linked instructor removes that login's access. Everything they recorded stays.
- **App:** `src/lib/permissions.ts` lists the permissions (`PERMISSION_GROUPS`, the list the owner ticks); screens hide buttons with `useCan(permission)` / `useCanAny(...)`. `useStudio().studio` has `kind` (owner/staff), `roleName`, `permissions` and `instructorId`, from the login's own `studio_members` row and its role. Manage → Team (`src/components/staff-section.tsx`): tabs Roles and Invite (with Who can sign in).
- **Staff:** Manage → Team → Invite calls the `invite-staff` Edge Function (`supabase/functions/invite-staff`, body `{ studioId, email, roleId, instructorId? }`), which creates the login with the secret key and links it with `add_staff_member`; the person accepts the 8-digit code on the sign-in screen (the values in `src/lib/auth-settings.ts` — code length, code expiry, password rules — must match Supabase's Email settings).
- **Adding a new permission:** in a new migration, add the key to the `studio_roles` check constraint and to the list in `update_role` / `create_role` (`private.check_role`), and call `assert_can(..., '<key>')` in each function it guards; add it to `Permission` and `PERMISSION_GROUPS` in `permissions.ts` (same key) and hide the buttons with `useCan`; add it to `ALL_PERMISSIONS` and `ACTIONS` (one call per function it guards) in the "Roles the owner defines" section of `schema.test.mjs`, and a `perm_gate_*` mutant per check.

### Where each object is currently defined
| Object(s) | Current definition in |
|---|---|
| `studio_roles`, `private.add_starter_roles` (and the trigger on new studios), `studio_members.role` ('owner' / 'staff') / `role_id`, `private.can` / `assert_can` / `member_role_name`, `create_role`, `update_role`, `delete_role`, `private.check_role`, `staff_members`, `add_staff_member`, `set_staff_role`, `private.check_staff_link`, `set_student_archived`, `private.tg_instructors_archive_access`, the `manage_batches` / `manage_instructors` table policies, the `reminder_logs` insert policy, and the permission-checked versions of `mark_attendance`, `add_compensation`, `remove_compensation`, `private.assert_trial_slot`, `cancel_trial`, `rebook_trial`, `log_trial_reminder`, `register_student`, `convert_lead_to_student`, `create_membership`, `enrol_student`, `record_payment`, `take_family_payment`, `log_membership_reminder`, `update_student`, `create_student`, `restore_student`, `pause_membership`, `resume_membership`, `activate_membership`, `correct_membership_start_date`, `cancel_membership`, `void_payment`, `void_transaction`, `mark_instructor_attendance`, `record_instructor_payment`, `void_instructor_payment` | `20261030000000_custom_roles.sql` (supersedes the rows below for these) |
| `studio_members.instructor_id`, `private.my_instructor_id`, `remove_staff_access`, `private.create_student_core`, `instructor_statement`, `instructor_month`, the pay-privacy select policies, the `'manage'` (owner-only) table policies for durations, students, enrollments, leads, trials and studio settings | `20261029000000_roles.sql` |
| `create_membership`, `record_payment`, `enrol_student`, `take_family_payment`, `payment_history`, `payment_transactions.payer_student_id`, `private.assert_payer_sibling`, `private.new_transaction(studio, guardian, student)` | `20261020000000_sibling_pays.sql` |
| `membership_overview`, `student_overview`, `trial_overview`, `restore_student`, `rebook_trial`, `cancel_trial`, `log_trial_reminder`, `private.auto_archive_students` (nightly), `students.archive_reason`, `trials.cancelled_at` | `20261022000000_student_lifecycle.sql` |
| `compensation_groups`, `batches.compensation_group_id`, `durations` / `memberships.compensation_rule`, `attendance.compensation_membership_id` / `compensation_kind`, `compensation_candidates`, `add_compensation`, `remove_compensation`, the one-batch-per-group trigger, `attendance_roster`, `student_attendance`, `attendance_history` view | `20261024000000_compensation_classes.sql` |
| `instructor_payments`, `record_instructor_payment`, `void_instructor_payment`, `instructor_statement`, `private.instructor_earned`, `instructor_month` (with the statement) | `20261028000000_instructor_payments.sql` |
| `mark_attendance`, `mark_instructor_attendance`, `private.assert_trial_slot` (wording) | `20261027000000_archive_wording.sql` |
| `mark_attendance` (now with `p_instructor_id`), `instructors` details, `instructor_pay_rates`, `instructor_attendance`, `mark_instructor_attendance`, `instructor_month`, `class_sessions.instructor_id` | `20261026000000_instructors.sql` |
| `compensation_credits`, `private.compensation_check` | `20261025000000_compensation_pairs.sql` |
| `batches.age_group` (`kids` / `adults` / `all`), `private.assert_batches_fit_age` | `20261023000000_batch_age_group.sql` |
| `register_student`, `private.check_student_contact` | `20261021000000_registration_fixes.sql` |
| `private.create_membership_core`, `book_trial`, `rebook_trial` | `20261018000000_multi_batch_enrolment.sql` |
| `private.is_kid`, `student_overview`, `student_guardian_overview`, `trial_overview` | `20261017000000_guardian_age_20_trial_dob.sql` |
| `create_student`, `update_student`, `void_transaction`, `convert_lead_to_student`, `log_membership_reminder`, `private.pay_membership` / `set_student_guardians` | `20261012000000_guardians_family_payments.sql` |
| `private.assert_payer` | `20261019000000_student_pays_for_self.sql` |
| `membership_overview`, `unmarked_classes`, `pause_membership`, `resume_membership`, `correct_membership_start_date`, `tg_memberships_before_update`, `private.shift_renewals` | `20261016000000_pause_memberships.sql` |
| `cancel_membership` | `20261014000000_cancel_membership_ends_enrolment.sql` |
| `tg_students_archive` (archive and restore) | `20261009000000_restore_student.sql` |
| `log_trial_reminder` | `20261013000000_guardian_wording.sql` |
| `cancel_trial`, `private.assert_trial_slot`, `trial_reminder_logs` | `20261011000000_trials.sql` |
| `activate_membership`, `void_payment`, `todays_classes`, `batch_overview`, the overpayment and overlap triggers, base RLS and grants, `private.admin_create_studio` | `20261001000000_initial_schema.sql` |

### Shared client helpers you'll reuse
- `useLoad(fetcher, arg)` in `src/lib/use-load.ts`:
  - Re-fetches every time the screen gains focus. That is why lists refresh when you navigate back.
  - The fetcher **must be a module-level function**. An inline arrow function gets a new identity on every render, so it reloads in a loop.
- `fetchAll(page)` in `src/lib/supabase.ts` reads page by page, past the API's 1000-row limit. Use it for any list that can grow.
- `useStudioId()` in `src/lib/studio.tsx` returns the current studio id.
- `studioToday()` in `src/lib/format.ts` returns the date in IST as `YYYY-MM-DD`. It matches the DB's `private.studio_today()`.
- `confirmAction()` in `src/lib/confirm.ts` shows a confirmation that works on every platform (`window.confirm` on web).
- The UI kit is `src/components/ui.tsx`: `Card`, `Row`, `Title`, `Muted`, `Badge`, `Button`, `Field`, `Choices`, `Select`, `Spinner`, `StateMessage`, `ErrorText`, `Fab`, `IconButton` and `HomeButton`. Styles use `makeStyles((theme) => ({...}))` from `src/lib/theme.tsx`.

---

## Scenario 1: Open the app, sign in, land on "Today"

1. **`src/app/_layout.tsx`**
   - Keeps the splash screen up and wraps the app in `AppThemeProvider` and then `SessionProvider`.
   - `RootNavigator` waits until `isLoading` is false. Then two `Stack.Protected` guards pick the screen: with a session it shows `(app)`, without one it shows `sign-in`.
2. **`src/lib/session.tsx`**
   - `supabase.auth.getSession()` restores the saved login from `deviceStorage`. That is expo-sqlite's `localStorage` on native (`device-storage.native.ts`) and `window.localStorage` on web (`device-storage.ts`).
   - `onAuthStateChange` keeps the session up to date after that.
3. **`src/app/sign-in.tsx`**
   - Calls `supabase.auth.signInWithPassword`.
   - There is **no navigation code**. The auth listener sets `session`, and the Protected guard swaps the screens.
   - To sign out from anywhere, call `supabase.auth.signOut()`.
4. **`src/app/(app)/_layout.tsx`**
   - `StudioProvider` reads `studios` (first row).
   - The RLS policy `studios_select` returns only the studios this user is a member of (`studio_members`).
   - With no studio, it shows "This login is not linked to a studio yet".
   - Otherwise it renders the Stack, and this file sets the **header title of every non-tab screen**.
5. **`src/app/(app)/(tabs)/_layout.tsx`** sets up the 5 tabs (`expo-router/js-tabs`) and their header buttons (Home, Sign out).
6. **`src/app/(app)/(tabs)/index.tsx` (Today)** makes four `useLoad` calls:
   - The `todays_classes` view gives the class cards. These are the batch schedules for today's ISO weekday. `attendance_taken` is true when a `class_sessions` row exists.
   - The `membership_overview` view (not archived, not cancelled) feeds the "Needs attention" counts. These are calculated **in the client** in `attention` (useMemo), and renewed memberships are excluded.
   - The RPC `unmarked_classes(studio)` returns the scheduled classes in the last 7 days that have someone to mark but no saved session.
   - The `trials` table gives the number of trial students per batch for today.
   - Tapping a class calls `router.navigate('/attendance', { batchId, date, t })`. That leads into Scenario 3.
   - The Appearance picker uses `useThemeChoice` and saves the choice to `deviceStorage`.

**Changing it**
- *New "needs attention" number:*
  - If you can derive it from `membership_overview`, add it to `attention`.
  - Otherwise add a view or RPC in a migration, then a new `useLoad` call, and add its `reload()` to `onRefresh`.
- *Expiring and expired windows:* these are data, not code. They live in the `studios.expiring_soon_days` and `recently_expired_days` columns (default 7). The "7 days" labels on Today are hard-coded text.
- *Who can do what:* see "Roles: who can do what" above (`private.can`, `permissions.ts`, and the "Roles" tests).
- *New owner or studio:* run `private.admin_create_studio(name, user_uid)` in the SQL editor (see HOW_TO_RUN_AND_SETUP_SUPABASE.md).

---

## Scenario 2: Add a new student and enrol them (with part payment)

**Before you start:** a batch needs a schedule and prices.
- The Batches tab opens `src/app/(app)/batch/[id].tsx`. It writes `batches`, `batch_schedules` and `batch_prices` **directly** with insert, upsert and delete calls. RLS allows that because these are master data.
- Enrol only lists active batches that have at least one price.
- There is no UI for durations. `admin_create_studio` seeds four of them: 30, 90, 180 and 365 days.

1. On the Students tab, the **+** button opens `src/app/(app)/student/new.tsx`.
2. **The form is `StudentFields`** in `src/components/student-form.tsx`.
   - The date of birth picks the layout through `isKidDob()`. Anyone under 20 gets 1–2 guardians plus their own phone as an optional extra. Anyone 20 or over gets their own phone (required) and no guardians. A line under the date shows the age, e.g. "Age 19 · guardian details needed".
   - When you leave a guardian phone field, `lookupGuardian()` finds an existing guardian with that number (a sibling's) and fills in the saved name.
3. **Next: choose batches.** Nothing is saved yet.
   - `validateStudent()` runs first. It turns a 10-digit phone into `+91…`.
   - Then `findPhoneMatches()` checks whether another student uses the same phone. If so it only warns, and a second tap ("Continue anyway") goes ahead.
   - For a trial conversion with an upcoming, unmarked trial, the owner confirms that it will be cancelled.
   - Siblings are looked up from the typed guardian phones (`lookupGuardian`), so a brother or sister can pay.
   - The screen then shows `EnrolBatches` (`src/components/enrol-batches.tsx`) with a `registration` instead of a saved student. "Back to details" returns to the form; leaving the screen saves nothing.
   - On "Register and pay" it calls RPC **`register_student`** (`20261021`): `create_student` (or `convert_lead_to_student` when `p_lead_id` is given), then `enrol_student`, in one database transaction. Any failure saves nothing, so a student never appears without a payment. The paying guardian is given by slot (`p_payer_guardian_slot` 1 or 2), because a new child's guardians have no id yet.
4. **What the DB does in `create_student`:**
   - Checks membership and sets the change reason.
   - Inserts into `students`:
     - `tg_students_assign_number` gives the next gapless `student_number` from `student_number_counters`.
     - `tg_students_validate` refuses a date of birth in the future.
     - `joined_on` defaults to the studio's today.
   - If guardians were sent, it calls `private.set_student_guardians`:
     - Guardians are **upserted by (studio, phone)**. Editing a guardian's name renames them for every sibling.
     - Links go into `student_guardians` in slot 1 or 2.
   - At commit, the deferred trigger `check_student_contact` checks the contact rule: a child needs at least 1 guardian (their own phone is optional), and an adult needs a phone.
5. `register_student` returns the new student id with the memberships, and the screen goes back to the Students list.
6. **Enrolling** uses `EnrolBatches` in `src/components/enrol-batches.tsx`: for a registration (above), and for "Add to another batch" via `src/app/(app)/enroll/[studentId].tsx`. That route also holds `Renew` for renewals.
   - They load the active batches with at least one price, the durations and `batch_prices` (`loadStudioOptions`), and a saved student from `student_overview` (`loadStudent`, including `is_kid`).
   - `usePayer()` checks whether this is a child. If so, `PayerChoice` asks who paid: one of their guardians, the student themselves, or a brother or sister (`usePayer` / `fetchSiblings`: other current children under 20 sharing a guardian). `payerArgs()` turns the choice into `p_payer_guardian_id` / `p_payer_student_id`; both null means the student paid.
   - **`EnrolBatches`, step 1 (choose):**
     - Pick one or more batches (`MultiChoices`), then a duration for each.
     - Only batches for the student's age are shown (`batchFitsAge` in `src/lib/batch-age.ts`): Kids batches for under-20s, Adults batches for 20 and above, and All batches for anyone.
     - A batch the student already has a running, upcoming, paused or unpaid membership in is labelled "already enrolled".
   - **`EnrolBatches`, step 2 (pay):** each batch has its own discount, "Paid now for this batch" (defaults to its full fee) and start. Then come the totals, method, payer and reference.
   - **Fully paid always activates.** With a part payment, the owner picks "Start now" or "Start when fully paid" for that batch. The second creates a `pending_activation` membership.
7. **RPC `enrol_student(p_student_id, p_method, p_total_rupees, p_lines, …)`** (in `20261018`), with one line per batch: `{batch_id, duration_id, discount_rupees, amount_rupees, activate, start_date}`.
   - It checks the lines (at least one, each with a batch and a whole-rupee amount above 0, no batch twice, and the amounts add up to `p_total_rupees`).
   - It creates **one** transaction, then for each line calls `create_membership_core` and `pay_membership`.
   - Everything is one database transaction: if any batch fails, nothing is saved.
   - Renewals still use **RPC `create_membership`** (one batch, `p_renewed_from`). The steps inside are the same:
   - **`assert_payer`:** (current version in `20261019`) a payment names one of the child's own guardians, a sibling (checked by `assert_payer_sibling`, `20261020`), or neither, meaning the student paid. An adult's payment names neither.
   - **`private.create_membership_core`** (current version in `20261018`):
     - Validates the duration, price, discount, payment and start rules.
     - `private.assert_batches_fit_age` (`20261023`) checks `batches.age_group`: a `kids` batch is refused for anyone 20 or over, an `adults` batch for anyone under 20, and an `all` batch is open to everyone. This covers new memberships, renewals, family payments and trial bookings.
     - Inserts `memberships`. Price and discount are copied and frozen. `amount_due_rupees` and `end_date` are generated columns, with `end_date = start_date + duration_days - 1 + pause_days`.
     - Inserts `membership_batches`, and an open `enrollments` row if there isn't one.
   - **`private.new_transaction`** creates the `payment_transactions` row that records who paid.
   - **`private.pay_membership`** inserts the payment.
     - The trigger `tg_payments_before_insert` locks the membership.
     - It refuses an overpayment, a cancelled membership and a future date.
   - At commit, the deferred `tg_memberships_no_overlap` refuses two **activated** memberships for the same student and batch with overlapping dates.
8. The Enrol screen calls `router.back()`.
9. **Later, paying off the balance**
   - Students tab → edit icon opens `src/app/(app)/student/[id].tsx`. In its `MembershipCard`, "Record payment" calls RPC `record_payment(..., p_activate_start_date, p_payer_guardian_id)`.
   - If the payment clears a pending membership, the UI asks for a start date, and the same call activates it.
   - "Set start date" on a pending membership calls `activate_membership`.
   - "Change start date" on an activated membership calls `correct_membership_start_date` with a reason. This is blocked while a pause is running or upcoming.
10. **Where the results show:**
    - `membership_overview` calculates `paid_rupees`, `outstanding_rupees`, `days_left` and `status`. The possible statuses are cancelled, awaiting_activation, paused, upcoming, expires_today, expiring_soon, active, recently_expired and expired.
    - `student_overview` rolls those up into one tag per student, the most urgent first: expires_today, expiring_soon, recently_renewed (a renewal bought in the last 7 days), active, paused, awaiting_activation, upcoming, expired (any ended membership until archiving), then no_active_membership. `is_new` adds "New" from registration until 30 days after the first membership starts. `has_current_membership` says whether something is running, upcoming, paused or part-paid.
    - The tags' names and colours are `STATUS` in `src/lib/format.ts` (green, red, gold and grey tones in `src/lib/theme.tsx`, used only for these tags).

**Related actions**
- **Archive:** the Students tab trash icon sets `students.archived_at` directly; a trigger records `archive_reason = 'manual'`, and `tg_students_archive` ends the open enrolments.
- **Automatic archive:** `private.auto_archive_students()` runs nightly at 00:15 India time (pg_cron job `dlegacy-auto-archive-students`). It archives a student 3 months after their last membership ended (`expired`), 3 months after buying a part-paid membership that was never paid (`unpaid`), or 1 month after joining or their last cancellation with no membership that counts (`no_membership`). `archivedNote()` in `format.ts` shows the date and reason in the Archived list.
- **Restore:** clearing `archived_at` works only when a membership is running, upcoming, paused or part-paid (a deferred trigger checks at commit); it reopens their enrolment. Otherwise the Archived list opens `/enroll/[studentId]?restore=1`, and RPC `restore_student` restores the student together with a new membership and its payment.
- **Cancel a membership:** `cancel_membership` voids all its payments and marks it cancelled. It also ends the enrolment, unless another membership still covers that batch.

**Changing it**
- *Add a student field (e.g. notes):*
  1. In a migration, `alter table public.students add column ...`.
  2. Redefine `create_student` and `update_student`. Because the **argument list changes**, you must drop the old function first, then create, revoke and grant. See Cookbook A2.
  3. If lists should show the field, recreate `student_overview`. Drop it first, because it depends on `membership_overview`. Then re-grant select.
  4. In TS, update `StudentValues`, `EMPTY_STUDENT`, `toValues`, `validateStudent`, `StudentRow` and `StudentFields` in `student-form.tsx`. Also update the RPC arguments in `student/new.tsx` and `student/[id].tsx`, and in `convert_lead_to_student` if converted trials need the field.
- *Change the guardian age (currently under 20):*
  - In SQL: `private.is_kid` (also used by `book_trial`), the `is_kid` column and the six guardian columns in `student_overview`, and the `is_kid` column in `student_guardian_overview`. The latest versions are in `20261017000000_guardian_age_20_trial_dob.sql`.
  - In TS: `GUARDIAN_AGE` in `src/lib/guardians.ts`.
  - In tests: the `yearsAgo(20…)` boundary checks in `schema.test.mjs`, and the `*_age_*` mutants in `mutation.test.mjs`.
  - Trial error messages say "under 20" / "20 or over", so update them too.
- *New payment method:* change the `payments.method` check constraint (drop and re-add it in a migration) and add it to `PAYMENT_METHODS` in `format.ts`.
- *Durations:* `admin_create_studio` only seeds them. For an existing studio, `insert into public.durations` in SQL.

---

## Scenario 3: Take attendance for today's class

1. **Getting there:** from a Today class card (which sends the batch, date and `t` as params) or by opening the Attendance tab.
   - In `src/app/(app)/(tabs)/attendance.tsx`, the `t` timestamp makes every tap a new "preset".
   - The preset is applied once, by comparing it with `seenPreset` during render. That is why tapping the same class again still reloads it.
2. **`MarkAttendance`**
   - The date picker offers today and the 7 days before it (`DAYS_BACK`).
   - `fetchClasses()` reads `batch_schedules` for that ISO weekday, together with the active `batches`. It reloads on focus.
3. **Picking a batch** calls RPC **`attendance_roster(p_batch_id, p_session_date)`**. It runs as the caller (security invoker), so RLS applies. It returns:
   - Students with an **activated membership that covers that batch on that date** (through `membership_batches`). Students archived before that date are excluded. `is_paused` and `pause_days_left` come from `membership_pauses`.
   - Trial members with a trial for that batch and date that isn't cancelled.
   - Students added from other batches (`is_compensation`, with `compensation_kind` `credit` or `open` and `compensation_from`, their own batch). Always present.
   - Each person's `attendance_status`, if attendance was already saved.
4. **On screen**
   - Present ticks are kept as a `Set` of keys: `s<student_id>` for students, `t<trial_id>` for trial members and `c<attendance_id>` for compensatory classes.
   - Paused rows show a badge and have no toggle.
   - Compensatory classes are tagged "Compensatory class" (credits group) or "From <their batch>" (open group), with a Remove button (RPC `remove_compensation`).
   - "+ Add compensation" (or "+ Add <group> member" for an open group) is `src/components/add-compensation.tsx`: it lists RPC `compensation_candidates(batch, date)` and adds one with RPC `add_compensation(batch, date, membership)`. Every rule is in `private.compensation_check`; see `COMPENSATION_CLASSES_DESIGN.md`.
   - "Save" is enabled only when something changed.
5. **Saving** needs the **Instructor** picked at the top (who took the class), and calls RPC **`mark_attendance(p_batch_id, p_session_date, p_entries, p_instructor_id)`**. The instructor must be active and not absent or on leave that day in the instructors' register; an instructor not yet in the register is marked present, and the class records who took it (`class_sessions.instructor_id`). The entries are **every row that isn't paused or a compensatory class**, and anyone not ticked is sent as absent. The DB then:
   - Checks membership and refuses a future date.
   - Checks **every entry against `attendance_roster` itself**, so the list you see and what can be saved can never disagree. It refuses duplicates.
   - Upserts `class_sessions`, which is unique per (batch, date).
   - Upserts `attendance`, so saving again overwrites.
   - Moves a trial lead who is marked present to `trial_attended`.
6. **What changes afterwards**
   - Today's `attendance_taken` becomes true, and `unmarked_classes` no longer lists the class.
   - **History** (`src/components/attendance-register.tsx`) reads the `attendance_history` view for one batch and month and turns it into a grid.
   - The per-student timeline (`student-attendance-history.tsx`) uses RPC `student_attendance`.

**Changing it**
- *Mark further back:* change `DAYS_BACK` in `attendance.tsx`. The DB only refuses future dates. `unmarked_classes` has its own hard-coded 7 days in SQL.
- *A "late" status:*
  - In SQL: the `attendance.status` check constraint, the status check in `mark_attendance`, and the `attendance_history` view if needed.
  - In TS: the `Status` type, the toggle (to cycle through 3 states), and the letters, colours and % maths in the register.
- *Who appears on the list:* edit **only** `attendance_roster`. `mark_attendance`, `unmarked_classes` and the trial capacity warning all use it.

---

## Scenario 4: Trial class (book, attend, follow up, convert)

**Data model**
- `leads` holds the person. A lead's guardian(s) are plain columns on `leads`, not rows in the `guardians` table.
- `trials` links a lead, a batch and a date, with `is_cancelled`.
- `trial_reminder_logs` records reminders.
- The **`trial_overview`** view calculates `stage` from the person's **latest** trial (a person can have several over time):
  - `booked`: a future trial ("Trial").
  - `follow_up`: from the trial day to 14 days after it, attended or not yet marked ("Trial").
  - `no_show`: the same window, marked absent ("Trial No Show").
  - `cancelled`: up to 14 days after cancelling ("Trial Cancelled").
  - Archived after that: `not_converted` (attended), `archived_no_show` (absent or never marked) and `archived_cancelled`. `archived_on` is the day they moved.
  - `no_trial`: no trial at all (only data entered outside the app).
  - Converted leads don't appear in it. The tags are `TRIAL_STAGE` in `src/lib/trials.ts`.

1. **Book:** Students tab → "Trials" → **+** opens `src/app/(app)/trial/new.tsx`.
   - The person's details use the same `StudentFields` as a new student: name, then date of birth.
     - Under 20: guardians (primary required), plus their own phone as an optional extra (`optionalKidPhone`).
     - 20 and over: their own phone, and no guardians.
   - The batch list shows only active batches that have class days.
   - The date list shows that batch's class days in the next 28 days and the last 7.
   - The capacity warning counts the rows from `attendance_roster` and **does not block** booking.
   - If their own phone is already used by a student or another trial member, a warning appears and "Book anyway" goes ahead. Guardian numbers aren't checked, because siblings share them.
   - Booking calls RPC `book_trial`:
     - Its `private.assert_trial_slot` checks that the batch is active, the date is no more than 7 days back, and the batch has a class on that weekday.
     - It then checks the date of birth: it's required and can't be in the future. Under 20 needs a guardian; 20 and over needs their own phone and can't have guardians.
     - Then it inserts the lead (status `trial_scheduled`, with `date_of_birth`) and the trial.
     - Older trial records have no date of birth, so `leads.date_of_birth` is nullable. `leads.phone` is also nullable, but a check requires either it or a guardian phone.
   - Someone without a live trial is booked again with `rebook_trial`.
   - `cancel_trial` cancels a trial that is in the future and not yet marked.
2. **Attend:** the trial member appears on the attendance list (Scenario 3). Marking them present moves the lead to `trial_attended`.
3. **Follow up:** in the follow_up stage, `TrialCard` (`src/components/trial-card.tsx`) shows a WhatsApp icon.
   - `startReminder` in `students.tsx` builds the recipient list with `reminderOptions()`: the guardians if there are any, otherwise the person's own number.
   - `Linking.openURL(wa.me link)` is called **straight from the tap, with no await before it**. Browsers block pop-ups opened after an await.
   - A card then asks "Did you send it?". The answer goes to RPC `log_trial_reminder(lead, message, sent, slot)`, which checks the 14-day window and the recipient again.
4. **Convert:** the person-add icon opens `/student/new?leadId=…`.
   - `student/new.tsx` loads the `trial_overview` row and fills in the name, date of birth, phone, email and guardians. The owner adds the date of birth only for older trials that don't have one.
   - An under-20 trial member's own phone isn't carried over, because a student under 20 has no phone of their own. It stays on the trial record.
   - If an upcoming trial isn't marked yet, the owner confirms cancelling it.
   - Then it calls RPC **`convert_lead_to_student`**. This:
     - Creates the student, with guardians through `set_student_guardians`.
     - Sets the lead to `converted` and fills `converted_student_id`.
     - Cancels upcoming trials that aren't marked.
   - Then it continues into **Enrol** (Scenario 2, step 6).
   - The trial attendance stays linked to the trial, not to the new student.
5. **Not converted:** 14 days after the trial (or after cancelling), the lead appears under **Archived** with "Archived" and the reason tag. From there they can be converted (the same flow, with payment) or booked for another trial (`rebook_trial` allows it once the last trial is cancelled or over).

**Changing it**
- *Follow-up window (14 days):*
  - Change it in `trial_overview` (`trial_date + 14` appears **twice**: `follow_up_ends_on` and `stage`) and in `log_trial_reminder`. Also update the comment in `trials.ts`.
  - Also update the mutant `trial_window_off_by_one` in `mutation.test.mjs`, which matches that SQL text exactly.
- *Message wording:* `reminderMessage()` in `src/lib/trials.ts` (client only).
- *New lead field:* `leads.age` and `interested_style` already exist and aren't used. Steps:
  1. Add a `book_trial` parameter. Changing the argument list means drop, create, revoke and grant.
  2. Append the column at the **end** of `trial_overview`. That allows `create or replace view`.
  3. Update `TRIAL_COLUMNS` and `TrialRow` in TS, and the form.

---

## Scenario 5: Renewal season (remind, then one guardian pays for two siblings, and undoing it)

1. **The Memberships tab** (`src/app/(app)/(tabs)/memberships.tsx`)
   - `fetchMemberships` makes five reads and joins them in the client: `membership_overview`, `student_overview`, `membership_batches`, `batches` and `reminder_logs`.
   - The filters (`FILTERS`) run in the client.
   - `isReplacedByRenewal()` (`format.ts`) hides an old membership once it has been renewed and fully paid.
2. **Remind:** shown when `canRemind`, meaning the status is expiring_soon, expires_today or recently_expired and the membership isn't renewed.
   - `contactsOf()` picks the recipients: the guardians for a child, the student's own phone for an adult.
   - It opens WhatsApp, then asks "Did you send it?".
   - The answer goes to RPC `log_membership_reminder(...)`. The DB checks the status again and checks that the guardian belongs to this child.
3. **Renewing one membership:** the "Renew" button appears when `canRenew()` in `format.ts` passes: a renewable status, a single batch (`combo_id` null), and not already renewed.
   - It opens `/enroll/[studentId]?renew=<membershipId>`. This is the **same Enrol screen**, with the batch locked and the same duration selected.
   - The start date is the day after the old end date, or today if it has already expired.
   - The screen sends `p_renewed_from`. `create_membership_core` then checks that the old membership is activated, has the same single batch, and isn't renewed yet. A unique index (`memberships_renewed_once_uq`) also enforces that last point.
   - In the view, the old membership gets `is_renewed`. The new one gets `recently_renewed` for 7 days from the day it was bought.
4. **Family payment**
   - Students tab → edit icon on a child, then "Pay with <guardian>", opens `src/app/(app)/family-payment.tsx`.
   - `fetchChildrenOfGuardian()` loads every non-archived child who shares that guardian, along with their memberships and the batch prices.
   - **For each child** the owner can tick Include, then:
     - Pay toward a balance. If that clears a pending membership, it also asks for a start date.
     - Choose None, New or Renew <batch> for a membership.
   - `buildLines()` builds `p_lines`. Each line is either `{membership_id, amount_rupees, activate_start_date}` or `{student_id, duration_id, batch_id, amount_rupees, discount_rupees, activate, start_date, renewed_from}`.
   - The lines must add up to "Amount received".
5. **RPC `take_family_payment`** (`20261020`). The guardian picks the family; `p_payer_student_id` names one of their children instead when a sibling paid.
   - Checks that the lines add up to the total.
   - Creates **one** `payment_transactions` row.
   - For each line, it calls either `pay_membership` (a balance) or `create_membership_core` followed by `pay_membership` (a new membership or renewal). `assert_payer` runs for each child.
   - It is all one DB transaction. **If any line fails, nothing is saved.**
6. **Seeing it and undoing it:** `PaymentHistory` (`src/components/payment-history.tsx`) reads the `payment_history` view.
   - It groups lines by `transaction_id`, and also loads the siblings' lines from the same transaction.
   - "Void" calls `void_payment`. "Void whole transaction" calls `void_transaction`.
   - The payments update trigger allows **only** voiding.
   - Voided amounts no longer count in `membership_overview.paid_rupees`, so the outstanding amount goes back up. To remove the membership too, cancel it separately.
7. **How pausing interacts with this:** `PauseControls` (`src/components/pause-controls.tsx`) appears on the membership cards.
   - Pausing calls `pause_membership(id, amount, unit, start)`.
     - It inserts a `membership_pauses` row and adds the days to `pause_days`. `end_date` is a generated column, so it moves too.
     - `private.shift_renewals` moves renewals that already exist by the same number of days. It refuses if the renewal has already started.
   - `resume_membership` gives back the unused days.
   - A deferred trigger, `check_pause_totals`, keeps `pause_days` equal to the sum of the recorded pauses.

**Changing it**
- *New filter:* add one entry to `FILTERS`.
- *Reminder wording:* `reminderText()` in `memberships.tsx`.
- *New membership status:*
  1. Add it to the CASE in `membership_overview`. **The order of the branches matters.**
  2. Add it to the roll-up in `student_overview`.
  3. In TS, add it to `STATUS` in `format.ts`, to `FILTERS`, and to the `REMINDABLE` / `RENEWABLE` / `PAUSABLE` lists, plus Today's `attention` if it counts there.
  4. If it can be reminded, add it to the `reminder_logs.reminder_kind` check, because `log_membership_reminder` stores the status as `reminder_kind`.
  5. In the migration, drop `student_overview`, drop and recreate `membership_overview`, recreate `student_overview`, then re-grant select. Copy the end of `20261016`.
- *Renewing combos:* change `canRenew()`, the renewal check in `create_membership_core`, the Enrol screen (it assumes one batch), and the `renewable` filter in `family-payment.tsx`.

---

## Cookbook: making a change safely

### A. Database
1. **Add a new migration file. Never edit an old one.** Name it `supabase/migrations/2026MMDDhhmmss_<what>.sql` so it sorts last. The live Supabase project has already run the old files.
2. **Functions**
   - If the body changes but the arguments stay the same, use `create or replace function`.
   - If the **argument list** changes:
     1. `drop function public.x(<old arg types>);`
     2. `create function ...`
     3. `revoke execute on function public.x(<new types>) from public, anon, authenticated;`
     4. `grant execute on function public.x(<new types>) to authenticated;`
   - Grants belong to one exact argument list, and Postgres lets anyone (`PUBLIC`) run a new function by default. That is why you revoke.
   - For a pattern to copy, see the end of `20261012`.
3. **Each public write RPC follows the same template:**
   - `language plpgsql security definer set search_path = ''`.
   - Fully qualified names (`public.` / `private.`).
   - `perform private.assert_studio_member(<studio id>)` first.
   - `set_config('app.change_reason', ..., true)` before any write.
   - Internal helpers go in the `private` schema, which the API never exposes.
4. **Views**
   - Use `create or replace view` only when you **add columns at the end** and keep the existing ones as they are. Otherwise drop the views that depend on it and recreate them. `student_overview` depends on `membership_overview`.
   - Always use `with (security_invoker = true)`, or RLS is skipped. The mutants `*_leaks` test this.
   - Re-grant select afterwards.
5. **New table:**
   - A `studio_id` column, and composite foreign keys of the form `(studio_id, x_id)`.
   - `enable row level security`, with a select policy using `private.is_studio_member(studio_id)`.
   - A `tg_audit` trigger, and `tg_block_delete` if it holds history.
   - Explicit grants.
6. **Tests:** run them with `cd supabase/tests && npm run test:all`.
   - `schema.test.mjs` runs every migration in order on PGlite as Owner A, Owner B, anon and admin. Add checks with `check`, `expectOk` and `expectError` in the matching section.
   - `mutation.test.mjs` breaks one rule at a time by **exact text replacement in every migration file**. When you redefine a function in a new migration, either keep the guarded lines word for word, or update the mutant's pattern.
     - If the pattern isn't found, it prints "NOT APPLIED".
     - If your new file doesn't contain the text, the mutant survives, and the run fails either way.
7. **Deploy:** run the new file once in the Supabase SQL Editor, then add a row to the migrations table in `HOW_TO_RUN_AND_SETUP_SUPABASE.md`.

### B. App
1. **New screen:** add a file under `src/app/(app)/...`, then register its title in `src/app/(app)/_layout.tsx`. Open it with `router.push({ pathname: '/x/[id]', params: { id: String(id) } })`. Routes are typed.
2. **Reads:** a module-level `fetchX(arg)` that returns `{ data, error }`, used with `useLoad`. Use `fetchAll` for lists.
3. **Writes:** `supabase.rpc('fn', { p_arg: ... })`.
   - The argument names **must exactly match** the SQL parameter names. PostgREST finds the function by its named arguments.
   - Show `error.message` in `<ErrorText>`. The DB error messages are written for the owner to read.
4. **Before you finish:** run `npx tsc --noEmit` and `npx expo lint`. No native modules were added, so Expo Go is still enough.

### C. Gotchas
- The client's "today" uses a fixed +05:30 offset (`format.ts`). That holds only while the studio timezone is Asia/Kolkata.
- WhatsApp links have to open straight from the tap, with no `await` before them, or web blocks the pop-up.
- These exist in the schema but have **no UI**:
  - Combos (`combos`, `combo_batches`, `combo_prices`, `p_combo_id`).
  - `batches.instructor_id` (a batch's regular instructor; the instructor is picked per class instead).
  - `leads.age` and `interested_style`.
  - Duration management.
- `REBUILD.md` copies every source file word for word, so it goes out of date with every change. Update it, or decide to retire it.

