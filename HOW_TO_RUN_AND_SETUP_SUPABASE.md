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

- `PASSED: 643` and `ALL CHECKS PASSED` (schema and rules).
- `ALL SMOKE TESTS PASSED - nothing was saved` (runs `smoke_test.sql` locally).
- `PASSED: 14` and `UPGRADE CHECKS PASSED` (applies the guardians migration to a database that already holds data).

`npm run test:mutation` should end with `MUTANTS CAUGHT: 91/91`. `npm run test:all` runs everything.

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

The app uses email and password sign-in; there is no sign-up screen. A login must be linked to a studio; otherwise the app shows "This login is not linked to a studio yet." For a new project, create its Auth user and studio using the setup steps above before signing in.

## Logs

Every Supabase request is logged with its timing, along with screen changes and uncaught errors. In development, debug and info logs appear in the Metro terminal. Warnings and errors always appear. To see debug logs in a release build, build it with `EXPO_PUBLIC_DEBUG_LOGS=1`, then read them with `adb logcat` (Android) or the Xcode console (iOS).
