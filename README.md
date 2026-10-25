# DLegacy

DLegacy is a studio-management app for a single dance studio, built for one owner. It runs on Android, iOS and the web from one Expo / React Native codebase and talks directly to Supabase (PostgreSQL, Auth and row-level security). There is no separate backend to deploy.

The app is India-only: dates follow the studio's timezone (Asia/Kolkata) and all money is in whole rupees.

## Features

- **Today:** a "Needs attention" summary (memberships expiring in the next 7 days, expired in the last 7 days, awaiting activation, total balance due, and classes not marked in the last 7 days). It also lists today's classes with their attendance status and the number of trial students. Tapping a class opens its attendance.
- **Attendance:** mark students and trial members present for any class in the last 7 days. Anyone not marked present is saved as absent. Students on a paused membership are listed but can't be marked. The **History** view shows a monthly register per batch.
- **Students:** search by name, number, guardian or phone. Each student can be viewed, edited, archived (removed from lists while keeping their history) and restored.
  - Under 18: 1–2 guardians, who can be shared between siblings.
  - 18 and over: the student's own phone number.
  - The student view has tabs for overview, membership history, payments and attendance.
- **Trials:** book a free trial class, follow up for 14 days with a WhatsApp reminder, then convert the person to a student. People who don't convert move to Archived as "Trial Not Converted".
- **Memberships:** the list can be filtered by All, Expiring, Expired, Awaiting, Recently renewed, Paused or Balance due. From a membership you can:
  - Enrol with a discount and full or part payment, and choose to start now or once it's fully paid.
  - Renew without a gap.
  - Record payments.
  - Change the start date (a reason is required).
  - Pause and resume.
  - Cancel.
  - Send a WhatsApp renewal reminder.
- **Family payments:** one payment from a guardian that covers several siblings' balances, new memberships and renewals.
- **Payments:** they are never edited or deleted. A single payment or a whole family transaction can be voided, with a reason.
- **Batches:** a weekly schedule, prices per duration and an optional capacity. Batches are deactivated and restored rather than deleted.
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
    sign-in.tsx        Email + password sign-in
    (app)/(tabs)/      Today, Attendance, Students, Batches, Memberships
    (app)/...          Student view/edit/new, enrol, batch editor, trial booking, family payment
  components/          Shared UI and feature components
  lib/                 Supabase client, session, studio, theme, formatting, guardians, trials, logging
supabase/
  migrations/          SQL schema, applied in filename order
  dev/reset_schema.sql DEV ONLY: drops the schema of an empty database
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

There is no sign-up screen. A login must be created in Supabase and linked to a studio first.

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
| [hosting.md](./hosting.md) | Hosting options and building Android/iOS apps with EAS |
| [REBUILD.md](./REBUILD.md) | Exact, step-by-step rebuild of this repository, with every source file verbatim |
| [AGENTS.md](./AGENTS.md) | Instructions for AI coding agents working on this Expo project |

## License

[LICENSE](./LICENSE) is the MIT license that came with the Expo project template (copyright 650 Industries).
