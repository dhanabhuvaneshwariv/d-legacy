# Run DLegacy and set up Supabase

## Prerequisites

- Node.js 24.x and npm.
- A Supabase project. The existing project is `d-legacy-dev`; its schema and studios are already set up.
- Expo Go on your phone for device testing (optional).
- WhatsApp on the device that sends reminders (optional). Trial and renewal reminders open a pre-filled WhatsApp chat.

## Install and test

From the project root, install and run the local database tests. They run against an in-memory PostgreSQL (PGlite), so no Supabase project or Docker is needed:

```sh
cd supabase/tests
npm install
npm test
npm run test:mutation
```

`npm test` runs three suites and should print:

- `PASSED: 1216` and `ALL CHECKS PASSED` (schema and rules).
- `ALL SMOKE TESTS PASSED - nothing was saved` (runs `smoke_test.sql` locally).
- `PASSED: 22` and `UPGRADE CHECKS PASSED` (applies the guardians and roles migrations to a database that already holds data).

`npm run test:mutation` should end with `MUTANTS CAUGHT: 249/249`. `npm run test:all` runs everything.

Install the app dependencies:

```sh
cd ../..
npm install
```

## Configure Supabase

### Use the existing `d-legacy-dev` project

Do not apply the initial schema migration or run `supabase/dev/reset_schema.sql` against this project. Its schema and studios are already present. Configure the app's local environment file as below.

Every later migration must be applied once, in filename order, in the SQL Editor. Apply only the ones the project doesn't have yet. The app relies on all of them.

| Migration | What it does |
|---|---|
| [`20261006000000_attendance_active_membership.sql`](./supabase/migrations/20261006000000_attendance_active_membership.sql) | Limits attendance to students whose activated membership covers the class date. Only replaces two functions, so it is safe to run again. |
| [`20261007000000_attendance_history.sql`](./supabase/migrations/20261007000000_attendance_history.sql) | Adds the read-only attendance history view, the per-student timeline and the unmarked-classes function. |
| [`20261008000000_renewals.sql`](./supabase/migrations/20261008000000_renewals.sql) | Adds renewal tracking: a membership records the one it renews. |
| [`20261009000000_restore_student.sql`](./supabase/migrations/20261009000000_restore_student.sql) | Reopens enrolment when an archived student is restored. Only replaces one trigger function, so it is safe to run again. |
| [`20261010000000_student_expiring_status.sql`](./supabase/migrations/20261010000000_student_expiring_status.sql) | Makes the student status show Expiring soon / Expires today. Only replaces one view, so it is safe to run again. |
| [`20261011000000_trials.sql`](./supabase/migrations/20261011000000_trials.sql) | Adds leads and free trials: booking, cancelling, rebooking, the 14-day follow-up, trial reminders and converting to a student. |
| [`20261012000000_guardians_family_payments.sql`](./supabase/migrations/20261012000000_guardians_family_payments.sql) | Adds shared guardians (one per phone number), the rule that under-18s have guardians and no phone, family payments, voiding, and renewal reminders. It converts existing guardian data. |
| [`20261013000000_guardian_wording.sql`](./supabase/migrations/20261013000000_guardian_wording.sql) | Wording only: trial reminder errors say "primary" and "secondary" guardian. |
| [`20261014000000_cancel_membership_ends_enrolment.sql`](./supabase/migrations/20261014000000_cancel_membership_ends_enrolment.sql) | Cancelling a membership also ends enrolment in its batches, unless another membership still covers them. |
| [`20261015000000_recently_renewed.sql`](./supabase/migrations/20261015000000_recently_renewed.sql) | Adds the "Recently renewed" status for renewals that started in the last 7 days. |
| [`20261016000000_pause_memberships.sql`](./supabase/migrations/20261016000000_pause_memberships.sql) | Adds pausing and resuming memberships. The end date moves by the pause length, and paused students can't be marked in attendance. |
| [`20261017000000_guardian_age_20_trial_dob.sql`](./supabase/migrations/20261017000000_guardian_age_20_trial_dob.sql) | Guardians are needed for anyone under 20 (was under 18). Trial bookings take a date of birth and follow the same rule: under 20 needs a guardian and their own phone is optional, 20 and over needs their own phone. Replaces `book_trial`, so the app needs this migration. |
| [`20261018000000_multi_batch_enrolment.sql`](./supabase/migrations/20261018000000_multi_batch_enrolment.sql) | Enrolling in several batches at once (`enrol_student`: one payment, one membership per batch, all saved or none). Adds the kids / teens batch flag; anyone 20 or over can't enrol in, renew or book a trial in such a batch. The app's Enrol screen needs this migration. |
| [`20261019000000_student_pays_for_self.sql`](./supabase/migrations/20261019000000_student_pays_for_self.sql) | A student under 20 can pay for themselves: a payment that names no guardian means the student paid, as it already did for adults. Only replaces one function, so it is safe to run again. |
| [`20261020000000_sibling_pays.sql`](./supabase/migrations/20261020000000_sibling_pays.sql) | A brother or sister (another current child under 20 sharing a guardian) can pay: on family payments, enrolments, renewals and balances. Replaces the four payment functions and the payment history view, so the app needs this migration. |
| [`20261021000000_registration_fixes.sql`](./supabase/migrations/20261021000000_registration_fixes.sql) | A student under 20 may give their own phone (a guardian is still required). Adds `register_student`, which saves a new student or trial conversion only together with the first payment. Keeps each batch to one age group: kids / teens batches for under-20s, the others for 20 and over (enrolments, renewals, family payments and trials). The app's registration screen needs this migration. |
| [`20261022000000_student_lifecycle.sql`](./supabase/migrations/20261022000000_student_lifecycle.sql) | Student and trial tags (New, Expired, No Active Membership, Trial No Show, Trial Cancelled, …), "Recently renewed" by purchase date, archive date and reason, restoring with a membership, booking an archived trial member again, and the nightly automatic archive. Enable **pg_cron** first (Integrations → Cron in the dashboard) so the migration can schedule the job; without it everything else still works but nothing is archived automatically. To see who the job would archive without changing anything, run [`supabase/dev/preview_auto_archive.sql`](./supabase/dev/preview_auto_archive.sql). |
| [`20261023000000_batch_age_group.sql`](./supabase/migrations/20261023000000_batch_age_group.sql) | Replaces the kids / teens yes/no flag with an age group: Kids (below 20), Adults (20 and above) or All. Existing kids / teens batches become Kids and all other batches become Adults. The old `is_kids` column is dropped, so run this migration and update the app at the same time. |
| [`20261024000000_compensation_classes.sql`](./supabase/migrations/20261024000000_compensation_classes.sql) | Compensatory classes: compensation groups on batches (credits or open access), a compensation rule on each duration and membership, "+ Add compensation" on the attendance screen and the credits on the student page (see [COMPENSATION_CLASSES_DESIGN.md](./COMPENSATION_CLASSES_DESIGN.md)). Replaces the attendance list, attendance saving, the register view and the student's attendance history, so the app needs this migration. Existing durations get the rule for their length (31 days or less: one extra class; longer: a credit per miss); see "Compensation settings" below to change it. |
| [`20261025000000_compensation_pairs.sql`](./supabase/migrations/20261025000000_compensation_pairs.sql) | A batch takes part in compensation through its partner batch (same compensation group), however often it meets: removes the "meets at least twice a week" rule. Only replaces two functions, so it is safe to run again. |
| [`20261026000000_instructors.sql`](./supabase/migrations/20261026000000_instructors.sql) | Instructors: email, date of birth, styles and joining date (phone, date of birth and joining date are required from now on), pay rates over time, the daily register, the monthly report, and the instructor who took each class. Saving attendance now needs the instructor, so run this migration and update the app at the same time. Add your instructors (Manage → Instructors) before taking attendance. |
| [`20261027000000_archive_wording.sql`](./supabase/migrations/20261027000000_archive_wording.sql) | Wording only: messages about inactive batches and instructors now say "archived", matching the app. Only replaces three functions, so it is safe to run again. |
| [`20261028000000_instructor_payments.sql`](./supabase/migrations/20261028000000_instructor_payments.sql) | Instructor salary payments: one per month (salary plus an optional bonus), voided with a reason, never edited; a running balance (brought forward + earned = due, unpaid carries forward; extra is a bonus or an advance). Adds the statement to the monthly report, so the app needs this migration. |
| [`20261029000000_roles.sql`](./supabase/migrations/20261029000000_roles.sql) | Role-based login: owner, instructor and receptionist (see "Staff logins" below and the table in FLOWS.md). Owner-only actions are refused for staff; instructors see only their own pay. Run it with the app update and deploy the `invite-staff` Edge Function. Existing owners keep full access. |
| [`20261030000000_custom_roles.sql`](./supabase/migrations/20261030000000_custom_roles.sql) | Roles the owner defines: a role is a name plus the permissions ticked for it, from 20 (see "Staff logins and roles" below and the table in FLOWS.md). Every studio gets editable "Instructor" and "Receptionist" starter roles, and existing instructor and receptionist logins move to them with the same access. Run it, update the app and **redeploy the `invite-staff` Edge Function** together: the function now sends a role id, and inviting fails while the three don't match. |

#### Compensation settings (SQL Editor)

Compensation groups are created and chosen in the batch editor. Two settings are only changed in the SQL Editor:

```sql
-- See each duration's rule.
select id, label, days, compensation_rule from public.durations order by days;
-- 'one_extra_class' (1-month style) or 'per_miss_until_end' (3, 6, 12-month style). Only memberships sold afterwards
-- follow the new rule; memberships already sold keep theirs.
update public.durations set compensation_rule = 'per_miss_until_end' where id = <duration id>;

-- Switch a group between 'credits' and 'open' (open access, e.g. Zumba).
update public.compensation_groups set access = 'credits' where name = 'Zumba';
```

Switching a group to `credits` counts its members' past absences as credits straight away (nothing is lost or stored
differently), and switching to `open` stops credits being earned or used in it.

#### Staff logins and roles

In the app, Manage → Team (owners only) has two tabs:

- **Roles:** create a role, name it and tick what it may do (the full list is in FLOWS.md, "Roles: who can do what").
  Every studio starts with "Instructor" and "Receptionist", which can be edited or deleted. A change applies to everyone
  in the role straight away; deleting a role removes access for everyone in it.
- **Invite:** choose a role, optionally the instructor profile of a person who teaches (their name is then
  pre-selected when they mark attendance, and they see their own pay), and their email. The app shows an 8-digit code;
  they enter it with their email and a new password under "I have an invite code" on the sign-in screen. Below,
  **Who can sign in** lists everyone with access: change someone's role or instructor profile, or remove their access.

Creating logins needs Supabase's secret key, so it runs in the `invite-staff` Edge Function, never in the app.
One-time setup:

1. **Deploy the function:** Dashboard → **Edge Functions** → **Deploy a new function** → **Via editor**. Name it
   `invite-staff`, paste the contents of [`supabase/functions/invite-staff/index.ts`](./supabase/functions/invite-staff/index.ts)
   and deploy. Supabase gives it the project URL and keys itself; nothing secret goes in the app. Whenever that file
   changes (e.g. with `20261030000000_custom_roles.sql`), open the function in the dashboard, replace its code with the
   new contents and deploy again.
2. **JWT check:** keep "Verify JWT" on. If the dashboard warns that it doesn't work with your project's signing keys,
   turn it off: the function checks the caller's sign-in itself and only lets the studio owner invite.
3. **Code length:** Authentication → **Sign In / Providers** → **Email** → **Email OTP Length** must be **8**, the
   length the app expects (`INVITE_CODE_LENGTH` in `src/lib/auth-settings.ts`). If you change one, change the other. If the
   dashboard doesn't show the field, it can be set with the Management API (`PATCH /v1/projects/{ref}/config/auth`,
   `{"mailer_otp_length": 8}`).
4. **Code expiry:** Authentication → **Sign In / Providers** → **Email** → **Email OTP Expiration**, in
   seconds. It is **900 (15 minutes)**, which the invite screen shows ("Invite code expires in 15 minutes";
   `INVITE_CODE_MINUTES` in `src/lib/auth-settings.ts`). If you change one, change the other. A code stops working after
   that long; the owner then creates a new one. The same setting also limits other email codes and links (e.g. password resets).
5. **Password rules:** on the same page, **Minimum password length** (8) and **Password requirements** ("Lowercase,
   uppercase letters, digits and symbols") must match `MIN_PASSWORD` and `passwordIsStrong` in `src/lib/auth-settings.ts`,
   which checks the password before sending it. If you change one, change the other.
6. **"Require current password when updating"** can stay on. Someone invited again who already has a password (removed
   and re-invited, or who forgot it) gets a password-reset code, which Supabase lets set a new password without the old
   one.
7. **Sign-ups stay off.** The function creates the login itself, so "Allow new users to sign up" can stay disabled.

Removing someone (Manage → Team → Invite → Remove access) keeps everything they recorded. Archiving an instructor who has a
login also removes their access. A studio can have more than one owner; owners are added or removed in the SQL Editor
(Manage → Team can't change an owner's role or remove an owner).

### Set up a new, empty Supabase project

Use the Supabase Dashboard; the Supabase CLI is not used for this setup.

1. In the project's SQL Editor, run the complete contents of every file in [`supabase/migrations`](./supabase/migrations/), once each, in filename order.
2. In **Authentication → Users**, add the studio owner's user and copy its User UID.
3. Run this SQL once, replacing the placeholder with that UID:

   ```sql
   select private.admin_create_studio('D''Legacy', '<owner-user-uid>')
   where not exists (select 1 from public.studios);
   ```

   Verify that the query returns one row with role `owner` and four durations:

   ```sql
   select s.id, s.name, s.timezone, u.email, m.role,
          (select count(*) from public.durations d where d.studio_id = s.id) as durations
   from public.studios s
   join public.studio_members m on m.studio_id = s.id
   join auth.users u on u.id = m.user_id;
   ```

4. For testing, add a second Auth user and create a separate test studio:

   ```sql
   select private.admin_create_studio('D''Legacy TEST', '<test-user-uid>');
   ```

   Perform tests using the test user's login. Payments and memberships cannot be deleted, only voided or cancelled.
5. Optionally run [`supabase/tests/smoke_test.sql`](./supabase/tests/smoke_test.sql) in the SQL Editor after replacing `00000000-0000-0000-0000-000000000000` with a real User UID. It should return `ALL SMOKE TESTS PASSED - nothing was saved`.
6. In Authentication settings, turn off **Allow new users to sign up** and require a minimum password length of 12 with all character types.

The Security Advisor will warn that authenticated users can execute `SECURITY DEFINER` functions. This is expected: the app writes through these RPCs (for example `create_student`, `create_membership`, `record_payment`, `mark_attendance`, `book_trial`, `take_family_payment` and `pause_membership`), and each one checks that the caller belongs to the studio. "Leaked password protection" is only available on the Pro plan.

### Set the app credentials

In the Supabase Dashboard, open **Connect → Mobile Frameworks → Expo React Native** (or **Project Settings → API Keys**) and copy the project URL and **publishable** key. Create `.env.local` in the repository root with those values:

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Use only the publishable key in the app. Never put a `service_role`/secret key or the database password in the app or repository. `.env.local` is ignored by Git; do not commit it. The app stops at startup with an error if either value is missing.

### Set up "Continue with Google" (optional)

The sign-in screen offers Google as well as email and password. Google sign-in opens in a browser sheet on phones and as a page redirect on the web, and returns to the app (`dlegacy://` on phones). It only lets in a Google account whose email already has a login in this project, because new sign-ups are turned off. That existing login is joined to the Google account automatically, so it keeps its studio and history.

**Google Cloud** (<https://console.cloud.google.com>, signed in with the account that should own the project):

1. Create a project, e.g. "DLegacy", and select it.
2. Open **Google Auth Platform** and click **Get started**. Fill in the wizard:
   - **App information:** app name **DLegacy**; user support email = the studio's Gmail.
   - **Audience:** **External**.
   - **Contact information:** the studio's Gmail.
   - **Finish:** accept the policy, then **Create**.
3. **Audience:** leave the app in **Testing**, and under **Test users** add only the studio's Gmail. Only listed accounts can get past Google's screen while the app is in Testing.
4. **Data access:** add the `openid` scope (`email` and `profile` are already there).
5. **Clients → Create client:**
   - Application type: **Web application**.
   - **Authorized JavaScript origins:** `http://localhost:8081`, plus the live web address if the app is hosted.
   - **Authorized redirect URIs:** the **Callback URL** from Supabase's Google provider page (below), e.g. `https://<project-ref>.supabase.co/auth/v1/callback`.
   - Copy the **Client ID** and **Client Secret** straight away. The secret goes into Supabase only, never into the app or the repository.

**Supabase Dashboard:**

1. **Authentication → Sign In / Providers → Google:** turn it on, then paste the Client ID and Client Secret. Leave **Skip nonce check** off.
2. On the same page, keep **Allow new users to sign up** turned off.
3. **Authentication → URL Configuration:**
   - **Site URL:** `http://localhost:8081`, or the live web address.
   - **Redirect URLs:** add `http://localhost:8081/**` and `dlegacy://**`, plus the live web address followed by `/**` if the app is hosted.
4. **Authentication → Users:** check that the studio's login uses the same email as the Google account.

To test it, sign in with the studio's Gmail; you should land on Today. Then try a different Google account, which should be refused with "This Google account is not allowed to sign in to this studio."

## Run the app

Run Expo commands from the repository root:

```sh
npm run web
```

Open <http://localhost:8081>. The browser tab title should be **DLegacy**. For Expo Go on a phone, keep the phone and computer on the same network and run:

```sh
npm start
```

Scan the displayed QR code with Expo Go. If the phone times out, check that the computer's firewall allows Node on the Wi-Fi network.

The app signs in with Google (once set up, above) or with email and password; there is no sign-up screen. A login must be linked to a studio; otherwise the app shows "This login is not linked to a studio yet." For a new project, create its Auth user and studio using the setup steps above before signing in.

## Logs

Every Supabase request is logged with its timing, along with screen changes and uncaught errors. In development, debug and info logs appear in the Metro terminal. Warnings and errors always appear. To see debug logs in a release build, build it with `EXPO_PUBLIC_DEBUG_LOGS=1`, then read them with `adb logcat` (Android) or the Xcode console (iOS).
