# DLegacy

DLegacy is a studio-management app for a single dance studio, built for one owner. It runs on Android, iOS and the web from one Expo / React Native codebase and talks directly to Supabase (PostgreSQL, Auth and row-level security). There is no separate backend to deploy.

The app is India-only: dates follow the studio's timezone (Asia/Kolkata) and all money is in whole rupees.

## Features

- **Today:** a "Needs attention" summary (memberships expiring in the next 7 days, expired in the last 7 days, awaiting activation, total balance due, and classes not marked in the last 7 days). It also lists today's classes with their attendance status, the number of trial students and anyone added from other batches. Tapping a class opens its attendance.
- **Attendance:** mark students and trial members present for any class in the last 7 days. Anyone not marked present is saved as absent. Students on a paused membership are listed but can't be marked. The **History** view shows a monthly register per batch.
- **Compensatory classes:** batches can be put in a compensation group (e.g. Bolly L1 Weekday + Weekend). A marked absence gives a credit, used by coming to another batch of the group ("+ Add compensation" on the attendance screen; tagged "Compensatory class"). 1-month packages also get one extra class in the week after they end; credits of 3, 6 and 12-month packages end with the membership. An open-access group (e.g. Zumba) lets members come to any batch of the group while their membership runs ("+ Add Zumba member"; tagged "From <their batch>"). The student page shows the credits left.
- **Students:** search by name, number, guardian or phone. Each student can be viewed, edited, archived (removed from lists while keeping their history) and restored.
  - Tags: New (first 30 days), Active, Expiring soon, Expiring today, Expired, Recently Renewed, Upcoming, Paused, Awaiting activation, No Active Membership and Archived.
  - Students are archived automatically every night: 3 months after their last membership ended, 3 months after a part-paid membership was never paid, or 1 month with no membership at all. Restoring someone with nothing running needs a new membership and payment.
  - Under 20: 1–2 guardians, who can be shared between siblings, and optionally their own phone.
  - 20 and over: the student's own phone number.
  - A new student is saved only together with their first payment; leaving before paying saves nothing.
  - The student view has tabs for overview, membership history, payments and attendance.
- **Trials:** book a free trial class (with date of birth, and guardians for anyone under 20, as for students), follow up for 14 days with a WhatsApp reminder, then convert the person to a student. Tags: Trial, Trial No Show and Trial Cancelled; 2 weeks later people who didn't convert move to Archived as "Trial Not Converted", "Trial No Show" or "Trial Cancelled", and can be converted or booked for another trial from there.
- **Memberships:** the list can be filtered by All, Expiring, Expired, Awaiting, Recently renewed, Paused or Balance due. From a membership you can:
  - Enrol in one or more batches at once, each with its own duration, discount, full or part payment, and start (now, or once it's fully paid).
  - Renew without a gap.
  - Record payments.
  - Change the start date (a reason is required).
  - Pause and resume.
  - Cancel.
  - Send a WhatsApp renewal reminder.
- **Family payments:** one payment from a guardian, or from one of the children, that covers several siblings' balances, new memberships and renewals. Any child's payment can also be made by the child or a brother or sister.
- **Payments:** they are never edited or deleted. A single payment or a whole family transaction can be voided, with a reason.
- **Instructors** (Manage tab → Instructors): onboard instructors (name, phone, email, date of birth, styles, joining date, and pay per session or monthly, with the date each rate starts), archive and restore them. Daily **Attendance** (present, absent, leave, half day; today and the 7 days before) and a **Monthly report** (classes taken, attendance counts, earned, brought forward, due, paid and carried forward). **Record payment** there: one salary payment per month (plus an optional bonus with a note); unpaid amounts carry into the next month, and salary paid above the due is a bonus or an advance. Payments are voided with a reason, never edited; the instructor page shows the payment history. Saving a class's attendance needs the instructor who took it; Today and the History register show who took each class.
- **Batches** (Manage tab → Batches): a weekly schedule, prices per duration and an optional capacity. Each batch has an age group: Kids (below 20), Adults (20 and above) or All (anyone); enrolment, renewal, family payment and trial booking only offer the batches that fit the person's age. Batches are archived and restored rather than deleted.
- **Staff logins and roles** (Manage tab → Team, owners only: tabs Roles and Invite): the owner creates roles and ticks what each may do, from a list of 20 permissions (attendance, compensation, trials and reminders, registering, selling and renewing, payments, editing and archiving students, pausing, start dates, cancelling, voiding, batches, instructors, instructor attendance, seeing everyone's pay and salary payments). Every studio starts with an editable "Instructor" and "Receptionist" role. The owner invites someone with a role and gets an 8-digit code (it expires in 15 minutes) for them to enter on the sign-in screen ("I have an invite code"); a person who teaches can be linked to their instructor profile, so their name is pre-selected when they mark attendance and they see their own pay. Everyone can see the studio's data; inviting, roles and removing access stay with the owners. Changing or deleting a role applies to everyone in it at once (deleting removes their access). The app hides what a role can't do, and the database refuses it anyway.
- **Appearance:** Auto, Light or Dark theme, in black, silver and gold.

All money and membership rules are enforced in the database (RPCs, triggers and constraints), not only in the app.

## Tech stack

- Expo SDK 58, React Native 0.88, React 19.3, TypeScript 6
- Expo Router (file-based routes in `src/app/`), with typed routes and the React Compiler enabled
- `@supabase/supabase-js`, with the session stored on the device through `expo-sqlite` (native) or `localStorage` (web)
- Database tests run locally with PGlite (`@electric-sql/pglite`), so no Supabase project or Docker is needed

## Project structure

```
src/
  app/                 Screens (Expo Router)
    sign-in.tsx        Continue with Google, or email + password
    (app)/(tabs)/      Today, Attendance, Students, Batches, Memberships
    (app)/...          Student view/edit/new, enrol, batch editor, trial booking, family payment
  components/          Shared UI and feature components
  lib/                 Supabase client, session, studio, theme, formatting, guardians, trials, logging
supabase/
  migrations/          SQL schema, applied in filename order
  dev/reset_schema.sql DEV ONLY: drops the schema of an empty database
  dev/preview_auto_archive.sql  read only: who the nightly automatic archive would archive now, and why
  tests/               Local database test suite (PGlite)
assets/                App icons and splash image
```

## Getting started

You need Node.js 24 and npm. Full setup, including Supabase, is in [HOW_TO_RUN_AND_SETUP_SUPABASE.md](./HOW_TO_RUN_AND_SETUP_SUPABASE.md).

1. Install the dependencies:

   ```sh
   npm install
   ```

2. Create `.env.local` in the repository root with your Supabase project URL and **publishable** key (never the secret key):

   ```dotenv
   EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

3. Start the app:

   ```sh
   npm run web     # browser, http://localhost:8081
   npm start       # Expo dev server; scan the QR code with Expo Go
   ```

There is no sign-up screen. A login must be created in Supabase and linked to a studio first. Sign-in is with Google (setup in [HOW_TO_RUN_AND_SETUP_SUPABASE.md](./HOW_TO_RUN_AND_SETUP_SUPABASE.md)) or with email and password.

## Checks

```sh
npx tsc --noEmit        # typecheck
npx expo lint           # lint
npx expo-doctor         # dependency and config checks

cd supabase/tests
npm install
npm run test:all        # schema, smoke, upgrade and mutation tests
```

## Documentation

| File | What it covers |
|---|---|
| [HOW_TO_RUN_AND_SETUP_SUPABASE.md](./HOW_TO_RUN_AND_SETUP_SUPABASE.md) | Installing, running the tests, setting up or upgrading Supabase, running the app |
| [FLOWS.md](./FLOWS.md) | Five end-to-end flows (sign-in, enrol, attendance, trials, renewals and family payments) and where to change each one |
| [COMPENSATION_CLASSES_DESIGN.md](./COMPENSATION_CLASSES_DESIGN.md) | Compensatory classes: the rules agreed with the business and how they are built |
| [hosting.md](./hosting.md) | Hosting options and building Android/iOS apps with EAS |
| [REBUILD.md](./REBUILD.md) | Exact, step-by-step rebuild of this repository, with every source file verbatim |
| [AGENTS.md](./AGENTS.md) | Instructions for AI coding agents working on this Expo project |

## License

[LICENSE](./LICENSE) is the MIT license that came with the Expo project template (copyright 650 Industries).
