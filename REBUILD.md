# DLegacy — exact rebuild guide

## 0. Rules for the AI doing this rebuild

1. Recreate every file in **§9** exactly: the file content is the text between its opening and closing fence lines, saved as UTF-8 with LF line endings. Do not rename, reformat, refactor, "improve", add or remove anything.
2. Run the commands in **§4** exactly, in order, from the folder stated. After each step, compare against the **Expect** line; if anything differs, stop and report — do not improvise a fix.
3. Add no dependencies, files, screens or features that are not in this document.
4. Never put the Supabase **secret** / `service_role` key or the database password in the app or the repo.

## 1. What this is

DLegacy: dance-studio management app for one owner / one studio, India only (timezone Asia/Kolkata, money in **whole rupees**). Two parts:

- `supabase/` — PostgreSQL schema (tables, row-level security, triggers, write RPCs; all money and membership rules enforced in the database) + a local test suite (PGlite).
- Repository root — Expo SDK 58 / React Native 0.88 app (TypeScript, Expo Router). Runs on iOS/Android (Expo Go) and web from one codebase. Talks directly to Supabase.

## 2. Prerequisites

- Node **24.x** (checked with v24.14.0) and npm.
- A Supabase project. The existing one is **`d-legacy-dev`** (org "D'Legacy", Free plan, Postgres 17). It already has the schema applied, the real studio **D'Legacy** (`studios.id = 3`), a **TEST** studio and its own test login.
- Optional: Expo Go on the phone (phone and computer on the same network); WhatsApp on the device that sends reminders.

## 3. Final repo layout

```
d-legacy/
├─ .gitignore  app.json  eas.json  eslint.config.js  package.json  tsconfig.json
├─ .env.local                         # you create; never committed
├─ LICENSE  .vscode/                  # from the Expo template, unchanged
├─ assets/expo.icon/  assets/images/  # from the Expo template (only the files app.json uses)
├─ src/
│  ├─ app/_layout.tsx  app/sign-in.tsx
│  ├─ app/(app)/_layout.tsx  family-payment.tsx
│  ├─ app/(app)/(tabs)/_layout.tsx  index.tsx  attendance.tsx  students.tsx  batches.tsx  memberships.tsx
│  ├─ app/(app)/batch/[id].tsx
│  ├─ app/(app)/enroll/[studentId].tsx
│  ├─ app/(app)/student/new.tsx  student/[id].tsx
│  ├─ app/(app)/student-view/[id].tsx
│  ├─ app/(app)/student-attendance/[studentId].tsx
│  ├─ app/(app)/trial/new.tsx
│  ├─ components/attendance-register.tsx  membership-history.tsx  pause-controls.tsx  payer-choice.tsx
│  │             payment-history.tsx  student-attendance-history.tsx  student-form.tsx  trial-card.tsx  ui.tsx
│  └─ lib/confirm.ts  device-storage.ts  device-storage.native.ts  format.ts  guardians.ts  log.ts
│        session.tsx  studio.tsx  supabase.ts  theme.tsx  trials.ts  use-load.ts
└─ supabase/
   ├─ migrations/                     # 12 files, applied in filename order (§9)
   ├─ dev/reset_schema.sql            # DEV ONLY – never run against a project with real data
   └─ tests/
      ├─ package.json
      ├─ lib/supabase-standin.mjs
      ├─ schema.test.mjs  smoke.local.mjs  upgrade.test.mjs  mutation.test.mjs
      └─ smoke_test.sql
```

The repository's documentation (`README.md`, `HOW_TO_RUN_AND_SETUP_SUPABASE.md`, `hosting.md`, `REBUILD.md`, `AGENTS.md`) is not needed to build or run the app and is not reproduced here.

## 4. Build steps

### 4.1 App
1. From the folder that will contain the project:
   ```
   npx create-expo-app@5.0.0 d-legacy --template default@sdk-58
   ```
2. In `d-legacy`, delete the template files the app does not use:
   - the whole `src` folder (template demo screens) and the whole `scripts` folder;
   - `assets/images/tabIcons/` and these files in `assets/images/`: `expo-badge.png`, `expo-badge-white.png`, `expo-logo.png`, `logo-glow.png`, `react-logo.png`, `react-logo@2x.png`, `react-logo@3x.png`, `tutorial-web.png`.

   Keep `assets/expo.icon/`, the other images in `assets/images/` (`android-icon-background.png`, `android-icon-foreground.png`, `android-icon-monochrome.png`, `favicon.png`, `icon.png`, `splash-icon.png`), `LICENSE` and `.vscode/` as generated.
3. Overwrite/create these from §9: `.gitignore`, `app.json`, `eas.json`, `eslint.config.js`, `package.json`, `tsconfig.json`, and every `src/...` file. Replace the template's `README.md` with the repository's own documentation, or delete it.
4. From `d-legacy`:
   ```
   npm install
   npm ls --depth=0
   ```
   **Expect:** every version equals §5. For any mismatch run `npm install <name>@<exact version from §5>`.
5. Create `.env.local` in `d-legacy` (never commit it):
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
   Values: Supabase dashboard → **Connect** → Mobile Frameworks → Expo React Native (or Project Settings → API Keys). Use the **publishable** key only. Optional: `EXPO_PUBLIC_DEBUG_LOGS=1` shows debug logs in a release build.
6. From `d-legacy`, start once so Expo generates route types (`.expo/types`), then stop it (`Ctrl+C`):
   ```
   npx expo start --web
   ```
7. Verify, from `d-legacy`:
   ```
   npx tsc --noEmit
   npx expo lint
   npx expo-doctor
   ```
   **Expect:** tsc prints nothing (exit 0); lint prints no problems; `20/20 checks passed. No issues detected!`

### 4.2 Database package and tests
1. Create every `supabase/...` file from §9.
2. From `d-legacy/supabase/tests`:
   ```
   npm install
   npm test
   npm run test:mutation
   ```
   **Expect:** `PASSED: 643`, `ALL CHECKS PASSED`, `ALL SMOKE TESTS PASSED - nothing was saved`, `PASSED: 14`, `UPGRADE CHECKS PASSED`, then `MUTANTS CAUGHT: 91/91`.

### 4.3 Run
Always run Expo commands **from the repository root** (from anywhere else, npx offers to install `expo` — answer `n`).
- Browser: `npx expo start --web` → http://localhost:8081. Browser tab title must read **DLegacy**.
- Phone: `npx expo start`, scan the QR with Expo Go. If the phone times out, the computer's firewall is blocking it (set the Wi-Fi network to Private / allow Node).

## 5. Exact versions (direct dependencies)

| Project root | version | Project root | version |
|---|---|---|---|
| expo | 58.0.19 | expo-router | 58.0.26 |
| react | 19.3.0 | react-dom | 19.3.0 |
| react-native | 0.88.0 | react-native-web | 0.21.4 |
| @supabase/supabase-js | 2.118.0 | expo-sqlite | 58.0.14 |
| @expo/vector-icons | 15.1.1 | @expo/ui | 58.0.23 |
| expo-constants | 58.0.13 | expo-font | 58.0.10 |
| expo-glass-effect | 58.0.5 | expo-linking | 58.0.14 |
| expo-splash-screen | 58.0.11 | expo-status-bar | 58.0.4 |
| expo-symbols | 58.0.4 | expo-system-ui | 58.0.6 |
| react-native-gesture-handler | 3.3.0 | react-native-reanimated | 4.7.1 |
| react-native-safe-area-context | 5.10.1 | react-native-screens | 4.30.0 |
| react-native-worklets | 0.13.0 | typescript | 6.0.3 |
| @types/react | 19.3.0 | eslint | 9.39.5 |
| eslint-config-expo | 58.0.4 | | |

`supabase/tests`: `@electric-sql/pglite` **0.5.8** (pinned exactly).

## 6. Supabase

**A. Re-using the existing project `d-legacy-dev` (normal case):** the initial schema, real studio and test studio already exist. **Never** re-run `20261001000000_initial_schema.sql` or `reset_schema.sql` there. Apply, once each and in filename order, any later migration from `supabase/migrations/` that the project does not have yet (see the table in `HOW_TO_RUN_AND_SETUP_SUPABASE.md`), then create `.env.local` (§4.1 step 5).

**B. Only for a brand-new empty project** (dashboard → SQL Editor; the CLI is not used):
1. Run the full contents of every file in `supabase/migrations/` once each, in filename order (`20261001000000_initial_schema.sql` first, `20261016000000_pause_memberships.sql` last).
2. Authentication → Users → **Add user** (owner email + password). Copy its **User UID**.
3. Run once:
   ```sql
   select private.admin_create_studio('D''Legacy', '<owner-user-uid>')
   where not exists (select 1 from public.studios);
   ```
   Check (expect 1 row, role `owner`, 4 durations):
   ```sql
   select s.id, s.name, s.timezone, u.email, m.role,
          (select count(*) from public.durations d where d.studio_id = s.id) as durations
   from public.studios s
   join public.studio_members m on m.studio_id = s.id
   join auth.users u on u.id = m.user_id;
   ```
4. Test studio: add a second user, then `select private.admin_create_studio('D''Legacy TEST', '<test-user-uid>');`. Do all testing signed in as the test user (payments and memberships can never be deleted, only voided or cancelled).
5. Optional smoke test: paste `supabase/tests/smoke_test.sql`, replace `00000000-0000-0000-0000-000000000000` with a real User UID, run. **Expect:** `ALL SMOKE TESTS PASSED - nothing was saved`.
6. Authentication settings: turn **off** "Allow new users to sign up"; minimum password length 12 with all character types.
7. Security Advisor — expected and accepted: "authenticated SECURITY DEFINER function executable" warnings for the write RPCs (each checks studio membership) and "Leaked password protection" (Pro plan only).

## 7. Behaviour the finished app must show (acceptance checks)

- **Sign in** (email + password; no sign-up screen by design). Signed-out users only see sign-in (D'LEGACY wordmark, "Studio manager"). A login not linked to a studio sees "This login is not linked to a studio yet." + Sign out.
- **Header & tab bar** black with gold in both themes. Tabs: Today, Attendance, Students, Batches, Memberships. "Sign out" top-right on every tab; every tab except Today has a home button (top-left) back to Today; every pushed screen has one top-right.
- **Today:** header shows the studio name. "Needs attention": expiring in the next 7 days, expired in the last 7 days, awaiting activation (renewed memberships are not counted), total balance due, classes not marked (last 7 days). Today's classes with an "Attendance taken" / "Not taken" badge, time, and "Trial students today: N"; tapping a class opens Attendance with that batch and today pre-selected. **Appearance: Auto / Light / Dark** (saved on device under `dlegacy.theme`; Auto follows the phone).
- **Attendance** (header "Mark Attendance"), **Mark / History**:
  - Mark: Date (today and the 7 days before) → Batch (active batches with a class that weekday). Roster = students whose activated membership covers that date, plus trials booked for it (badge "Trial"). Each row toggles "Mark Present" / "Present"; paused students show "Paused" and N days left and cannot be marked. Footer: "X of Y present. Anyone not marked present is saved as absent.", "Not saved yet." / "Saved.", **Save attendance** (RPC `mark_attendance`). Unsaved ticks survive switching to History.
  - History: Batch (inactive ones labelled "(inactive)") + Month (last 12 months) → register grid of saved attendance.
- **Students:** **Current / Trials / Archived**; search "Name, number or phone" (also guardian names and phones). Student card: `#number name`, status badge, phone (adult) or "Guardian name · phone" (child), "Ends …", "Due …"; buttons **view** (eye), **edit** (pencil), **remove** (trash → confirm → archived). Archived: students show **restore**; unconverted trials are listed too. Centred bottom **+**: "Add student" (or "Book trial" on Trials).
- **Trials** (Students → Trials, most urgent first): card shows name, phone, guardians, stage badge (No trial booked / Trial booked / Follow up / Trial Not Converted), batch and date, attendance, "Reminders until …", "Last reminder sent …". Actions: book (no trial), cancel (upcoming, unmarked trial), WhatsApp reminder (follow-up stage; with two guardians "Remind who?"; then "Did you send the reminder…?" Yes, sent / No, not sent → RPC `log_trial_reminder`), convert to student (or restore a Trial Not Converted one).
- **Book trial:** full name, phone, primary + secondary guardian (each name + phone, or neither), email, "How did they hear about us?", notes; Batch → Date (the batch's class days from 7 days back to 28 days ahead). Warns (does not block) when the class is at capacity and when the phone is already used ("Book anyway"). RPC `book_trial` (or `rebook_trial` for someone whose trial was cancelled).
- **New student** (also "Convert to student" from a trial, pre-filled; RPC `convert_lead_to_student`, cancelling an upcoming trial after a confirm): full name, DOB `YYYY-MM-DD` (not future). Under 18 → Guardians: primary (required) and secondary (optional), each phone + name; a phone already saved as a guardian fills in the saved name and lists the siblings. 18+ → own phone. 10 digits → `+91…`. Email optional. A phone shared with another student → warning, second tap "Save anyway". **Save and enrol** (RPC `create_student`) → Enrol.
- **Enrol / Renew:** batch (only active batches with prices; fixed when renewing) → duration (shows price; renewal pre-selects the same length) → discount → paid now (defaults to amount due) → method (UPI, Cash, Bank transfer, Card, Other) → for a child, **Paid by** guardian → reference. Full payment: start date required (default today; a renewal of a running membership starts the day after it ends). Part payment: "Start now" or "Start when fully paid". RPC `create_membership`.
- **Student view** (eye): title `#number name`, status badge, **Edit**; tabs **Overview** (born, age, guardians or phone, email, balance due, current memberships), **Membership history** (every membership incl. renewals, cancelled ones and pauses), **Payments** (read-only), **Attendance** (this month, current membership, day-by-day Present / Absent / Not marked, "Show more").
- **Edit student:** edit details (**Save details**, RPC `update_student`). For a child with guardians: **Family payment** → "Pay with <guardian>". Per membership card: batch (read-only — batches are never switched mid-membership), dates, status, fee, due, pause info; **Renew**; **Record payment** (amount ≤ due; payer guardian for a child; on an awaiting membership: part payment → Start now / Wait until fully paid; full payment → start date required; RPC `record_payment`, one transaction); **Change start date** (reason required; RPC `correct_membership_start_date`) or **Set start date** for awaiting (RPC `activate_membership`); **Cancel membership** (reason required; voids what was paid on it; ends batch enrolment unless another membership covers it; RPC `cancel_membership`); **Add to another batch** → Enrol. Payments section: each payment / family transaction with **Void** / **Void whole transaction** (reason required; RPCs `void_payment` / `void_transaction`).
- **Pause** (on membership cards, Edit student and Memberships): pause for N days / months / years (max 5 years) from a start date (RPC `pause_membership`); shows "Paused, back on …" or "Pause from …, back on …"; **Resume** / **Cancel pause** returns the unused days (RPC `resume_membership`).
- **Family payment:** guardian name and phone; per child **Include / Leave out**; per included child: pay toward each balance (clearing an awaiting one asks for its start date) and None / New / Renew a membership (same rules as Enrol). "Lines add up to ₹X"; **Amount received** must equal it; method, reference; **Record payment** (RPC `take_family_payment`).
- **Batches:** **Current / Inactive**; card shows name, style · level, "N enrolled of capacity", Inactive/Full badge; **pencil** opens editor; **trash** deactivates (confirm) / **restore**; **+** creates. Editor: name (unique, case-insensitive), style, level, capacity, Active/Inactive (edit only), weekly schedule (day chips, `HH:MM` 24h, end > start), price per duration. Save is blocked unless ≥1 schedule day **and** ≥1 price.
- **Memberships:** filters All / Expiring / Expired / Awaiting / Recently renewed / Paused / Balance due; a renewed membership with nothing owed is hidden behind its renewal. Card shows `#number student`, status badge (incl. "Recently renewed"), dates, days left, fee, due, pause controls, "Renewed.", "Last reminder sent …". **Remind** (expiring / expires today / recently expired, not renewed): WhatsApp message to the adult or a chosen guardian, then "Did you send the reminder…?" (RPC `log_membership_reminder`). **Renew** → Enrol in renew mode.
- **Theme palette:** black `#000000`, silver `#E6E6E8` / `#A8A9AD`, steel `#4A4B4F`, gold `#D4A62A` / `#A67C1A` / `#F2CE5C`, white; red only for error text.

## 8. Product rules already decided (for future work — do not change)

Money = whole rupees. Durations in days (30/90/180/365 + custom); end = start + days − 1 + days paused. Each membership stores its own price/discount (never changes after creation). Part payment: owner activates now or leaves "awaiting"; clearing the balance on an awaiting membership requires a start date and activates it. Overlapping activated memberships for the same batch are blocked. A renewal is for the same student and the same single batch, at most one live renewal per membership; combo memberships are not renewed in the app yet. Cancelling needs a reason, voids its payments and ends batch enrolment unless another membership covers it; payments are void-only (one line or a whole family transaction, reason required), never edited or deleted; no refunds in V1. Pauses: days / months / years, at most 5 years; the end date (and an existing renewal) moves later by the pause; resuming early takes back the unused days; paused students are listed but not marked. Statuses: expiring soon ≤7 days, expires today, recently expired 1–7 days, inactive >7 days, recently renewed = a renewal that started in the last 7 days. Student number per studio, gapless, starts at 1, never changes. Students are archived, never deleted; restoring reopens enrolment for running, upcoming or unpaid memberships. Batches are deactivated, never deleted. DOB required; under 18 on the studio's today = child: no own phone, 1–2 guardians (primary required); adult: own phone required. A guardian is one record per phone number in a studio, shared by siblings; a child's payment names the paying guardian. Duplicate student phone = warning only. Attendance: today and the 7 days before; only students whose activated membership covers the date; not marked present = absent. Trials are free, one live trial per person, bookable from 7 days back to 28 days ahead (in the app), appear in the batch attendance roster; follow-up runs from the trial day to 14 days after, then "Trial Not Converted" (computed, never stored). Reminders = WhatsApp messages opened from the owner's phone (`wa.me` link, no SMS provider, no automatic sending); the owner confirms whether each was sent and that is logged. Email+password login only; no offline mode; no receipts in V1.

**Not built yet:** combos UI, staff roles, receipts, automatic reminders, refunds, offline mode.

## 9. Files (verbatim)

Each file: a heading with its path relative to `d-legacy/`, then its exact content.

### `.gitignore`

````
# Learn more https://docs.github.com/en/get-started/getting-started-with-git/ignoring-files

# dependencies
node_modules/

# Expo
.expo/
dist/
web-build/
expo-env.d.ts

# Native
.kotlin/
*.orig.*
*.jks
*.p8
*.p12
*.key
*.mobileprovision

# Metro
.metro-health-check*

# debug
npm-debug.*
yarn-debug.*
yarn-error.*

# macOS
.DS_Store
*.pem

# local env files
.env*.local

# typescript
*.tsbuildinfo

example

# generated native folders
/ios
/android
````

### `app.json`

````json
{
  "expo": {
    "name": "DLegacy",
    "slug": "d-legacy",
    "version": "1.0.0",
    "orientation": "portrait",
    "icon": "./assets/images/icon.png",
    "scheme": "mobile",
    "userInterfaceStyle": "automatic",
    "ios": {
      "icon": "./assets/expo.icon",
      "bundleIdentifier": "com.yourstudio.dlegacy"
    },
    "android": {
      "adaptiveIcon": {
        "backgroundColor": "#E6F4FE",
        "foregroundImage": "./assets/images/android-icon-foreground.png",
        "backgroundImage": "./assets/images/android-icon-background.png",
        "monochromeImage": "./assets/images/android-icon-monochrome.png"
      },
      "predictiveBackGestureEnabled": false,
      "package": "com.yourstudio.dlegacy"
    },
    "web": {
      "output": "single",
      "favicon": "./assets/images/favicon.png"
    },
    "plugins": [
      "expo-router",
      [
        "expo-splash-screen",
        {
          "backgroundColor": "#000000",
          "image": "./assets/images/splash-icon.png",
          "imageWidth": 76
        }
      ],
      "expo-sqlite"
    ],
    "experiments": {
      "typedRoutes": true,
      "reactCompiler": true
    },
    "extra": {
      "router": {},
      "eas": {
        "projectId": "a3776172-20b3-40b8-ae67-869fba10611a"
      }
    },
    "owner": "dhanabhuvaneshwarivs-team"
  }
}
````

### `eas.json`

````json
{
  "cli": {
    "version": ">= 24.10.0",
    "appVersionSource": "remote"
  },
  "build": {
    "development": {
      "developmentClient": true,
      "distribution": "internal"
    },
    "preview": {
      "distribution": "internal"
    },
    "production": {
      "autoIncrement": true
    }
  },
  "submit": {
    "production": {}
  }
}
````

### `eslint.config.js`

````js
// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*"],
  }
]);
````

### `package.json`

````json
{
  "name": "mobile",
  "main": "expo-router/entry",
  "version": "1.0.0",
  "dependencies": {
    "@expo/ui": "~58.0.23",
    "@expo/vector-icons": "^15.0.2",
    "@supabase/supabase-js": "^2.117.2",
    "expo": "~58.0.0",
    "expo-constants": "~58.0.13",
    "expo-font": "~58.0.10",
    "expo-glass-effect": "~58.0.5",
    "expo-linking": "~58.0.14",
    "expo-router": "~58.0.26",
    "expo-splash-screen": "~58.0.11",
    "expo-sqlite": "~58.0.14",
    "expo-status-bar": "~58.0.4",
    "expo-symbols": "~58.0.4",
    "expo-system-ui": "~58.0.6",
    "react": "19.3.0",
    "react-dom": "19.3.0",
    "react-native": "0.88.0",
    "react-native-gesture-handler": "~3.3.0",
    "react-native-reanimated": "4.7.1",
    "react-native-safe-area-context": "~5.10.1",
    "react-native-screens": "~4.30.0",
    "react-native-web": "^0.21.4",
    "react-native-worklets": "0.13.0"
  },
  "devDependencies": {
    "@types/react": "~19.3.0",
    "eslint": "^9.0.0",
    "eslint-config-expo": "~58.0.4",
    "typescript": "~6.0.3"
  },
  "scripts": {
    "start": "expo start",
    "android": "expo start --android",
    "ios": "expo start --ios",
    "web": "expo start --web",
    "lint": "expo lint"
  },
  "private": true
}
````

### `tsconfig.json`

````json
{
  "extends": "expo/tsconfig.base",
  "compilerOptions": {
    "strict": true,
    "paths": {
      "@/*": [
        "./src/*"
      ],
      "@/assets/*": [
        "./assets/*"
      ]
    }
  },
  "include": [
    "**/*.ts",
    "**/*.tsx",
    ".expo/types/**/*.ts",
    "expo-env.d.ts"
  ]
}
````

### `src/app/(app)/(tabs)/_layout.tsx`

````tsx
import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { Pressable, Text, type ColorValue } from 'react-native';

import { HomeButton } from '@/components/ui';
import { useStudio } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { useAppTheme } from '@/lib/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

function icon(name: IconName) {
  // The tab bar passes the theme's tint colours (strings); React Native's ColorValue type also allows null and numbers, which the icon does not.
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={typeof color === 'string' ? color : undefined} size={size} />;
  };
}

function SignOutButton() {
  const theme = useAppTheme();
  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => supabase.auth.signOut()} style={{ marginRight: 16 }}>
      <Text style={{ color: theme.chromeAccent, fontSize: 15 }}>Sign out</Text>
    </Pressable>
  );
}

function TabHomeButton() {
  return <HomeButton inset={16} />;
}

export default function TabsLayout() {
  const { studio } = useStudio();
  const theme = useAppTheme();

  return (
    <Tabs
      screenOptions={({ route }) => ({
        // Every tab except Today itself gets a way back to Today.
        headerLeft: route.name === 'index' ? undefined : TabHomeButton,
        headerRight: SignOutButton,
        headerStyle: { backgroundColor: theme.chrome },
        headerTintColor: theme.chromeText,
        tabBarStyle: { backgroundColor: theme.chrome, borderTopColor: theme.border },
        tabBarActiveTintColor: theme.chromeAccent,
        tabBarInactiveTintColor: theme.chromeMuted,
        sceneStyle: { backgroundColor: theme.background },
      })}>
      <Tabs.Screen name="index" options={{ title: 'Today', headerTitle: studio?.name, tabBarIcon: icon('today-outline') }} />
      <Tabs.Screen
        name="attendance"
        options={{ title: 'Attendance', headerTitle: 'Mark Attendance', tabBarIcon: icon('checkmark-done-outline') }}
      />
      <Tabs.Screen name="students" options={{ title: 'Students', tabBarIcon: icon('people-outline') }} />
      <Tabs.Screen name="batches" options={{ title: 'Batches', tabBarIcon: icon('calendar-outline') }} />
      <Tabs.Screen name="memberships" options={{ title: 'Memberships', tabBarIcon: icon('card-outline') }} />
    </Tabs>
  );
}
````

### `src/app/(app)/(tabs)/attendance.tsx`

````tsx
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { AttendanceRegister } from '@/components/attendance-register';
import { Badge, Button, Card, Choices, ErrorText, Muted, Row, Select, Spinner, Title } from '@/components/ui';
import { addDays, clockTime, dayLabel, isoWeekday, studioToday } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { makeStyles, useAppTheme } from '@/lib/theme';

const DAYS_BACK = 7;

type ClassSlot = { batch_id: number; name: string; start_time: string; end_time: string };
type Status = 'present' | 'absent';
type RosterRow = {
  student_id: number | null;
  student_number: number | null;
  trial_id: number | null;
  full_name: string;
  is_trial: boolean;
  attendance_status: Status | null;
  is_paused: boolean;
  pause_days_left: number | null;
};

const rowKey = (r: RosterRow) => (r.is_trial ? `t${r.trial_id}` : `s${r.student_id}`);

async function fetchClasses(studioId: number, date: string) {
  const [s, b] = await Promise.all([
    supabase
      .from('batch_schedules')
      .select('batch_id, start_time, end_time')
      .eq('studio_id', studioId)
      .eq('day_of_week', isoWeekday(date))
      .order('start_time'),
    supabase.from('batches').select('id, name').eq('studio_id', studioId).eq('is_active', true),
  ]);
  const error = s.error ?? b.error;
  if (error) return { data: null, error };
  const names = new Map((b.data as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const data = (s.data as Omit<ClassSlot, 'name'>[])
    .filter((x) => names.has(x.batch_id))
    .map((x): ClassSlot => ({ ...x, name: names.get(x.batch_id)! }));
  return { data, error: null };
}

type Preset = { batchId: number; date: string; key: string };

export default function Attendance() {
  const [mode, setMode] = useState<'mark' | 'history'>('mark');
  // Opened from a Today class card: that batch and date are pre-selected, once per request (t).
  const params = useLocalSearchParams<{ batchId?: string; date?: string; t?: string }>();
  const preset: Preset | null = params.batchId && params.date && params.t ? { batchId: Number(params.batchId), date: params.date, key: params.t } : null;
  const [seenPreset, setSeenPreset] = useState<string | null>(null);
  if (preset && preset.key !== seenPreset) {
    setSeenPreset(preset.key);
    setMode('mark');
  }
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 16 }}>
        <Choices
          options={[
            { value: 'mark', label: 'Mark' },
            { value: 'history', label: 'History' },
          ]}
          value={mode}
          onChange={setMode}
        />
      </View>
      {/* Mark stays mounted so unsaved ticks survive a look at History; History remounts to show fresh saves. */}
      <View style={{ flex: 1, display: mode === 'mark' ? 'flex' : 'none' }}>
        <MarkAttendance preset={preset} />
      </View>
      {mode === 'history' && <AttendanceRegister />}
    </View>
  );
}

function MarkAttendance({ preset }: { preset: Preset | null }) {
  const studioId = useStudioId();
  const styles = useStyles();
  const theme = useAppTheme();
  const today = studioToday();
  const dates = Array.from({ length: DAYS_BACK + 1 }, (_, i) => addDays(today, -i));

  const [date, setDate] = useState(today);
  const [batchId, setBatchId] = useState<number | null>(null);
  const [classes, setClasses] = useState<ClassSlot[] | null>(null);
  const [roster, setRoster] = useState<RosterRow[] | null>(null);
  const [present, setPresent] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [seenPreset, setSeenPreset] = useState<string | null>(null);
  if (preset && preset.key !== seenPreset) {
    setSeenPreset(preset.key);
    setDate(preset.date);
    setBatchId(preset.batchId);
    setClasses(null);
    setRoster(null);
    setPresent(new Set());
    setError(null);
  }

  useFocusEffect(
    useCallback(() => {
      let live = true;
      fetchClasses(studioId, date).then(({ data, error }) => {
        if (!live) return;
        setError(error?.message ?? null);
        setClasses(data);
        setBatchId((id) => (data?.some((c) => c.batch_id === id) ? id : null));
      });
      return () => {
        live = false;
      };
    }, [studioId, date]),
  );

  // seenPreset is a dependency because tapping the same class on Today again clears the roster without
  // changing batchId or date; without it the roster would never reload and the spinner would stay up.
  useEffect(() => {
    if (batchId === null) return;
    let live = true;
    supabase.rpc('attendance_roster', { p_batch_id: batchId, p_session_date: date }).then(({ data, error }) => {
      if (!live) return;
      if (error) return setError(error.message);
      const rows = data as RosterRow[];
      setRoster(rows);
      setPresent(new Set(rows.filter((r) => r.attendance_status === 'present').map(rowKey)));
    });
    return () => {
      live = false;
    };
  }, [batchId, date, seenPreset]);

  function pickDate(next: string) {
    if (next === date) return;
    setDate(next);
    setClasses(null);
    setBatchId(null);
    setRoster(null);
    setError(null);
  }

  function pickBatch(next: number) {
    if (next === batchId) return;
    setBatchId(next);
    setRoster(null);
    setError(null);
  }

  function toggle(key: string) {
    setPresent((p) => {
      const next = new Set(p);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  const statusOf = (r: RosterRow): Status => (present.has(rowKey(r)) ? 'present' : 'absent');
  const visible = batchId !== null ? roster : null;
  // A student on pause is listed but cannot be marked; the database ignores them in counts and saves.
  const markable = visible?.filter((r) => !r.is_paused) ?? [];
  const dirty = markable.some((r) => r.attendance_status !== statusOf(r));

  async function save() {
    if (!roster || batchId === null) return;
    setBusy(true);
    setError(null);
    const entries = roster
      .filter((r) => !r.is_paused)
      .map((r) => (r.is_trial ? { trial_id: r.trial_id, status: statusOf(r) } : { student_id: r.student_id, status: statusOf(r) }));
    const { error } = await supabase.rpc('mark_attendance', { p_batch_id: batchId, p_session_date: date, p_entries: entries });
    setBusy(false);
    if (error) return setError(error.message);
    const saved = roster.map((r) => ({ ...r, attendance_status: statusOf(r) }));
    // Skip if the admin switched date or batch while saving.
    setRoster((current) => (current === roster ? saved : current));
  }

  return (
    <FlatList
      data={visible ?? []}
      extraData={present}
      keyExtractor={rowKey}
      contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={
        <View style={styles.filters}>
          <Select
            label="Date"
            placeholder="Choose a date"
            options={dates.map((d, i) => ({
              value: d,
              label: `${i === 0 ? 'Today · ' : i === 1 ? 'Yesterday · ' : ''}${dayLabel(d)}`,
            }))}
            value={date}
            onChange={pickDate}
          />
          {classes === null ? (
            !error && <Spinner />
          ) : classes.length === 0 ? (
            <Muted>No active batch has a class on this day.</Muted>
          ) : (
            <Select
              label="Batch"
              placeholder="Choose a batch"
              options={classes.map((c) => ({
                value: c.batch_id,
                label: `${c.name} · ${clockTime(c.start_time)}–${clockTime(c.end_time)}`,
              }))}
              value={batchId}
              onChange={pickBatch}
            />
          )}
          {error && <ErrorText>{error}</ErrorText>}
        </View>
      }
      ListEmptyComponent={
        batchId === null || error ? undefined : visible === null ? (
          <Spinner />
        ) : (
          <View style={styles.empty}>
            <Muted>No student has an active membership in this batch on this day.</Muted>
          </View>
        )
      }
      ListFooterComponent={
        visible?.length ? (
          <View style={styles.footer}>
            <Muted>
              {markable.filter((r) => statusOf(r) === 'present').length} of {markable.length} present. Anyone not marked
              present is saved as absent.
            </Muted>
            <Muted>{dirty ? 'Not saved yet.' : 'Saved.'}</Muted>
            <Button label="Save attendance" onPress={save} busy={busy} disabled={!dirty} />
          </View>
        ) : undefined
      }
      renderItem={({ item }) => {
        const on = statusOf(item) === 'present';
        return (
          <Card>
            <Row>
              <View style={styles.name}>
                <Title>{item.is_trial ? item.full_name : `#${item.student_number} ${item.full_name}`}</Title>
                {item.is_trial && <Badge label="Trial" tone="info" />}
              </View>
              {item.is_paused ? (
                <View style={styles.paused}>
                  <Badge label="Paused" tone="info" />
                  {item.pause_days_left !== null && <Muted>{item.pause_days_left} {item.pause_days_left === 1 ? 'day' : 'days'} left</Muted>}
                </View>
              ) : (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${item.full_name} present`}
                onPress={() => toggle(rowKey(item))}
                style={({ pressed }) => [styles.toggle, on && styles.toggleOn, pressed && styles.pressed]}>
                <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={on ? theme.onPrimary : theme.accent} />
                <Text style={[styles.toggleText, on && styles.toggleTextOn]}>{on ? 'Present' : 'Mark Present'}</Text>
              </Pressable>
              )}
            </Row>
          </Card>
        );
      }}
    />
  );
}

const useStyles = makeStyles((t) => ({
  filters: { padding: 16, gap: 14 },
  footer: { paddingHorizontal: 16, paddingTop: 6, gap: 10 },
  empty: { paddingHorizontal: 16 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  paused: { alignItems: 'flex-end', gap: 4 },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.accent,
  },
  toggleOn: { backgroundColor: t.primary, borderColor: t.primary },
  toggleText: { fontSize: 14, fontWeight: '600', color: t.accent },
  toggleTextOn: { color: t.onPrimary },
  pressed: { opacity: 0.7 },
}));
````

### `src/app/(app)/(tabs)/batches.tsx`

````tsx
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, View } from 'react-native';

import { Badge, Card, Choices, ErrorText, Fab, FAB_CLEARANCE, IconButton, Muted, Row, StateMessage, Title } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type BatchRow = {
  id: number;
  name: string;
  dance_style: string | null;
  level: string | null;
  capacity: number | null;
  enrolled_count: number;
  is_full: boolean;
  is_active: boolean;
};

const fetchBatches = (studioId: number) =>
  supabase
    .from('batch_overview')
    .select('id, name, dance_style, level, capacity, enrolled_count, is_full, is_active')
    .eq('studio_id', studioId)
    .order('is_active', { ascending: false })
    .order('name')
    .then((r) => ({ data: r.data as BatchRow[] | null, error: r.error }));

export default function Batches() {
  const studioId = useStudioId();
  const { data, error, isLoading, reload } = useLoad(fetchBatches, studioId);
  const [showInactive, setShowInactive] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Batches are deactivated, not deleted, so memberships and attendance history stay intact.
  async function setActive(b: BatchRow, active: boolean) {
    const ok = await confirmAction(
      active ? `Restore ${b.name}?` : `Deactivate ${b.name}?`,
      active
        ? 'It will be offered again for enrolment, renewal and attendance.'
        : 'It will no longer be offered for enrolment, renewal or attendance. Existing memberships and history are kept. You can restore it later.',
      active ? 'Restore' : 'Deactivate',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.from('batches').update({ is_active: active }).eq('id', b.id);
    if (error) return setActionError(error.message);
    void reload();
  }

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={(data ?? []).filter((b) => b.is_active !== showInactive)}
        keyExtractor={(b) => String(b.id)}
        refreshing={isLoading}
        onRefresh={reload}
        contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }}
        ListHeaderComponent={
          <View style={{ padding: 16, gap: 10 }}>
            <Choices
              options={[
                { value: 'current', label: 'Current' },
                { value: 'inactive', label: 'Inactive' },
              ]}
              value={showInactive ? 'inactive' : 'current'}
              onChange={(v) => setShowInactive(v === 'inactive')}
            />
            {actionError && <ErrorText>{actionError}</ErrorText>}
          </View>
        }
        ListEmptyComponent={
          <StateMessage
            isLoading={isLoading}
            error={error}
            empty={showInactive ? 'No inactive batches.' : 'No batches yet. Tap + to add one.'}
          />
        }
        renderItem={({ item }) => (
          <Card>
            <Row>
              <Title>{item.name}</Title>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {!item.is_active ? (
                  <Badge label="Inactive" tone="neutral" />
                ) : item.is_full ? (
                  <Badge label="Full" tone="warn" />
                ) : null}
                <IconButton
                  icon="create-outline"
                  label={`Edit ${item.name}`}
                  onPress={() => router.push({ pathname: '/batch/[id]', params: { id: String(item.id) } })}
                />
                {item.is_active ? (
                  <IconButton icon="trash-outline" label={`Deactivate ${item.name}`} onPress={() => setActive(item, false)} />
                ) : (
                  <IconButton icon="arrow-undo-outline" label={`Restore ${item.name}`} onPress={() => setActive(item, true)} />
                )}
              </View>
            </Row>
            {(item.dance_style || item.level) && <Muted>{[item.dance_style, item.level].filter(Boolean).join(' · ')}</Muted>}
            <Muted>
              {item.enrolled_count} enrolled{item.capacity ? ` of ${item.capacity}` : ''}
            </Muted>
          </Card>
        )}
      />
      <Fab label="New batch" onPress={() => router.push({ pathname: '/batch/[id]', params: { id: 'new' } })} />
    </View>
  );
}
````

### `src/app/(app)/(tabs)/index.tsx`

````tsx
import { router } from 'expo-router';
import { useMemo } from 'react';
import { FlatList, Pressable, View } from 'react-native';

import { Badge, Card, Choices, Muted, Row, SectionHeader, StateMessage, Title } from '@/components/ui';
import { clockTime, rupees, studioToday } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { fetchAll, supabase } from '@/lib/supabase';
import { useThemeChoice, type ThemeChoice } from '@/lib/theme';
import { useLoad } from '@/lib/use-load';

type ClassRow = { batch_id: number; batch_name: string; start_time: string; end_time: string; attendance_taken: boolean };
type MembershipRow = { status: string; outstanding_rupees: number; is_renewed: boolean };

const fetchClasses = (studioId: number) =>
  supabase
    .from('todays_classes')
    .select('batch_id, batch_name, start_time, end_time, attendance_taken')
    .eq('studio_id', studioId)
    .order('start_time')
    .then((r) => ({ data: r.data as ClassRow[] | null, error: r.error }));

const fetchMemberships = (studioId: number) =>
  fetchAll<MembershipRow>((from, to) =>
    supabase
      .from('membership_overview')
      .select('status, outstanding_rupees, is_renewed')
      .eq('studio_id', studioId)
      .eq('student_archived', false)
      .neq('status', 'cancelled')
      .order('id')
      .range(from, to),
  );

const fetchUnmarked = (studioId: number) =>
  supabase
    .rpc('unmarked_classes', { p_studio_id: studioId })
    .then((r) => ({ data: r.data as { batch_id: number }[] | null, error: r.error }));

// Trials booked for today's classes, counted per batch (trial members are not students, so they have their own count).
const fetchTrialCounts = (studioId: number) =>
  supabase
    .from('trials')
    .select('batch_id')
    .eq('studio_id', studioId)
    .eq('trial_date', studioToday())
    .eq('is_cancelled', false)
    .then((r) => ({
      data: r.data ? countBy((r.data as { batch_id: number }[]).map((t) => t.batch_id)) : null,
      error: r.error,
    }));

function countBy(ids: number[]) {
  const counts = new Map<number, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

const THEME_OPTIONS: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function Today() {
  const studioId = useStudioId();
  const classes = useLoad(fetchClasses, studioId);
  const memberships = useLoad(fetchMemberships, studioId);
  const unmarked = useLoad(fetchUnmarked, studioId);
  const trialCounts = useLoad(fetchTrialCounts, studioId);
  const [themeChoice, setThemeChoice] = useThemeChoice();

  const attention = useMemo(() => {
    const rows = memberships.data ?? [];
    // A renewed membership no longer needs chasing, so it drops out of the expiry counts.
    const count = (...statuses: string[]) => rows.filter((m) => !m.is_renewed && statuses.includes(m.status)).length;
    return {
      expiring: count('expiring_soon', 'expires_today'),
      recentlyExpired: count('recently_expired'),
      awaiting: count('awaiting_activation'),
      outstanding: rows.reduce((sum, m) => sum + m.outstanding_rupees, 0),
    };
  }, [memberships.data]);

  return (
    <FlatList
      data={classes.data ?? []}
      keyExtractor={(c) => String(c.batch_id)}
      refreshing={classes.isLoading}
      onRefresh={() => {
        void classes.reload();
        void memberships.reload();
        void unmarked.reload();
        void trialCounts.reload();
      }}
      contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={
        <View>
          <SectionHeader>Needs attention</SectionHeader>
          <Card>
            <Row><Muted>Expiring in the next 7 days</Muted><Title>{attention.expiring}</Title></Row>
            <Row><Muted>Expired in the last 7 days</Muted><Title>{attention.recentlyExpired}</Title></Row>
            <Row><Muted>Awaiting activation</Muted><Title>{attention.awaiting}</Title></Row>
            <Row><Muted>Total balance due</Muted><Title>{rupees(attention.outstanding)}</Title></Row>
            <Row><Muted>Classes not marked (last 7 days)</Muted><Title>{unmarked.data?.length ?? 0}</Title></Row>
          </Card>
          <SectionHeader>Today&apos;s classes</SectionHeader>
        </View>
      }
      ListEmptyComponent={<StateMessage isLoading={classes.isLoading} error={classes.error} empty="No classes scheduled today." />}
      ListFooterComponent={
        <View>
          <SectionHeader>Appearance</SectionHeader>
          <View style={{ paddingHorizontal: 16 }}>
            <Choices options={THEME_OPTIONS} value={themeChoice} onChange={setThemeChoice} />
          </View>
        </View>
      }
      renderItem={({ item }) => (
        // The timestamp makes every tap a new request, so the Attendance tab re-applies it even for the same class.
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Take attendance for ${item.batch_name}`}
          onPress={() =>
            router.navigate({
              pathname: '/attendance',
              params: { batchId: String(item.batch_id), date: studioToday(), t: String(Date.now()) },
            })
          }
          style={({ pressed }) => pressed && { opacity: 0.7 }}>
          <Card>
            <Row>
              <Title>{item.batch_name}</Title>
              <Badge label={item.attendance_taken ? 'Attendance taken' : 'Not taken'} tone={item.attendance_taken ? 'good' : 'warn'} />
            </Row>
            <Muted>{clockTime(item.start_time)} – {clockTime(item.end_time)}</Muted>
            <Muted>Trial students today: {trialCounts.data?.get(item.batch_id) ?? 0}</Muted>
          </Card>
        </Pressable>
      )}
    />
  );
}
````

### `src/app/(app)/(tabs)/memberships.tsx`

````tsx
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Linking, Platform, View } from 'react-native';

import { PauseControls } from '@/components/pause-controls';
import { Badge, Button, Card, Choices, ErrorText, Muted, Row, StateMessage, Title } from '@/components/ui';
import { canRenew, isReplacedByRenewal, membershipStatusInfo, rupees, shortDate, studioDateOf } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { fetchAll, supabase } from '@/lib/supabase';
import { whatsappUrl } from '@/lib/trials';
import { useLoad } from '@/lib/use-load';

type MembershipRow = {
  id: number;
  student_id: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
  days_left: number | null;
  amount_due_rupees: number;
  outstanding_rupees: number;
  combo_id: number | null;
  is_renewed: boolean;
  recently_renewed: boolean;
  lifecycle: string;
  pause_from: string | null;
  pause_resume_on: string | null;
  pause_days_left: number | null;
};
type StudentInfo = {
  id: number;
  student_number: number;
  full_name: string;
  phone: string | null;
  is_kid: boolean;
  guardian1_id: number | null;
  guardian1_name: string | null;
  guardian1_phone: string | null;
  guardian2_id: number | null;
  guardian2_name: string | null;
  guardian2_phone: string | null;
};
type Item = MembershipRow & { student: StudentInfo | undefined; batches: string; lastReminder: string | null };
type Contact = { guardianId: number | null; name: string; phone: string };
type Pending = { item: Item; guardianId: number | null; message: string };

// Matches the statuses the database accepts for a renewal reminder.
const REMINDABLE = ['expiring_soon', 'expires_today', 'recently_expired'];
const canRemind = (m: MembershipRow) => !m.is_renewed && REMINDABLE.includes(m.status);

async function fetchMemberships(studioId: number) {
  const [m, s, mb, b, r] = await Promise.all([    fetchAll<MembershipRow>((from, to) =>
      supabase
        .from('membership_overview')
        .select('id, student_id, status, start_date, end_date, days_left, amount_due_rupees, outstanding_rupees, combo_id, is_renewed, recently_renewed, lifecycle, pause_from, pause_resume_on, pause_days_left')
        .eq('studio_id', studioId)
        .eq('student_archived', false)
        .neq('status', 'cancelled')
        .order('end_date', { ascending: true, nullsFirst: true })
        .order('id')
        .range(from, to),
    ),
    fetchAll<StudentInfo>((from, to) =>
      supabase
        .from('student_overview')
        .select('id, student_number, full_name, phone, is_kid, guardian1_id, guardian1_name, guardian1_phone, guardian2_id, guardian2_name, guardian2_phone')
        .eq('studio_id', studioId)
        .order('id')
        .range(from, to),
    ),
    fetchAll<{ membership_id: number; batch_id: number }>((from, to) =>
      supabase.from('membership_batches').select('membership_id, batch_id').eq('studio_id', studioId).order('membership_id').order('batch_id').range(from, to),
    ),
    supabase.from('batches').select('id, name').eq('studio_id', studioId),
    fetchAll<{ membership_id: number; created_at: string }>((from, to) =>
      supabase
        .from('reminder_logs')
        .select('membership_id, created_at')
        .eq('studio_id', studioId)
        .eq('outcome', 'owner_confirmed_sent')
        .order('id')
        .range(from, to),
    ),
  ]);
  if (m.error || s.error || mb.error || b.error || r.error) return { data: null, error: m.error ?? s.error ?? mb.error ?? b.error ?? r.error };
  const names = new Map(s.data.map((x) => [x.id, x]));
  const batchNames = new Map((b.data as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const batchesOf = new Map<number, string[]>();
  for (const l of mb.data) batchesOf.set(l.membership_id, [...(batchesOf.get(l.membership_id) ?? []), batchNames.get(l.batch_id) ?? `Batch ${l.batch_id}`]);
  const last = new Map<number, string>();
  for (const l of r.data) if (!last.has(l.membership_id) || l.created_at > last.get(l.membership_id)!) last.set(l.membership_id, l.created_at);
  return {
    data: m.data.map((x): Item => ({ ...x, student: names.get(x.student_id), batches: (batchesOf.get(x.id) ?? []).join(' + '), lastReminder: last.get(x.id) ?? null })),
    error: null,
  };
}

const FILTERS: { label: string; match: (m: Item) => boolean }[] = [
  { label: 'All', match: () => true },
  { label: 'Expiring', match: (m) => !m.is_renewed && (m.status === 'expiring_soon' || m.status === 'expires_today') },
  { label: 'Expired', match: (m) => !m.is_renewed && (m.status === 'recently_expired' || m.status === 'expired') },
  { label: 'Awaiting', match: (m) => m.status === 'awaiting_activation' },
  { label: 'Recently renewed', match: (m) => m.recently_renewed },
  { label: 'Paused', match: (m) => m.status === 'paused' },
  { label: 'Balance due', match: (m) => m.outstanding_rupees > 0 },
];

// A child's reminder goes to one of their guardians; an adult's to their own phone.
function contactsOf(item: Item): Contact[] {
  const s = item.student;
  if (!s) return [];
  if (!s.is_kid) return s.phone ? [{ guardianId: null, name: s.full_name, phone: s.phone }] : [];
  const list: Contact[] = [];
  if (s.guardian1_id !== null && s.guardian1_phone) list.push({ guardianId: s.guardian1_id, name: s.guardian1_name ?? 'Primary guardian', phone: s.guardian1_phone });
  if (s.guardian2_id !== null && s.guardian2_phone) list.push({ guardianId: s.guardian2_id, name: s.guardian2_name ?? 'Secondary guardian', phone: s.guardian2_phone });
  return list;
}

function reminderText(item: Item, to: Contact) {
  const verb = item.status === 'recently_expired' ? 'ended' : 'ends';
  const date = shortDate(item.end_date);
  const batch = item.batches || 'dance';
  return item.student?.is_kid
    ? `Hi ${to.name}, ${item.student.full_name}'s ${batch} membership ${verb} on ${date}. Would you like to renew? Reply or call us.`
    : `Hi ${to.name}, your ${batch} membership ${verb} on ${date}. Would you like to renew? Reply or call us.`;
}

export default function Memberships() {
  const studioId = useStudioId();
  const { data, error, isLoading, reload } = useLoad(fetchMemberships, studioId);
  const [filter, setFilter] = useState(0);
  const [choosing, setChoosing] = useState<Item | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [logging, setLogging] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const visible = useMemo(() => (data ?? []).filter((m) => !isReplacedByRenewal(m) && FILTERS[filter].match(m)), [data, filter]);

  // The link must open straight from the tap (browsers block pop-ups opened after an await).
  function remind(item: Item, to: Contact) {
    setChoosing(null);
    const message = reminderText(item, to);
    Linking.openURL(whatsappUrl(to.phone, message)).then(
      () => setPending({ item, guardianId: to.guardianId, message }),
      () => setActionError('Could not open WhatsApp.'),
    );
  }

  function startReminder(item: Item) {
    setActionError(null);
    const contacts = contactsOf(item);
    if (contacts.length === 0) return setActionError('There is no phone number to remind.');
    if (contacts.length === 1) remind(item, contacts[0]);
    else setChoosing(item);
  }

  // WhatsApp can't report whether Send was pressed, so the owner confirms.
  async function answerReminder(sent: boolean) {
    if (!pending) return;
    setLogging(true);
    const { error } = await supabase.rpc('log_membership_reminder', {
      p_membership_id: pending.item.id,
      p_guardian_id: pending.guardianId,
      p_message: pending.message,
      p_sent: sent,
      p_platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web',
    });
    setLogging(false);
    if (error) return setActionError(error.message);
    setPending(null);
    void reload();
  }

  return (
    <FlatList
      data={visible}
      keyExtractor={(m) => String(m.id)}
      refreshing={isLoading}
      onRefresh={reload}
      contentContainerStyle={{ paddingBottom: 24 }}
      ListHeaderComponent={
        <View style={{ padding: 16, gap: 10 }}>
          <Choices options={FILTERS.map((f, i) => ({ value: i, label: f.label }))} value={filter} onChange={setFilter} />
          {choosing && (
            <Card>
              <Title>Remind who?</Title>
              {contactsOf(choosing).map((c) => (
                <Button key={c.guardianId} label={`${c.name} · ${c.phone}`} variant="plain" onPress={() => remind(choosing, c)} />
              ))}
              <Button label="Cancel" variant="plain" onPress={() => setChoosing(null)} />
            </Card>
          )}
          {pending && (
            <Card>
              <Title>Did you send the reminder for {pending.item.student?.full_name}?</Title>
              <Muted>WhatsApp can&apos;t tell us, so please confirm.</Muted>
              <Button label="Yes, sent" onPress={() => answerReminder(true)} busy={logging} />
              <Button label="No, not sent" variant="plain" onPress={() => answerReminder(false)} disabled={logging} />
            </Card>
          )}
          {actionError && <ErrorText>{actionError}</ErrorText>}
        </View>
      }
      ListEmptyComponent={<StateMessage isLoading={isLoading} error={error} empty="No memberships here." />}
      renderItem={({ item }) => {
        const status = membershipStatusInfo(item);
        return (
          <Card>
            <Row>
              <Title>
                {item.student ? `#${item.student.student_number} ${item.student.full_name}` : `Student ${item.student_id}`}
              </Title>
              <Badge label={status.label} tone={status.tone} />
            </Row>
            <Muted>
              {item.start_date ? `${shortDate(item.start_date)} – ${shortDate(item.end_date)}` : 'Start date not set'}
              {item.days_left !== null && item.status !== 'paused' ? ` · ${item.days_left} days left` : ''}
            </Muted>
            <Row>
              <Muted>Fee {rupees(item.amount_due_rupees)}</Muted>
              {item.outstanding_rupees > 0 && <Muted>Due {rupees(item.outstanding_rupees)}</Muted>}
            </Row>
            <PauseControls membership={item} onChanged={reload} />
            {item.is_renewed && <Muted>Renewed.</Muted>}
            {item.lastReminder && <Muted>Last reminder sent {shortDate(studioDateOf(item.lastReminder))}.</Muted>}
            {canRemind(item) && <Button label="Remind" variant="plain" onPress={() => startReminder(item)} />}
            {canRenew(item) && (
              <Button
                label="Renew"
                variant="plain"
                onPress={() =>
                  router.push({
                    pathname: '/enroll/[studentId]',
                    params: { studentId: String(item.student_id), renew: String(item.id) },
                  })
                }
              />
            )}
          </Card>
        );
      }}
    />
  );
}
````

### `src/app/(app)/(tabs)/students.tsx`

````tsx
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Linking, View } from 'react-native';

import { TrialCard } from '@/components/trial-card';
import { Badge, Button, Card, Choices, ErrorText, Fab, FAB_CLEARANCE, Field, IconButton, Muted, Row, StateMessage, Title } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { dayLabel, rupees, shortDate, statusInfo, studioToday } from '@/lib/format';
import { useStudio, useStudioId } from '@/lib/studio';
import { fetchAll, supabase } from '@/lib/supabase';
import { reminderMessage, reminderOptions, TRIAL_COLUMNS, whatsappUrl, type TrialRow, type TrialStage } from '@/lib/trials';
import { useLoad } from '@/lib/use-load';

type StudentRow = {
  id: number;
  student_number: number;
  full_name: string;
  phone: string | null;
  is_kid: boolean;
  guardian1_name: string | null;
  guardian1_phone: string | null;
  guardian2_name: string | null;
  guardian2_phone: string | null;
  status: string;
  outstanding_rupees: number;
  latest_end_date: string | null;
};

const fetchStudents = (studioId: number) =>
  fetchAll<StudentRow>((from, to) =>
    supabase
      .from('student_overview')
      .select(
        'id, student_number, full_name, phone, is_kid, guardian1_name, guardian1_phone, guardian2_name, guardian2_phone, status, outstanding_rupees, latest_end_date',
      )
      .eq('studio_id', studioId)
      .order('student_number')
      .range(from, to),
  );

type Mode = 'current' | 'trials' | 'archived';
type TrialItem = TrialRow & { lastReminder: string | null };
type Item = { kind: 'student'; row: StudentRow } | { kind: 'trial'; row: TrialItem };
type ReminderOption = ReturnType<typeof reminderOptions>[number];
type PendingReminder = { trial: TrialRow; message: string; slot: number };

async function fetchTrials(studioId: number) {
  const [t, r] = await Promise.all([
    fetchAll<TrialRow>((from, to) =>
      supabase.from('trial_overview').select(TRIAL_COLUMNS).eq('studio_id', studioId).order('lead_id').range(from, to),
    ),
    fetchAll<{ trial_id: number; created_at: string }>((from, to) =>
      supabase
        .from('trial_reminder_logs')
        .select('trial_id, created_at')
        .eq('studio_id', studioId)
        .eq('outcome', 'owner_confirmed_sent')
        .order('id')
        .range(from, to),
    ),
  ]);
  if (t.error || r.error) return { data: null, error: t.error ?? r.error };
  // Matched by trial, so reminders about an earlier, cancelled trial don't show on a new one.
  const last = new Map<number, string>();
  for (const l of r.data) if (!last.has(l.trial_id) || l.created_at > last.get(l.trial_id)!) last.set(l.trial_id, l.created_at);
  return {
    data: t.data.map((x): TrialItem => ({ ...x, lastReminder: x.trial_id === null ? null : (last.get(x.trial_id) ?? null) })),
    error: null,
  };
}

// Most urgent first: follow-ups that end soonest, then upcoming trials, then people with no trial booked.
const STAGE_ORDER: Record<TrialStage, number> = { follow_up: 0, booked: 1, no_trial: 2, not_converted: 3 };
const byUrgency = (a: TrialRow, b: TrialRow) =>
  STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] ||
  (a.follow_up_ends_on ?? '').localeCompare(b.follow_up_ends_on ?? '') ||
  a.full_name.localeCompare(b.full_name);

export default function Students() {
  const studioId = useStudioId();
  const { studio } = useStudio();
  const students = useLoad(fetchStudents, studioId);
  const trials = useLoad(fetchTrials, studioId);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<Mode>('current');
  const [actionError, setActionError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingReminder | null>(null);
  const [choosing, setChoosing] = useState<TrialRow | null>(null);
  const [logging, setLogging] = useState(false);
  const today = studioToday();

  // Archiving keeps memberships, payments and attendance; the student just leaves every list and count.
  async function remove(s: StudentRow) {
    const ok = await confirmAction(
      `Remove #${s.student_number} ${s.full_name}?`,
      'They will be hidden from student lists, attendance and counts. Their memberships, payments and attendance history are kept.',
      'Remove',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.from('students').update({ archived_at: new Date().toISOString() }).eq('id', s.id);
    if (error) return setActionError(error.message);
    void students.reload();
  }

  // The database reopens enrolment for any running, upcoming or unpaid membership.
  async function restore(s: StudentRow) {
    const ok = await confirmAction(
      `Restore #${s.student_number} ${s.full_name}?`,
      'They will appear in student lists, attendance and counts again.',
      'Restore',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.from('students').update({ archived_at: null }).eq('id', s.id);
    if (error) return setActionError(error.message);
    void students.reload();
  }

  async function cancelTrial(t: TrialRow) {
    const ok = await confirmAction(
      `Cancel ${t.full_name}'s trial?`,
      `The trial on ${dayLabel(t.trial_date!)} will be cancelled. They can be booked for a trial again later.`,
      'Yes, cancel trial',
    );
    if (!ok) return;
    setActionError(null);
    const { error } = await supabase.rpc('cancel_trial', { p_trial_id: t.trial_id });
    if (error) return setActionError(error.message);
    void trials.reload();
  }

  // With two guardians the owner picks who to message first; the link then opens straight from that tap
  // (browsers block pop-ups opened after an await).
  function startReminder(t: TrialRow) {
    setActionError(null);
    const options = reminderOptions(t);
    if (options.length === 1) remind(t, options[0]);
    else setChoosing(t);
  }

  function remind(t: TrialRow, to: ReminderOption) {
    setChoosing(null);
    const message = reminderMessage(t, studio?.name ?? 'our studio', to);
    Linking.openURL(whatsappUrl(to.phone, message)).then(
      () => setPending({ trial: t, message, slot: to.slot }),
      () => setActionError('Could not open WhatsApp.'),
    );
  }

  // WhatsApp can't report whether Send was pressed, so the owner confirms.
  async function answerReminder(sent: boolean) {
    if (!pending) return;
    setLogging(true);
    const { error } = await supabase.rpc('log_trial_reminder', {
      p_lead_id: pending.trial.lead_id,
      p_message: pending.message,
      p_sent: sent,
      p_slot: pending.slot,
    });
    setLogging(false);
    if (error) return setActionError(error.message);
    setPending(null);
    void trials.reload();
  }

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const studentRows = (students.data ?? []).filter((s) => (s.status === 'archived') === (mode === 'archived'));
    const trialRows = (trials.data ?? []).filter((t) => (t.stage === 'not_converted') === (mode === 'archived'));
    const matchStudent = (s: StudentRow) =>
      !q ||
      s.full_name.toLowerCase().includes(q) ||
      String(s.student_number) === q.replace(/^#/, '') ||
      !!s.phone?.includes(q) ||
      [s.guardian1_phone, s.guardian2_phone].some((p) => !!p?.includes(q)) ||
      [s.guardian1_name, s.guardian2_name].some((n) => !!n?.toLowerCase().includes(q));
    const matchTrial = (t: TrialRow) =>
      !q ||
      t.full_name.toLowerCase().includes(q) ||
      t.phone.includes(q) ||
      [t.guardian_phone, t.guardian2_phone].some((p) => !!p?.includes(q));

    const studentItems = studentRows.filter(matchStudent).map((row): Item => ({ kind: 'student', row }));
    const trialItems = trialRows.filter(matchTrial).sort(byUrgency).map((row): Item => ({ kind: 'trial', row }));
    return mode === 'current' ? studentItems : mode === 'trials' ? trialItems : [...studentItems, ...trialItems];
  }, [students.data, trials.data, query, mode]);

  const needsStudents = mode !== 'trials';
  const needsTrials = mode !== 'current';
  const isLoading = (needsStudents && students.isLoading) || (needsTrials && trials.isLoading);
  const error = (needsStudents ? students.error : null) ?? (needsTrials ? trials.error : null);

  const emptyText = query
    ? 'Nobody matches.'
    : mode === 'trials'
      ? 'No trial members. Tap + to book a trial.'
      : mode === 'archived'
        ? 'No archived students or unconverted trials.'
        : 'No students yet. Tap + to add one.';

  const archived = mode === 'archived';

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={items}
        keyExtractor={(i) => `${i.kind}${i.kind === 'student' ? i.row.id : i.row.lead_id}`}
        refreshing={isLoading}
        onRefresh={() => {
          void students.reload();
          void trials.reload();
        }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }}
        ListHeaderComponent={
          <View style={{ padding: 16, gap: 10 }}>
            <Choices
              options={[
                { value: 'current', label: 'Current' },
                { value: 'trials', label: 'Trials' },
                { value: 'archived', label: 'Archived' },
              ]}
              value={mode}
              onChange={setMode}
            />
            <Field label="Search" placeholder="Name, number or phone" value={query} onChangeText={setQuery} autoCorrect={false} />
            {choosing && (
              <Card>
                <Title>Remind who?</Title>
                {reminderOptions(choosing).map((o) => (
                  <Button key={o.slot} label={`${o.name} · ${o.phone}`} variant="plain" onPress={() => remind(choosing, o)} />
                ))}
                <Button label="Cancel" variant="plain" onPress={() => setChoosing(null)} />
              </Card>
            )}
            {pending && (
              <Card>
                <Title>Did you send the reminder to {pending.trial.full_name}?</Title>
                <Muted>WhatsApp can&apos;t tell us, so please confirm.</Muted>
                <Button label="Yes, sent" onPress={() => answerReminder(true)} busy={logging} />
                <Button label="No, not sent" variant="plain" onPress={() => answerReminder(false)} disabled={logging} />
              </Card>
            )}
            {actionError && <ErrorText>{actionError}</ErrorText>}
          </View>
        }
        ListEmptyComponent={<StateMessage isLoading={isLoading} error={error} empty={emptyText} />}
        renderItem={({ item }) => {
          if (item.kind === 'trial') {
            const t = item.row;
            return (
              <TrialCard
                trial={t}
                lastReminder={t.lastReminder}
                today={today}
                onBook={() => router.push({ pathname: '/trial/new', params: { leadId: String(t.lead_id) } })}
                onCancel={() => cancelTrial(t)}
                onConvert={() => router.push({ pathname: '/student/new', params: { leadId: String(t.lead_id) } })}
                onRemind={() => startReminder(t)}
              />
            );
          }
          const s = item.row;
          const status = statusInfo(s.status);
          return (
            <Card>
              <Row>
                <Title>#{s.student_number} {s.full_name}</Title>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Badge label={status.label} tone={status.tone} />
                  <IconButton
                    icon="eye-outline"
                    label={`View ${s.full_name}`}
                    onPress={() => router.push({ pathname: '/student-view/[id]', params: { id: String(s.id) } })}
                  />
                  {archived ? (
                    <IconButton icon="arrow-undo-outline" label={`Restore ${s.full_name}`} onPress={() => restore(s)} />
                  ) : (
                    <>
                      <IconButton
                        icon="create-outline"
                        label={`Edit ${s.full_name}`}
                        onPress={() => router.push({ pathname: '/student/[id]', params: { id: String(s.id) } })}
                      />
                      <IconButton icon="trash-outline" label={`Remove ${s.full_name}`} onPress={() => remove(s)} />
                    </>
                  )}
                </View>
              </Row>
              <Muted>{s.is_kid ? `Guardian ${s.guardian1_name} · ${s.guardian1_phone}` : s.phone}</Muted>
              <Row>
                <Muted>Ends {shortDate(s.latest_end_date)}</Muted>
                {s.outstanding_rupees > 0 && <Muted>Due {rupees(s.outstanding_rupees)}</Muted>}
              </Row>
            </Card>
          );
        }}
      />
      <Fab
        label={mode === 'trials' ? 'Book trial' : 'Add student'}
        onPress={() => router.push(mode === 'trials' ? '/trial/new' : '/student/new')}
      />
    </View>
  );
}
````

### `src/app/(app)/_layout.tsx`

````tsx
import { Stack } from 'expo-router';
import { Text, View } from 'react-native';

import { Button, HomeButton, Spinner } from '@/components/ui';
import { StudioProvider, useStudio } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { makeStyles, useAppTheme } from '@/lib/theme';

function StackHomeButton() {
  return <HomeButton />;
}

export default function AppLayout() {
  return (
    <StudioProvider>
      <StudioGate />
    </StudioProvider>
  );
}

function StudioGate() {
  const { studio, error, isLoading } = useStudio();
  const styles = useStyles();
  const theme = useAppTheme();

  if (isLoading) return <View style={styles.center}><Spinner /></View>;
  if (!studio) {
    return (
      <View style={styles.center}>
        <Text style={styles.message}>{error ?? 'This login is not linked to a studio yet.'}</Text>
        <Button label="Sign out" variant="plain" onPress={() => supabase.auth.signOut()} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.chrome },
        headerTintColor: theme.chromeText,
        // The back arrow returns one screen; this returns straight to Today.
        headerRight: StackHomeButton,
        contentStyle: { backgroundColor: theme.background },
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="batch/[id]" options={{ title: 'Batch' }} />
      <Stack.Screen name="student/new" options={{ title: 'New student' }} />
      <Stack.Screen name="student/[id]" options={{ title: 'Edit student' }} />
      <Stack.Screen name="student-view/[id]" options={{ title: 'Student' }} />
      <Stack.Screen name="trial/new" options={{ title: 'Book trial' }} />
      <Stack.Screen name="enroll/[studentId]" options={{ title: 'Enrol' }} />
      <Stack.Screen name="family-payment" options={{ title: 'Family payment' }} />
      <Stack.Screen name="student-attendance/[studentId]" options={{ title: 'Attendance history' }} />
    </Stack>
  );
}

const useStyles = makeStyles((t) => ({
  center: { flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: t.background },
  message: { textAlign: 'center', fontSize: 16, color: t.text },
}));
````

### `src/app/(app)/batch/[id].tsx`

````tsx
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Button, Choices, ErrorText, Field, Muted, SectionHeader, Spinner } from '@/components/ui';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { makeStyles } from '@/lib/theme';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const WHOLE = /^\d+$/;

type Day = { on: boolean; start: string; end: string };
type Duration = { id: number; days: number; label: string };
type DbError = { message: string; code?: string };

const emptyWeek = (): Day[] => DAYS.map(() => ({ on: false, start: '18:00', end: '19:00' }));

function friendly(e: DbError) {
  if (e.code === '23505' && e.message.includes('batches_name_uq')) return 'A batch with this name already exists.';
  return e.message;
}

export default function BatchEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const studioId = useStudioId();
  const styles = useStyles();

  // Becomes the real id after the first successful insert, so a retry never creates a duplicate.
  const [batchId, setBatchId] = useState<number | null>(id === 'new' ? null : Number(id));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [style, setStyle] = useState('');
  const [level, setLevel] = useState('');
  const [capacity, setCapacity] = useState('');
  const [active, setActive] = useState(true);
  const [week, setWeek] = useState<Day[]>(emptyWeek);
  const [durations, setDurations] = useState<Duration[]>([]);
  const [prices, setPrices] = useState<Record<number, string>>({});

  useEffect(() => {
    const existing = id === 'new' ? null : Number(id);
    (async () => {
      const d = await supabase.from('durations').select('id, days, label').eq('studio_id', studioId).eq('is_active', true).order('days');
      if (d.error) return setError(d.error.message);
      setDurations(d.data as Duration[]);
      if (existing === null) return;

      const [b, s, p] = await Promise.all([
        supabase.from('batches').select('name, dance_style, level, capacity, is_active').eq('id', existing).single(),
        supabase.from('batch_schedules').select('day_of_week, start_time, end_time').eq('batch_id', existing),
        supabase.from('batch_prices').select('duration_id, price_rupees').eq('batch_id', existing),
      ]);
      const failed = b.error ?? s.error ?? p.error;
      if (failed) return setError(failed.message);

      const batch = b.data as { name: string; dance_style: string | null; level: string | null; capacity: number | null; is_active: boolean };
      setName(batch.name);
      setStyle(batch.dance_style ?? '');
      setLevel(batch.level ?? '');
      setCapacity(batch.capacity ? String(batch.capacity) : '');
      setActive(batch.is_active);
      const w = emptyWeek();
      for (const row of s.data as { day_of_week: number; start_time: string; end_time: string }[]) {
        w[row.day_of_week - 1] = { on: true, start: row.start_time.slice(0, 5), end: row.end_time.slice(0, 5) };
      }
      setWeek(w);
      setPrices(Object.fromEntries((p.data as { duration_id: number; price_rupees: number }[]).map((x) => [x.duration_id, String(x.price_rupees)])));
    })().finally(() => setLoading(false));
  }, [id, studioId]);

  function setDay(i: number, patch: Partial<Day>) {
    setWeek((w) => w.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  }

  function validate(): string | null {
    if (!name.trim()) return 'Enter a batch name.';
    if (capacity && (!WHOLE.test(capacity) || Number(capacity) < 1)) return 'Capacity must be a whole number above 0, or left empty.';
    for (const [i, d] of week.entries()) {
      if (!d.on) continue;
      if (!TIME.test(d.start) || !TIME.test(d.end)) return `${DAYS[i]}: use 24-hour times like 18:30.`;
      if (d.end <= d.start) return `${DAYS[i]}: end time must be after start time.`;
    }
    if (!week.some((d) => d.on)) return 'Pick at least one class day in the weekly schedule.';
    for (const d of durations) {
      const v = prices[d.id]?.trim();
      if (v && (!WHOLE.test(v) || Number(v) < 1)) return `${d.label}: price must be whole rupees above 0, or left empty.`;
    }
    if (!durations.some((d) => prices[d.id]?.trim())) return 'Set a price for at least one duration.';
    return null;
  }

  async function save() {
    const invalid = validate();
    if (invalid) return setError(invalid);
    setBusy(true);
    setError(null);
    try {
      const fields = {
        name: name.trim(),
        dance_style: style.trim() || null,
        level: level.trim() || null,
        capacity: capacity ? Number(capacity) : null,
        is_active: active,
      };
      let bid = batchId;
      if (bid === null) {
        const { data, error } = await supabase.from('batches').insert({ studio_id: studioId, ...fields }).select('id').single();
        if (error) throw error;
        bid = data.id as number;
        setBatchId(bid);
      } else {
        const { error } = await supabase.from('batches').update(fields).eq('id', bid);
        if (error) throw error;
      }

      const offDays = week.flatMap((d, i) => (d.on ? [] : [i + 1]));
      const onDays = week.flatMap((d, i) =>
        d.on ? [{ studio_id: studioId, batch_id: bid, day_of_week: i + 1, start_time: d.start, end_time: d.end }] : [],
      );
      if (offDays.length) {
        const { error } = await supabase.from('batch_schedules').delete().eq('batch_id', bid).in('day_of_week', offDays);
        if (error) throw error;
      }
      if (onDays.length) {
        const { error } = await supabase.from('batch_schedules').upsert(onDays, { onConflict: 'batch_id,day_of_week' });
        if (error) throw error;
      }

      const unpriced = durations.filter((d) => !prices[d.id]?.trim()).map((d) => d.id);
      const priced = durations
        .filter((d) => prices[d.id]?.trim())
        .map((d) => ({ studio_id: studioId, batch_id: bid, duration_id: d.id, price_rupees: Number(prices[d.id]) }));
      if (unpriced.length) {
        const { error } = await supabase.from('batch_prices').delete().eq('batch_id', bid).in('duration_id', unpriced);
        if (error) throw error;
      }
      if (priced.length) {
        const { error } = await supabase.from('batch_prices').upsert(priced, { onConflict: 'batch_id,duration_id' });
        if (error) throw error;
      }

      router.back();
    } catch (e) {
      setError(friendly(e as DbError));
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: batchId === null ? 'New batch' : 'Edit batch' }} />

      <Field label="Batch name" value={name} onChangeText={setName} placeholder="e.g. Bollywood Beginners" />
      <Field label="Dance style" value={style} onChangeText={setStyle} placeholder="Optional" />
      <Field label="Level" value={level} onChangeText={setLevel} placeholder="Optional" />
      <Field label="Capacity" value={capacity} onChangeText={setCapacity} placeholder="Optional" keyboardType="number-pad" />
      {batchId !== null && (
        <Choices
          options={[
            { value: 'active', label: 'Active' },
            { value: 'inactive', label: 'Inactive' },
          ]}
          value={active ? 'active' : 'inactive'}
          onChange={(v) => setActive(v === 'active')}
        />
      )}

      <SectionHeader>Weekly schedule</SectionHeader>
      <Muted>Pick at least one day.</Muted>
      <View style={styles.days}>
        {DAYS.map((label, i) => (
          <Pressable key={label} onPress={() => setDay(i, { on: !week[i].on })} style={[styles.chip, week[i].on && styles.chipOn]}>
            <Text style={[styles.chipText, week[i].on && styles.chipTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {week.map((d, i) =>
        d.on ? (
          <View key={DAYS[i]} style={styles.timeRow}>
            <Text style={styles.dayLabel}>{DAYS[i]}</Text>
            <View style={styles.flex}>
              <Field label="Start" value={d.start} onChangeText={(v) => setDay(i, { start: v })} placeholder="18:00" />
            </View>
            <View style={styles.flex}>
              <Field label="End" value={d.end} onChangeText={(v) => setDay(i, { end: v })} placeholder="19:00" />
            </View>
          </View>
        ) : null,
      )}

      <SectionHeader>Prices (₹)</SectionHeader>
      <Muted>Set at least one price. Leave a duration empty if this batch isn&apos;t sold for that length.</Muted>
      {durations.map((d) => (
        <Field
          key={d.id}
          label={d.label}
          value={prices[d.id] ?? ''}
          onChangeText={(v) => setPrices((p) => ({ ...p, [d.id]: v }))}
          placeholder="Not offered"
          keyboardType="number-pad"
        />
      ))}

      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Save" onPress={save} busy={busy} />
    </ScrollView>
  );
}

const useStyles = makeStyles((t) => ({
  body: { padding: 16, gap: 14, paddingBottom: 40 },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.card,
  },
  chipOn: { backgroundColor: t.primary, borderColor: t.primary },
  chipText: { color: t.text, fontSize: 14 },
  chipTextOn: { color: t.onPrimary, fontWeight: '600' },
  timeRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  dayLabel: { width: 40, fontSize: 15, fontWeight: '600', color: t.text, paddingBottom: 12 },
  flex: { flex: 1 },
}));
````

### `src/app/(app)/enroll/[studentId].tsx`

````tsx
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { PayerChoice } from '@/components/payer-choice';
import { Button, Card, Choices, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { addDays, isValidIsoDate, PAYMENT_METHODS, rupees, studioToday, WHOLE_NUMBER as WHOLE } from '@/lib/format';
import { usePayer } from '@/lib/guardians';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';

type Student = { id: number; student_number: number; full_name: string };
type Batch = { id: number; name: string };
type Duration = { id: number; label: string; days: number };
type Price = { batch_id: number; duration_id: number; price_rupees: number };
type Renewal = { id: number; batchId: number; batchName: string };

export default function Enrol() {
  // `renew` is the id of the membership being renewed; the batch is then fixed to that membership's batch.
  const { studentId, renew } = useLocalSearchParams<{ studentId: string; renew?: string }>();
  const studioId = useStudioId();
  const payer = usePayer(Number(studentId));
  const [payerId, setPayerId] = useState<number | null>(null);
  const [student, setStudent] = useState<Student | null>(null);
  const [renewal, setRenewal] = useState<Renewal | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [durations, setDurations] = useState<Duration[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [loading, setLoading] = useState(true);

  const [batchId, setBatchId] = useState<number | null>(null);
  const [durationId, setDurationId] = useState<number | null>(null);
  const [discount, setDiscount] = useState('');
  // null means "pay the full amount due", so changing batch, duration or discount keeps it in sync.
  const [paid, setPaid] = useState<string | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [startNow, setStartNow] = useState(true);
  const [startDate, setStartDate] = useState(studioToday());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [s, b, d, p] = await Promise.all([
        supabase.from('students').select('id, student_number, full_name').eq('id', Number(studentId)).single(),
        supabase.from('batches').select('id, name').eq('studio_id', studioId).eq('is_active', true).order('name'),
        supabase.from('durations').select('id, label, days').eq('studio_id', studioId).eq('is_active', true).order('days'),
        supabase.from('batch_prices').select('batch_id, duration_id, price_rupees').eq('studio_id', studioId),
      ]);
      const failed = s.error ?? b.error ?? d.error ?? p.error;
      if (failed) return setError(failed.message);
      const priceRows = p.data as Price[];
      const durationRows = d.data as Duration[];
      setStudent(s.data as Student);
      setBatches((b.data as Batch[]).filter((x) => priceRows.some((r) => r.batch_id === x.id)));
      setDurations(durationRows);
      setPrices(priceRows);
      if (!renew) return;

      const [m, mb] = await Promise.all([
        supabase.from('memberships').select('id, student_id, duration_days, end_date').eq('id', Number(renew)).single(),
        supabase.from('membership_batches').select('batch_id').eq('membership_id', Number(renew)),
      ]);
      const renewFailed = m.error ?? mb.error;
      if (renewFailed) return setError(renewFailed.message);
      const prev = m.data as { id: number; student_id: number; duration_days: number; end_date: string };
      const links = mb.data as { batch_id: number }[];
      if (prev.student_id !== Number(studentId) || links.length !== 1) return setError('This membership cannot be renewed here.');
      const renewBatchId = links[0].batch_id;
      const nb = await supabase.from('batches').select('name').eq('id', renewBatchId).single();
      if (nb.error) return setError(nb.error.message);
      setRenewal({ id: prev.id, batchId: renewBatchId, batchName: (nb.data as { name: string }).name });
      setBatchId(renewBatchId);
      const sameLength = durationRows.find(
        (x) => x.days === prev.duration_days && priceRows.some((r) => r.batch_id === renewBatchId && r.duration_id === x.id),
      );
      setDurationId(sameLength?.id ?? null);
      const today = studioToday();
      // Still running: continue without a gap. Already expired: start today (editable).
      setStartDate(prev.end_date >= today ? addDays(prev.end_date, 1) : today);
    })().finally(() => setLoading(false));
  }, [studentId, studioId, renew]);

  const offered = useMemo(
    () => durations.filter((d) => prices.some((p) => p.batch_id === batchId && p.duration_id === d.id)),
    [durations, prices, batchId],
  );
  const price = prices.find((p) => p.batch_id === batchId && p.duration_id === durationId)?.price_rupees ?? null;
  const discountValue = discount.trim() ? Number(discount) : 0;
  const due = price !== null && WHOLE.test(String(discountValue)) ? price - discountValue : null;
  const paidText = paid ?? (due !== null && due > 0 ? String(due) : '');
  const paidValue = WHOLE.test(paidText) ? Number(paidText) : null;
  const fullyPaid = due !== null && paidValue === due;
  const activate = fullyPaid || startNow;

  async function save() {
    setError(null);
    if (batchId === null) return setError('Choose a batch.');
    if (durationId === null || price === null) return setError('Choose a duration.');
    if (discount.trim() && !WHOLE.test(discount.trim())) return setError('Discount must be whole rupees.');
    if (due === null || due <= 0) return setError('Discount must be less than the price.');
    if (paidValue === null || paidValue < 1) return setError('Amount paid now must be at least ₹1.');
    if (paidValue > due) return setError(`Amount paid now cannot be more than ${rupees(due)}.`);
    if (method === null) return setError('Choose how they paid.');
    if (payer === null) return setError('Still loading, try again in a moment.');
    if (payer.isKid && payerId === null) return setError('Choose which guardian paid.');
    if (activate && !isValidIsoDate(startDate)) return setError('Enter the start date as YYYY-MM-DD.');

    setBusy(true);
    const { error } = await supabase.rpc('create_membership', {
      p_student_id: Number(studentId),
      p_duration_id: durationId,
      p_payment_rupees: paidValue,
      p_payment_method: method,
      p_batch_id: batchId,
      p_discount_rupees: discountValue,
      p_activate: activate,
      p_start_date: activate ? startDate : null,
      p_reference: reference.trim() || null,
      p_renewed_from: renewal?.id ?? null,
      p_payer_guardian_id: payer.isKid ? payerId : null,
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.back();
  }

  if (loading) return <Spinner />;

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen
        options={{
          title: student ? `${renew ? 'Renew' : 'Enrol'} #${student.student_number} ${student.full_name}` : renew ? 'Renew' : 'Enrol',
        }}
      />

      <SectionHeader>Batch</SectionHeader>
      {renew ? (
        renewal && batches.some((b) => b.id === renewal.batchId) ? (
          <Title>{renewal.batchName}</Title>
        ) : (
          renewal && <Muted>{renewal.batchName} is inactive or has no price, so it can&apos;t be renewed.</Muted>
        )
      ) : batches.length === 0 ? (
        <Muted>No active batch has a price yet. Add prices in the Batches tab first.</Muted>
      ) : (
        <Choices
          options={batches.map((b) => ({ value: b.id, label: b.name }))}
          value={batchId}
          onChange={(v) => {
            setBatchId(v);
            setDurationId(null);
            setPaid(null);
          }}
        />
      )}

      {batchId !== null && batches.some((b) => b.id === batchId) && (
        <>
          <SectionHeader>Duration</SectionHeader>
          <Choices
            options={offered.map((d) => ({
              value: d.id,
              label: `${d.label} · ${rupees(prices.find((p) => p.batch_id === batchId && p.duration_id === d.id)!.price_rupees)}`,
            }))}
            value={durationId}
            onChange={(v) => {
              setDurationId(v);
              setPaid(null);
            }}
          />
        </>
      )}

      {price !== null && (
        <>
          <SectionHeader>Payment</SectionHeader>
          <Field
            label="Discount (₹)"
            value={discount}
            onChangeText={(v) => {
              setDiscount(v);
              setPaid(null);
            }}
            placeholder="0"
            keyboardType="number-pad"
          />
          <Card>
            <Row><Muted>Price</Muted><Title>{rupees(price)}</Title></Row>
            <Row><Muted>Amount due</Muted><Title>{due !== null && due > 0 ? rupees(due) : '—'}</Title></Row>
          </Card>
          <Field label="Paid now (₹)" value={paidText} onChangeText={setPaid} keyboardType="number-pad" />
          <Choices options={PAYMENT_METHODS} value={method} onChange={setMethod} />
          {payer?.isKid && <PayerChoice guardians={payer.guardians} value={payerId} onChange={setPayerId} />}
          <Field label="Reference" value={reference} onChangeText={setReference} placeholder="Optional, e.g. UPI ref" />

          <SectionHeader>Start</SectionHeader>
          {!fullyPaid && (
            <Choices
              options={[
                { value: 'now', label: 'Start now' },
                { value: 'later', label: 'Start when fully paid' },
              ]}
              value={startNow ? 'now' : 'later'}
              onChange={(v) => setStartNow(v === 'now')}
            />
          )}
          {activate ? (
            <Field label="Start date" value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />
          ) : (
            <Muted>The membership waits until the balance is paid; you set the start date then.</Muted>
          )}
        </>
      )}

      {error && <ErrorText>{error}</ErrorText>}
      <Button label={renew ? 'Renew membership' : 'Create membership'} onPress={save} busy={busy} disabled={price === null} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 14, paddingBottom: 40 },
});
````

### `src/app/(app)/family-payment.tsx`

````tsx
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Button, Card, Choices, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { addDays, canRenew, isValidIsoDate, PAYMENT_METHODS, rupees, shortDate, statusInfo, studioToday, WHOLE_NUMBER as WHOLE } from '@/lib/format';
import { fetchChildrenOfGuardian, type GuardianLink } from '@/lib/guardians';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';

type Guardian = { id: number; full_name: string; phone: string };
type MembershipInfo = {
  id: number;
  student_id: number;
  status: string;
  lifecycle: 'pending_activation' | 'activated' | 'cancelled';
  start_date: string | null;
  end_date: string | null;
  duration_days: number;
  amount_due_rupees: number;
  outstanding_rupees: number;
  combo_id: number | null;
  is_renewed: boolean;
  batchIds: number[];
};
type Batch = { id: number; name: string };
type Duration = { id: number; label: string; days: number };
type Price = { batch_id: number; duration_id: number; price_rupees: number };

// One new or renewed membership for a child in this payment.
type Plan = { renewId: number | null; isNew: boolean; batchId: number | null; durationId: number | null; discount: string; paid: string | null; startNow: boolean; startDate: string };

const NO_PLAN: Plan = { renewId: null, isNew: false, batchId: null, durationId: null, discount: '', paid: null, startNow: false, startDate: '' };

export default function FamilyPayment() {
  const { guardianId } = useLocalSearchParams<{ guardianId: string }>();
  const studioId = useStudioId();

  const [guardian, setGuardian] = useState<Guardian | null>(null);
  const [children, setChildren] = useState<GuardianLink[]>([]);
  const [memberships, setMemberships] = useState<MembershipInfo[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [durations, setDurations] = useState<Duration[]>([]);
  const [prices, setPrices] = useState<Price[]>([]);
  const [loading, setLoading] = useState(true);

  const [included, setIncluded] = useState<Record<number, boolean>>({});
  const [balance, setBalance] = useState<Record<number, string>>({});
  const [balanceStart, setBalanceStart] = useState<Record<number, string>>({});
  const [plans, setPlans] = useState<Record<number, Plan>>({});
  const [method, setMethod] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [received, setReceived] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const g = await supabase.from('guardians').select('id, full_name, phone').eq('id', Number(guardianId)).single();
      if (g.error) return setError(g.error.message);
      const kids = await fetchChildrenOfGuardian(Number(guardianId));
      if (kids.error) return setError(kids.error);
      const ids = kids.data.map((c) => c.student_id);

      const [m, b, d, p] = await Promise.all([
        supabase
          .from('membership_overview')
          .select('id, student_id, status, lifecycle, start_date, end_date, duration_days, amount_due_rupees, outstanding_rupees, combo_id, is_renewed')
          .in('student_id', ids)
          .neq('status', 'cancelled'),
        supabase.from('batches').select('id, name').eq('studio_id', studioId).eq('is_active', true).order('name'),
        supabase.from('durations').select('id, label, days').eq('studio_id', studioId).eq('is_active', true).order('days'),
        supabase.from('batch_prices').select('batch_id, duration_id, price_rupees').eq('studio_id', studioId),
      ]);
      const failed = m.error ?? b.error ?? d.error ?? p.error;
      if (failed) return setError(failed.message);
      const rows = m.data as Omit<MembershipInfo, 'batchIds'>[];
      const links = await supabase.from('membership_batches').select('membership_id, batch_id').in('membership_id', rows.map((r) => r.id));
      if (links.error) return setError(links.error.message);
      const linkRows = links.data as { membership_id: number; batch_id: number }[];

      const priceRows = p.data as Price[];
      setGuardian(g.data as Guardian);
      setChildren(kids.data);
      setMemberships(rows.map((r) => ({ ...r, batchIds: linkRows.filter((l) => l.membership_id === r.id).map((l) => l.batch_id) })));
      setBatches((b.data as Batch[]).filter((x) => priceRows.some((r) => r.batch_id === x.id)));
      setDurations(d.data as Duration[]);
      setPrices(priceRows);
    })().finally(() => setLoading(false));
  }, [guardianId, studioId]);

  const batchName = (id: number) => batches.find((b) => b.id === id)?.name ?? `Batch ${id}`;
  const today = studioToday();
  const planOf = (studentId: number) => plans[studentId] ?? NO_PLAN;
  const patchPlan = (studentId: number, patch: Partial<Plan>) => setPlans((p) => ({ ...p, [studentId]: { ...(p[studentId] ?? NO_PLAN), ...patch } }));
  const priceOf = (batchId: number | null, durationId: number | null) =>
    prices.find((x) => x.batch_id === batchId && x.duration_id === durationId)?.price_rupees ?? null;

  function chooseKind(studentId: number, value: string) {
    if (value === 'none') return setPlans((p) => ({ ...p, [studentId]: NO_PLAN }));
    if (value === 'new') return patchPlan(studentId, { ...NO_PLAN, isNew: true, startDate: today });
    const prev = memberships.find((m) => m.id === Number(value.slice(6)))!;
    const sameLength = durations.find((d) => d.days === prev.duration_days && priceOf(prev.batchIds[0], d.id) !== null);
    setPlans((p) => ({
      ...p,
      [studentId]: {
        ...NO_PLAN,
        renewId: prev.id,
        batchId: prev.batchIds[0],
        durationId: sameLength?.id ?? null,
        // Still running: continue without a gap. Already expired: start today.
        startDate: prev.end_date && prev.end_date >= today ? addDays(prev.end_date, 1) : today,
      },
    }));
  }

  // The fee a plan collects, and whether it starts now, using the same rules as the single enrol screen.
  function planFigures(plan: Plan) {
    const price = priceOf(plan.batchId, plan.durationId);
    const discount = plan.discount.trim() ? (WHOLE.test(plan.discount.trim()) ? Number(plan.discount.trim()) : null) : 0;
    const due = price !== null && discount !== null ? price - discount : null;
    const paidText = plan.paid ?? (due !== null && due > 0 ? String(due) : '');
    const paid = WHOLE.test(paidText) ? Number(paidText) : null;
    return { price, discount, due, paidText, paid, activate: due !== null && paid === due ? true : plan.startNow };
  }

  const includedKids = children.filter((c) => included[c.student_id]);

  // Collects every line the owner filled in; the first problem stops the payment.
  function buildLines(): { error: string } | { lines: Record<string, unknown>[]; total: number } {
    const lines: Record<string, unknown>[] = [];
    let total = 0;
    for (const kid of includedKids) {
      for (const m of memberships.filter((x) => x.student_id === kid.student_id && x.outstanding_rupees > 0)) {
        const text = (balance[m.id] ?? '').trim();
        if (!text) continue;
        const label = `${kid.student_name}, ${m.batchIds.map(batchName).join(' + ')} balance`;
        if (!WHOLE.test(text) || Number(text) < 1) return { error: `${label}: enter a whole-rupee amount, or leave it empty.` };
        const amount = Number(text);
        if (amount > m.outstanding_rupees) return { error: `${label}: cannot be more than the ${rupees(m.outstanding_rupees)} due.` };
        const activates = m.lifecycle === 'pending_activation' && amount === m.outstanding_rupees;
        const start = balanceStart[m.id] ?? today;
        if (activates && !isValidIsoDate(start)) return { error: `${label}: enter the start date as YYYY-MM-DD.` };
        lines.push({ membership_id: m.id, amount_rupees: amount, activate_start_date: activates ? start : null });
        total += amount;
      }

      const plan = planOf(kid.student_id);
      if (plan.isNew || plan.renewId !== null) {
        const label = `${kid.student_name}, new membership`;
        const f = planFigures(plan);
        if (plan.batchId === null) return { error: `${label}: choose a batch.` };
        if (plan.durationId === null || f.price === null) return { error: `${label}: choose a duration.` };
        if (f.discount === null) return { error: `${label}: discount must be whole rupees.` };
        if (f.due === null || f.due <= 0) return { error: `${label}: discount must be less than the price.` };
        if (f.paid === null || f.paid < 1) return { error: `${label}: amount paid must be at least ₹1.` };
        if (f.paid > f.due) return { error: `${label}: amount paid cannot be more than ${rupees(f.due)}.` };
        if (f.activate && !isValidIsoDate(plan.startDate)) return { error: `${label}: enter the start date as YYYY-MM-DD.` };
        lines.push({
          student_id: kid.student_id,
          duration_id: plan.durationId,
          batch_id: plan.batchId,
          amount_rupees: f.paid,
          discount_rupees: f.discount,
          activate: f.activate,
          start_date: f.activate ? plan.startDate : null,
          renewed_from: plan.renewId,
        });
        total += f.paid;
      }
    }
    return { lines, total };
  }

  // A running total that ignores half-typed values, shown while the owner fills the form.
  const runningTotal = useMemo(() => {
    let sum = 0;
    for (const kid of includedKids) {
      for (const m of memberships.filter((x) => x.student_id === kid.student_id && x.outstanding_rupees > 0)) {
        const t = (balance[m.id] ?? '').trim();
        if (WHOLE.test(t)) sum += Number(t);
      }
      const plan = plans[kid.student_id] ?? NO_PLAN;
      if (plan.isNew || plan.renewId !== null) {
        const price = prices.find((x) => x.batch_id === plan.batchId && x.duration_id === plan.durationId)?.price_rupees ?? null;
        const discount = plan.discount.trim() && WHOLE.test(plan.discount.trim()) ? Number(plan.discount.trim()) : 0;
        const paidText = plan.paid ?? (price !== null ? String(price - discount) : '');
        if (WHOLE.test(paidText)) sum += Number(paidText);
      }
    }
    return sum;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [included, balance, plans, prices, memberships, children]);

  const receivedText = received ?? String(runningTotal);

  async function save() {
    setError(null);
    if (includedKids.length === 0) return setError('Include at least one child.');
    const built = buildLines();
    if ('error' in built) return setError(built.error);
    if (built.lines.length === 0) return setError('Fill in at least one payment line.');
    if (!WHOLE.test(receivedText) || Number(receivedText) !== built.total) {
      return setError(`The lines add up to ${rupees(built.total)} but the amount received is ${WHOLE.test(receivedText) ? rupees(Number(receivedText)) : 'not a number'}.`);
    }
    if (method === null) return setError('Choose how they paid.');

    setBusy(true);
    const { error } = await supabase.rpc('take_family_payment', {
      p_payer_guardian_id: Number(guardianId),
      p_method: method,
      p_total_rupees: built.total,
      p_lines: built.lines,
      p_reference: reference.trim() || null,
    });
    setBusy(false);
    if (error) return setError(error.message);
    router.back();
  }

  if (loading) return <Spinner />;
  if (!guardian) return <ErrorText>{error ?? 'Guardian not found.'}</ErrorText>;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: 'Family payment' }} />
      <Title>{guardian.full_name}</Title>
      <Muted>{guardian.phone} · paying for the children below. Tick each child this payment covers.</Muted>

      {children.length === 0 && <Muted>No current child has this guardian.</Muted>}
      {children.map((kid) => {
        const on = !!included[kid.student_id];
        const kidMemberships = memberships.filter((m) => m.student_id === kid.student_id);
        const owing = kidMemberships.filter((m) => m.outstanding_rupees > 0);
        const renewable = kidMemberships.filter((m) => canRenew(m) && m.batchIds.length === 1);
        const plan = planOf(kid.student_id);
        const f = planFigures(plan);
        const kindValue = plan.isNew ? 'new' : plan.renewId !== null ? `renew:${plan.renewId}` : 'none';
        const offered = durations.filter((d) => priceOf(plan.batchId, d.id) !== null);
        return (
          <Card key={kid.student_id}>
            <View style={{ gap: 10 }}>
              <Row>
                <Title>#{kid.student_number} {kid.student_name}</Title>
                <Choices
                  options={[
                    { value: 'in', label: 'Include' },
                    { value: 'out', label: 'Leave out' },
                  ]}
                  value={on ? 'in' : 'out'}
                  onChange={(v) => setIncluded((s) => ({ ...s, [kid.student_id]: v === 'in' }))}
                />
              </Row>

              {on && owing.length > 0 && (
                <>
                  <SectionHeader>Balances</SectionHeader>
                  {owing.map((m) => {
                    const text = (balance[m.id] ?? '').trim();
                    const clears = m.lifecycle === 'pending_activation' && text === String(m.outstanding_rupees);
                    return (
                      <View key={m.id} style={{ gap: 8 }}>
                        <Muted>
                          {m.batchIds.map(batchName).join(' + ')} · {statusInfo(m.status).label} · due {rupees(m.outstanding_rupees)}
                        </Muted>
                        <Field
                          label="Pay toward this balance (₹)"
                          value={balance[m.id] ?? ''}
                          onChangeText={(v) => setBalance((s) => ({ ...s, [m.id]: v }))}
                          placeholder="Leave empty to skip"
                          keyboardType="number-pad"
                        />
                        {clears && (
                          <Field
                            label="Start date (this clears the balance, so it starts)"
                            value={balanceStart[m.id] ?? today}
                            onChangeText={(v) => setBalanceStart((s) => ({ ...s, [m.id]: v }))}
                            placeholder="YYYY-MM-DD"
                          />
                        )}
                      </View>
                    );
                  })}
                </>
              )}

              {on && (
                <>
                  <SectionHeader>New or renewed membership</SectionHeader>
                  <Choices
                    options={[
                      { value: 'none', label: 'None' },
                      { value: 'new', label: 'New' },
                      ...renewable.map((m) => ({ value: `renew:${m.id}`, label: `Renew ${m.batchIds.map(batchName).join(' + ')} (ends ${shortDate(m.end_date)})` })),
                    ]}
                    value={kindValue}
                    onChange={(v) => chooseKind(kid.student_id, v)}
                  />
                  {plan.isNew && (
                    <Choices
                      options={batches.map((b) => ({ value: b.id, label: b.name }))}
                      value={plan.batchId}
                      onChange={(v) => patchPlan(kid.student_id, { batchId: v, durationId: null, paid: null })}
                    />
                  )}
                  {plan.renewId !== null && plan.batchId !== null && <Muted>{batchName(plan.batchId)}</Muted>}
                  {(plan.isNew || plan.renewId !== null) && plan.batchId !== null && (
                    <>
                      <Choices
                        options={offered.map((d) => ({ value: d.id, label: `${d.label} · ${rupees(priceOf(plan.batchId, d.id)!)}` }))}
                        value={plan.durationId}
                        onChange={(v) => patchPlan(kid.student_id, { durationId: v, paid: null })}
                      />
                      {f.price !== null && (
                        <>
                          <Field label="Discount (₹)" value={plan.discount} onChangeText={(v) => patchPlan(kid.student_id, { discount: v, paid: null })} placeholder="0" keyboardType="number-pad" />
                          <Muted>Fee {f.due !== null && f.due > 0 ? rupees(f.due) : '—'}</Muted>
                          <Field label="Paid for this child (₹)" value={f.paidText} onChangeText={(v) => patchPlan(kid.student_id, { paid: v })} keyboardType="number-pad" />
                          {f.due !== null && f.paid !== f.due && (
                            <Choices
                              options={[
                                { value: 'now', label: 'Start now' },
                                { value: 'later', label: 'Start when fully paid' },
                              ]}
                              value={plan.startNow ? 'now' : 'later'}
                              onChange={(v) => patchPlan(kid.student_id, { startNow: v === 'now' })}
                            />
                          )}
                          {f.activate ? (
                            <Field label="Start date" value={plan.startDate} onChangeText={(v) => patchPlan(kid.student_id, { startDate: v })} placeholder="YYYY-MM-DD" />
                          ) : (
                            <Muted>It waits until the balance is paid; you set the start date then.</Muted>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </View>
          </Card>
        );
      })}

      <SectionHeader>Payment</SectionHeader>
      <Muted>Lines add up to {rupees(runningTotal)}.</Muted>
      <Field label="Amount received (₹)" value={receivedText} onChangeText={setReceived} keyboardType="number-pad" />
      <Choices options={PAYMENT_METHODS} value={method} onChange={setMethod} />
      <Field label="Reference" value={reference} onChangeText={setReference} placeholder="Optional, e.g. UPI ref" />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Record payment" onPress={save} busy={busy} disabled={children.length === 0} />
    </ScrollView>
  );
}
````

### `src/app/(app)/student-attendance/[studentId].tsx`

````tsx
import { useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';

import { StudentAttendanceHistory } from '@/components/student-attendance-history';

// Attendance now opens as a tab of the student view screen; this route only wraps the same content.
export default function StudentAttendance() {
  const { studentId } = useLocalSearchParams<{ studentId: string }>();
  return (
    <ScrollView contentContainerStyle={{ paddingVertical: 16, paddingHorizontal: 16 }}>
      <StudentAttendanceHistory studentId={Number(studentId)} />
    </ScrollView>
  );
}
````

### `src/app/(app)/student-view/[id].tsx`

````tsx
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { CurrentMemberships, MembershipHistory } from '@/components/membership-history';
import { PaymentHistory } from '@/components/payment-history';
import { StudentAttendanceHistory } from '@/components/student-attendance-history';
import { Badge, Button, Card, Choices, ErrorText, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { rupees, shortDate, statusInfo } from '@/lib/format';
import { fetchGuardianLinks, type GuardianLink } from '@/lib/guardians';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Overview = {
  student_number: number;
  full_name: string;
  date_of_birth: string;
  phone: string | null;
  email: string | null;
  status: string;
  is_kid: boolean;
  age_years: number;
  outstanding_rupees: number;
  guardians: GuardianLink[];
};

async function fetchOverview(studentId: number) {
  const [s, o, g] = await Promise.all([
    supabase.from('students').select('student_number, full_name, date_of_birth, phone, email').eq('id', studentId).single(),
    supabase.from('student_overview').select('status, is_kid, age_years, outstanding_rupees').eq('id', studentId).single(),
    fetchGuardianLinks(studentId),
  ]);
  const failed = s.error?.message ?? o.error?.message ?? g.error;
  if (failed) return { data: null, error: { message: failed } };
  return { data: { ...(s.data as object), ...(o.data as object), guardians: g.data } as Overview, error: null };
}

type Tab = 'overview' | 'memberships' | 'payments' | 'attendance';

// Read-only: everything about one student. Changes (details, payments, renewals, cancelling) are made on the edit screen.
export default function StudentView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const studentId = Number(id);
  const { data, error } = useLoad(fetchOverview, studentId);
  const [tab, setTab] = useState<Tab>('overview');

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!data) return <Spinner />;

  const status = statusInfo(data.status);
  const [primary, secondary] = data.guardians;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Stack.Screen options={{ title: `#${data.student_number} ${data.full_name}` }} />

      <Row>
        <Badge label={status.label} tone={status.tone} />
        <Button label="Edit" variant="plain" onPress={() => router.push({ pathname: '/student/[id]', params: { id: String(studentId) } })} />
      </Row>

      <Choices
        options={[
          { value: 'overview', label: 'Overview' },
          { value: 'memberships', label: 'Membership history' },
          { value: 'payments', label: 'Payments' },
          { value: 'attendance', label: 'Attendance' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'overview' && (
        <>
          <View style={{ marginHorizontal: -16 }}>
            <Card>
              <Title>Details</Title>
              <Muted>
                Born {shortDate(data.date_of_birth)} · {data.age_years} years
              </Muted>
              {data.is_kid ? (
                <>
                  {primary && <Muted>Primary guardian: {primary.guardian_name} · {primary.guardian_phone}</Muted>}
                  {secondary && <Muted>Secondary guardian: {secondary.guardian_name} · {secondary.guardian_phone}</Muted>}
                </>
              ) : (
                data.phone && <Muted>Phone: {data.phone}</Muted>
              )}
              {data.email && <Muted>Email: {data.email}</Muted>}
              {data.outstanding_rupees > 0 && <Muted>Balance due: {rupees(data.outstanding_rupees)}</Muted>}
            </Card>
          </View>
          <SectionHeader>Current memberships</SectionHeader>
          <CurrentMemberships studentId={studentId} />
        </>
      )}

      {tab === 'memberships' && <MembershipHistory studentId={studentId} />}
      {tab === 'payments' && <PaymentHistory studentId={studentId} readOnly onChanged={() => {}} />}
      {tab === 'attendance' && <StudentAttendanceHistory studentId={studentId} />}
    </ScrollView>
  );
}
````

### `src/app/(app)/student/[id].tsx`

````tsx
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { PauseControls } from '@/components/pause-controls';
import { PayerChoice } from '@/components/payer-choice';
import { PaymentHistory } from '@/components/payment-history';
import {
  findPhoneMatches,
  SharedPhoneNotice,
  StudentFields,
  toValues,
  validateStudent,
  type PhoneMatch,
  type StudentValues,
} from '@/components/student-form';
import { Badge, Button, Card, Choices, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { canRenew, isReplacedByRenewal, isValidIsoDate, membershipStatusInfo, PAYMENT_METHODS, rupees, shortDate, studioToday, WHOLE_NUMBER } from '@/lib/format';
import { fetchGuardianLinks, guardianLabel, type GuardianLink } from '@/lib/guardians';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Membership = {
  id: number;
  status: string;
  lifecycle: 'pending_activation' | 'activated' | 'cancelled';
  start_date: string | null;
  end_date: string | null;
  amount_due_rupees: number;
  outstanding_rupees: number;
  combo_id: number | null;
  is_renewed: boolean;
  recently_renewed: boolean;
  pause_from: string | null;
  pause_resume_on: string | null;
  pause_days_left: number | null;
  batches: string[];
};

async function fetchMemberships(studentId: number) {
  const m = await supabase
    .from('membership_overview')
    .select('id, status, lifecycle, start_date, end_date, amount_due_rupees, outstanding_rupees, combo_id, is_renewed, recently_renewed, pause_from, pause_resume_on, pause_days_left')
    .eq('student_id', studentId)
    .neq('status', 'cancelled')
    .order('created_at', { ascending: false });
  if (m.error) return { data: null, error: m.error };
  const rows = m.data as Omit<Membership, 'batches'>[];
  const mb = await supabase
    .from('membership_batches')
    .select('membership_id, batch_id')
    .in('membership_id', rows.map((r) => r.id));
  if (mb.error) return { data: null, error: mb.error };
  const links = mb.data as { membership_id: number; batch_id: number }[];
  const b = await supabase.from('batches').select('id, name').in('id', [...new Set(links.map((l) => l.batch_id))]);
  if (b.error) return { data: null, error: b.error };
  const names = new Map((b.data as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const data = rows.map((r) => ({
    ...r,
    batches: links.filter((l) => l.membership_id === r.id).map((l) => names.get(l.batch_id) ?? `Batch ${l.batch_id}`),
  }));
  return { data, error: null };
}

type Bundle =
  | { ok: false; error: string }
  | {
      ok: true;
      row: { student_number: number; full_name: string; date_of_birth: string; phone: string | null; email: string | null };
      isKid: boolean;
      guardians: GuardianLink[];
    };

async function fetchStudentBundle(studentId: number): Promise<Bundle> {
  const [s, o, g] = await Promise.all([
    supabase.from('students').select('student_number, full_name, date_of_birth, phone, email').eq('id', studentId).single(),
    supabase.from('student_overview').select('is_kid').eq('id', studentId).single(),
    fetchGuardianLinks(studentId),
  ]);
  const failed = s.error?.message ?? o.error?.message ?? g.error;
  if (failed) return { ok: false, error: failed };
  return {
    ok: true,
    row: s.data as Extract<Bundle, { ok: true }>['row'],
    isKid: (o.data as { is_kid: boolean }).is_kid,
    guardians: g.data,
  };
}

export default function EditStudent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const studentId = Number(id);
  const studioId = useStudioId();

  const [heading, setHeading] = useState('Edit student');
  const [values, setValues] = useState<StudentValues | null>(null);
  const [saved, setSavedState] = useState<{ isKid: boolean; guardians: GuardianLink[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sharedWith, setSharedWith] = useState<PhoneMatch[] | null>(null);
  const memberships = useLoad(fetchMemberships, studentId);
  const current = memberships.data?.filter((m) => !isReplacedByRenewal(m));
  // Remounting the payment history re-reads it after a payment or cancellation.
  const [historyKey, setHistoryKey] = useState(0);
  const refresh = () => {
    void memberships.reload();
    setHistoryKey((k) => k + 1);
  };

  // Also applied after saving, so "child or adult" and the guardians follow the saved date of birth.
  function apply(b: Bundle, fillForm: boolean) {
    if (!b.ok) return setLoadError(b.error);
    setHeading(`#${b.row.student_number} ${b.row.full_name}`);
    setSavedState({ isKid: b.isKid, guardians: b.guardians });
    if (fillForm) setValues(toValues(b.row, b.guardians));
  }

  useEffect(() => {
    let live = true;
    void fetchStudentBundle(studentId).then((b) => {
      if (live) apply(b, true);
    });
    return () => {
      live = false;
    };
  }, [studentId]);

  async function saveDetails() {
    if (!values) return;
    setError(null);
    setSaved(false);
    const result = validateStudent(values);
    if ('error' in result) return setError(result.error);

    setBusy(true);
    try {
      if (sharedWith === null) {
        const { matches, error } = await findPhoneMatches(studioId, result.row.phone, studentId);
        if (error) return setError(error);
        if (matches.length) return setSharedWith(matches);
      }
      const { error } = await supabase.rpc('update_student', {
        p_student_id: studentId,
        p_full_name: result.row.full_name,
        p_date_of_birth: result.row.date_of_birth,
        p_phone: result.row.phone,
        p_email: result.row.email,
        p_guardians: result.row.guardians,
      });
      if (error) return setError(error.message);
      setSharedWith(null);
      setSaved(true);
      apply(await fetchStudentBundle(studentId), false);
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <ErrorText>{loadError}</ErrorText>;
  if (!values || !saved) return <Spinner />;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: heading }} />

      <StudentFields
        studioId={studioId}
        studentId={studentId}
        values={values}
        onChange={(patch) => {
          setValues((v) => (v ? { ...v, ...patch } : v));
          setSharedWith(null);
          setSaved(false);
        }}
      />
      {sharedWith && <SharedPhoneNotice matches={sharedWith} />}
      {error && <ErrorText>{error}</ErrorText>}
      {savedNotice && <Muted>Details saved.</Muted>}
      <Button label={sharedWith ? 'Save anyway' : 'Save details'} onPress={saveDetails} busy={busy} />

      {saved.isKid && saved.guardians.length > 0 && (
        <>
          <SectionHeader>Family payment</SectionHeader>
          <Muted>Pay for this child and their brothers or sisters in one transaction.</Muted>
          {saved.guardians.map((g) => (
            <Button
              key={g.guardian_id}
              label={`Pay with ${guardianLabel(g)}`}
              variant="plain"
              onPress={() => router.push({ pathname: '/family-payment', params: { guardianId: String(g.guardian_id) } })}
            />
          ))}
        </>
      )}

      <SectionHeader>Memberships</SectionHeader>
      {memberships.error && <ErrorText>{memberships.error}</ErrorText>}
      {memberships.isLoading && !memberships.data && <Spinner />}
      {current?.length === 0 && <Muted>No memberships yet.</Muted>}
      <View style={{ marginHorizontal: -16 }}>
        {current?.map((m) => (
          <MembershipCard key={m.id} studentId={studentId} membership={m} payer={saved} onChanged={refresh} />
        ))}
      </View>
      <Button
        label="Add to another batch"
        variant="plain"
        onPress={() => router.push({ pathname: '/enroll/[studentId]', params: { studentId: String(studentId) } })}
      />

      <PaymentHistory key={historyKey} studentId={studentId} onChanged={memberships.reload} />
    </ScrollView>
  );
}

function MembershipCard({
  studentId,
  membership: m,
  payer,
  onChanged,
}: {
  studentId: number;
  membership: Membership;
  payer: { isKid: boolean; guardians: GuardianLink[] };
  onChanged: () => void;
}) {
  const [mode, setMode] = useState<'view' | 'start' | 'pay' | 'cancel'>('view');
  const [startDate, setStartDate] = useState(m.start_date ?? studioToday());
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState(String(m.outstanding_rupees));
  const [method, setMethod] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [startNow, setStartNow] = useState(false);
  const [payerId, setPayerId] = useState<number | null>(payer.guardians.length === 1 ? payer.guardians[0].guardian_id : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const status = membershipStatusInfo(m);
  const pending = m.lifecycle === 'pending_activation';

  const amountValue = WHOLE_NUMBER.test(amount.trim()) ? Number(amount.trim()) : null;
  const clearsBalance = amountValue === m.outstanding_rupees;
  // Paying off a waiting membership in full always starts it, so the owner sets the date now.
  const activateWithPayment = pending && (clearsBalance || startNow);

  function open(next: 'start' | 'pay' | 'cancel') {
    setError(null);
    setReason('');
    setStartDate(m.start_date ?? studioToday());
    setAmount(String(m.outstanding_rupees));
    setMode(next);
  }

  // Memberships and payments are never deleted; cancelling hides it from the lists and keeps the record.
  async function cancelMembership() {
    setError(null);
    if (!reason.trim()) return setError('Enter a reason for cancelling.');
    setBusy(true);
    const { error } = await supabase.rpc('cancel_membership', { p_membership_id: m.id, p_reason: reason.trim() });
    setBusy(false);
    if (error) return setError(error.message);
    onChanged();
  }

  async function saveStartDate() {
    setError(null);
    if (!isValidIsoDate(startDate)) return setError('Enter the start date as YYYY-MM-DD.');
    if (!pending && !reason.trim()) return setError('Enter a reason for the change.');
    setBusy(true);
    const { error } = pending
      ? await supabase.rpc('activate_membership', { p_membership_id: m.id, p_start_date: startDate })
      : await supabase.rpc('correct_membership_start_date', {
          p_membership_id: m.id,
          p_start_date: startDate,
          p_reason: reason.trim(),
        });
    setBusy(false);
    if (error) return setError(error.message);
    setMode('view');
    setReason('');
    onChanged();
  }

  async function savePayment() {
    setError(null);
    if (amountValue === null || amountValue < 1) return setError('Enter an amount of at least ₹1.');
    if (amountValue > m.outstanding_rupees) return setError(`Amount cannot be more than the ${rupees(m.outstanding_rupees)} due.`);
    if (method === null) return setError('Choose how they paid.');
    if (payer.isKid && payerId === null) return setError('Choose which guardian paid.');
    if (activateWithPayment && !isValidIsoDate(startDate)) return setError('Enter the start date as YYYY-MM-DD.');
    setBusy(true);
    const { error } = await supabase.rpc('record_payment', {
      p_membership_id: m.id,
      p_amount_rupees: amountValue,
      p_method: method,
      p_reference: reference.trim() || null,
      p_activate_start_date: activateWithPayment ? startDate : null,
      p_payer_guardian_id: payer.isKid ? payerId : null,
    });
    setBusy(false);
    if (error) return setError(error.message);
    setMode('view');
    setReference('');
    setMethod(null);
    setStartNow(false);
    onChanged();
  }

  return (
    <Card>
      <Row>
        <Title>{m.batches.join(' + ') || 'Batch'}</Title>
        <Badge label={status.label} tone={status.tone} />
      </Row>
      <Muted>{m.start_date ? `${shortDate(m.start_date)} – ${shortDate(m.end_date)}` : 'Start date not set'}</Muted>
      <Row>
        <Muted>Fee {rupees(m.amount_due_rupees)}</Muted>
        {m.outstanding_rupees > 0 && <Muted>Due {rupees(m.outstanding_rupees)}</Muted>}
      </Row>

      <PauseControls membership={m} onChanged={onChanged} />

      {mode === 'start' && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Field label={pending ? 'Start date' : 'New start date'} value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />
          {!pending && <Field label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. entered wrong date" />}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={pending ? 'Activate' : 'Save start date'} onPress={saveStartDate} busy={busy} />
          <Button label="Cancel" variant="plain" onPress={() => setMode('view')} />
        </View>
      )}

      {mode === 'pay' && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Field label={`Amount (₹, up to ${rupees(m.outstanding_rupees)})`} value={amount} onChangeText={setAmount} keyboardType="number-pad" />
          <Choices options={PAYMENT_METHODS} value={method} onChange={setMethod} />
          {payer.isKid && <PayerChoice guardians={payer.guardians} value={payerId} onChange={setPayerId} />}
          <Field label="Reference" value={reference} onChangeText={setReference} placeholder="Optional, e.g. UPI ref" />
          {pending &&
            (clearsBalance ? (
              <Muted>This clears the balance, so the membership starts. Set its start date.</Muted>
            ) : (
              <Choices
                options={[
                  { value: 'now', label: 'Start now' },
                  { value: 'later', label: 'Wait until fully paid' },
                ]}
                value={startNow ? 'now' : 'later'}
                onChange={(v) => setStartNow(v === 'now')}
              />
            ))}
          {activateWithPayment && <Field label="Start date" value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Record payment" onPress={savePayment} busy={busy} />
          <Button label="Cancel" variant="plain" onPress={() => setMode('view')} />
        </View>
      )}

      {mode === 'cancel' && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Muted>
            This removes the membership from the student&apos;s list and takes them out of the batch (unless another membership still covers it).
            {m.amount_due_rupees > m.outstanding_rupees ? ` The ${rupees(m.amount_due_rupees - m.outstanding_rupees)} still counted as paid on it is voided.` : ''}
            {' '}Payment history keeps the record.
          </Muted>
          <Field label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. added to the wrong batch" />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Cancel membership" onPress={cancelMembership} busy={busy} />
          <Button label="Keep membership" variant="plain" onPress={() => setMode('view')} />
        </View>
      )}

      {mode === 'view' && (
        <>
          {m.is_renewed && <Muted>Renewed.</Muted>}
          {m.amount_due_rupees > 0 && m.outstanding_rupees === m.amount_due_rupees && (
            <Muted>No payment is counted on this membership. Record a payment, or cancel it.</Muted>
          )}
          {canRenew(m) && (
            <Button
              label="Renew"
              variant="plain"
              onPress={() =>
                router.push({ pathname: '/enroll/[studentId]', params: { studentId: String(studentId), renew: String(m.id) } })
              }
            />
          )}
          {m.outstanding_rupees > 0 && <Button label="Record payment" variant="plain" onPress={() => open('pay')} />}
          <Button label={pending ? 'Set start date' : 'Change start date'} variant="plain" onPress={() => open('start')} />
          <Button label="Cancel membership" variant="plain" onPress={() => open('cancel')} />
        </>
      )}
    </Card>
  );
}
````

### `src/app/(app)/student/new.tsx`

````tsx
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';

import {
    EMPTY_STUDENT,
    findPhoneMatches,
    SharedPhoneNotice,
    StudentFields,
    validateStudent,
    type PhoneMatch,
    type StudentValues,
} from '@/components/student-form';
import { Button, ErrorText, Muted, Spinner } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { dayLabel, studioToday } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { hasUpcomingTrial, TRIAL_COLUMNS, type TrialRow } from '@/lib/trials';

export default function NewStudent() {
  // `leadId` turns this into converting a trial member (or restoring a Trial Not Converted one).
  const { leadId } = useLocalSearchParams<{ leadId?: string }>();
  const studioId = useStudioId();
  const [values, setValues] = useState<StudentValues>(EMPTY_STUDENT);
  const [lead, setLead] = useState<TrialRow | null>(null);
  const [loading, setLoading] = useState(leadId !== undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sharedWith, setSharedWith] = useState<PhoneMatch[] | null>(null);

  useEffect(() => {
    if (leadId === undefined) return;
    supabase
      .from('trial_overview')
      .select(TRIAL_COLUMNS)
      .eq('lead_id', Number(leadId))
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else if (!data) setError('This person is already a student or could not be found.');
        else {
          const t = data as TrialRow;
          setLead(t);
          setValues({
            ...EMPTY_STUDENT,
            name: t.full_name,
            phone: t.phone,
            email: t.email ?? '',
            guardians: [
              { name: t.guardian_name ?? '', phone: t.guardian_phone ?? '' },
              { name: t.guardian2_name ?? '', phone: t.guardian2_phone ?? '' },
            ],
          });
        }
        setLoading(false);
      });
  }, [leadId]);

  async function save() {
    setError(null);
    const result = validateStudent(values);
    if ('error' in result) return setError(result.error);

    setBusy(true);
    try {
      if (sharedWith === null) {
        const { matches, error } = await findPhoneMatches(studioId, result.row.phone, null);
        if (error) return setError(error);
        if (matches.length) return setSharedWith(matches);
      }

      if (lead && hasUpcomingTrial(lead, studioToday())) {
        const ok = await confirmAction(
          'Cancel the upcoming trial?',
          `${lead.full_name}'s trial on ${dayLabel(lead.trial_date!)} will be cancelled, because they will attend as a student.`,
          'Convert',
        );
        if (!ok) return;
      }

      const { data, error } = lead
        ? await supabase.rpc('convert_lead_to_student', {
            p_lead_id: lead.lead_id,
            p_date_of_birth: result.row.date_of_birth,
            p_phone: result.row.phone,
            p_guardians: result.row.guardians,
            p_full_name: result.row.full_name,
            p_email: result.row.email,
          })
        : await supabase.rpc('create_student', {
            p_studio_id: studioId,
            p_full_name: result.row.full_name,
            p_date_of_birth: result.row.date_of_birth,
            p_phone: result.row.phone,
            p_email: result.row.email,
            p_guardians: result.row.guardians,
          });
      if (error) return setError(error.message);
      router.replace({ pathname: '/enroll/[studentId]', params: { studentId: String(data as number) } });
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: lead ? 'Convert to student' : 'New student' }} />
      {lead && <Muted>Date of birth is needed to make {lead.full_name} a student. Their trial attendance stays separate.</Muted>}
      {lead && <Muted>Phone on the trial: {lead.phone}</Muted>}
      <StudentFields
        studioId={studioId}
        values={values}
        onChange={(patch) => {
          setValues((v) => ({ ...v, ...patch }));
          setSharedWith(null);
        }}
      />
      {sharedWith && <SharedPhoneNotice matches={sharedWith} />}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={sharedWith ? 'Save anyway' : 'Save and enrol'} onPress={save} busy={busy} disabled={leadId !== undefined && !lead} />
    </ScrollView>
  );
}
````

### `src/app/(app)/trial/new.tsx`

````tsx
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView } from 'react-native';

import { Button, ErrorText, Field, Muted, SectionHeader, Select, Spinner } from '@/components/ui';
import { addDays, clockTime, dayLabel, isoWeekday, normalizePhone, PHONE, studioToday } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { TRIAL_COLUMNS, type TrialRow } from '@/lib/trials';

const DAYS_AHEAD = 28;
const DAYS_BACK = 7;
const GUARDIAN_LABEL = ['Primary guardian', 'Secondary guardian'];

type Batch = { id: number; name: string; capacity: number | null };
type Slot = { batch_id: number; day_of_week: number; start_time: string; end_time: string };

export default function BookTrial() {
  // `leadId` rebooks someone whose earlier trial was cancelled.
  const { leadId } = useLocalSearchParams<{ leadId?: string }>();
  const studioId = useStudioId();
  const today = studioToday();

  const [lead, setLead] = useState<TrialRow | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [guardians, setGuardians] = useState<[{ name: string; phone: string }, { name: string; phone: string }]>([
    { name: '', phone: '' },
    { name: '', phone: '' },
  ]);
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('');
  const [notes, setNotes] = useState('');
  const [batchId, setBatchId] = useState<number | null>(null);
  const [date, setDate] = useState<string | null>(null);

  const [roster, setRoster] = useState<{ key: string; count: number } | null>(null);
  const [sharedWith, setSharedWith] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const [b, s, l] = await Promise.all([
        supabase.from('batches').select('id, name, capacity').eq('studio_id', studioId).eq('is_active', true).order('name'),
        supabase.from('batch_schedules').select('batch_id, day_of_week, start_time, end_time').eq('studio_id', studioId),
        leadId === undefined
          ? Promise.resolve({ data: null, error: null })
          : supabase.from('trial_overview').select(TRIAL_COLUMNS).eq('lead_id', Number(leadId)).maybeSingle(),
      ]);
      const failed = b.error ?? s.error ?? l.error;
      if (failed) return setError(failed.message);
      const slotRows = s.data as Slot[];
      // A batch with no class days could never take a trial.
      setBatches((b.data as Batch[]).filter((x) => slotRows.some((r) => r.batch_id === x.id)));
      setSlots(slotRows);
      if (leadId === undefined) return;
      const t = l.data as TrialRow | null;
      if (!t) return setError('This person is already a student or could not be found.');
      if (t.stage !== 'no_trial') return setError('This person already has a trial.');
      setLead(t);
    })().finally(() => setLoading(false));
  }, [studioId, leadId]);

  // Upcoming days first, then the last week (trials can be entered after the fact).
  const dateOptions = useMemo(() => {
    if (batchId === null) return [];
    const classDays = new Map(slots.filter((s) => s.batch_id === batchId).map((s) => [s.day_of_week, s]));
    const offsets = [
      ...Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => i),
      ...Array.from({ length: DAYS_BACK }, (_, i) => -(i + 1)),
    ];
    return offsets.flatMap((offset) => {
      const d = addDays(today, offset);
      const slot = classDays.get(isoWeekday(d));
      if (!slot) return [];
      const prefix = offset === 0 ? 'Today · ' : offset < 0 ? 'Past · ' : '';
      return [{ value: d, label: `${prefix}${dayLabel(d)} · ${clockTime(slot.start_time)}–${clockTime(slot.end_time)}` }];
    });
  }, [batchId, slots, today]);

  // Students and trials already counted for that class; the database only warns about capacity, so this does too.
  useEffect(() => {
    if (batchId === null || date === null) return;
    let live = true;
    const key = `${batchId}:${date}`;
    supabase.rpc('attendance_roster', { p_batch_id: batchId, p_session_date: date }).then(({ data }) => {
      if (live && data) setRoster({ key, count: (data as { is_paused: boolean }[]).filter((r) => !r.is_paused).length });
    });
    return () => {
      live = false;
    };
  }, [batchId, date]);
  const taken = roster?.key === `${batchId}:${date}` ? roster.count : null;

  const capacity = batches.find((b) => b.id === batchId)?.capacity ?? null;

  async function findMatches(trialPhone: string) {
    const [s, t] = await Promise.all([
      supabase.from('students').select('student_number, full_name').eq('studio_id', studioId).eq('phone', trialPhone),
      supabase.from('trial_overview').select('full_name').eq('studio_id', studioId).eq('phone', trialPhone),
    ]);
    const failed = s.error ?? t.error;
    if (failed) return { names: [], error: failed.message };
    const students = (s.data as { student_number: number; full_name: string }[]).map((x) => `${x.full_name} (student #${x.student_number})`);
    const others = (t.data as { full_name: string }[]).map((x) => `${x.full_name} (trial)`);
    return { names: [...new Set([...students, ...others])], error: null };
  }

  async function save() {
    setError(null);
    if (batchId === null) return setError('Choose a batch.');
    if (date === null) return setError('Choose the trial date.');

    const row = {
      name: name.trim(),
      phone: normalizePhone(phone),
      email: email.trim() || null,
      guardians: guardians.map((g) => ({ name: g.name.trim() || null, phone: normalizePhone(g.phone) })),
    };
    if (!lead) {
      if (!row.name) return setError('Enter the name.');
      if (!row.phone) return setError('Enter a phone number.');
      if (!PHONE.test(row.phone)) return setError('Phone: enter 10 digits, or +country code and number.');
      for (const [i, g] of row.guardians.entries()) {
        if (g.phone && !PHONE.test(g.phone)) return setError(`${GUARDIAN_LABEL[i]} phone: enter 10 digits, or +country code and number.`);
        if (!!g.name !== !!g.phone) return setError(`${GUARDIAN_LABEL[i]}: enter both name and phone, or neither.`);
      }
      if (row.guardians[1].phone && !row.guardians[0].phone) return setError('Enter the primary guardian before the secondary guardian.');
      if (row.guardians[1].phone && row.guardians[1].phone === row.guardians[0].phone) return setError('The two guardians need different phone numbers.');
    }

    setBusy(true);
    try {
      if (!lead && sharedWith === null) {
        const { names, error } = await findMatches(row.phone!);
        if (error) return setError(error);
        if (names.length) return setSharedWith(names);
      }

      const { error } = lead
        ? await supabase.rpc('rebook_trial', { p_lead_id: lead.lead_id, p_batch_id: batchId, p_trial_date: date })
        : await supabase.rpc('book_trial', {
            p_batch_id: batchId,
            p_trial_date: date,
            p_full_name: row.name,
            p_phone: row.phone,
            p_email: row.email,
            p_guardian_name: row.guardians[0].name,
            p_guardian_phone: row.guardians[0].phone,
            p_guardian2_name: row.guardians[1].name,
            p_guardian2_phone: row.guardians[1].phone,
            p_source: source.trim() || null,
            p_notes: notes.trim() || null,
          });
      if (error) return setError(error.message);
      router.back();
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;

  const reset = () => setSharedWith(null);
  const setGuardian = (i: 0 | 1, patch: Partial<{ name: string; phone: string }>) =>
    setGuardians((g) => (i === 0 ? [{ ...g[0], ...patch }, g[1]] : [g[0], { ...g[1], ...patch }]));

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets>
      <Stack.Screen options={{ title: lead ? 'Book trial again' : 'Book trial' }} />

      {lead ? (
        <Muted>{lead.full_name} · {lead.phone}</Muted>
      ) : (
        <>
          <Field label="Full name" value={name} onChangeText={(v) => { setName(v); reset(); }} />
          <Field label="Phone" value={phone} onChangeText={(v) => { setPhone(v); reset(); }} placeholder="10 digits" keyboardType="phone-pad" />
          <Field label="Primary guardian name" value={guardians[0].name} onChangeText={(v) => setGuardian(0, { name: v })} placeholder="Optional" />
          <Field label="Primary guardian phone" value={guardians[0].phone} onChangeText={(v) => setGuardian(0, { phone: v })} placeholder="Optional, 10 digits" keyboardType="phone-pad" />
          <Field label="Secondary guardian name" value={guardians[1].name} onChangeText={(v) => setGuardian(1, { name: v })} placeholder="Optional" />
          <Field label="Secondary guardian phone" value={guardians[1].phone} onChangeText={(v) => setGuardian(1, { phone: v })} placeholder="Optional, 10 digits" keyboardType="phone-pad" />
          <Field label="Email" value={email} onChangeText={setEmail} placeholder="Optional" autoCapitalize="none" keyboardType="email-address" />
          <Field label="How did they hear about us?" value={source} onChangeText={setSource} placeholder="Optional" />
          <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Optional" multiline />
        </>
      )}

      <SectionHeader>Trial class</SectionHeader>
      <Select
        label="Batch"
        placeholder="Choose a batch"
        options={batches.map((b) => ({ value: b.id, label: b.name }))}
        value={batchId}
        onChange={(v) => {
          setBatchId(v);
          setDate(null);
        }}
      />
      <Select label="Date" placeholder={batchId === null ? 'Choose a batch first' : 'Choose a class day'} options={dateOptions} value={date} onChange={setDate} />
      <Muted>Shows the batch&apos;s class days from the last {DAYS_BACK} days to the next {DAYS_AHEAD} days.</Muted>
      {capacity !== null && taken !== null && taken >= capacity && (
        <Muted>This class already has {taken} of {capacity} places taken (students and trials). You can still book.</Muted>
      )}

      {sharedWith && <Muted>This phone is already used by {sharedWith.join(', ')}. If this is a different person, tap Book anyway.</Muted>}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label={sharedWith ? 'Book anyway' : 'Book trial'} onPress={save} busy={busy} disabled={leadId !== undefined && !lead} />
    </ScrollView>
  );
}
````

### `src/app/_layout.tsx`

````tsx
import { SplashScreen, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { createLogger, logUncaughtErrors } from '@/lib/log';
import { SessionProvider, useSession } from '@/lib/session';
import { AppThemeProvider } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();
logUncaughtErrors();

const log = createLogger('nav');

export default function RootLayout() {
  const pathname = usePathname();
  useEffect(() => {
    log.debug('Screen:', pathname);
  }, [pathname]);

  return (
    <AppThemeProvider>
      <SessionProvider>
        <StatusBar style="light" />
        <RootNavigator />
      </SessionProvider>
    </AppThemeProvider>
  );
}

function RootNavigator() {
  const { session, isLoading } = useSession();
  if (isLoading) return null;
  SplashScreen.hide();

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
````

### `src/app/sign-in.tsx`

````tsx
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText, Field } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { makeStyles } from '@/lib/theme';

export default function SignIn() {
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function signIn() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    // On success the session listener swaps this screen for the app.
    if (error) setError(error.message);
    setBusy(false);
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.body}>
        <View style={styles.header}>
          <Text style={styles.brand}>
            D<Text style={styles.apostrophe}>&apos;</Text>LEGACY
          </Text>
          <View style={styles.rule} />
          <Text style={styles.subtitle}>Studio manager</Text>
        </View>
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          textContentType="password"
          onSubmitEditing={signIn}
        />
        {error && <ErrorText>{error}</ErrorText>}
        <Button label="Sign in" onPress={signIn} busy={busy} disabled={!email.trim() || !password} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.background },
  body: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  header: { alignItems: 'center', marginBottom: 16, gap: 8 },
  brand: { fontSize: 32, fontWeight: '700', letterSpacing: 4, color: t.dark ? t.text : t.muted },
  apostrophe: { color: t.accent },
  rule: { width: 64, height: 2, backgroundColor: t.chromeAccent },
  subtitle: { fontSize: 14, letterSpacing: 2, textTransform: 'uppercase', color: t.muted },
}));
````

### `src/components/attendance-register.tsx`

````tsx
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import { ErrorText, Muted, Select, Spinner } from '@/components/ui';
import { monthLabel, nextMonth, recentMonths, weekdayShort } from '@/lib/format';
import { useStudioId } from '@/lib/studio';
import { fetchAll, supabase } from '@/lib/supabase';
import { makeStyles } from '@/lib/theme';

const MONTHS = 12;

type Status = 'present' | 'absent';
type BatchOption = { id: number; name: string; is_active: boolean };
type Entry = {
  session_date: string;
  student_id: number | null;
  trial_id: number | null;
  full_name: string;
  student_number: number | null;
  is_trial: boolean;
  status: Status;
};
type RegisterRow = { key: string; name: string; label: string; isTrial: boolean; cells: Map<string, Status> };
type Register = { dates: string[]; rows: RegisterRow[] };

function fetchEntries(batchId: number, month: string) {
  return fetchAll<Entry>((from, to) =>
    supabase
      .from('attendance_history')
      .select('session_date, student_id, trial_id, full_name, student_number, is_trial, status')
      .eq('batch_id', batchId)
      .gte('session_date', `${month}-01`)
      .lt('session_date', `${nextMonth(month)}-01`)
      .order('session_date')
      .order('student_id')
      .order('trial_id')
      .range(from, to),
  );
}

function buildRegister(entries: Entry[]): Register {
  const rows = new Map<string, RegisterRow>();
  for (const e of entries) {
    const key = e.is_trial ? `t${e.trial_id}` : `s${e.student_id}`;
    let row = rows.get(key);
    if (!row) {
      const label = e.is_trial ? e.full_name : `#${e.student_number} ${e.full_name}`;
      row = { key, name: e.full_name, label, isTrial: e.is_trial, cells: new Map() };
      rows.set(key, row);
    }
    row.cells.set(e.session_date, e.status);
  }
  return {
    dates: [...new Set(entries.map((e) => e.session_date))],
    rows: [...rows.values()].sort((a, b) => Number(a.isTrial) - Number(b.isTrial) || a.name.localeCompare(b.name)),
  };
}

export function AttendanceRegister() {
  const studioId = useStudioId();
  const styles = useStyles();
  const months = recentMonths(MONTHS);

  const [batches, setBatches] = useState<BatchOption[]>([]);
  const [batchId, setBatchId] = useState<number | null>(null);
  const [month, setMonth] = useState(months[0]);
  const [register, setRegister] = useState<Register | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      supabase
        .from('batches')
        .select('id, name, is_active')
        .eq('studio_id', studioId)
        .order('is_active', { ascending: false })
        .order('name')
        .then(({ data, error }) => {
          if (!live) return;
          if (error) return setError(error.message);
          setBatches(data as BatchOption[]);
        });
      return () => {
        live = false;
      };
    }, [studioId]),
  );

  useFocusEffect(
    useCallback(() => {
      if (batchId === null) return;
      let live = true;
      fetchEntries(batchId, month).then(({ data, error }) => {
        if (!live) return;
        if (error) return setError(error.message);
        setRegister(buildRegister(data));
      });
      return () => {
        live = false;
      };
    }, [batchId, month]),
  );

  function pickBatch(next: number) {
    if (next === batchId) return;
    setBatchId(next);
    setRegister(null);
    setError(null);
  }

  function pickMonth(next: string) {
    if (next === month) return;
    setMonth(next);
    setRegister(null);
    setError(null);
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <Select
        label="Batch"
        placeholder="Choose a batch"
        options={batches.map((b) => ({ value: b.id, label: b.is_active ? b.name : `${b.name} (inactive)` }))}
        value={batchId}
        onChange={pickBatch}
      />
      <Select
        label="Month"
        placeholder="Choose a month"
        options={months.map((m) => ({ value: m, label: monthLabel(m) }))}
        value={month}
        onChange={pickMonth}
      />
      {error && <ErrorText>{error}</ErrorText>}
      {batchId === null || error ? null : register === null ? (
        <Spinner />
      ) : register.dates.length === 0 ? (
        <Muted>No attendance saved for this batch in {monthLabel(month)}.</Muted>
      ) : (
        <>
          <Muted>
            {register.dates.length} {register.dates.length === 1 ? 'class' : 'classes'} saved in {monthLabel(month)}. P = present, A
            = absent, – = no active membership that day.
          </Muted>
          <Grid register={register} />
        </>
      )}
    </ScrollView>
  );
}

function Grid({ register }: { register: Register }) {
  const styles = useStyles();
  return (
    <View style={styles.grid}>
      <View style={styles.nameCol}>
        <View style={[styles.cell, styles.head]}>
          <Text style={styles.headText}>Student</Text>
        </View>
        {register.rows.map((r) => (
          <View key={r.key} style={[styles.cell, styles.nameCell]}>
            <Text style={styles.name} numberOfLines={1}>
              {r.label}
            </Text>
            {r.isTrial && <Text style={styles.trial}>Trial</Text>}
          </View>
        ))}
      </View>
      <ScrollView horizontal>
        <View>
          <View style={styles.gridRow}>
            {register.dates.map((d) => (
              <View key={d} style={[styles.cell, styles.head, styles.dateCell]}>
                <Text style={styles.headText}>{weekdayShort(d)}</Text>
                <Text style={styles.headText}>{Number(d.slice(8))}</Text>
              </View>
            ))}
            <View style={[styles.cell, styles.head, styles.pctCell]}>
              <Text style={styles.headText}>%</Text>
            </View>
          </View>
          {register.rows.map((r) => {
            const marked = [...r.cells.values()];
            const present = marked.filter((s) => s === 'present').length;
            return (
              <View key={r.key} style={styles.gridRow}>
                {register.dates.map((d) => {
                  const s = r.cells.get(d);
                  return (
                    <View key={d} style={[styles.cell, styles.dateCell]}>
                      {s ? (
                        <View style={[styles.mark, s === 'present' ? styles.present : styles.absent]}>
                          <Text style={s === 'present' ? styles.presentText : styles.absentText}>{s === 'present' ? 'P' : 'A'}</Text>
                        </View>
                      ) : (
                        <Text style={styles.none}>–</Text>
                      )}
                    </View>
                  );
                })}
                <View style={[styles.cell, styles.pctCell]}>
                  <Text style={styles.pct}>{Math.round((present * 100) / marked.length)}%</Text>
                </View>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const CELL_HEIGHT = 44;

const useStyles = makeStyles((t) => ({
  body: { padding: 16, gap: 14, paddingBottom: 32 },
  grid: { flexDirection: 'row', borderWidth: 1, borderColor: t.border, borderRadius: 12, backgroundColor: t.card, overflow: 'hidden' },
  nameCol: { width: 150, borderRightWidth: 1, borderRightColor: t.border },
  gridRow: { flexDirection: 'row' },
  cell: { height: CELL_HEIGHT, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: t.border },
  head: { backgroundColor: t.background },
  headText: { fontSize: 12, fontWeight: '600', color: t.muted, textAlign: 'center' },
  nameCell: { paddingHorizontal: 10 },
  name: { fontSize: 14, color: t.text },
  trial: { fontSize: 11, color: t.muted },
  dateCell: { width: 44, alignItems: 'center' },
  pctCell: { width: 56, alignItems: 'center' },
  mark: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  present: { backgroundColor: t.tones.good.bg },
  absent: { backgroundColor: t.tones.bad.bg },
  presentText: { fontSize: 13, fontWeight: '700', color: t.tones.good.fg },
  absentText: { fontSize: 13, fontWeight: '700', color: t.tones.bad.fg },
  none: { fontSize: 14, color: t.muted },
  pct: { fontSize: 13, fontWeight: '600', color: t.text },
}));
````

### `src/components/membership-history.tsx`

````tsx
import { View } from 'react-native';

import { Badge, Card, ErrorText, Muted, Row, Spinner, Title } from '@/components/ui';
import { isReplacedByRenewal, membershipStatusInfo, rupees, shortDate } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Entry = {
  id: number;
  status: string;
  lifecycle: string;
  start_date: string | null;
  end_date: string | null;
  duration_days: number;
  amount_due_rupees: number;
  paid_rupees: number;
  outstanding_rupees: number;
  recently_renewed: boolean;
  is_renewed: boolean;
  created_at: string;
  renewed_from_membership_id: number | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  pause_days: number;
  pauses: { paused_from: string; resume_on: string; days: number }[];
  batches: string;
};

const period = (m: Pick<Entry, 'start_date' | 'end_date'>) => (m.start_date ? `${shortDate(m.start_date)} – ${shortDate(m.end_date)}` : 'not started');

// Every membership the student has ever had, in one place: renewals, cancelled ones and all.
async function fetchHistory(studentId: number) {
  const [o, m] = await Promise.all([
    supabase
      .from('membership_overview')
      .select('id, status, lifecycle, start_date, end_date, duration_days, amount_due_rupees, paid_rupees, outstanding_rupees, recently_renewed, is_renewed, created_at')
      .eq('student_id', studentId),
    supabase.from('memberships').select('id, renewed_from_membership_id, cancelled_at, cancel_reason, pause_days').eq('student_id', studentId),
  ]);
  const failed = o.error ?? m.error;
  if (failed) return { data: null, error: failed };
  const extra = new Map(
    (m.data as { id: number; renewed_from_membership_id: number | null; cancelled_at: string | null; cancel_reason: string | null; pause_days: number }[]).map((x) => [x.id, x]),
  );
  const [mb, pz] = await Promise.all([
    supabase.from('membership_batches').select('membership_id, batch_id').in('membership_id', [...extra.keys()]),
    supabase
      .from('membership_pauses')
      .select('membership_id, paused_from, resume_on, days')
      .in('membership_id', [...extra.keys()])
      .gt('days', 0)
      .order('paused_from'),
  ]);
  if (mb.error) return { data: null, error: mb.error };
  if (pz.error) return { data: null, error: pz.error };
  const pauses = pz.data as { membership_id: number; paused_from: string; resume_on: string; days: number }[];
  const links = mb.data as { membership_id: number; batch_id: number }[];
  const b = await supabase.from('batches').select('id, name').in('id', [...new Set(links.map((l) => l.batch_id))]);
  if (b.error) return { data: null, error: b.error };
  const names = new Map((b.data as { id: number; name: string }[]).map((x) => [x.id, x.name]));
  const data = (o.data as Omit<Entry, 'renewed_from_membership_id' | 'cancelled_at' | 'cancel_reason' | 'pause_days' | 'pauses' | 'batches'>[])
    .map((r): Entry => ({
      ...r,
      renewed_from_membership_id: extra.get(r.id)?.renewed_from_membership_id ?? null,
      cancelled_at: extra.get(r.id)?.cancelled_at ?? null,
      cancel_reason: extra.get(r.id)?.cancel_reason ?? null,
      pause_days: extra.get(r.id)?.pause_days ?? 0,
      pauses: pauses.filter((p) => p.membership_id === r.id),
      batches: links.filter((l) => l.membership_id === r.id).map((l) => names.get(l.batch_id) ?? `Batch ${l.batch_id}`).join(' + '),
    }))
    .sort((a, c) => c.created_at.localeCompare(a.created_at));
  return { data, error: null };
}

export function MembershipHistory({ studentId }: { studentId: number }) {
  const { data, error, isLoading } = useLoad(fetchHistory, studentId);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (isLoading && !data) return <Spinner />;
  if (!data || data.length === 0) return <Muted>No memberships yet.</Muted>;

  return (
    <View style={{ marginHorizontal: -16 }}>
      {data.map((m) => (
        <EntryCard key={m.id} entry={m} all={data} showChain />
      ))}
    </View>
  );
}

// The latest membership of each batch, read-only: renewals replace the membership they renew, unless money is still owed on it.
export function CurrentMemberships({ studentId }: { studentId: number }) {
  const { data, error, isLoading } = useLoad(fetchHistory, studentId);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (isLoading && !data) return <Spinner />;
  const current = (data ?? []).filter((m) => m.lifecycle !== 'cancelled' && !isReplacedByRenewal(m));
  if (current.length === 0) return <Muted>No current memberships.</Muted>;

  return (
    <View style={{ marginHorizontal: -16 }}>
      {current.map((m) => (
        <EntryCard key={m.id} entry={m} all={data ?? []} showChain={false} />
      ))}
    </View>
  );
}

function EntryCard({ entry: m, all, showChain }: { entry: Entry; all: Entry[]; showChain: boolean }) {
  const status = membershipStatusInfo(m);
  const previous = m.renewed_from_membership_id !== null ? all.find((x) => x.id === m.renewed_from_membership_id) : undefined;
  const next = all.find((x) => x.renewed_from_membership_id === m.id && x.lifecycle !== 'cancelled');
  return (
    <Card>
      <Row>
        <Title>{m.batches || 'Batch'}</Title>
        <Badge label={status.label} tone={status.tone} />
      </Row>
      <Muted>
        {period(m)} · {m.duration_days} days{m.pause_days > 0 ? ` + ${m.pause_days} paused` : ''}
      </Muted>
      <Row>
        <Muted>Fee {rupees(m.amount_due_rupees)}</Muted>
        <Muted>Paid {rupees(m.paid_rupees)}</Muted>
        {m.outstanding_rupees > 0 && m.lifecycle !== 'cancelled' && <Muted>Due {rupees(m.outstanding_rupees)}</Muted>}
      </Row>
      {m.pauses.map((p) => (
        <Muted key={p.paused_from}>
          Paused {shortDate(p.paused_from)}, back on {shortDate(p.resume_on)} ({p.days} {p.days === 1 ? 'day' : 'days'})
        </Muted>
      ))}
      {showChain && previous && <Muted>Renewal of {period(previous)}</Muted>}
      {showChain && next && <Muted>Renewed by {period(next)}</Muted>}
      {m.lifecycle === 'cancelled' && (
        <Muted>
          Cancelled{m.cancelled_at ? ` on ${shortDate(m.cancelled_at.slice(0, 10))}` : ''}: {m.cancel_reason}
        </Muted>
      )}
    </Card>
  );
}
````

### `src/components/pause-controls.tsx`

````tsx
import { useState } from 'react';
import { View } from 'react-native';

import { Button, ErrorText, Field, IconButton, Muted, Row, Select } from '@/components/ui';
import { confirmAction } from '@/lib/confirm';
import { isValidIsoDate, shortDate, studioToday } from '@/lib/format';
import { supabase } from '@/lib/supabase';

export type PauseState = {
  id: number;
  lifecycle: string;
  status: string;
  pause_from: string | null;
  pause_resume_on: string | null;
  pause_days_left: number | null;
};

type Unit = 'days' | 'months' | 'years';
const UNITS: { value: Unit; label: string }[] = [
  { value: 'days', label: 'Days' },
  { value: 'months', label: 'Months' },
  { value: 'years', label: 'Years' },
];
// Same limit the database enforces: a pause is at most 5 years.
const MAX: Record<Unit, number> = { days: 1826, months: 60, years: 5 };

// Statuses of an activated membership that can still be paused (not running a pause, not finished).
const PAUSABLE = ['active', 'upcoming', 'expiring_soon', 'expires_today'];

export function PauseControls({ membership: m, onChanged }: { membership: PauseState; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState<Unit>('days');
  const [startDate, setStartDate] = useState(studioToday());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const running = m.status === 'paused';
  const scheduled = !running && m.pause_from !== null;
  const canPause = m.lifecycle === 'activated' && PAUSABLE.includes(m.status);

  let info: string | null = null;
  if (running) info = `Paused, back on ${shortDate(m.pause_resume_on)}${m.pause_days_left !== null ? ` · ${m.pause_days_left} days left` : ''}`;
  else if (scheduled) info = `Pause from ${shortDate(m.pause_from)}, back on ${shortDate(m.pause_resume_on)}`;

  if (!info && !canPause) return null;

  function openForm() {
    setError(null);
    setAmount('');
    setUnit('days');
    setStartDate(studioToday());
    setOpen(true);
  }

  async function pause() {
    setError(null);
    const length = Number(amount);
    if (!/^[0-9]+$/.test(amount) || length < 1) return setError('Enter the pause length as a whole number above 0.');
    if (length > MAX[unit]) return setError('A pause can be at most 5 years.');
    if (!isValidIsoDate(startDate)) return setError('Enter the start date as YYYY-MM-DD.');
    setBusy(true);
    const { error } = await supabase.rpc('pause_membership', {
      p_membership_id: m.id,
      p_amount: length,
      p_unit: unit,
      p_start_date: startDate,
    });
    setBusy(false);
    if (error) return setError(error.message);
    setOpen(false);
    onChanged();
  }

  async function resume() {
    setError(null);
    const ok = await confirmAction(
      running ? 'Resume membership?' : 'Cancel the pause?',
      'The unused pause days are taken off the end date.',
      running ? 'Resume' : 'Cancel pause',
    );
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.rpc('resume_membership', { p_membership_id: m.id });
    setBusy(false);
    if (error) return setError(error.message);
    onChanged();
  }

  return (
    <>
      <Row>
        <View style={{ flex: 1 }}>{info && <Muted>{info}</Muted>}</View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(running || scheduled) && !busy && (
            <IconButton icon={running ? 'play-circle-outline' : 'close-circle-outline'} label={running ? 'Resume membership' : 'Cancel pause'} onPress={resume} />
          )}
          {canPause && !open && <IconButton icon="pause-circle-outline" label="Pause membership" onPress={openForm} />}
        </View>
      </Row>
      {!open && error && <ErrorText>{error}</ErrorText>}
      {open && (
        <View style={{ gap: 10, marginTop: 6 }}>
          <Field
            label="Pause for"
            value={amount}
            onChangeText={(t) => setAmount(t.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="e.g. 6"
          />
          <Select label="Days, months or years" placeholder="Choose" options={UNITS} value={unit} onChange={setUnit} />
          <Field label="Pause starts on" value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" />
          <Muted>The end date moves later by the days paused. Students on pause are not marked in attendance.</Muted>
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Pause membership" onPress={pause} busy={busy} />
          <Button label="Cancel" variant="plain" onPress={() => setOpen(false)} />
        </View>
      )}
    </>
  );
}
````

### `src/components/payer-choice.tsx`

````tsx
import { Choices, ErrorText, Muted, SectionHeader } from '@/components/ui';
import { guardianLabel, type GuardianLink } from '@/lib/guardians';

// Shown only for a child: which of their guardians is paying.
export function PayerChoice({
  guardians,
  value,
  onChange,
}: {
  guardians: GuardianLink[];
  value: number | null;
  onChange: (guardianId: number) => void;
}) {
  return (
    <>
      <SectionHeader>Paid by</SectionHeader>
      {guardians.length === 0 ? (
        <ErrorText>This child has no guardian saved. Add one in the student&apos;s details first.</ErrorText>
      ) : (
        <>
          <Muted>Choose the guardian who is paying.</Muted>
          <Choices options={guardians.map((g) => ({ value: g.guardian_id, label: guardianLabel(g) }))} value={value} onChange={onChange} />
        </>
      )}
    </>
  );
}
````

### `src/components/payment-history.tsx`

````tsx
import { useState } from 'react';
import { View } from 'react-native';

import { Badge, Button, Card, ErrorText, Field, Muted, Row, SectionHeader, Spinner, Title } from '@/components/ui';
import { PAYMENT_METHODS, rupees, shortDate } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { useLoad } from '@/lib/use-load';

type Line = {
  payment_id: number;
  transaction_id: number | null;
  student_id: number;
  student_name: string;
  amount_rupees: number;
  paid_on: string;
  method: string;
  reference: string | null;
  voided_at: string | null;
  void_reason: string | null;
  payer_name: string | null;
  payer_phone: string | null;
};

type Group = { key: string; transactionId: number | null; lines: Line[] };

const COLUMNS =
  'payment_id, transaction_id, student_id, student_name, amount_rupees, paid_on, method, reference, voided_at, void_reason, payer_name, payer_phone';

// This student's payments, plus the other lines of any family payment they were part of.
async function fetchGroups(studentId: number) {
  const mine = await supabase.from('payment_history').select(COLUMNS).eq('student_id', studentId).order('payment_id', { ascending: false });
  if (mine.error) return { data: null, error: mine.error };
  const own = mine.data as Line[];
  const transactionIds = [...new Set(own.flatMap((l) => (l.transaction_id === null ? [] : [l.transaction_id])))];
  let all = own;
  if (transactionIds.length) {
    const shared = await supabase.from('payment_history').select(COLUMNS).in('transaction_id', transactionIds).order('payment_id');
    if (shared.error) return { data: null, error: shared.error };
    all = [...own.filter((l) => l.transaction_id === null), ...(shared.data as Line[])];
  }
  const groups = new Map<string, Group>();
  for (const l of all) {
    const key = l.transaction_id === null ? `p${l.payment_id}` : `t${l.transaction_id}`;
    const g = groups.get(key) ?? { key, transactionId: l.transaction_id, lines: [] };
    g.lines.push(l);
    groups.set(key, g);
  }
  const data = [...groups.values()].sort((a, b) => Math.max(...b.lines.map((l) => l.payment_id)) - Math.max(...a.lines.map((l) => l.payment_id)));
  return { data, error: null };
}

type Voiding = { kind: 'line'; id: number } | { kind: 'transaction'; id: number };

export function PaymentHistory({ studentId, onChanged, readOnly = false }: { studentId: number; onChanged: () => void; readOnly?: boolean }) {
  const { data, error, isLoading, reload } = useLoad(fetchGroups, studentId);
  const [voiding, setVoiding] = useState<Voiding | null>(null);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirmVoid() {
    if (!voiding) return;
    if (!reason.trim()) return setActionError('Enter a reason.');
    setBusy(true);
    setActionError(null);
    const { error } =
      voiding.kind === 'line'
        ? await supabase.rpc('void_payment', { p_payment_id: voiding.id, p_reason: reason.trim() })
        : await supabase.rpc('void_transaction', { p_transaction_id: voiding.id, p_reason: reason.trim() });
    setBusy(false);
    if (error) return setActionError(error.message);
    setVoiding(null);
    setReason('');
    void reload();
    onChanged();
  }

  const same = (a: Voiding | null, kind: Voiding['kind'], id: number) => a?.kind === kind && a.id === id;

  return (
    <>
      <SectionHeader>Payments</SectionHeader>
      {error && <ErrorText>{error}</ErrorText>}
      {isLoading && !data && <Spinner />}
      {data?.length === 0 && <Muted>No payments yet.</Muted>}
      <View style={{ marginHorizontal: -16 }}>
        {data?.map((g) => {
          const live = g.lines.filter((l) => !l.voided_at);
          const first = g.lines[0];
          const total = live.reduce((s, l) => s + l.amount_rupees, 0);
          const method = PAYMENT_METHODS.find((m) => m.value === first.method)?.label ?? first.method;
          return (
            <Card key={g.key}>
              <Row>
                <Title>{rupees(total)}</Title>
                {live.length === 0 && <Badge label="Voided" tone="neutral" />}
              </Row>
              <Muted>
                {shortDate(first.paid_on)} · {method}
                {first.payer_name ? ` · paid by ${first.payer_name} (${first.payer_phone})` : ''}
              </Muted>
              {first.reference && <Muted>Ref {first.reference}</Muted>}
              {g.lines.map((l) => (
                <View key={l.payment_id} style={{ gap: 4 }}>
                  <Row>
                    <Muted>
                      {l.student_name} · {rupees(l.amount_rupees)}
                      {l.voided_at ? ` · voided: ${l.void_reason}` : ''}
                    </Muted>
                    {!l.voided_at && !readOnly && (
                      <Button label="Void" variant="plain" onPress={() => { setVoiding({ kind: 'line', id: l.payment_id }); setReason(''); setActionError(null); }} />
                    )}
                  </Row>
                  {same(voiding, 'line', l.payment_id) && (
                    <VoidForm reason={reason} setReason={setReason} error={actionError} busy={busy} onConfirm={confirmVoid} onCancel={() => setVoiding(null)} />
                  )}
                </View>
              ))}
              {!readOnly && g.transactionId !== null && live.length > 1 && (
                <Button
                  label="Void whole transaction"
                  variant="plain"
                  onPress={() => {
                    setVoiding({ kind: 'transaction', id: g.transactionId! });
                    setReason('');
                    setActionError(null);
                  }}
                />
              )}
              {g.transactionId !== null && same(voiding, 'transaction', g.transactionId) && (
                <VoidForm reason={reason} setReason={setReason} error={actionError} busy={busy} onConfirm={confirmVoid} onCancel={() => setVoiding(null)} />
              )}
            </Card>
          );
        })}
      </View>
    </>
  );
}

function VoidForm({
  reason,
  setReason,
  error,
  busy,
  onConfirm,
  onCancel,
}: {
  reason: string;
  setReason: (v: string) => void;
  error: string | null;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={{ gap: 8 }}>
      <Field label="Reason for voiding" value={reason} onChangeText={setReason} placeholder="e.g. entered for the wrong child" />
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Confirm void" onPress={onConfirm} busy={busy} />
      <Button label="Cancel" variant="plain" onPress={onCancel} />
    </View>
  );
}
````

### `src/components/student-attendance-history.tsx`

````tsx
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Badge, Button, Card, ErrorText, Muted, Row, Spinner, Title } from '@/components/ui';
import { dayLabel, shortDate, studioToday, type Tone } from '@/lib/format';
import { fetchAll, supabase } from '@/lib/supabase';
import { makeStyles } from '@/lib/theme';

const PAGE = 10;

type Day = {
  batch_id: number;
  batch_name: string;
  class_date: string;
  status: 'present' | 'absent' | null;
  membership_id: number;
  membership_start: string;
  membership_end: string;
};
type BatchHistory = { batchId: number; name: string; days: Day[] };

const STATUS: Record<string, { label: string; tone: Tone }> = {
  present: { label: 'Present', tone: 'good' },
  absent: { label: 'Absent', tone: 'bad' },
  none: { label: 'Not marked', tone: 'neutral' },
};

function summary(days: Day[]) {
  const present = days.filter((d) => d.status === 'present').length;
  const marked = days.filter((d) => d.status !== null).length;
  const unmarked = days.length - marked;
  const base = marked ? `${present} of ${marked} classes · ${Math.round((present * 100) / marked)}%` : 'No classes marked';
  return unmarked ? `${base} · ${unmarked} not marked` : base;
}

export function StudentAttendanceHistory({ studentId }: { studentId: number }) {
  const styles = useStyles();
  const [batches, setBatches] = useState<BatchHistory[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    fetchAll<Day>((from, to) => supabase.rpc('student_attendance', { p_student_id: studentId }).range(from, to)).then((h) => {
      if (!live) return;
      if (h.error || !h.data) return setError(h.error?.message ?? 'Could not load attendance.');
      const groups = new Map<number, BatchHistory>();
      for (const d of h.data) {
        const g = groups.get(d.batch_id) ?? { batchId: d.batch_id, name: d.batch_name, days: [] };
        g.days.push(d);
        groups.set(d.batch_id, g);
      }
      setBatches([...groups.values()].sort((a, b) => a.name.localeCompare(b.name)));
    });
    return () => {
      live = false;
    };
  }, [studentId]);

  if (error) return <ErrorText>{error}</ErrorText>;
  if (!batches) return <Spinner />;

  return (
    <View style={{ marginHorizontal: -16, gap: 4 }}>
      {batches.length === 0 && (
        <View style={styles.heading}>
          <Muted>No classes yet while a membership was active.</Muted>
        </View>
      )}
      {batches.map((b) => (
        <BatchBlock key={b.batchId} history={b} />
      ))}
    </View>
  );
}

function BatchBlock({ history }: { history: BatchHistory }) {
  const styles = useStyles();
  const [shown, setShown] = useState(PAGE);
  const today = studioToday();
  const thisMonth = history.days.filter((d) => d.class_date.startsWith(today.slice(0, 7)));
  const current = history.days.find((d) => d.membership_end >= today);
  const currentDays = current ? history.days.filter((d) => d.membership_id === current.membership_id) : [];

  return (
    <Card>
      <Title>{history.name}</Title>
      <View style={styles.summary}>
        <Text style={styles.summaryLabel}>This month</Text>
        <Muted>{summary(thisMonth)}</Muted>
      </View>
      {current && (
        <View style={styles.summary}>
          <Text style={styles.summaryLabel}>
            Current membership ({shortDate(current.membership_start)} – {shortDate(current.membership_end)})
          </Text>
          <Muted>{summary(currentDays)}</Muted>
        </View>
      )}
      <Text style={[styles.summaryLabel, styles.recent]}>Recent classes</Text>
      {history.days.slice(0, shown).map((d) => {
        const s = STATUS[d.status ?? 'none'];
        return (
          <Row key={d.class_date}>
            <Muted>
              {dayLabel(d.class_date)} {d.class_date.slice(0, 4)}
            </Muted>
            <Badge label={s.label} tone={s.tone} />
          </Row>
        );
      })}
      {shown < history.days.length && <Button label="Show more" variant="plain" onPress={() => setShown((n) => n + PAGE)} />}
    </Card>
  );
}

const useStyles = makeStyles((t) => ({
  heading: { paddingHorizontal: 16, paddingBottom: 10 },
  summary: { gap: 2 },
  summaryLabel: { fontSize: 14, fontWeight: '600', color: t.text },
  recent: { marginTop: 6 },
}));
````

### `src/components/student-form.tsx`

````tsx
import { useState } from 'react';

import { Field, Muted, SectionHeader } from '@/components/ui';
import { isValidIsoDate, normalizePhone, PHONE, studioToday } from '@/lib/format';
import { isKidDob, lookupGuardian, validateGuardians, type GuardianInput, type GuardianLink } from '@/lib/guardians';
import { supabase } from '@/lib/supabase';

type GuardianValues = { name: string; phone: string };

export type StudentValues = {
  name: string;
  dob: string;
  phone: string;
  email: string;
  guardians: [GuardianValues, GuardianValues];
};

const NO_GUARDIAN: GuardianValues = { name: '', phone: '' };

export const EMPTY_STUDENT: StudentValues = { name: '', dob: '', phone: '', email: '', guardians: [NO_GUARDIAN, NO_GUARDIAN] };

// What create_student / update_student take; guardians is null for an adult (their stored guardians stay untouched).
export type StudentRow = {
  full_name: string;
  date_of_birth: string;
  phone: string | null;
  email: string | null;
  guardians: GuardianInput[] | null;
};

export function toValues(
  row: { full_name: string; date_of_birth: string; phone: string | null; email: string | null },
  links: Pick<GuardianLink, 'slot' | 'guardian_name' | 'guardian_phone'>[],
): StudentValues {
  const at = (slot: number): GuardianValues => {
    const l = links.find((x) => x.slot === slot);
    return l ? { name: l.guardian_name, phone: l.guardian_phone } : NO_GUARDIAN;
  };
  return { name: row.full_name, dob: row.date_of_birth, phone: row.phone ?? '', email: row.email ?? '', guardians: [at(1), at(2)] };
}

export function validateStudent(v: StudentValues): { error: string } | { row: StudentRow } {
  if (!v.name.trim()) return { error: 'Enter the student’s name.' };
  if (!isValidIsoDate(v.dob)) return { error: 'Enter date of birth as YYYY-MM-DD, e.g. 2015-06-21.' };
  if (v.dob > studioToday()) return { error: 'Date of birth cannot be in the future.' };

  const base = { full_name: v.name.trim(), date_of_birth: v.dob, email: v.email.trim() || null };
  if (isKidDob(v.dob)) {
    const result = validateGuardians(v.guardians);
    if ('error' in result) return result;
    return { row: { ...base, phone: null, guardians: result.guardians } };
  }

  const phone = normalizePhone(v.phone);
  if (!phone) return { error: 'Enter the student’s phone.' };
  if (!PHONE.test(phone)) return { error: 'Student phone: enter 10 digits, or +country code and number.' };
  return { row: { ...base, phone, guardians: null } };
}

export type PhoneMatch = { id: number; student_number: number; full_name: string };

// Adults may share a number, so callers only warn and ask for a second tap. Guardians are shared on purpose and not checked.
export async function findPhoneMatches(studioId: number, phone: string | null, excludeId: number | null) {
  if (!phone) return { matches: [], error: null };
  const { data, error } = await supabase.from('students').select('id, student_number, full_name').eq('studio_id', studioId).eq('phone', phone);
  if (error) return { matches: [], error: error.message };
  return { matches: (data as PhoneMatch[]).filter((m) => m.id !== excludeId), error: null };
}

export function SharedPhoneNotice({ matches }: { matches: PhoneMatch[] }) {
  return (
    <Muted>
      This phone is already used by {matches.map((m) => `#${m.student_number} ${m.full_name}`).join(', ')}. If that is right, tap Save
      again to continue.
    </Muted>
  );
}

function GuardianFields({
  index,
  value,
  onChange,
  studioId,
  studentId,
}: {
  index: 0 | 1;
  value: GuardianValues;
  onChange: (patch: Partial<GuardianValues>) => void;
  studioId: number;
  studentId: number | null;
}) {
  const [note, setNote] = useState<string | null>(null);
  const label = index === 0 ? 'Primary guardian' : 'Secondary guardian';

  // A number already saved for a sibling is one guardian: show their saved name, which can be corrected for everyone.
  async function recognise() {
    const phone = normalizePhone(value.phone);
    if (!phone || !PHONE.test(phone)) return setNote(null);
    const found = await lookupGuardian(studioId, phone);
    if (!found) return setNote(null);
    onChange({ name: found.name });
    const others = found.children.filter((c) => c.student_id !== studentId);
    setNote(
      `Saved guardian${others.length ? `, also guardian of ${others.map((c) => `#${c.student_number} ${c.student_name}`).join(', ')}` : ''}. Editing the name changes it for everyone.`,
    );
  }

  return (
    <>
      <Field
        label={`${label} phone${index === 1 ? ' (optional)' : ''}`}
        value={value.phone}
        onChangeText={(phone) => {
          onChange({ phone });
          setNote(null);
        }}
        onEndEditing={recognise}
        placeholder="10 digits"
        keyboardType="phone-pad"
      />
      <Field label={`${label} name${index === 1 ? ' (optional)' : ''}`} value={value.name} onChangeText={(name) => onChange({ name })} />
      {note && <Muted>{note}</Muted>}
    </>
  );
}

export function StudentFields({
  values,
  onChange,
  studioId,
  studentId = null,
}: {
  values: StudentValues;
  onChange: (patch: Partial<StudentValues>) => void;
  studioId: number;
  studentId?: number | null;
}) {
  const kid = isKidDob(values.dob);

  function setGuardian(i: 0 | 1, patch: Partial<GuardianValues>) {
    const next: [GuardianValues, GuardianValues] = [values.guardians[0], values.guardians[1]];
    next[i] = { ...next[i], ...patch };
    onChange({ guardians: next });
  }

  return (
    <>
      <Field label="Full name" value={values.name} onChangeText={(name) => onChange({ name })} />
      <Field label="Date of birth" value={values.dob} onChangeText={(dob) => onChange({ dob })} placeholder="YYYY-MM-DD" />

      {kid === null && <Muted>Enter the date of birth to choose the contact details needed.</Muted>}

      {kid === true && (
        <>
          <SectionHeader>Guardians</SectionHeader>
          <Muted>A child needs at least one guardian, up to two. They are used for payments and renewal reminders.</Muted>
          <GuardianFields index={0} value={values.guardians[0]} onChange={(p) => setGuardian(0, p)} studioId={studioId} studentId={studentId} />
          <GuardianFields index={1} value={values.guardians[1]} onChange={(p) => setGuardian(1, p)} studioId={studioId} studentId={studentId} />
        </>
      )}

      {kid === false && (
        <>
          <SectionHeader>Contact</SectionHeader>
          <Field label="Phone" value={values.phone} onChangeText={(phone) => onChange({ phone })} placeholder="10 digits" keyboardType="phone-pad" />
        </>
      )}

      {kid !== null && (
        <Field
          label="Email"
          value={values.email}
          onChangeText={(email) => onChange({ email })}
          placeholder="Optional"
          autoCapitalize="none"
          keyboardType="email-address"
        />
      )}
    </>
  );
}
````

### `src/components/trial-card.tsx`

````tsx
import { View } from 'react-native';

import { Badge, Card, IconButton, Muted, Row, Title } from '@/components/ui';
import { dayLabel, shortDate, studioDateOf } from '@/lib/format';
import { hasUpcomingTrial, TRIAL_STAGE, type TrialRow } from '@/lib/trials';

const ATTENDANCE = { present: 'Attended', absent: 'Did not attend' } as const;

type Props = {
  trial: TrialRow;
  // When the owner last confirmed sending a reminder about this trial.
  lastReminder: string | null;
  today: string;
  onBook: () => void;
  onCancel: () => void;
  onConvert: () => void;
  onRemind: () => void;
};

export function TrialCard({ trial: t, lastReminder, today, onBook, onCancel, onConvert, onRemind }: Props) {
  const stage = TRIAL_STAGE[t.stage];
  const archived = t.stage === 'not_converted';
  const attendance = t.attendance_status ? ATTENDANCE[t.attendance_status] : 'Not marked';

  return (
    <Card>
      <Row>
        <Title>{t.full_name}</Title>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {t.stage === 'no_trial' && <IconButton icon="calendar-outline" label={`Book trial for ${t.full_name}`} onPress={onBook} />}
          {hasUpcomingTrial(t, today) && <IconButton icon="close-circle-outline" label={`Cancel trial for ${t.full_name}`} onPress={onCancel} />}
          {t.stage === 'follow_up' && <IconButton icon="logo-whatsapp" label={`Send WhatsApp reminder to ${t.full_name}`} onPress={onRemind} />}
          <IconButton
            icon={archived ? 'arrow-undo-outline' : 'person-add-outline'}
            label={archived ? `Restore ${t.full_name} as a student` : `Convert ${t.full_name} to a student`}
            onPress={onConvert}
          />
        </View>
      </Row>
      <Muted>{t.phone}</Muted>
      {t.guardian_phone && <Muted>Primary guardian {t.guardian_name} · {t.guardian_phone}</Muted>}
      {t.guardian2_phone && <Muted>Secondary guardian {t.guardian2_name} · {t.guardian2_phone}</Muted>}
      <Row>
        <Badge label={stage.label} tone={stage.tone} />
        {t.trial_date && <Muted>{t.batch_name} · {dayLabel(t.trial_date)}</Muted>}
      </Row>
      {t.stage === 'follow_up' && <Muted>{attendance} · Reminders until {shortDate(t.follow_up_ends_on)}</Muted>}
      {archived && <Muted>{attendance} · Follow-up ended {shortDate(t.follow_up_ends_on)}</Muted>}
      {lastReminder && <Muted>Last reminder sent {shortDate(studioDateOf(lastReminder))}.</Muted>}
    </Card>
  );
}
````

### `src/components/ui.tsx`

````tsx
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState, type ComponentProps, type PropsWithChildren, type ReactNode } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View, type TextInputProps } from 'react-native';

import type { Tone } from '@/lib/format';
import { makeStyles, useAppTheme } from '@/lib/theme';

export function Card({ children }: PropsWithChildren) {
  return <View style={useStyles().card}>{children}</View>;
}

type IconName = ComponentProps<typeof Ionicons>['name'];

export function IconButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
      <Ionicons name={icon} size={22} color={theme.accent} />
    </Pressable>
  );
}

// Closes any screens opened on top of the tabs, then switches to the Today tab.
function goToToday() {
  if (router.canDismiss()) router.dismissAll();
  router.navigate('/');
}

// Header button that returns to the Today tab from anywhere.
export function HomeButton({ inset = 0 }: { inset?: number }) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Go to Today"
      hitSlop={10}
      onPress={goToToday}
      style={({ pressed }) => [{ marginHorizontal: inset }, pressed && styles.pressed]}>
      <Ionicons name="home-outline" size={22} color={theme.chromeAccent} />
    </Pressable>
  );
}

// Lists that show a Fab need this much bottom padding so the last card isn't hidden behind it.
export const FAB_CLEARANCE = 100;

export function Fab({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <View style={styles.fabWrap}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => [styles.fab, pressed && styles.pressed]}>
        <Ionicons name="add" size={32} color={theme.onPrimary} />
      </Pressable>
    </View>
  );
}

export function Row({ children }: PropsWithChildren) {
  return <View style={useStyles().row}>{children}</View>;
}

export function Title({ children }: PropsWithChildren) {
  return <Text style={useStyles().title}>{children}</Text>;
}

export function Muted({ children }: PropsWithChildren) {
  return <Text style={useStyles().muted}>{children}</Text>;
}

export function SectionHeader({ children }: PropsWithChildren) {
  return <Text style={useStyles().section}>{children}</Text>;
}

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  const styles = useStyles();
  const c = useAppTheme().tones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Text style={[styles.badgeText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

export function Button({
  label,
  onPress,
  disabled,
  busy,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: 'primary' | 'plain';
}) {
  const styles = useStyles();
  const theme = useAppTheme();
  const primary = variant === 'primary';
  const textColor = primary ? theme.onPrimary : theme.accent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.buttonPrimary : styles.buttonPlain,
        (disabled || busy) && styles.disabled,
        pressed && styles.pressed,
      ]}>
      {busy ? <ActivityIndicator color={textColor} /> : <Text style={[styles.buttonText, { color: textColor }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const styles = useStyles();
  const theme = useAppTheme();
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput placeholderTextColor={theme.muted} style={styles.input} {...props} />
    </View>
  );
}

export function Spinner() {
  return <ActivityIndicator style={useStyles().center} color={useAppTheme().accent} />;
}

export function StateMessage({ isLoading, error, empty }: { isLoading: boolean; error: string | null; empty: ReactNode }) {
  const styles = useStyles();
  if (error) return <Text style={[styles.center, styles.error]}>{error}</Text>;
  if (isLoading) return <Spinner />;
  return <Text style={[styles.center, styles.muted]}>{empty}</Text>;
}

export function Choices<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.choices}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[styles.choice, on && styles.choiceOn]}>
            <Text style={[styles.choiceText, on && styles.choiceTextOn]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ErrorText({ children }: PropsWithChildren) {
  return <Text style={useStyles().error}>{children}</Text>;
}

export function Select<T extends string | number>({
  label,
  placeholder,
  options,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (value: T) => void;
}) {
  const styles = useStyles();
  const theme = useAppTheme();
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? placeholder}`}
        disabled={options.length === 0}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.input, styles.select, options.length === 0 && styles.disabled, pressed && styles.pressed]}>
        <Text style={selected ? styles.selectText : styles.muted}>{selected?.label ?? placeholder}</Text>
        <Ionicons name="chevron-down" size={18} color={theme.muted} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <Pressable accessibilityLabel="Close" style={styles.backdropTap} onPress={() => setOpen(false)} />
          <View style={styles.sheet}>
            <Text style={styles.section}>{label}</Text>
            <ScrollView>
              {options.map((o) => {
                const on = o.value === value;
                return (
                  <Pressable
                    key={String(o.value)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      setOpen(false);
                      onChange(o.value);
                    }}
                    style={({ pressed }) => [styles.option, pressed && styles.pressed]}>
                    <Text style={[styles.optionText, on && styles.optionTextOn]}>{o.label}</Text>
                    {on && <Ionicons name="checkmark" size={18} color={theme.accent} />}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    backgroundColor: t.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.border,
    padding: 14,
    gap: 6,
    marginHorizontal: 16,
    marginBottom: 10,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 16, fontWeight: '600', color: t.text, flexShrink: 1 },
  muted: { fontSize: 14, color: t.muted },
  section: {
    fontSize: 13,
    fontWeight: '600',
    color: t.accent,
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginHorizontal: 16,
    marginTop: 18,
    marginBottom: 8,
  },
  badge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 12, fontWeight: '600' },
  button: { borderRadius: 10, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
  buttonPrimary: { backgroundColor: t.primary },
  buttonPlain: { backgroundColor: 'transparent' },
  buttonText: { fontSize: 16, fontWeight: '600', letterSpacing: 0.5 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
  field: { gap: 6 },
  fieldLabel: { fontSize: 14, fontWeight: '500', color: t.text },
  input: {
    backgroundColor: t.card,
    borderWidth: 1,
    borderColor: t.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 16,
    color: t.text,
  },
  center: { textAlign: 'center', marginTop: 40, marginHorizontal: 24 },
  error: { color: t.danger },
  iconButton: { padding: 4 },
  fabWrap: { position: 'absolute', left: 0, right: 0, bottom: 20, alignItems: 'center', pointerEvents: 'box-none' },
  fab: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: t.primary,
    borderWidth: 2,
    borderColor: t.dark ? t.accent : t.chromeAccent,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0px 3px 8px rgba(0, 0, 0, 0.35)',
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.card,
  },
  choiceOn: { backgroundColor: t.primary, borderColor: t.primary },
  choiceText: { color: t.text, fontSize: 14 },
  choiceTextOn: { color: t.onPrimary, fontWeight: '600' },
  select: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selectText: { fontSize: 16, color: t.text, flexShrink: 1 },
  backdrop: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  backdropTap: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  sheet: {
    maxHeight: '70%',
    backgroundColor: t.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.border,
    paddingBottom: 8,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: t.border,
  },
  optionText: { fontSize: 16, color: t.text, flexShrink: 1 },
  optionTextOn: { fontWeight: '600', color: t.accent },
}));
````

### `src/lib/confirm.ts`

````ts
import { Alert, Platform } from 'react-native';

// Alert.alert shows no buttons on web, so the browser's own dialog is used there.
export function confirmAction(title: string, message: string, confirmLabel: string): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
````

### `src/lib/device-storage.native.ts`

````ts
import 'expo-sqlite/localStorage/install';

// Keeps the login and app preferences on the phone between launches.
export const deviceStorage = localStorage;
````

### `src/lib/device-storage.ts`

````ts
// Web uses the browser's own storage; expo-sqlite's version is only needed on iOS/Android.
export const deviceStorage = window.localStorage;
````

### `src/lib/format.ts`

````ts
export function rupees(amount: number) {
  return `₹${amount.toLocaleString('en-IN')}`;
}

// Must match the payments.method check constraint.
export const PAYMENT_METHODS = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'card', label: 'Card' },
  { value: 'other', label: 'Other' },
];

export const WHOLE_NUMBER = /^\d+$/;

// Same rule as the database: E.164, e.g. +919876543210.
export const PHONE = /^\+[1-9][0-9]{7,14}$/;

// A bare 10-digit number is treated as Indian; anything else must already include its country code.
export function normalizePhone(input: string): string | null {
  const compact = input.replace(/[\s\-()]/g, '');
  if (!compact) return null;
  return /^\d{10}$/.test(compact) ? `+91${compact}` : compact;
}

export function isValidIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// V1 is India-only and IST has no daylight saving, so a fixed +05:30 offset matches the studio's "today".
export function studioToday() {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

// The studio's calendar day (IST) on which a database timestamp fell.
export function studioDateOf(timestamp: string) {
  return new Date(Date.parse(timestamp) + 330 * 60_000).toISOString().slice(0, 10);
}

function utcDate(isoDate: string) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function addDays(isoDate: string, days: number) {
  const date = utcDate(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// 1 = Monday ... 7 = Sunday, matching batch_schedules.day_of_week.
export function isoWeekday(isoDate: string) {
  return utcDate(isoDate).getUTCDay() || 7;
}

export function dayLabel(isoDate: string) {
  return utcDate(isoDate).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function weekdayShort(isoDate: string) {
  return utcDate(isoDate).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
}

// Months as 'YYYY-MM', newest first, starting with the studio's current month.
export function recentMonths(count: number) {
  const [y, m] = studioToday().split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
}

export function nextMonth(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

export function monthLabel(month: string) {
  return utcDate(`${month}-01`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function clockTime(time: string) {
  return time.slice(0, 5);
}

export function shortDate(isoDate: string | null) {
  if (!isoDate) return '—';
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export type Tone = 'neutral' | 'good' | 'warn' | 'bad' | 'info';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'good' },
  recently_renewed: { label: 'Recently renewed', tone: 'good' },
  expiring_soon: { label: 'Expiring soon', tone: 'warn' },
  expires_today: { label: 'Expires today', tone: 'warn' },
  recently_expired: { label: 'Recently expired', tone: 'bad' },
  expired: { label: 'Expired', tone: 'bad' },
  inactive: { label: 'Inactive', tone: 'bad' },
  awaiting_activation: { label: 'Awaiting activation', tone: 'info' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  paused: { label: 'Paused', tone: 'info' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  archived: { label: 'Archived', tone: 'neutral' },
  new: { label: 'New', tone: 'neutral' },
};

export function statusInfo(status: string) {
  return STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
}

// A renewal and the membership it renews share one card (the latest). The older one stays visible only while money is owed on it.
export function isReplacedByRenewal(m: { is_renewed: boolean; outstanding_rupees: number }) {
  return m.is_renewed && m.outstanding_rupees === 0;
}

// A renewal that started within the last week reads "Recently renewed" while it is otherwise just active.
export function membershipStatusInfo(m: { status: string; recently_renewed: boolean }) {
  return statusInfo(m.recently_renewed && m.status === 'active' ? 'recently_renewed' : m.status);
}

const RENEWABLE = ['active', 'expiring_soon', 'expires_today', 'recently_expired', 'expired'];

// Combo memberships are excluded until combos have their own screens.
export function canRenew(m: { status: string; combo_id: number | null; is_renewed: boolean }) {
  return RENEWABLE.includes(m.status) && m.combo_id === null && !m.is_renewed;
}
````

### `src/lib/guardians.ts`

````ts
import { useEffect, useState } from 'react';

import { isValidIsoDate, normalizePhone, PHONE, studioToday } from '@/lib/format';
import { supabase } from '@/lib/supabase';

export type GuardianInput = { name: string; phone: string };

export type GuardianLink = {
  student_id: number;
  student_number: number;
  student_name: string;
  student_archived: boolean;
  is_kid: boolean;
  slot: 1 | 2;
  guardian_id: number;
  guardian_name: string;
  guardian_phone: string;
};

const LINK_COLUMNS = 'student_id, student_number, student_name, student_archived, is_kid, slot, guardian_id, guardian_name, guardian_phone';

// The database decides who is a child (under 18); this mirrors it so the form can show the right fields while typing.
export function isKidDob(dob: string): boolean | null {
  if (!isValidIsoDate(dob)) return null;
  const [y, m, d] = dob.split('-');
  return studioToday() < `${Number(y) + 18}-${m}-${d}`;
}

export async function fetchGuardianLinks(studentId: number) {
  const { data, error } = await supabase.from('student_guardian_overview').select(LINK_COLUMNS).eq('student_id', studentId).order('slot');
  return { data: (data ?? []) as GuardianLink[], error: error?.message ?? null };
}

// Everyone who lists this number as a guardian, so a sibling's guardian can be reused and recognised.
export async function lookupGuardian(studioId: number, phone: string) {
  const g = await supabase.from('guardians').select('id, full_name').eq('studio_id', studioId).eq('phone', phone).maybeSingle();
  if (g.error || !g.data) return null;
  const guardian = g.data as { id: number; full_name: string };
  const links = await supabase
    .from('student_guardian_overview')
    .select('student_id, student_number, student_name, student_archived, is_kid')
    .eq('guardian_id', guardian.id);
  const children = ((links.data ?? []) as Pick<GuardianLink, 'student_id' | 'student_number' | 'student_name' | 'student_archived' | 'is_kid'>[]).filter(
    (c) => c.is_kid && !c.student_archived,
  );
  return { id: guardian.id, name: guardian.full_name, children };
}

// Children who share a guardian with this one are siblings; the payer of a family payment is one of those guardians.
export async function fetchChildrenOfGuardian(guardianId: number) {
  const { data, error } = await supabase
    .from('student_guardian_overview')
    .select(LINK_COLUMNS)
    .eq('guardian_id', guardianId)
    .eq('is_kid', true)
    .eq('student_archived', false)
    .order('student_number');
  return { data: (data ?? []) as GuardianLink[], error: error?.message ?? null };
}

// A child's payment names which guardian paid; an adult pays for themselves. The database enforces both.
export function usePayer(studentId: number) {
  const [payer, setPayer] = useState<{ isKid: boolean; guardians: GuardianLink[] } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const [s, g] = await Promise.all([
        supabase.from('student_overview').select('is_kid').eq('id', studentId).single(),
        fetchGuardianLinks(studentId),
      ]);
      if (live && !s.error) setPayer({ isKid: (s.data as { is_kid: boolean }).is_kid, guardians: g.data });
    })();
    return () => {
      live = false;
    };
  }, [studentId]);
  return payer;
}

export const guardianLabel = (g: Pick<GuardianLink, 'guardian_name' | 'guardian_phone'>) => `${g.guardian_name} (${g.guardian_phone})`;

// Validates the one or two guardians typed for a child; returns the payload for create_student / update_student.
export function validateGuardians(rows: { name: string; phone: string }[]): { error: string } | { guardians: GuardianInput[] } {
  const guardians: GuardianInput[] = [];
  for (const [i, row] of rows.entries()) {
    const name = row.name.trim();
    const phone = normalizePhone(row.phone);
    const label = i === 0 ? 'Primary guardian' : 'Secondary guardian';
    if (!name && !phone) {
      if (i === 0) return { error: 'A child needs at least one guardian: enter the primary guardian’s name and phone.' };
      continue;
    }
    if (!name || !phone) return { error: `${label}: enter both name and phone, or leave both empty.` };
    if (!PHONE.test(phone)) return { error: `${label} phone: enter 10 digits, or +country code and number.` };
    guardians.push({ name, phone });
  }
  if (guardians.length === 2 && guardians[0].phone === guardians[1].phone) return { error: 'The two guardians need different phone numbers.' };
  return { guardians };
}
````

### `src/lib/log.ts`

````ts
// Debug and info logs show in development, or in a release build made with EXPO_PUBLIC_DEBUG_LOGS=1.
// Warnings and errors always show. Read them in the Metro terminal, or with `adb logcat` / the Xcode console.
const verbose = __DEV__ || process.env.EXPO_PUBLIC_DEBUG_LOGS === '1';

export function createLogger(scope: string) {
  const tag = `[${scope}]`;
  return {
    debug: (...args: unknown[]) => verbose && console.debug(tag, ...args),
    info: (...args: unknown[]) => verbose && console.info(tag, ...args),
    warn: (...args: unknown[]) => console.warn(tag, ...args),
    error: (...args: unknown[]) => console.error(tag, ...args),
  };
}

const log = createLogger('crash');

// Uncaught JavaScript errors are logged with the same tags before React Native's own handler runs (it shows the red screen or closes the app).
// The browser reports them itself, so this is iOS/Android only.
export function logUncaughtErrors() {
  if (typeof ErrorUtils === 'undefined') return;
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    log.error(isFatal ? 'Fatal error' : 'Uncaught error', error);
    previous(error, isFatal);
  });
}
````

### `src/lib/session.tsx`

````tsx
import type { Session } from '@supabase/supabase-js';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { createLogger } from './log';
import { supabase } from './supabase';

const log = createLogger('auth');

type SessionState = { session: Session | null; isLoading: boolean };

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<SessionState>({ session: null, isLoading: true });

  useEffect(() => {
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) log.warn('Could not restore the saved login:', error.message);
      log.info('Saved login:', data.session?.user.email ?? 'none');
      setState({ session: data.session, isLoading: false });
    });
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      log.info(event, session?.user.email ?? '');
      setState({ session, isLoading: false });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return <SessionContext value={state}>{children}</SessionContext>;
}

export function useSession() {
  const value = use(SessionContext);
  if (!value) throw new Error('useSession must be used inside <SessionProvider>');
  return value;
}
````

### `src/lib/studio.tsx`

````tsx
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { createLogger } from './log';
import { supabase } from './supabase';

const log = createLogger('studio');

export type Studio = { id: number; name: string };

type StudioState = { studio: Studio | null; error: string | null; isLoading: boolean };

const StudioContext = createContext<StudioState | null>(null);

// V1 is one studio per owner; row-level security only returns studios this login belongs to.
export function StudioProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<StudioState>({ studio: null, error: null, isLoading: true });

  useEffect(() => {
    supabase
      .from('studios')
      .select('id, name')
      .order('id')
      .limit(1)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) log.warn('Could not load the studio:', error.message);
        else if (!data) log.warn('This login is not linked to any studio');
        else log.info('Loaded studio', data);
        setState({ studio: data as Studio | null, error: error?.message ?? null, isLoading: false });
      });
  }, []);

  return <StudioContext value={state}>{children}</StudioContext>;
}

export function useStudio() {
  const value = use(StudioContext);
  if (!value) throw new Error('useStudio must be used inside <StudioProvider>');
  return value;
}

export function useStudioId() {
  const { studio } = useStudio();
  if (!studio) throw new Error('No studio loaded');
  return studio.id;
}
````

### `src/lib/supabase.ts`

````ts
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

import { deviceStorage } from './device-storage';
import { createLogger } from './log';

const log = createLogger('supabase');

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  throw new Error('Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in .env.local');
}

function requestPath(input: RequestInfo | URL) {
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const path = href.replace(/^https?:\/\/[^/]+/, '');
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

// Every query, RPC and auth call goes through here, so each one is logged with its timing,
// and a failure shows the database's own message. Auth request bodies hold passwords and are never logged.
const loggingFetch: typeof fetch = async (input, init) => {
  const method = init?.method ?? 'GET';
  const path = requestPath(input);
  const started = Date.now();
  try {
    const response = await fetch(input, init);
    const line = `${method} ${path} → ${response.status} (${Date.now() - started}ms)`;
    if (response.ok) {
      log.debug(line);
    } else {
      log.warn(line, await response.clone().text().catch(() => ''));
      if (init?.body && !path.startsWith('/auth/')) log.debug('Request body:', init.body);
    }
    return response;
  } catch (e) {
    log.error(`${method} ${path} → no response (${Date.now() - started}ms)`, e);
    throw e;
  }
};

export const supabase = createClient(url, key, {
  auth: {
    storage: deviceStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
  global: { fetch: loggingFetch },
});

AppState.addEventListener('change', (state) => {
  log.debug('App state:', state);
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

// The API returns at most 1000 rows per request, so long lists are read page by page.
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const size = 1000;
  const rows: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await page(from, from + size - 1);
    if (error) return { data: null, error };
    const batch = data as T[];
    rows.push(...batch);
    if (batch.length < size) return { data: rows, error: null };
  }
}
````

### `src/lib/theme.tsx`

````tsx
import { DefaultTheme, ThemeProvider as NavigationThemeProvider, type Theme } from 'expo-router';
import { createContext, use, useMemo, useState, type PropsWithChildren } from 'react';
import { StyleSheet, useColorScheme, type ImageStyle, type TextStyle, type ViewStyle } from 'react-native';

import { deviceStorage } from './device-storage';
import type { Tone } from './format';

const palette = {
  black: '#000000',
  silverLight: '#E6E6E8',
  silverMid: '#A8A9AD',
  steel: '#4A4B4F',
  gold: '#D4A62A',
  deepGold: '#A67C1A',
  paleGold: '#F2CE5C',
  white: '#FFFFFF',
};

export type AppTheme = {
  dark: boolean;
  background: string;
  card: string;
  text: string;
  muted: string;
  border: string;
  primary: string;
  onPrimary: string;
  accent: string;
  danger: string;
  chrome: string;
  chromeText: string;
  chromeAccent: string;
  chromeMuted: string;
  tones: Record<Tone, { bg: string; fg: string; border: string }>;
};

// Headers and the tab bar stay black with gold in both themes; only the content area changes.
const chrome = {
  chrome: palette.black,
  chromeText: palette.paleGold,
  chromeAccent: palette.gold,
  chromeMuted: palette.silverMid,
};

const light: AppTheme = {
  dark: false,
  background: palette.silverLight,
  card: palette.white,
  text: palette.black,
  muted: palette.steel,
  border: palette.silverMid,
  primary: palette.black,
  onPrimary: palette.paleGold,
  accent: palette.deepGold,
  // Errors are the one colour outside the palette: they must read as errors.
  danger: '#B3261E',
  ...chrome,
  tones: {
    good: { bg: palette.paleGold, fg: palette.black, border: palette.paleGold },
    warn: { bg: palette.deepGold, fg: palette.black, border: palette.deepGold },
    bad: { bg: palette.steel, fg: palette.white, border: palette.steel },
    info: { bg: palette.silverLight, fg: palette.black, border: palette.silverMid },
    neutral: { bg: 'transparent', fg: palette.steel, border: palette.silverMid },
  },
};

const dark: AppTheme = {
  dark: true,
  background: palette.black,
  card: palette.black,
  text: palette.silverLight,
  muted: palette.silverMid,
  border: palette.steel,
  primary: palette.gold,
  onPrimary: palette.black,
  accent: palette.paleGold,
  danger: '#FF8A80',
  ...chrome,
  tones: {
    good: { bg: palette.gold, fg: palette.black, border: palette.gold },
    warn: { bg: palette.deepGold, fg: palette.black, border: palette.deepGold },
    bad: { bg: palette.steel, fg: palette.white, border: palette.steel },
    info: { bg: palette.silverMid, fg: palette.black, border: palette.silverMid },
    neutral: { bg: 'transparent', fg: palette.silverMid, border: palette.steel },
  },
};

export type ThemeChoice = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'dlegacy.theme';

function readChoice(): ThemeChoice {
  const saved = deviceStorage.getItem(STORAGE_KEY);
  return saved === 'light' || saved === 'dark' ? saved : 'system';
}

type ThemeState = { theme: AppTheme; choice: ThemeChoice; setChoice: (choice: ThemeChoice) => void };

const ThemeContext = createContext<ThemeState | null>(null);

export function AppThemeProvider({ children }: PropsWithChildren) {
  const system = useColorScheme();
  const [choice, setChoiceState] = useState<ThemeChoice>(readChoice);
  const theme = (choice === 'system' ? system === 'dark' : choice === 'dark') ? dark : light;

  const navigationTheme = useMemo<Theme>(
    () => ({
      ...DefaultTheme,
      dark: theme.dark,
      colors: {
        primary: theme.chromeAccent,
        background: theme.background,
        card: theme.chrome,
        text: theme.chromeText,
        border: theme.dark ? theme.border : theme.chrome,
        notification: theme.chromeAccent,
      },
    }),
    [theme],
  );

  function setChoice(next: ThemeChoice) {
    if (next === 'system') deviceStorage.removeItem(STORAGE_KEY);
    else deviceStorage.setItem(STORAGE_KEY, next);
    setChoiceState(next);
  }

  return (
    <ThemeContext value={{ theme, choice, setChoice }}>
      <NavigationThemeProvider value={navigationTheme}>{children}</NavigationThemeProvider>
    </ThemeContext>
  );
}

function useThemeState() {
  const value = use(ThemeContext);
  if (!value) throw new Error('useAppTheme must be used inside <AppThemeProvider>');
  return value;
}

export function useAppTheme() {
  return useThemeState().theme;
}

export function useThemeChoice() {
  const { choice, setChoice } = useThemeState();
  return [choice, setChoice] as const;
}

// React Native no longer exports StyleSheet.NamedStyles, so the same shape is spelled out here.
type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle | ImageStyle };

// Builds a component's styles once per theme instead of once per render.
export function makeStyles<T extends NamedStyles<T>>(factory: (theme: AppTheme) => T & NamedStyles<T>) {
  const cache = new Map<AppTheme, T>();
  return function useStyles(): T {
    const theme = useAppTheme();
    let styles = cache.get(theme);
    if (!styles) {
      styles = StyleSheet.create(factory(theme));
      cache.set(theme, styles);
    }
    return styles;
  };
}
````

### `src/lib/trials.ts`

````ts
import type { Tone } from '@/lib/format';

// Must match trial_overview.stage and the 14-day window in the database.
export type TrialStage = 'no_trial' | 'booked' | 'follow_up' | 'not_converted';

export type TrialRow = {
  lead_id: number;
  full_name: string;
  phone: string;
  email: string | null;
  guardian_name: string | null;
  guardian_phone: string | null;
  guardian2_name: string | null;
  guardian2_phone: string | null;
  source: string | null;
  notes: string | null;
  trial_id: number | null;
  batch_id: number | null;
  batch_name: string | null;
  trial_date: string | null;
  follow_up_ends_on: string | null;
  attendance_status: 'present' | 'absent' | null;
  stage: TrialStage;
};

export const TRIAL_COLUMNS =
  'lead_id, full_name, phone, email, guardian_name, guardian_phone, guardian2_name, guardian2_phone, source, notes, trial_id, batch_id, batch_name, trial_date, follow_up_ends_on, attendance_status, stage';

export const TRIAL_STAGE: Record<TrialStage, { label: string; tone: Tone }> = {
  no_trial: { label: 'No trial booked', tone: 'neutral' },
  booked: { label: 'Trial booked', tone: 'info' },
  follow_up: { label: 'Follow up', tone: 'warn' },
  not_converted: { label: 'Trial Not Converted', tone: 'bad' },
};

// Who can be messaged: the guardians when there are any (slot 1 and 2), otherwise the trial member's own number.
export function reminderOptions(t: TrialRow) {
  if (!t.guardian_phone) return [{ slot: 1, name: t.full_name, phone: t.phone, toGuardian: false }];
  const options = [{ slot: 1, name: t.guardian_name ?? 'Primary guardian', phone: t.guardian_phone, toGuardian: true }];
  if (t.guardian2_phone) options.push({ slot: 2, name: t.guardian2_name ?? 'Secondary guardian', phone: t.guardian2_phone, toGuardian: true });
  return options;
}

export function reminderMessage(t: TrialRow, studioName: string, to: { name: string; toGuardian: boolean }) {
  const batch = t.batch_name ?? 'a class';
  return to.toGuardian
    ? `Hi ${to.name}, thank you for bringing ${t.full_name} to try ${batch} at ${studioName}. Would you like to enrol? Reply or call us to enrol.`
    : `Hi ${t.full_name}, thank you for trying ${batch} at ${studioName}. Would you like to join? Reply or call us to enrol.`;
}

// wa.me takes the number as digits only, with the country code and no "+".
export function whatsappUrl(phone: string, message: string) {
  return `https://wa.me/${phone.replace(/^\+/, '')}?text=${encodeURIComponent(message)}`;
}

// Converting cancels a trial that is still to come and unmarked (the database does the same).
export function hasUpcomingTrial(t: TrialRow, today: string) {
  return t.trial_date !== null && t.trial_date >= today && t.attendance_status === null;
}
````

### `src/lib/use-load.ts`

````ts
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

type Result<T> = { data: T | null; error: { message: string } | null };

// Pass a module-level fetch function so its identity is stable; data reloads whenever the screen gains focus.
export function useLoad<A, T>(fetcher: (arg: A) => PromiseLike<Result<T>>, arg: A) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const reload = useCallback(async () => {
    setIsLoading(true);
    const result = await fetcher(arg);
    setError(result.error?.message ?? null);
    setData(result.data);
    setIsLoading(false);
  }, [fetcher, arg]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { data, error, isLoading, reload };
}
````

### `supabase/migrations/20261001000000_initial_schema.sql`

````sql
-- Dance studio management: initial schema.
-- Money is stored as whole rupees (no paise). Dates are calendar dates in the studio's timezone.
-- Keys are auto-increment bigints; only login users (Supabase Auth) are UUIDs.
-- Students also get a per-studio student_number (1, 2, 3...) for the owner to see and quote.

-- Internal helpers live here: the API only exposes the public schema, so these can't be called as RPCs.
create schema if not exists private;

-- =====================================================================
-- Studios and access
-- =====================================================================

create table public.studios (
  id                    bigint generated always as identity primary key,
  name                  text not null check (length(trim(name)) > 0),
  timezone              text not null default 'Asia/Kolkata',
  currency              text not null default 'INR',
  expiring_soon_days    integer not null default 7 check (expiring_soon_days between 1 and 60),
  recently_expired_days integer not null default 7 check (recently_expired_days between 1 and 90),
  created_at            timestamptz not null default now()
);

create table public.studio_members (
  studio_id  bigint not null references public.studios (id),
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (studio_id, user_id)
);

create function private.is_studio_member(p_studio_id bigint)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.studio_members m
    where m.studio_id = p_studio_id and m.user_id = auth.uid()
  );
$$;

-- Same error for "missing" and "not yours" so ids from other studios can't be probed.
create function private.assert_studio_member(p_studio_id bigint)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_studio_id is null or not private.is_studio_member(p_studio_id) then
    raise exception 'not found or not authorised' using errcode = '42501';
  end if;
end;
$$;

-- auth.uid() is null only for admin contexts (SQL editor, service role).
create function private.studio_today(p_studio_id bigint)
returns date
language sql stable security definer set search_path = ''
as $$
  select (now() at time zone s.timezone)::date
  from public.studios s
  where s.id = p_studio_id and (auth.uid() is null or private.is_studio_member(p_studio_id));
$$;

-- =====================================================================
-- Master data
-- =====================================================================

create table public.instructors (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null references public.studios (id),
  full_name  text not null check (length(trim(full_name)) > 0),
  phone      text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  unique (studio_id, id)
);

create table public.durations (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null references public.studios (id),
  days       integer not null check (days between 1 and 1095),
  label      text not null check (length(trim(label)) > 0),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  unique (studio_id, days),
  unique (studio_id, id)
);

create table public.batches (
  id            bigint generated always as identity primary key,
  studio_id     bigint not null references public.studios (id),
  name          text not null check (length(trim(name)) > 0),
  dance_style   text,
  level         text,
  instructor_id bigint,
  location      text,
  capacity      integer check (capacity > 0),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (studio_id, id),
  foreign key (studio_id, instructor_id) references public.instructors (studio_id, id)
);
create unique index batches_name_uq on public.batches (studio_id, lower(name));

create table public.batch_schedules (
  id          bigint generated always as identity primary key,
  studio_id   bigint not null,
  batch_id    bigint not null,
  day_of_week smallint not null check (day_of_week between 1 and 7), -- ISO: 1 = Monday
  start_time  time not null,
  end_time    time not null,
  check (end_time > start_time),
  unique (batch_id, day_of_week),
  foreign key (studio_id, batch_id) references public.batches (studio_id, id)
);

create table public.batch_prices (
  id           bigint generated always as identity primary key,
  studio_id    bigint not null,
  batch_id     bigint not null,
  duration_id  bigint not null,
  price_rupees integer not null check (price_rupees > 0),
  created_at   timestamptz not null default now(),
  unique (batch_id, duration_id),
  foreign key (studio_id, batch_id) references public.batches (studio_id, id),
  foreign key (studio_id, duration_id) references public.durations (studio_id, id)
);

create table public.combos (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null references public.studios (id),
  name       text not null check (length(trim(name)) > 0),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  unique (studio_id, id)
);
create unique index combos_name_uq on public.combos (studio_id, lower(name));

create table public.combo_batches (
  studio_id bigint not null,
  combo_id  bigint not null,
  batch_id  bigint not null,
  primary key (combo_id, batch_id),
  foreign key (studio_id, combo_id) references public.combos (studio_id, id),
  foreign key (studio_id, batch_id) references public.batches (studio_id, id)
);

create table public.combo_prices (
  id           bigint generated always as identity primary key,
  studio_id    bigint not null,
  combo_id     bigint not null,
  duration_id  bigint not null,
  price_rupees integer not null check (price_rupees > 0),
  created_at   timestamptz not null default now(),
  unique (combo_id, duration_id),
  foreign key (studio_id, combo_id) references public.combos (studio_id, id),
  foreign key (studio_id, duration_id) references public.durations (studio_id, id)
);

-- =====================================================================
-- People
-- =====================================================================

-- Gapless per-studio counter: the row lock makes concurrent inserts wait, and a failed insert rolls it back.
create table public.student_number_counters (
  studio_id  bigint primary key references public.studios (id),
  last_value integer not null check (last_value >= 0)
);

-- id is internal; student_number is what the owner sees (1, 2, 3... in each studio, no gaps).
create table public.students (
  id                      bigint generated always as identity primary key,
  studio_id               bigint not null references public.studios (id),
  student_number          integer not null check (student_number > 0),
  full_name               text not null check (length(trim(full_name)) > 0),
  phone                   text check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email                   text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  date_of_birth           date not null check (date_of_birth > date '1900-01-01'),
  guardian_name           text,
  guardian_phone          text check (guardian_phone ~ '^\+[1-9][0-9]{7,14}$'),
  emergency_contact_name  text,
  emergency_contact_phone text check (emergency_contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  photo_path              text,
  source                  text,
  notes                   text,
  joined_on               date not null,
  archived_at             timestamptz,
  created_at              timestamptz not null default now(),
  check ((guardian_name is null) = (guardian_phone is null)),
  -- Children often have no phone of their own; reminders then go to the guardian.
  check (phone is not null or guardian_phone is not null),
  unique (studio_id, id),
  unique (studio_id, student_number)
);
-- Not unique: siblings may share a parent's number (the app warns instead).
create index students_phone_idx on public.students (studio_id, phone);
create index students_guardian_phone_idx on public.students (studio_id, guardian_phone);

create table public.enrollments (
  id          bigint generated always as identity primary key,
  studio_id   bigint not null,
  student_id  bigint not null,
  batch_id    bigint not null,
  enrolled_on date not null,
  ended_on    date,
  created_at  timestamptz not null default now(),
  check (ended_on is null or ended_on >= enrolled_on),
  unique (studio_id, id),
  foreign key (studio_id, student_id) references public.students (studio_id, id),
  foreign key (studio_id, batch_id) references public.batches (studio_id, id)
);
create unique index enrollments_one_open_uq on public.enrollments (student_id, batch_id) where ended_on is null;
create index enrollments_batch_idx on public.enrollments (batch_id);

create table public.leads (
  id                   bigint generated always as identity primary key,
  studio_id            bigint not null references public.studios (id),
  full_name            text not null check (length(trim(full_name)) > 0),
  phone                text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  email                text check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  age                  smallint check (age between 1 and 120),
  interested_style     text,
  source               text,
  notes                text,
  status               text not null default 'new' check (status in (
                         'new', 'contacted', 'trial_scheduled', 'trial_attended', 'follow_up',
                         'converted', 'not_interested', 'no_response')),
  next_follow_up_on    date,
  converted_student_id bigint,
  created_at           timestamptz not null default now(),
  check ((status = 'converted') = (converted_student_id is not null)),
  unique (studio_id, id),
  foreign key (studio_id, converted_student_id) references public.students (studio_id, id)
);

create table public.trials (
  id           bigint generated always as identity primary key,
  studio_id    bigint not null,
  lead_id      bigint not null,
  batch_id     bigint not null,
  trial_date   date not null,
  is_cancelled boolean not null default false,
  notes        text,
  created_at   timestamptz not null default now(),
  unique (lead_id, batch_id, trial_date),
  unique (studio_id, id),
  foreign key (studio_id, lead_id) references public.leads (studio_id, id),
  foreign key (studio_id, batch_id) references public.batches (studio_id, id)
);
create index trials_batch_date_idx on public.trials (batch_id, trial_date);

-- =====================================================================
-- Memberships and payments
-- =====================================================================

-- Each membership keeps its own "bill": price and discount are copied at creation and never change.
create table public.memberships (
  id               bigint generated always as identity primary key,
  studio_id        bigint not null,
  student_id       bigint not null,
  combo_id         bigint,
  duration_days    integer not null check (duration_days > 0),
  list_price_rupees integer not null check (list_price_rupees > 0),
  discount_rupees   integer not null default 0 check (discount_rupees >= 0),
  amount_due_rupees integer generated always as (list_price_rupees - discount_rupees) stored,
  lifecycle        text not null check (lifecycle in ('pending_activation', 'activated', 'cancelled')),
  start_date       date,
  end_date         date generated always as (start_date + (duration_days - 1)) stored,
  cancelled_at     timestamptz,
  cancel_reason    text,
  created_at       timestamptz not null default now(),
  created_by       uuid,
  check (discount_rupees < list_price_rupees),
  check (
       (lifecycle = 'pending_activation' and start_date is null     and cancelled_at is null)
    or (lifecycle = 'activated'          and start_date is not null and cancelled_at is null)
    or (lifecycle = 'cancelled'          and cancelled_at is not null and coalesce(length(trim(cancel_reason)), 0) > 0)
  ),
  unique (studio_id, id),
  foreign key (studio_id, student_id) references public.students (studio_id, id),
  foreign key (studio_id, combo_id) references public.combos (studio_id, id)
);
create index memberships_student_idx on public.memberships (student_id);
create index memberships_end_date_idx on public.memberships (studio_id, end_date);

-- Which batches a membership covers, frozen at creation (a later combo edit doesn't rewrite history).
create table public.membership_batches (
  studio_id     bigint not null,
  membership_id bigint not null,
  batch_id      bigint not null,
  primary key (membership_id, batch_id),
  foreign key (studio_id, membership_id) references public.memberships (studio_id, id),
  foreign key (studio_id, batch_id) references public.batches (studio_id, id)
);
create index membership_batches_batch_idx on public.membership_batches (batch_id);

create table public.payments (
  id            bigint generated always as identity primary key,
  studio_id     bigint not null,
  membership_id bigint not null,
  amount_rupees integer not null check (amount_rupees > 0),
  paid_on       date not null,
  method        text not null check (method in ('upi', 'cash', 'bank_transfer', 'card', 'other')),
  reference     text,
  notes         text,
  created_at    timestamptz not null default now(),
  created_by    uuid,
  voided_at     timestamptz,
  voided_by     uuid,
  void_reason   text,
  check ((voided_at is null) = (void_reason is null)),
  check (void_reason is null or length(trim(void_reason)) > 0),
  unique (studio_id, id),
  foreign key (studio_id, membership_id) references public.memberships (studio_id, id)
);
create index payments_membership_idx on public.payments (membership_id);
create index payments_paid_on_idx on public.payments (studio_id, paid_on);

-- =====================================================================
-- Attendance
-- =====================================================================

create table public.class_sessions (
  id           bigint generated always as identity primary key,
  studio_id    bigint not null,
  batch_id     bigint not null,
  session_date date not null,
  created_at   timestamptz not null default now(),
  created_by   uuid,
  unique (batch_id, session_date),
  unique (studio_id, id),
  foreign key (studio_id, batch_id) references public.batches (studio_id, id)
);

create table public.attendance (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null,
  session_id bigint not null,
  student_id bigint,
  trial_id   bigint,
  status     text not null check (status in ('present', 'absent')),
  marked_at  timestamptz not null default now(),
  marked_by  uuid,
  check (num_nonnulls(student_id, trial_id) = 1),
  unique (session_id, student_id),
  unique (session_id, trial_id),
  foreign key (studio_id, session_id) references public.class_sessions (studio_id, id),
  foreign key (studio_id, student_id) references public.students (studio_id, id),
  foreign key (studio_id, trial_id) references public.trials (studio_id, id)
);
create index attendance_student_idx on public.attendance (student_id);

-- =====================================================================
-- Reminders and audit
-- =====================================================================

create table public.reminder_logs (
  id            bigint generated always as identity primary key,
  studio_id     bigint not null,
  membership_id bigint not null,
  recipient     text not null check (recipient in ('guardian', 'student')),
  phone         text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  message       text not null check (length(trim(message)) > 0),
  reminder_kind text not null check (reminder_kind in ('expiring_soon', 'expires_today', 'recently_expired', 'expired', 'balance_due')),
  -- iOS reports sent/cancelled itself; Android reports nothing, so the owner confirms.
  outcome       text not null check (outcome in (
                  'sent_reported_by_phone', 'cancelled_reported_by_phone',
                  'owner_confirmed_sent', 'owner_confirmed_not_sent')),
  platform      text not null check (platform in ('ios', 'android')),
  created_at    timestamptz not null default now(),
  created_by    uuid not null default auth.uid(),
  foreign key (studio_id, membership_id) references public.memberships (studio_id, id)
);
create index reminder_logs_membership_idx on public.reminder_logs (membership_id, created_at desc);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  studio_id  bigint,
  table_name text not null,
  row_id     bigint,
  action     text not null,
  old_row    jsonb,
  new_row    jsonb,
  reason     text,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index audit_log_studio_idx on public.audit_log (studio_id, changed_at desc);

-- =====================================================================
-- Triggers
-- =====================================================================

create function public.tg_default_studio_today()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_column text := tg_argv[0];
begin
  if to_jsonb(new) ->> v_column is null then
    new := jsonb_populate_record(new, jsonb_build_object(v_column, private.studio_today(new.studio_id)));
  end if;
  return new;
end;
$$;

create trigger students_default_joined_on before insert on public.students
  for each row execute function public.tg_default_studio_today('joined_on');
create trigger enrollments_default_enrolled_on before insert on public.enrollments
  for each row execute function public.tg_default_studio_today('enrolled_on');

-- An invalid timezone would break every "today" calculation.
create function public.tg_studios_validate()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  perform now() at time zone new.timezone;
  return new;
end;
$$;

create trigger studios_validate before insert or update on public.studios
  for each row execute function public.tg_studios_validate();

create function public.tg_students_assign_number()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.student_number is not null then
    raise exception 'student number is assigned automatically';
  end if;
  insert into public.student_number_counters as c (studio_id, last_value)
  values (new.studio_id, 1)
  on conflict (studio_id) do update set last_value = c.last_value + 1
  returning c.last_value into new.student_number;
  return new;
end;
$$;

create trigger students_assign_number before insert on public.students
  for each row execute function public.tg_students_assign_number();

create function public.tg_students_validate()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.student_number is distinct from old.student_number then
    raise exception 'student number cannot be changed';
  end if;
  if tg_op = 'UPDATE' and new.studio_id is distinct from old.studio_id then
    raise exception 'a student cannot be moved to another studio';
  end if;
  if new.date_of_birth > private.studio_today(new.studio_id) then
    raise exception 'date of birth cannot be in the future';
  end if;
  return new;
end;
$$;

create trigger students_validate before insert or update on public.students
  for each row execute function public.tg_students_validate();

create function public.tg_students_archive()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.archived_at is null and new.archived_at is not null then
    update public.enrollments e
    set ended_on = greatest(e.enrolled_on, private.studio_today(new.studio_id))
    where e.student_id = new.id and e.ended_on is null;
  end if;
  return null;
end;
$$;

create trigger students_archive_end_enrollments after update of archived_at on public.students
  for each row execute function public.tg_students_archive();

-- A student can't hold two activated memberships covering the same batch on overlapping dates.
-- Deferred to commit so it sees the membership's batches, which are inserted after the membership row.
create function public.tg_memberships_no_overlap()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_id       bigint := coalesce((to_jsonb(new) ->> 'membership_id')::bigint, (to_jsonb(new) ->> 'id')::bigint);
  v_student  bigint;
  v_conflict bigint;
begin
  select m.student_id into v_student from public.memberships m where m.id = v_id;
  -- Serialises concurrent transactions for the same student so both can't pass the check.
  perform 1 from public.students s where s.id = v_student for update;

  select o.id into v_conflict
  from public.memberships m
  join public.membership_batches mb on mb.membership_id = m.id
  join public.membership_batches ob on ob.batch_id = mb.batch_id and ob.membership_id <> m.id
  join public.memberships o on o.id = ob.membership_id
  where m.id = v_id
    and m.lifecycle = 'activated' and o.lifecycle = 'activated'
    and o.student_id = m.student_id
    and daterange(m.start_date, m.end_date, '[]') && daterange(o.start_date, o.end_date, '[]')
  limit 1;

  if v_conflict is not null then
    raise exception 'this student already has a membership for the same batch on overlapping dates'
      using errcode = '23P01';
  end if;
  return null;
end;
$$;

create constraint trigger memberships_no_overlap after insert or update on public.memberships
  deferrable initially deferred for each row execute function public.tg_memberships_no_overlap();
create constraint trigger membership_batches_no_overlap after insert on public.membership_batches
  deferrable initially deferred for each row execute function public.tg_memberships_no_overlap();

create function public.tg_block_delete()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception '% rows cannot be deleted', tg_table_name;
end;
$$;

create function public.tg_block_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  raise exception '% rows cannot be changed', tg_table_name;
end;
$$;

create function public.tg_payments_before_insert()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_due       integer;
  v_lifecycle text;
  v_paid      integer;
begin
  -- Row lock serialises concurrent payments for the same membership.
  select m.amount_due_rupees, m.lifecycle into v_due, v_lifecycle
  from public.memberships m
  where m.id = new.membership_id and m.studio_id = new.studio_id
  for update;

  if v_lifecycle is null then
    raise exception 'membership not found';
  end if;
  if v_lifecycle = 'cancelled' then
    raise exception 'cannot add a payment to a cancelled membership';
  end if;
  if new.voided_at is not null then
    raise exception 'a new payment cannot be voided';
  end if;

  new.paid_on := coalesce(new.paid_on, private.studio_today(new.studio_id));
  if new.paid_on > private.studio_today(new.studio_id) then
    raise exception 'payment date cannot be in the future';
  end if;

  select coalesce(sum(p.amount_rupees), 0) into v_paid
  from public.payments p
  where p.membership_id = new.membership_id and p.voided_at is null;

  if v_paid + new.amount_rupees > v_due then
    raise exception 'payment exceeds the outstanding amount (Rs % outstanding)', v_due - v_paid;
  end if;
  return new;
end;
$$;

create function public.tg_payments_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.studio_id, new.membership_id, new.amount_rupees, new.paid_on, new.method,
      new.reference, new.notes, new.created_at, new.created_by)
     is distinct from
     (old.id, old.studio_id, old.membership_id, old.amount_rupees, old.paid_on, old.method,
      old.reference, old.notes, old.created_at, old.created_by) then
    raise exception 'payments cannot be edited; void it and record a new one';
  end if;
  if old.voided_at is not null then
    raise exception 'payment is already voided';
  end if;
  if new.voided_at is null then
    raise exception 'the only allowed change to a payment is voiding it';
  end if;
  return new;
end;
$$;

create function public.tg_memberships_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.studio_id, new.student_id, new.combo_id, new.duration_days,
      new.list_price_rupees, new.discount_rupees, new.created_at, new.created_by)
     is distinct from
     (old.id, old.studio_id, old.student_id, old.combo_id, old.duration_days,
      old.list_price_rupees, old.discount_rupees, old.created_at, old.created_by) then
    raise exception 'membership price and terms cannot be changed; cancel it and create a new one';
  end if;
  if old.lifecycle = 'cancelled' then
    raise exception 'membership is cancelled';
  end if;
  if old.lifecycle = 'activated' and new.lifecycle = 'pending_activation' then
    raise exception 'an activated membership cannot go back to awaiting activation';
  end if;
  if old.start_date is not null and new.start_date is distinct from old.start_date
     and coalesce(current_setting('app.change_reason', true), '') = '' then
    raise exception 'a reason is required to change the start date';
  end if;
  return new;
end;
$$;

create trigger payments_before_insert before insert on public.payments
  for each row execute function public.tg_payments_before_insert();
create trigger payments_before_update before update on public.payments
  for each row execute function public.tg_payments_before_update();
create trigger memberships_before_update before update on public.memberships
  for each row execute function public.tg_memberships_before_update();
create trigger membership_batches_no_update before update on public.membership_batches
  for each row execute function public.tg_block_update();
create trigger audit_log_no_update before update on public.audit_log
  for each row execute function public.tg_block_update();

-- Financial history can't be deleted by anyone, including the service role.
create trigger payments_no_delete before delete on public.payments
  for each row execute function public.tg_block_delete();
create trigger memberships_no_delete before delete on public.memberships
  for each row execute function public.tg_block_delete();
create trigger membership_batches_no_delete before delete on public.membership_batches
  for each row execute function public.tg_block_delete();
create trigger audit_log_no_delete before delete on public.audit_log
  for each row execute function public.tg_block_delete();

create function public.tg_audit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  v_row jsonb := coalesce(v_new, v_old);
begin
  insert into public.audit_log (studio_id, table_name, row_id, action, old_row, new_row, reason, changed_by)
  values (
    case when tg_table_name = 'studios' then (v_row ->> 'id')::bigint else (v_row ->> 'studio_id')::bigint end,
    tg_table_name,
    (v_row ->> 'id')::bigint,
    lower(tg_op),
    v_old,
    v_new,
    nullif(current_setting('app.change_reason', true), ''),
    auth.uid()
  );
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'studios', 'studio_members', 'instructors', 'durations', 'batches', 'batch_schedules', 'batch_prices',
    'combos', 'combo_batches', 'combo_prices', 'students', 'enrollments', 'leads', 'trials',
    'memberships', 'membership_batches', 'payments', 'class_sessions', 'attendance', 'reminder_logs'
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.tg_audit()',
      t || '_audit', t);
  end loop;
end;
$$;

-- =====================================================================
-- Views (security_invoker so row-level security applies to the caller)
-- =====================================================================

create view public.membership_overview with (security_invoker = true) as
with paid as (
  select p.membership_id, sum(p.amount_rupees)::integer as paid_rupees
  from public.payments p
  where p.voided_at is null
  group by p.membership_id
)
select
  m.id,
  m.studio_id,
  m.student_id,
  m.combo_id,
  m.duration_days,
  m.list_price_rupees,
  m.discount_rupees,
  m.amount_due_rupees,
  coalesce(pd.paid_rupees, 0)                       as paid_rupees,
  m.amount_due_rupees - coalesce(pd.paid_rupees, 0) as outstanding_rupees,
  m.lifecycle,
  m.start_date,
  m.end_date,
  case when m.end_date >= t.today then m.end_date - t.today end as days_left,
  case
    when m.lifecycle = 'cancelled'                                          then 'cancelled'
    when m.lifecycle = 'pending_activation'                                 then 'awaiting_activation'
    when m.start_date > t.today                                             then 'upcoming'
    when m.end_date = t.today                                               then 'expires_today'
    when m.end_date > t.today and m.end_date - t.today <= s.expiring_soon_days then 'expiring_soon'
    when m.end_date > t.today                                               then 'active'
    when t.today - m.end_date <= s.recently_expired_days                    then 'recently_expired'
    else 'expired'
  end as status,
  m.created_at
from public.memberships m
join public.studios s on s.id = m.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join paid pd on pd.membership_id = m.id;

create view public.student_overview with (security_invoker = true) as
select
  st.id,
  st.studio_id,
  st.student_number,
  st.full_name,
  st.phone,
  st.email,
  st.guardian_name,
  st.guardian_phone,
  st.date_of_birth,
  extract(year from age(t.today, st.date_of_birth))::integer as age_years,
  st.joined_on,
  st.archived_at,
  case
    when st.archived_at is not null                                         then 'archived'
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then 'active'
    when bool_or(mo.status = 'awaiting_activation')                         then 'awaiting_activation'
    when bool_or(mo.status = 'upcoming')                                    then 'upcoming'
    when bool_or(mo.status = 'recently_expired')                            then 'recently_expired'
    when bool_or(mo.status = 'expired')                                     then 'inactive'
    else 'new'
  end as status,
  coalesce(sum(mo.outstanding_rupees) filter (where mo.status <> 'cancelled'), 0)::integer as outstanding_rupees,
  max(mo.end_date) filter (where mo.status <> 'cancelled') as latest_end_date
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today;

create view public.batch_overview with (security_invoker = true) as
select
  b.id,
  b.studio_id,
  b.name,
  b.dance_style,
  b.level,
  b.instructor_id,
  b.capacity,
  b.is_active,
  count(e.id)::integer as enrolled_count,
  (b.capacity is not null and count(e.id) >= b.capacity) as is_full
from public.batches b
left join public.enrollments e on e.batch_id = b.id and e.ended_on is null
group by b.id;

create view public.todays_classes with (security_invoker = true) as
select
  b.id            as batch_id,
  b.studio_id,
  b.name          as batch_name,
  bs.start_time,
  bs.end_time,
  t.today         as session_date,
  cs.id           as session_id,
  (cs.id is not null) as attendance_taken
from public.batches b
join public.studios s on s.id = b.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
join public.batch_schedules bs on bs.batch_id = b.id and bs.day_of_week = extract(isodow from t.today)
left join public.class_sessions cs on cs.batch_id = b.id and cs.session_date = t.today
where b.is_active;

-- =====================================================================
-- Write functions (the only way to change memberships, payments and attendance)
-- =====================================================================

create function public.create_membership(
  p_student_id      bigint,
  p_duration_id     bigint,
  p_payment_rupees  integer,
  p_payment_method  text,
  p_batch_id        bigint  default null,
  p_combo_id        bigint  default null,
  p_discount_rupees integer default 0,
  p_paid_on         date    default null,
  p_activate        boolean default true,
  p_start_date      date    default null,
  p_reference       text    default null,
  p_notes           text    default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id     bigint;
  v_days          integer;
  v_price         integer;
  v_due           integer;
  v_batch_ids     bigint[];
  v_membership_id bigint;
begin
  select s.studio_id into v_studio_id
  from public.students s
  where s.id = p_student_id and s.archived_at is null;
  perform private.assert_studio_member(v_studio_id);

  if (p_batch_id is null) = (p_combo_id is null) then
    raise exception 'choose exactly one of a batch or a combo';
  end if;
  if p_activate is null then
    raise exception 'activate must be true or false';
  end if;

  select d.days into v_days
  from public.durations d
  where d.id = p_duration_id and d.studio_id = v_studio_id and d.is_active;
  if v_days is null then
    raise exception 'duration not found';
  end if;

  if p_batch_id is not null then
    select bp.price_rupees into v_price
    from public.batch_prices bp
    join public.batches b on b.id = bp.batch_id
    where bp.batch_id = p_batch_id and bp.duration_id = p_duration_id
      and b.studio_id = v_studio_id and b.is_active;
    v_batch_ids := array[p_batch_id];
  else
    select cp.price_rupees into v_price
    from public.combo_prices cp
    join public.combos c on c.id = cp.combo_id
    where cp.combo_id = p_combo_id and cp.duration_id = p_duration_id
      and c.studio_id = v_studio_id and c.is_active;
    select array_agg(cb.batch_id) into v_batch_ids
    from public.combo_batches cb
    where cb.combo_id = p_combo_id;
    if exists (
      select 1 from public.combo_batches cb
      join public.batches b on b.id = cb.batch_id
      where cb.combo_id = p_combo_id and not b.is_active) then
      raise exception 'the combo includes an inactive batch';
    end if;
  end if;

  if v_price is null then
    raise exception 'no price is set for this batch/combo and duration';
  end if;
  if coalesce(cardinality(v_batch_ids), 0) = 0 then
    raise exception 'the combo has no batches';
  end if;
  if p_discount_rupees is null or p_discount_rupees < 0 or p_discount_rupees >= v_price then
    raise exception 'discount must be 0 or more and less than the price';
  end if;

  v_due := v_price - p_discount_rupees;
  if p_payment_rupees is null or p_payment_rupees <= 0 or p_payment_rupees > v_due then
    raise exception 'payment must be more than 0 and at most the amount due (Rs %)', v_due;
  end if;
  if p_payment_rupees = v_due and not p_activate then
    raise exception 'a fully paid membership is always activated';
  end if;
  if p_activate and p_start_date is null then
    raise exception 'a start date is required';
  end if;
  if not p_activate and p_start_date is not null then
    raise exception 'the start date is set when the membership is activated';
  end if;

  perform set_config('app.change_reason', 'membership created', true);

  insert into public.memberships (
    studio_id, student_id, combo_id, duration_days, list_price_rupees, discount_rupees,
    lifecycle, start_date, created_by)
  values (
    v_studio_id, p_student_id, p_combo_id, v_days, v_price, p_discount_rupees,
    case when p_activate then 'activated' else 'pending_activation' end, p_start_date, auth.uid())
  returning id into v_membership_id;

  insert into public.membership_batches (studio_id, membership_id, batch_id)
  select v_studio_id, v_membership_id, b.batch_id
  from unnest(v_batch_ids) as b(batch_id);

  insert into public.enrollments (studio_id, student_id, batch_id, enrolled_on)
  select v_studio_id, p_student_id, b.batch_id, coalesce(p_start_date, private.studio_today(v_studio_id))
  from unnest(v_batch_ids) as b(batch_id)
  where not exists (
    select 1 from public.enrollments e
    where e.student_id = p_student_id and e.batch_id = b.batch_id and e.ended_on is null);

  insert into public.payments (studio_id, membership_id, amount_rupees, paid_on, method, reference, notes, created_by)
  values (v_studio_id, v_membership_id, p_payment_rupees, p_paid_on, p_payment_method, p_reference, p_notes, auth.uid());

  return v_membership_id;
end;
$$;

create function public.record_payment(
  p_membership_id       bigint,
  p_amount_rupees       integer,
  p_method              text,
  p_paid_on             date default null,
  p_reference           text default null,
  p_notes               text default null,
  p_activate_start_date date default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m           public.memberships%rowtype;
  v_payment_id  bigint;
  v_outstanding integer;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);

  if p_activate_start_date is not null and v_m.lifecycle <> 'pending_activation' then
    raise exception 'membership is not awaiting activation';
  end if;

  perform set_config('app.change_reason', 'payment recorded', true);
  insert into public.payments (studio_id, membership_id, amount_rupees, paid_on, method, reference, notes, created_by)
  values (v_m.studio_id, p_membership_id, p_amount_rupees, p_paid_on, p_method, p_reference, p_notes, auth.uid())
  returning id into v_payment_id;

  select v_m.amount_due_rupees - coalesce(sum(p.amount_rupees), 0)::integer into v_outstanding
  from public.payments p
  where p.membership_id = p_membership_id and p.voided_at is null;

  if p_activate_start_date is not null then
    perform set_config('app.change_reason', 'activated with payment', true);
    update public.memberships
    set lifecycle = 'activated', start_date = p_activate_start_date
    where id = p_membership_id;
    v_m.lifecycle := 'activated';
  end if;

  return jsonb_build_object(
    'payment_id', v_payment_id,
    'outstanding_rupees', v_outstanding,
    'lifecycle', v_m.lifecycle,
    'needs_activation', v_m.lifecycle = 'pending_activation' and v_outstanding = 0);
end;
$$;

create function public.activate_membership(p_membership_id bigint, p_start_date date)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);

  if v_m.lifecycle <> 'pending_activation' then
    raise exception 'membership is not awaiting activation';
  end if;
  if p_start_date is null then
    raise exception 'a start date is required';
  end if;

  perform set_config('app.change_reason', 'membership activated', true);
  update public.memberships
  set lifecycle = 'activated', start_date = p_start_date
  where id = p_membership_id;
end;
$$;

create function public.correct_membership_start_date(p_membership_id bigint, p_start_date date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);

  if v_m.lifecycle <> 'activated' then
    raise exception 'only an activated membership can have its start date corrected';
  end if;
  if p_start_date is null then
    raise exception 'a start date is required';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.memberships set start_date = p_start_date where id = p_membership_id;
end;
$$;

create function public.cancel_membership(p_membership_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);

  if v_m.lifecycle = 'cancelled' then
    raise exception 'membership is already cancelled';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = 'membership cancelled: ' || trim(p_reason)
  where membership_id = p_membership_id and voided_at is null;

  update public.memberships
  set lifecycle = 'cancelled', cancelled_at = now(), cancel_reason = trim(p_reason)
  where id = p_membership_id;
end;
$$;

create function public.void_payment(p_payment_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_p public.payments%rowtype;
begin
  select * into v_p from public.payments p where p.id = p_payment_id for update;
  perform private.assert_studio_member(v_p.studio_id);

  if v_p.voided_at is not null then
    raise exception 'payment is already voided';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
  where id = p_payment_id;
end;
$$;

-- p_entries: [{"student_id": "...", "status": "present"}, {"trial_id": "...", "status": "absent"}]
create function public.mark_attendance(p_batch_id bigint, p_session_date date, p_entries jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id  bigint;
  v_session_id bigint;
  v_invalid    integer;
begin
  select b.studio_id into v_studio_id from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_studio_id);

  if p_session_date is null or p_session_date > private.studio_today(v_studio_id) then
    raise exception 'attendance cannot be marked for a future date';
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'entries must be a non-empty array';
  end if;

  select count(*) into v_invalid
  from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint, status text)
  where num_nonnulls(e.student_id, e.trial_id) <> 1
     or e.status is null or e.status not in ('present', 'absent')
     or (e.student_id is not null and not exists (
           select 1 from public.enrollments en
           where en.student_id = e.student_id and en.batch_id = p_batch_id
             and en.enrolled_on <= p_session_date
             and (en.ended_on is null or en.ended_on >= p_session_date)))
     or (e.trial_id is not null and not exists (
           select 1 from public.trials tr
           where tr.id = e.trial_id and tr.batch_id = p_batch_id
             and tr.trial_date = p_session_date and not tr.is_cancelled));
  if v_invalid > 0 then
    raise exception '% attendance entries are invalid (not enrolled on that date, wrong trial, or bad status)', v_invalid;
  end if;

  -- Students and trials are checked separately: student #1 and trial #1 are different people.
  if (select count(e.student_id) <> count(distinct e.student_id) or count(e.trial_id) <> count(distinct e.trial_id)
      from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint)) then
    raise exception 'each student or trial can appear only once';
  end if;

  perform set_config('app.change_reason', 'attendance marked', true);

  insert into public.class_sessions (studio_id, batch_id, session_date, created_by)
  values (v_studio_id, p_batch_id, p_session_date, auth.uid())
  on conflict (batch_id, session_date) do nothing;

  select cs.id into v_session_id
  from public.class_sessions cs
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date;

  insert into public.attendance (studio_id, session_id, student_id, status, marked_by)
  select v_studio_id, v_session_id, e.student_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(student_id bigint, status text)
  where e.student_id is not null
  on conflict (session_id, student_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  insert into public.attendance (studio_id, session_id, trial_id, status, marked_by)
  select v_studio_id, v_session_id, e.trial_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  where e.trial_id is not null
  on conflict (session_id, trial_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  -- Attending a trial moves the lead forward so the follow-up becomes due.
  update public.leads l
  set status = 'trial_attended'
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  join public.trials tr on tr.id = e.trial_id
  where e.status = 'present' and l.id = tr.lead_id
    and l.status in ('new', 'contacted', 'trial_scheduled');

  return v_session_id;
end;
$$;

-- Same enrollment/trial rules as mark_attendance, so the list shown always matches what can be saved.
create function public.attendance_roster(p_batch_id bigint, p_session_date date)
returns table (student_id bigint, student_number integer, trial_id bigint, full_name text, is_trial boolean, attendance_status text)
language sql stable security invoker set search_path = ''
as $$
  select en.student_id, st.student_number, null::bigint, st.full_name, false, a.status
  from public.enrollments en
  join public.students st on st.id = en.student_id
  left join public.class_sessions cs on cs.batch_id = en.batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = en.student_id
  where en.batch_id = p_batch_id
    and en.enrolled_on <= p_session_date
    and (en.ended_on is null or en.ended_on >= p_session_date)
  union all
  select null::bigint, null::integer, tr.id, l.full_name, true, a.status
  from public.trials tr
  join public.leads l on l.id = tr.lead_id
  left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
  where tr.batch_id = p_batch_id and tr.trial_date = p_session_date and not tr.is_cancelled
  order by 5, 4;
$$;

-- The app passes the lead's phone as either the student's or the guardian's number.
create function public.convert_lead_to_student(
  p_lead_id        bigint,
  p_date_of_birth  date,
  p_phone          text default null,
  p_guardian_name  text default null,
  p_guardian_phone text default null,
  p_full_name      text default null,
  p_email          text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead       public.leads%rowtype;
  v_student_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_studio_member(v_lead.studio_id);

  if v_lead.status = 'converted' then
    raise exception 'lead is already converted';
  end if;

  perform set_config('app.change_reason', 'lead converted', true);

  insert into public.students (
    studio_id, full_name, phone, email, date_of_birth, guardian_name, guardian_phone, source, notes)
  values (
    v_lead.studio_id, coalesce(nullif(trim(p_full_name), ''), v_lead.full_name), p_phone,
    coalesce(p_email, v_lead.email), p_date_of_birth, p_guardian_name, p_guardian_phone,
    v_lead.source, v_lead.notes)
  returning id into v_student_id;

  update public.leads
  set status = 'converted', converted_student_id = v_student_id
  where id = p_lead_id;

  return v_student_id;
end;
$$;

-- Run once from the Supabase SQL editor after creating the owner's login. Not callable from the app.
create function private.admin_create_studio(p_name text, p_owner_user_id uuid)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
begin
  insert into public.studios (name) values (p_name) returning id into v_studio_id;
  insert into public.studio_members (studio_id, user_id, role) values (v_studio_id, p_owner_user_id, 'owner');
  insert into public.durations (studio_id, days, label) values
    (v_studio_id, 30, '1 month'),
    (v_studio_id, 90, '3 months'),
    (v_studio_id, 180, '6 months'),
    (v_studio_id, 365, '12 months');
  return v_studio_id;
end;
$$;

-- =====================================================================
-- Row-level security
-- =====================================================================

alter table public.studios            enable row level security;
alter table public.studio_members     enable row level security;
alter table public.student_number_counters enable row level security;
alter table public.instructors        enable row level security;
alter table public.durations          enable row level security;
alter table public.batches            enable row level security;
alter table public.batch_schedules    enable row level security;
alter table public.batch_prices       enable row level security;
alter table public.combos             enable row level security;
alter table public.combo_batches      enable row level security;
alter table public.combo_prices       enable row level security;
alter table public.students           enable row level security;
alter table public.enrollments        enable row level security;
alter table public.leads              enable row level security;
alter table public.trials             enable row level security;
alter table public.memberships        enable row level security;
alter table public.membership_batches enable row level security;
alter table public.payments           enable row level security;
alter table public.class_sessions     enable row level security;
alter table public.attendance         enable row level security;
alter table public.reminder_logs      enable row level security;
alter table public.audit_log          enable row level security;

create policy studios_select on public.studios for select to authenticated
  using (private.is_studio_member(id));
create policy studios_update on public.studios for update to authenticated
  using (private.is_studio_member(id)) with check (private.is_studio_member(id));

create policy studio_members_select on public.studio_members for select to authenticated
  using (user_id = auth.uid());

do $$
declare
  t text;
begin
  -- Read for every studio-owned table.
  foreach t in array array[
    'instructors', 'durations', 'batches', 'batch_schedules', 'batch_prices', 'combos', 'combo_batches',
    'combo_prices', 'students', 'enrollments', 'leads', 'trials', 'memberships', 'membership_batches',
    'payments', 'class_sessions', 'attendance', 'reminder_logs', 'audit_log'
  ] loop
    execute format('create policy %I on public.%I for select to authenticated using (private.is_studio_member(studio_id))',
                   t || '_select', t);
  end loop;

  -- Direct create/edit for master data and people.
  foreach t in array array[
    'instructors', 'durations', 'batches', 'batch_schedules', 'batch_prices', 'combos', 'combo_batches',
    'combo_prices', 'students', 'enrollments', 'leads', 'trials'
  ] loop
    execute format('create policy %I on public.%I for insert to authenticated with check (private.is_studio_member(studio_id))',
                   t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (private.is_studio_member(studio_id)) with check (private.is_studio_member(studio_id))',
                   t || '_update', t);
  end loop;

  -- Deletes only where nothing historical depends on the row.
  foreach t in array array['batch_schedules', 'batch_prices', 'combo_batches', 'combo_prices'] loop
    execute format('create policy %I on public.%I for delete to authenticated using (private.is_studio_member(studio_id))',
                   t || '_delete', t);
  end loop;
end;
$$;

create policy reminder_logs_insert on public.reminder_logs for insert to authenticated
  with check (private.is_studio_member(studio_id) and created_by = auth.uid());

-- =====================================================================
-- Privileges (Supabase grants everything to anon/authenticated by default; narrow it)
-- =====================================================================

-- Start from nothing, then grant exactly what the app needs (doesn't rely on project defaults).
revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to authenticated;

grant select on all tables in schema public to authenticated;
revoke select on public.student_number_counters from authenticated;
grant update on public.studios to authenticated;
grant insert, update on
  public.instructors, public.durations, public.batches, public.batch_schedules, public.batch_prices,
  public.combos, public.combo_batches, public.combo_prices, public.students, public.enrollments,
  public.leads, public.trials
to authenticated;
grant delete on public.batch_schedules, public.batch_prices, public.combo_batches, public.combo_prices to authenticated;
grant insert on public.reminder_logs to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;

-- Row-level security policies and triggers call these as the signed-in user.
grant usage on schema private to authenticated;
grant execute on function private.is_studio_member(bigint), private.studio_today(bigint) to authenticated;

-- The only API entry points for changing money and attendance; each checks studio membership first.
grant execute on function
  public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text),
  public.record_payment(bigint, integer, text, date, text, text, date),
  public.activate_membership(bigint, date),
  public.correct_membership_start_date(bigint, date, text),
  public.cancel_membership(bigint, text),
  public.void_payment(bigint, text),
  public.mark_attendance(bigint, date, jsonb),
  public.attendance_roster(bigint, date),
  public.convert_lead_to_student(bigint, date, text, text, text, text, text)
to authenticated;
````

### `supabase/migrations/20261006000000_attendance_active_membership.sql`

````sql
-- Attendance is only for students whose activated membership covers the class date
-- (not awaiting payment, not upcoming, not expired, not cancelled).

create or replace function public.attendance_roster(p_batch_id bigint, p_session_date date)
returns table (student_id bigint, student_number integer, trial_id bigint, full_name text, is_trial boolean, attendance_status text)
language sql stable security invoker set search_path = ''
as $$
  select st.id, st.student_number, null::bigint, st.full_name, false, a.status
  from public.students st
  join public.studios s on s.id = st.studio_id
  left join public.class_sessions cs on cs.batch_id = p_batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = st.id
  where st.id in (
      select m.student_id
      from public.membership_batches mb
      join public.memberships m on m.id = mb.membership_id
      where mb.batch_id = p_batch_id
        and m.lifecycle = 'activated' and p_session_date between m.start_date and m.end_date)
    -- Same cut-off as archiving's end of enrolment: still listed on the day they were archived.
    and (st.archived_at is null or p_session_date <= (st.archived_at at time zone s.timezone)::date)
  union all
  select null::bigint, null::integer, tr.id, l.full_name, true, a.status
  from public.trials tr
  join public.leads l on l.id = tr.lead_id
  left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
  where tr.batch_id = p_batch_id and tr.trial_date = p_session_date and not tr.is_cancelled
  order by 5, 4;
$$;

-- Validates entries against attendance_roster, so what can be saved is exactly what the app lists.
create or replace function public.mark_attendance(p_batch_id bigint, p_session_date date, p_entries jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id  bigint;
  v_session_id bigint;
  v_invalid    integer;
begin
  select b.studio_id into v_studio_id from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_studio_id);

  if p_session_date is null or p_session_date > private.studio_today(v_studio_id) then
    raise exception 'attendance cannot be marked for a future date';
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'entries must be a non-empty array';
  end if;

  with roster as materialized (
    select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r
  )
  select count(*) into v_invalid
  from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint, status text)
  where num_nonnulls(e.student_id, e.trial_id) <> 1
     or e.status is null or e.status not in ('present', 'absent')
     or not exists (select 1 from roster r
                    where r.student_id is not distinct from e.student_id and r.trial_id is not distinct from e.trial_id);
  if v_invalid > 0 then
    raise exception '% attendance entries are invalid (no active membership on that date, wrong trial, or bad status)', v_invalid;
  end if;

  -- Students and trials are checked separately: student #1 and trial #1 are different people.
  if (select count(e.student_id) <> count(distinct e.student_id) or count(e.trial_id) <> count(distinct e.trial_id)
      from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint)) then
    raise exception 'each student or trial can appear only once';
  end if;

  perform set_config('app.change_reason', 'attendance marked', true);

  insert into public.class_sessions (studio_id, batch_id, session_date, created_by)
  values (v_studio_id, p_batch_id, p_session_date, auth.uid())
  on conflict (batch_id, session_date) do nothing;

  select cs.id into v_session_id
  from public.class_sessions cs
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date;

  insert into public.attendance (studio_id, session_id, student_id, status, marked_by)
  select v_studio_id, v_session_id, e.student_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(student_id bigint, status text)
  where e.student_id is not null
  on conflict (session_id, student_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  insert into public.attendance (studio_id, session_id, trial_id, status, marked_by)
  select v_studio_id, v_session_id, e.trial_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  where e.trial_id is not null
  on conflict (session_id, trial_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  -- Attending a trial moves the lead forward so the follow-up becomes due.
  update public.leads l
  set status = 'trial_attended'
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  join public.trials tr on tr.id = e.trial_id
  where e.status = 'present' and l.id = tr.lead_id
    and l.status in ('new', 'contacted', 'trial_scheduled');

  return v_session_id;
end;
$$;
````

### `supabase/migrations/20261007000000_attendance_history.sql`

````sql
-- Read-only attendance history: per-entry view, per-student timeline (incl. classes not marked) and unmarked classes.

create view public.attendance_history with (security_invoker = true) as
select
  cs.studio_id,
  cs.batch_id,
  cs.session_date,
  a.student_id,
  a.trial_id,
  coalesce(st.full_name, l.full_name) as full_name,
  st.student_number,
  (a.trial_id is not null) as is_trial,
  a.status
from public.attendance a
join public.class_sessions cs on cs.id = a.session_id
left join public.students st on st.id = a.student_id
left join public.trials tr on tr.id = a.trial_id
left join public.leads l on l.id = tr.lead_id;

-- Every class day the student was entitled to: saved classes (status null = left off that save)
-- plus past scheduled days of active batches that were never saved (status null).
create function public.student_attendance(p_student_id bigint)
returns table (batch_id bigint, batch_name text, class_date date, status text,
               membership_id bigint, membership_start date, membership_end date)
language sql stable security invoker set search_path = ''
as $$
  with days as (
    select mb.batch_id, m.id as membership_id, m.start_date, m.end_date, d::date as class_date
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    join public.students st on st.id = m.student_id
    join public.studios s on s.id = m.studio_id
    cross join lateral generate_series(m.start_date, least(m.end_date, private.studio_today(m.studio_id)), interval '1 day') d
    where m.student_id = p_student_id and m.lifecycle = 'activated'
      and (st.archived_at is null or d::date <= (st.archived_at at time zone s.timezone)::date)
  )
  select dy.batch_id, b.name, dy.class_date, a.status, dy.membership_id, dy.start_date, dy.end_date
  from days dy
  join public.batches b on b.id = dy.batch_id
  left join public.class_sessions cs on cs.batch_id = dy.batch_id and cs.session_date = dy.class_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = p_student_id
  where cs.id is not null
     or (b.is_active and dy.class_date < private.studio_today(b.studio_id)
         and exists (select 1 from public.batch_schedules bs
                     where bs.batch_id = dy.batch_id and bs.day_of_week = extract(isodow from dy.class_date)))
  order by dy.class_date desc, b.name;
$$;

-- Same 7-day window the Mark screen offers (excluding today), so every listed class can still be fixed.
-- Classes with nobody to mark are skipped: they can never be saved.
create function public.unmarked_classes(p_studio_id bigint)
returns table (batch_id bigint, batch_name text, class_date date)
language sql stable security invoker set search_path = ''
as $$
  select b.id, b.name, d::date
  from public.batches b
  cross join lateral generate_series(private.studio_today(b.studio_id) - 7, private.studio_today(b.studio_id) - 1, interval '1 day') d
  where b.studio_id = p_studio_id and b.is_active
    and exists (select 1 from public.batch_schedules bs where bs.batch_id = b.id and bs.day_of_week = extract(isodow from d))
    and not exists (select 1 from public.class_sessions cs where cs.batch_id = b.id and cs.session_date = d::date)
    and exists (select 1 from public.attendance_roster(b.id, d::date))
  order by d desc, b.name;
$$;

revoke all on public.attendance_history from anon, authenticated;
grant select on public.attendance_history to authenticated;

revoke execute on function public.student_attendance(bigint), public.unmarked_classes(bigint) from public, anon, authenticated;
grant execute on function public.student_attendance(bigint), public.unmarked_classes(bigint) to authenticated;
````

### `supabase/migrations/20261008000000_renewals.sql`

````sql
-- Renewals: a membership can record the one it renews (same student, same single batch, at most one live renewal).

alter table public.memberships
  add column renewed_from_membership_id bigint,
  add foreign key (studio_id, renewed_from_membership_id) references public.memberships (studio_id, id),
  add check (renewed_from_membership_id <> id);

-- A cancelled renewal frees the original membership to be renewed again.
create unique index memberships_renewed_once_uq on public.memberships (renewed_from_membership_id)
  where lifecycle <> 'cancelled';

create or replace function public.tg_memberships_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.studio_id, new.student_id, new.combo_id, new.duration_days,
      new.list_price_rupees, new.discount_rupees, new.created_at, new.created_by, new.renewed_from_membership_id)
     is distinct from
     (old.id, old.studio_id, old.student_id, old.combo_id, old.duration_days,
      old.list_price_rupees, old.discount_rupees, old.created_at, old.created_by, old.renewed_from_membership_id) then
    raise exception 'membership price and terms cannot be changed; cancel it and create a new one';
  end if;
  if old.lifecycle = 'cancelled' then
    raise exception 'membership is cancelled';
  end if;
  if old.lifecycle = 'activated' and new.lifecycle = 'pending_activation' then
    raise exception 'an activated membership cannot go back to awaiting activation';
  end if;
  if old.start_date is not null and new.start_date is distinct from old.start_date
     and coalesce(current_setting('app.change_reason', true), '') = '' then
    raise exception 'a reason is required to change the start date';
  end if;
  return new;
end;
$$;

drop function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text);

create function public.create_membership(
  p_student_id      bigint,
  p_duration_id     bigint,
  p_payment_rupees  integer,
  p_payment_method  text,
  p_batch_id        bigint  default null,
  p_combo_id        bigint  default null,
  p_discount_rupees integer default 0,
  p_paid_on         date    default null,
  p_activate        boolean default true,
  p_start_date      date    default null,
  p_reference       text    default null,
  p_notes           text    default null,
  p_renewed_from    bigint  default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id     bigint;
  v_days          integer;
  v_price         integer;
  v_due           integer;
  v_batch_ids     bigint[];
  v_membership_id bigint;
  v_prev          public.memberships%rowtype;
begin
  select s.studio_id into v_studio_id
  from public.students s
  where s.id = p_student_id and s.archived_at is null;
  perform private.assert_studio_member(v_studio_id);

  if (p_batch_id is null) = (p_combo_id is null) then
    raise exception 'choose exactly one of a batch or a combo';
  end if;
  if p_activate is null then
    raise exception 'activate must be true or false';
  end if;

  if p_renewed_from is not null then
    -- Row lock: two renewals of the same membership can't both pass the checks below.
    select * into v_prev from public.memberships m where m.id = p_renewed_from for update;
    if v_prev.id is null or v_prev.student_id <> p_student_id then
      raise exception 'the membership being renewed was not found for this student';
    end if;
    if v_prev.lifecycle <> 'activated' then
      raise exception 'only an activated membership can be renewed';
    end if;
    if p_batch_id is null or v_prev.combo_id is not null
       or (select array_agg(mb.batch_id) from public.membership_batches mb where mb.membership_id = v_prev.id)
          is distinct from array[p_batch_id] then
      raise exception 'a renewal must be for the same batch';
    end if;
    if exists (select 1 from public.memberships m
               where m.renewed_from_membership_id = v_prev.id and m.lifecycle <> 'cancelled') then
      raise exception 'this membership has already been renewed';
    end if;
  end if;

  select d.days into v_days
  from public.durations d
  where d.id = p_duration_id and d.studio_id = v_studio_id and d.is_active;
  if v_days is null then
    raise exception 'duration not found';
  end if;

  if p_batch_id is not null then
    select bp.price_rupees into v_price
    from public.batch_prices bp
    join public.batches b on b.id = bp.batch_id
    where bp.batch_id = p_batch_id and bp.duration_id = p_duration_id
      and b.studio_id = v_studio_id and b.is_active;
    v_batch_ids := array[p_batch_id];
  else
    select cp.price_rupees into v_price
    from public.combo_prices cp
    join public.combos c on c.id = cp.combo_id
    where cp.combo_id = p_combo_id and cp.duration_id = p_duration_id
      and c.studio_id = v_studio_id and c.is_active;
    select array_agg(cb.batch_id) into v_batch_ids
    from public.combo_batches cb
    where cb.combo_id = p_combo_id;
    if exists (
      select 1 from public.combo_batches cb
      join public.batches b on b.id = cb.batch_id
      where cb.combo_id = p_combo_id and not b.is_active) then
      raise exception 'the combo includes an inactive batch';
    end if;
  end if;

  if v_price is null then
    raise exception 'no price is set for this batch/combo and duration';
  end if;
  if coalesce(cardinality(v_batch_ids), 0) = 0 then
    raise exception 'the combo has no batches';
  end if;
  if p_discount_rupees is null or p_discount_rupees < 0 or p_discount_rupees >= v_price then
    raise exception 'discount must be 0 or more and less than the price';
  end if;

  v_due := v_price - p_discount_rupees;
  if p_payment_rupees is null or p_payment_rupees <= 0 or p_payment_rupees > v_due then
    raise exception 'payment must be more than 0 and at most the amount due (Rs %)', v_due;
  end if;
  if p_payment_rupees = v_due and not p_activate then
    raise exception 'a fully paid membership is always activated';
  end if;
  if p_activate and p_start_date is null then
    raise exception 'a start date is required';
  end if;
  if not p_activate and p_start_date is not null then
    raise exception 'the start date is set when the membership is activated';
  end if;

  perform set_config('app.change_reason', case when p_renewed_from is null then 'membership created' else 'membership renewed' end, true);

  insert into public.memberships (
    studio_id, student_id, combo_id, duration_days, list_price_rupees, discount_rupees,
    lifecycle, start_date, created_by, renewed_from_membership_id)
  values (
    v_studio_id, p_student_id, p_combo_id, v_days, v_price, p_discount_rupees,
    case when p_activate then 'activated' else 'pending_activation' end, p_start_date, auth.uid(), p_renewed_from)
  returning id into v_membership_id;

  insert into public.membership_batches (studio_id, membership_id, batch_id)
  select v_studio_id, v_membership_id, b.batch_id
  from unnest(v_batch_ids) as b(batch_id);

  insert into public.enrollments (studio_id, student_id, batch_id, enrolled_on)
  select v_studio_id, p_student_id, b.batch_id, coalesce(p_start_date, private.studio_today(v_studio_id))
  from unnest(v_batch_ids) as b(batch_id)
  where not exists (
    select 1 from public.enrollments e
    where e.student_id = p_student_id and e.batch_id = b.batch_id and e.ended_on is null);

  insert into public.payments (studio_id, membership_id, amount_rupees, paid_on, method, reference, notes, created_by)
  values (v_studio_id, v_membership_id, p_payment_rupees, p_paid_on, p_payment_method, p_reference, p_notes, auth.uid());

  return v_membership_id;
end;
$$;

revoke execute on function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint)
  to authenticated;

-- Adds is_renewed and student_archived at the end; earlier columns are unchanged.
create or replace view public.membership_overview with (security_invoker = true) as
with paid as (
  select p.membership_id, sum(p.amount_rupees)::integer as paid_rupees
  from public.payments p
  where p.voided_at is null
  group by p.membership_id
)
select
  m.id,
  m.studio_id,
  m.student_id,
  m.combo_id,
  m.duration_days,
  m.list_price_rupees,
  m.discount_rupees,
  m.amount_due_rupees,
  coalesce(pd.paid_rupees, 0)                       as paid_rupees,
  m.amount_due_rupees - coalesce(pd.paid_rupees, 0) as outstanding_rupees,
  m.lifecycle,
  m.start_date,
  m.end_date,
  case when m.end_date >= t.today then m.end_date - t.today end as days_left,
  case
    when m.lifecycle = 'cancelled'                                          then 'cancelled'
    when m.lifecycle = 'pending_activation'                                 then 'awaiting_activation'
    when m.start_date > t.today                                             then 'upcoming'
    when m.end_date = t.today                                               then 'expires_today'
    when m.end_date > t.today and m.end_date - t.today <= s.expiring_soon_days then 'expiring_soon'
    when m.end_date > t.today                                               then 'active'
    when t.today - m.end_date <= s.recently_expired_days                    then 'recently_expired'
    else 'expired'
  end as status,
  m.created_at,
  exists (select 1 from public.memberships r
          where r.renewed_from_membership_id = m.id and r.lifecycle <> 'cancelled') as is_renewed,
  (st.archived_at is not null) as student_archived
from public.memberships m
join public.studios s on s.id = m.studio_id
join public.students st on st.id = m.student_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join paid pd on pd.membership_id = m.id;
````

### `supabase/migrations/20261009000000_restore_student.sql`

````sql
-- Restoring an archived student reopens enrolment in batches they still have a running, upcoming or unpaid membership for.

create or replace function public.tg_students_archive()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if old.archived_at is null and new.archived_at is not null then
    update public.enrollments e
    set ended_on = greatest(e.enrolled_on, private.studio_today(new.studio_id))
    where e.student_id = new.id and e.ended_on is null;
  elsif old.archived_at is not null and new.archived_at is null then
    insert into public.enrollments (studio_id, student_id, batch_id, enrolled_on)
    select distinct new.studio_id, new.id, mb.batch_id, private.studio_today(new.studio_id)
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    where m.student_id = new.id
      and (m.lifecycle = 'pending_activation'
           or (m.lifecycle = 'activated' and m.end_date >= private.studio_today(new.studio_id)))
      and not exists (select 1 from public.enrollments e
                      where e.student_id = new.id and e.batch_id = mb.batch_id and e.ended_on is null);
  end if;
  return null;
end;
$$;
````

### `supabase/migrations/20261010000000_student_expiring_status.sql`

````sql
-- Student status shows "expires today" / "expiring soon" like the Memberships and Today tabs.
-- A membership that has already been renewed no longer counts as expiring.
-- Columns are unchanged; only the status rule differs.

create or replace view public.student_overview with (security_invoker = true) as
select
  st.id,
  st.studio_id,
  st.student_number,
  st.full_name,
  st.phone,
  st.email,
  st.guardian_name,
  st.guardian_phone,
  st.date_of_birth,
  extract(year from age(t.today, st.date_of_birth))::integer as age_years,
  st.joined_on,
  st.archived_at,
  case
    when st.archived_at is not null then 'archived'
    when bool_or(mo.status = 'expires_today' and not mo.is_renewed) then 'expires_today'
    when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then 'active'
    when bool_or(mo.status = 'awaiting_activation') then 'awaiting_activation'
    when bool_or(mo.status = 'upcoming') then 'upcoming'
    when bool_or(mo.status = 'recently_expired') then 'recently_expired'
    when bool_or(mo.status = 'expired') then 'inactive'
    else 'new'
  end as status,
  coalesce(sum(mo.outstanding_rupees) filter (where mo.status <> 'cancelled'), 0)::integer as outstanding_rupees,
  max(mo.end_date) filter (where mo.status <> 'cancelled') as latest_end_date
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today;
````

### `supabase/migrations/20261011000000_trials.sql`

````sql
-- Trials: book one free trial class per person, follow up for 14 days, then they lapse to "Trial Not Converted".
-- "Not converted" is never stored: it is worked out from the trial date, so no scheduled job is needed.
-- Leads and trials are written only through the functions below, so every rule has a single place.

alter table public.leads
  add column guardian_name  text,
  add column guardian_phone text check (guardian_phone ~ '^\+[1-9][0-9]{7,14}$'),
  add check ((guardian_name is null) = (guardian_phone is null));

-- Cancelled trials are ignored, so a person has at most one live trial (and never a second after it happened).
-- This replaces unique (lead, batch, date), which would block re-booking the same slot after a cancellation.
alter table public.trials drop constraint trials_lead_id_batch_id_trial_date_key;
create unique index trials_one_live_per_lead_uq on public.trials (lead_id) where not is_cancelled;

revoke insert, update on public.leads, public.trials from authenticated;

-- Same 7-day window as the Mark screen, so every booked trial can still be marked.
create function private.assert_trial_slot(p_batch_id bigint, p_trial_date date)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_active    boolean;
begin
  select b.studio_id, b.is_active into v_studio_id, v_active from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_studio_id);

  if not v_active then
    raise exception 'this batch is not active';
  end if;
  if p_trial_date is null then
    raise exception 'choose a trial date';
  end if;
  if p_trial_date < private.studio_today(v_studio_id) - 7 then
    raise exception 'a trial can be booked for today, a future date, or up to 7 days back';
  end if;
  if not exists (select 1 from public.batch_schedules bs
                 where bs.batch_id = p_batch_id and bs.day_of_week = extract(isodow from p_trial_date)) then
    raise exception 'this batch has no class on that day';
  end if;
  return v_studio_id;
end;
$$;

create function public.book_trial(
  p_batch_id       bigint,
  p_trial_date     date,
  p_full_name      text,
  p_phone          text,
  p_email          text default null,
  p_guardian_name  text default null,
  p_guardian_phone text default null,
  p_source         text default null,
  p_notes          text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_lead_id   bigint;
  v_trial_id  bigint;
begin
  v_studio_id := private.assert_trial_slot(p_batch_id, p_trial_date);

  perform set_config('app.change_reason', 'trial booked', true);

  insert into public.leads (
    studio_id, full_name, phone, email, guardian_name, guardian_phone, source, notes, status)
  values (
    v_studio_id, trim(p_full_name), p_phone, nullif(trim(p_email), ''), nullif(trim(p_guardian_name), ''),
    p_guardian_phone, nullif(trim(p_source), ''), nullif(trim(p_notes), ''), 'trial_scheduled')
  returning id into v_lead_id;

  insert into public.trials (studio_id, lead_id, batch_id, trial_date)
  values (v_studio_id, v_lead_id, p_batch_id, p_trial_date)
  returning id into v_trial_id;

  return v_trial_id;
end;
$$;

-- For someone whose earlier trial was cancelled before it happened.
create function public.rebook_trial(p_lead_id bigint, p_batch_id bigint, p_trial_date date)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead     public.leads%rowtype;
  v_trial_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_studio_member(v_lead.studio_id);

  if v_lead.converted_student_id is not null then
    raise exception 'this person is already a student';
  end if;
  if exists (select 1 from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled) then
    raise exception 'this person already has a trial';
  end if;
  perform private.assert_trial_slot(p_batch_id, p_trial_date);

  perform set_config('app.change_reason', 'trial rebooked', true);

  insert into public.trials (studio_id, lead_id, batch_id, trial_date)
  values (v_lead.studio_id, p_lead_id, p_batch_id, p_trial_date)
  returning id into v_trial_id;

  update public.leads set status = 'trial_scheduled' where id = p_lead_id;

  return v_trial_id;
end;
$$;

-- Only before the class and before anyone was marked; a trial that already happened is history.
create function public.cancel_trial(p_trial_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_trial public.trials%rowtype;
  v_studio_id bigint;
begin
  select * into v_trial from public.trials t where t.id = p_trial_id for update;
  perform private.assert_studio_member(v_trial.studio_id);
  v_studio_id := v_trial.studio_id;

  if v_trial.is_cancelled then
    raise exception 'this trial is already cancelled';
  end if;
  if v_trial.trial_date < private.studio_today(v_studio_id) then
    raise exception 'a trial that has already taken place cannot be cancelled';
  end if;
  if exists (select 1 from public.attendance a where a.trial_id = p_trial_id) then
    raise exception 'attendance has already been marked for this trial';
  end if;

  perform set_config('app.change_reason', 'trial cancelled', true);

  update public.trials set is_cancelled = true where id = p_trial_id;
  update public.leads set status = 'new' where id = v_trial.lead_id and status = 'trial_scheduled';
end;
$$;

create table public.trial_reminder_logs (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null,
  lead_id    bigint not null,
  trial_id   bigint not null,
  recipient  text not null check (recipient in ('guardian', 'trial_member')),
  phone      text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  message    text not null check (length(trim(message)) > 0),
  -- A WhatsApp link cannot report delivery, so the owner confirms whether they pressed Send.
  outcome    text not null check (outcome in ('owner_confirmed_sent', 'owner_confirmed_not_sent')),
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid(),
  foreign key (studio_id, lead_id) references public.leads (studio_id, id),
  foreign key (studio_id, trial_id) references public.trials (studio_id, id)
);
create index trial_reminder_logs_lead_idx on public.trial_reminder_logs (lead_id, created_at desc);

alter table public.trial_reminder_logs enable row level security;
create policy trial_reminder_logs_select on public.trial_reminder_logs for select to authenticated
  using (private.is_studio_member(studio_id));
create trigger trial_reminder_logs_audit after insert or update or delete on public.trial_reminder_logs
  for each row execute function public.tg_audit();

create function public.log_trial_reminder(p_lead_id bigint, p_message text, p_sent boolean)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead   public.leads%rowtype;
  v_trial  public.trials%rowtype;
  v_log_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id;
  perform private.assert_studio_member(v_lead.studio_id);

  if p_sent is null then
    raise exception 'say whether the reminder was sent';
  end if;
  if v_lead.converted_student_id is not null then
    raise exception 'this person is already a student';
  end if;
  select * into v_trial from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled;
  if v_trial.id is null then
    raise exception 'this person has no trial to follow up';
  end if;
  -- Trial day through 14 days after it (same window as trial_overview.stage = 'follow_up').
  if private.studio_today(v_lead.studio_id) not between v_trial.trial_date and v_trial.trial_date + 14 then
    raise exception 'reminders can only be sent from the trial day until 14 days after it';
  end if;

  insert into public.trial_reminder_logs (studio_id, lead_id, trial_id, recipient, phone, message, outcome)
  values (
    v_lead.studio_id, p_lead_id, v_trial.id,
    case when v_lead.guardian_phone is not null then 'guardian' else 'trial_member' end,
    coalesce(v_lead.guardian_phone, v_lead.phone), p_message,
    case when p_sent then 'owner_confirmed_sent' else 'owner_confirmed_not_sent' end)
  returning id into v_log_id;

  return v_log_id;
end;
$$;

-- One row per person who has not become a student. stage: no_trial | booked | follow_up | not_converted.
-- follow_up runs from the trial day to 14 days after it; later than that the person is "Trial Not Converted".
create view public.trial_overview with (security_invoker = true) as
select
  l.id as lead_id,
  l.studio_id,
  l.full_name,
  l.phone,
  l.email,
  l.guardian_name,
  l.guardian_phone,
  l.source,
  l.notes,
  l.created_at,
  tr.id as trial_id,
  tr.batch_id,
  b.name as batch_name,
  tr.trial_date,
  tr.trial_date + 14 as follow_up_ends_on,
  a.status as attendance_status,
  case
    when tr.id is null then 'no_trial'
    when tr.trial_date > t.today then 'booked'
    when tr.trial_date + 14 >= t.today then 'follow_up'
    else 'not_converted'
  end as stage
from public.leads l
cross join lateral (select private.studio_today(l.studio_id) as today) t
left join public.trials tr on tr.lead_id = l.id and not tr.is_cancelled
left join public.batches b on b.id = tr.batch_id
left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = tr.trial_date
left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
where l.converted_student_id is null;

-- Same as before, plus: a trial that is still to come (today or later, not marked) is cancelled,
-- because the person now attends as a student and would otherwise be listed twice.
create or replace function public.convert_lead_to_student(
  p_lead_id        bigint,
  p_date_of_birth  date,
  p_phone          text default null,
  p_guardian_name  text default null,
  p_guardian_phone text default null,
  p_full_name      text default null,
  p_email          text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead       public.leads%rowtype;
  v_student_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_studio_member(v_lead.studio_id);

  if v_lead.status = 'converted' then
    raise exception 'lead is already converted';
  end if;

  perform set_config('app.change_reason', 'lead converted', true);

  insert into public.students (
    studio_id, full_name, phone, email, date_of_birth, guardian_name, guardian_phone, source, notes)
  values (
    v_lead.studio_id, coalesce(nullif(trim(p_full_name), ''), v_lead.full_name), p_phone,
    coalesce(p_email, v_lead.email), p_date_of_birth, p_guardian_name, p_guardian_phone,
    v_lead.source, v_lead.notes)
  returning id into v_student_id;

  update public.leads
  set status = 'converted', converted_student_id = v_student_id
  where id = p_lead_id;

  update public.trials t
  set is_cancelled = true
  where t.lead_id = p_lead_id and not t.is_cancelled
    and t.trial_date >= private.studio_today(v_lead.studio_id)
    and not exists (select 1 from public.attendance a where a.trial_id = t.id);

  return v_student_id;
end;
$$;

revoke all on public.trial_overview, public.trial_reminder_logs from anon, authenticated;
grant select on public.trial_overview, public.trial_reminder_logs to authenticated;

revoke execute on function private.assert_trial_slot(bigint, date) from public, anon, authenticated;

revoke execute on function
  public.book_trial(bigint, date, text, text, text, text, text, text, text),
  public.rebook_trial(bigint, bigint, date),
  public.cancel_trial(bigint),
  public.log_trial_reminder(bigint, text, boolean)
from public, anon, authenticated;
grant execute on function
  public.book_trial(bigint, date, text, text, text, text, text, text, text),
  public.rebook_trial(bigint, bigint, date),
  public.cancel_trial(bigint),
  public.log_trial_reminder(bigint, text, boolean)
to authenticated;
````

### `supabase/migrations/20261012000000_guardians_family_payments.sql`

````sql
-- Guardians, siblings and family payments, plus membership renewal reminders.
-- A guardian is one record per phone number in a studio, shared by every child who lists that number (siblings).
-- A child (under 18 on the studio's today) has no phone of their own and 1-2 guardians; an adult has their own phone.

drop view public.student_overview;

-- =====================================================================
-- Guardians
-- =====================================================================

create table public.guardians (
  id         bigint generated always as identity primary key,
  studio_id  bigint not null references public.studios (id),
  full_name  text not null check (length(trim(full_name)) > 0),
  phone      text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  created_at timestamptz not null default now(),
  unique (studio_id, id),
  unique (studio_id, phone)
);

create table public.student_guardians (
  studio_id   bigint not null,
  student_id  bigint not null,
  guardian_id bigint not null,
  slot        smallint not null check (slot in (1, 2)),
  primary key (student_id, guardian_id),
  unique (student_id, slot),
  foreign key (studio_id, student_id) references public.students (studio_id, id),
  foreign key (studio_id, guardian_id) references public.guardians (studio_id, id)
);
create index student_guardians_guardian_idx on public.student_guardians (guardian_id);

insert into public.guardians (studio_id, full_name, phone)
select distinct on (s.studio_id, s.guardian_phone) s.studio_id, s.guardian_name, s.guardian_phone
from public.students s
where s.guardian_phone is not null
order by s.studio_id, s.guardian_phone, s.id;

insert into public.student_guardians (studio_id, student_id, guardian_id, slot)
select s.studio_id, s.id, g.id, 1
from public.students s
join public.guardians g on g.studio_id = s.studio_id and g.phone = s.guardian_phone;

alter table public.students drop column guardian_name, drop column guardian_phone;

create function private.is_kid(p_studio_id bigint, p_date_of_birth date)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select extract(year from age(private.studio_today(p_studio_id), p_date_of_birth)) < 18;
$$;

-- Deferred to commit so a child and their guardians can be saved together.
create function private.check_student_contact(p_student_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
  v_links   integer;
begin
  select * into v_student from public.students s where s.id = p_student_id;
  if v_student.id is null then
    return;
  end if;
  select count(*) into v_links from public.student_guardians sg where sg.student_id = p_student_id;

  if private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    if v_student.phone is not null then
      raise exception 'a child has no phone of their own; add a guardian instead';
    end if;
    if v_links = 0 then
      raise exception 'a child needs at least one guardian';
    end if;
  elsif v_student.phone is null then
    raise exception 'an adult needs their own phone';
  end if;
end;
$$;

create function private.tg_student_contact()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'students' then
    perform private.check_student_contact(new.id);
  else
    perform private.check_student_contact(case when tg_op = 'DELETE' then old.student_id else new.student_id end);
  end if;
  return null;
end;
$$;

create constraint trigger students_contact_rule after insert or update of date_of_birth, phone on public.students
  deferrable initially deferred for each row execute function private.tg_student_contact();
create constraint trigger student_guardians_contact_rule after insert or update or delete on public.student_guardians
  deferrable initially deferred for each row execute function private.tg_student_contact();

-- p_guardians: [{"name": "...", "phone": "+91..."}] with one or two entries; replaces the child's guardians.
create function private.set_student_guardians(p_studio_id bigint, p_student_id bigint, p_guardians jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_guardian jsonb;
  v_slot     smallint := 0;
  v_phones   text[] := '{}';
  v_phone    text;
  v_id       bigint;
begin
  if jsonb_typeof(p_guardians) is distinct from 'array' or jsonb_array_length(p_guardians) not between 1 and 2 then
    raise exception 'a child has one or two guardians';
  end if;

  delete from public.student_guardians sg where sg.student_id = p_student_id;

  for v_guardian in select * from jsonb_array_elements(p_guardians) loop
    v_slot := v_slot + 1;
    v_phone := v_guardian ->> 'phone';
    if v_phone = any (v_phones) then
      raise exception 'the two guardians must have different phone numbers';
    end if;
    v_phones := v_phones || v_phone;

    -- A number that already exists keeps one record, so a name correction applies to every sibling.
    insert into public.guardians (studio_id, full_name, phone)
    values (p_studio_id, trim(v_guardian ->> 'name'), v_phone)
    on conflict (studio_id, phone) do update set full_name = excluded.full_name
    returning id into v_id;

    insert into public.student_guardians (studio_id, student_id, guardian_id, slot)
    values (p_studio_id, p_student_id, v_id, v_slot);
  end loop;
end;
$$;

create function public.create_student(
  p_studio_id     bigint,
  p_full_name     text,
  p_date_of_birth date,
  p_phone         text default null,
  p_email         text default null,
  p_guardians     jsonb default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_student_id bigint;
begin
  perform private.assert_studio_member(p_studio_id);
  perform set_config('app.change_reason', 'student created', true);
  p_guardians := nullif(p_guardians, 'null'::jsonb);

  insert into public.students (studio_id, full_name, phone, email, date_of_birth)
  values (p_studio_id, trim(p_full_name), p_phone, nullif(trim(p_email), ''), p_date_of_birth)
  returning id into v_student_id;

  if p_guardians is not null then
    if not private.is_kid(p_studio_id, p_date_of_birth) then
      raise exception 'an adult has no guardians';
    end if;
    perform private.set_student_guardians(p_studio_id, v_student_id, p_guardians);
  end if;
  return v_student_id;
end;
$$;

-- p_guardians null leaves the guardians as they are (an adult's are kept, hidden, in case the date of birth was wrong).
create function public.update_student(
  p_student_id    bigint,
  p_full_name     text,
  p_date_of_birth date,
  p_phone         text default null,
  p_email         text default null,
  p_guardians     jsonb default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
begin
  select * into v_student from public.students s where s.id = p_student_id for update;
  perform private.assert_studio_member(v_student.studio_id);
  perform set_config('app.change_reason', 'student details changed', true);
  p_guardians := nullif(p_guardians, 'null'::jsonb);

  update public.students
  set full_name = trim(p_full_name), date_of_birth = p_date_of_birth, phone = p_phone, email = nullif(trim(p_email), '')
  where id = p_student_id;

  if p_guardians is not null then
    if not private.is_kid(v_student.studio_id, p_date_of_birth) then
      raise exception 'an adult has no guardians';
    end if;
    perform private.set_student_guardians(v_student.studio_id, p_student_id, p_guardians);
  end if;
end;
$$;

-- =====================================================================
-- Leads (trial members) take two guardians too
-- =====================================================================

alter table public.leads
  add column guardian2_name  text,
  add column guardian2_phone text check (guardian2_phone ~ '^\+[1-9][0-9]{7,14}$'),
  add check ((guardian2_name is null) = (guardian2_phone is null)),
  add check (guardian2_phone is null or guardian_phone is not null),
  add check (guardian2_phone is null or guardian2_phone <> guardian_phone);

drop function public.book_trial(bigint, date, text, text, text, text, text, text, text);
create function public.book_trial(
  p_batch_id        bigint,
  p_trial_date      date,
  p_full_name       text,
  p_phone           text,
  p_email           text default null,
  p_guardian_name   text default null,
  p_guardian_phone  text default null,
  p_source          text default null,
  p_notes           text default null,
  p_guardian2_name  text default null,
  p_guardian2_phone text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_lead_id   bigint;
  v_trial_id  bigint;
begin
  v_studio_id := private.assert_trial_slot(p_batch_id, p_trial_date);

  perform set_config('app.change_reason', 'trial booked', true);

  insert into public.leads (
    studio_id, full_name, phone, email, guardian_name, guardian_phone, guardian2_name, guardian2_phone,
    source, notes, status)
  values (
    v_studio_id, trim(p_full_name), p_phone, nullif(trim(p_email), ''), nullif(trim(p_guardian_name), ''),
    p_guardian_phone, nullif(trim(p_guardian2_name), ''), p_guardian2_phone,
    nullif(trim(p_source), ''), nullif(trim(p_notes), ''), 'trial_scheduled')
  returning id into v_lead_id;

  insert into public.trials (studio_id, lead_id, batch_id, trial_date)
  values (v_studio_id, v_lead_id, p_batch_id, p_trial_date)
  returning id into v_trial_id;

  return v_trial_id;
end;
$$;

-- p_slot picks which guardian is messaged (1 = primary, 2 = secondary); with no guardian the trial member's own number is used.
drop function public.log_trial_reminder(bigint, text, boolean);
create function public.log_trial_reminder(p_lead_id bigint, p_message text, p_sent boolean, p_slot integer default 1)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead   public.leads%rowtype;
  v_trial  public.trials%rowtype;
  v_phone  text;
  v_to     text;
  v_log_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id;
  perform private.assert_studio_member(v_lead.studio_id);

  if p_sent is null then
    raise exception 'say whether the reminder was sent';
  end if;
  if p_slot is null or p_slot not in (1, 2) then
    raise exception 'choose the primary or the secondary guardian';
  end if;
  if v_lead.converted_student_id is not null then
    raise exception 'this person is already a student';
  end if;
  select * into v_trial from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled;
  if v_trial.id is null then
    raise exception 'this person has no trial to follow up';
  end if;
  -- Trial day through 14 days after it (same window as trial_overview.stage = 'follow_up').
  if private.studio_today(v_lead.studio_id) not between v_trial.trial_date and v_trial.trial_date + 14 then
    raise exception 'reminders can only be sent from the trial day until 14 days after it';
  end if;

  if v_lead.guardian_phone is null then
    if p_slot = 2 then
      raise exception 'there is no secondary guardian';
    end if;
    v_phone := v_lead.phone;
    v_to := 'trial_member';
  else
    if p_slot = 2 and v_lead.guardian2_phone is null then
      raise exception 'there is no secondary guardian';
    end if;
    v_phone := case when p_slot = 2 then v_lead.guardian2_phone else v_lead.guardian_phone end;
    v_to := 'guardian';
  end if;

  insert into public.trial_reminder_logs (studio_id, lead_id, trial_id, recipient, phone, message, outcome)
  values (
    v_lead.studio_id, p_lead_id, v_trial.id, v_to, v_phone, p_message,
    case when p_sent then 'owner_confirmed_sent' else 'owner_confirmed_not_sent' end)
  returning id into v_log_id;

  return v_log_id;
end;
$$;

-- Appends the secondary guardian; earlier columns are unchanged.
create or replace view public.trial_overview with (security_invoker = true) as
select
  l.id as lead_id,
  l.studio_id,
  l.full_name,
  l.phone,
  l.email,
  l.guardian_name,
  l.guardian_phone,
  l.source,
  l.notes,
  l.created_at,
  tr.id as trial_id,
  tr.batch_id,
  b.name as batch_name,
  tr.trial_date,
  tr.trial_date + 14 as follow_up_ends_on,
  a.status as attendance_status,
  case
    when tr.id is null then 'no_trial'
    when tr.trial_date > t.today then 'booked'
    when tr.trial_date + 14 >= t.today then 'follow_up'
    else 'not_converted'
  end as stage,
  l.guardian2_name,
  l.guardian2_phone
from public.leads l
cross join lateral (select private.studio_today(l.studio_id) as today) t
left join public.trials tr on tr.lead_id = l.id and not tr.is_cancelled
left join public.batches b on b.id = tr.batch_id
left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = tr.trial_date
left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
where l.converted_student_id is null;

-- p_guardians: the child's guardians as for create_student (null for an adult).
drop function public.convert_lead_to_student(bigint, date, text, text, text, text, text);
create function public.convert_lead_to_student(
  p_lead_id        bigint,
  p_date_of_birth  date,
  p_phone          text default null,
  p_guardians      jsonb default null,
  p_full_name      text default null,
  p_email          text default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead       public.leads%rowtype;
  v_student_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  perform private.assert_studio_member(v_lead.studio_id);

  if v_lead.status = 'converted' then
    raise exception 'lead is already converted';
  end if;

  perform set_config('app.change_reason', 'lead converted', true);
  p_guardians := nullif(p_guardians, 'null'::jsonb);

  insert into public.students (studio_id, full_name, phone, email, date_of_birth, source, notes)
  values (
    v_lead.studio_id, coalesce(nullif(trim(p_full_name), ''), v_lead.full_name), p_phone,
    coalesce(p_email, v_lead.email), p_date_of_birth, v_lead.source, v_lead.notes)
  returning id into v_student_id;

  if p_guardians is not null then
    if not private.is_kid(v_lead.studio_id, p_date_of_birth) then
      raise exception 'an adult has no guardians';
    end if;
    perform private.set_student_guardians(v_lead.studio_id, v_student_id, p_guardians);
  end if;

  update public.leads
  set status = 'converted', converted_student_id = v_student_id
  where id = p_lead_id;

  -- An upcoming unmarked trial would list the person twice once they attend as a student.
  update public.trials t
  set is_cancelled = true
  where t.lead_id = p_lead_id and not t.is_cancelled
    and t.trial_date >= private.studio_today(v_lead.studio_id)
    and not exists (select 1 from public.attendance a where a.trial_id = t.id);

  return v_student_id;
end;
$$;

-- =====================================================================
-- Payments: who paid, and which payments were made together
-- =====================================================================

create table public.payment_transactions (
  id                bigint generated always as identity primary key,
  studio_id         bigint not null,
  payer_guardian_id bigint,
  created_at        timestamptz not null default now(),
  created_by        uuid,
  unique (studio_id, id),
  foreign key (studio_id, payer_guardian_id) references public.guardians (studio_id, id)
);

alter table public.payments
  add column transaction_id bigint,
  add foreign key (studio_id, transaction_id) references public.payment_transactions (studio_id, id);
create index payments_transaction_idx on public.payments (transaction_id);

create trigger payment_transactions_no_update before update on public.payment_transactions
  for each row execute function public.tg_block_update();
create trigger payment_transactions_no_delete before delete on public.payment_transactions
  for each row execute function public.tg_block_delete();

create or replace function public.tg_payments_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.studio_id, new.membership_id, new.amount_rupees, new.paid_on, new.method,
      new.reference, new.notes, new.created_at, new.created_by, new.transaction_id)
     is distinct from
     (old.id, old.studio_id, old.membership_id, old.amount_rupees, old.paid_on, old.method,
      old.reference, old.notes, old.created_at, old.created_by, old.transaction_id) then
    raise exception 'payments cannot be edited; void it and record a new one';
  end if;
  if old.voided_at is not null then
    raise exception 'payment is already voided';
  end if;
  if new.voided_at is null then
    raise exception 'the only allowed change to a payment is voiding it';
  end if;
  return new;
end;
$$;

-- A child's payment always names the guardian who paid; an adult pays for themselves.
create function private.assert_payer(p_student_id bigint, p_guardian_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students%rowtype;
begin
  select * into v_student from public.students s where s.id = p_student_id;
  if private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    if p_guardian_id is null then
      raise exception 'choose which guardian paid';
    end if;
    if not exists (select 1 from public.student_guardians sg
                   where sg.student_id = p_student_id and sg.guardian_id = p_guardian_id) then
      raise exception 'that person is not a guardian of this child';
    end if;
  elsif p_guardian_id is not null then
    raise exception 'an adult pays for themselves; no guardian is recorded';
  end if;
end;
$$;

create function private.new_transaction(p_studio_id bigint, p_guardian_id bigint)
returns bigint
language sql security definer set search_path = ''
as $$
  insert into public.payment_transactions (studio_id, payer_guardian_id, created_by)
  values (p_studio_id, p_guardian_id, auth.uid())
  returning id;
$$;

create function private.pay_membership(
  p_transaction_id      bigint,
  p_membership_id       bigint,
  p_amount_rupees       integer,
  p_method              text,
  p_paid_on             date,
  p_reference           text,
  p_notes               text,
  p_activate_start_date date
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m           public.memberships%rowtype;
  v_payment_id  bigint;
  v_outstanding integer;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;

  if p_activate_start_date is not null and v_m.lifecycle <> 'pending_activation' then
    raise exception 'membership is not awaiting activation';
  end if;

  perform set_config('app.change_reason', 'payment recorded', true);
  insert into public.payments (
    studio_id, membership_id, amount_rupees, paid_on, method, reference, notes, created_by, transaction_id)
  values (
    v_m.studio_id, p_membership_id, p_amount_rupees, p_paid_on, p_method, p_reference, p_notes, auth.uid(),
    p_transaction_id)
  returning id into v_payment_id;

  select v_m.amount_due_rupees - coalesce(sum(p.amount_rupees), 0)::integer into v_outstanding
  from public.payments p
  where p.membership_id = p_membership_id and p.voided_at is null;

  if p_activate_start_date is not null then
    perform set_config('app.change_reason', 'activated with payment', true);
    update public.memberships
    set lifecycle = 'activated', start_date = p_activate_start_date
    where id = p_membership_id;
    v_m.lifecycle := 'activated';
  end if;

  return jsonb_build_object(
    'payment_id', v_payment_id,
    'outstanding_rupees', v_outstanding,
    'lifecycle', v_m.lifecycle,
    'needs_activation', v_m.lifecycle = 'pending_activation' and v_outstanding = 0);
end;
$$;

-- Everything create_membership did except taking the first payment.
create function private.create_membership_core(
  p_student_id      bigint,
  p_duration_id     bigint,
  p_payment_rupees  integer,
  p_batch_id        bigint,
  p_combo_id        bigint,
  p_discount_rupees integer,
  p_activate        boolean,
  p_start_date      date,
  p_renewed_from    bigint
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id     bigint;
  v_days          integer;
  v_price         integer;
  v_due           integer;
  v_batch_ids     bigint[];
  v_membership_id bigint;
  v_prev          public.memberships%rowtype;
begin
  select s.studio_id into v_studio_id
  from public.students s
  where s.id = p_student_id and s.archived_at is null;
  perform private.assert_studio_member(v_studio_id);

  if (p_batch_id is null) = (p_combo_id is null) then
    raise exception 'choose exactly one of a batch or a combo';
  end if;
  if p_activate is null then
    raise exception 'activate must be true or false';
  end if;

  if p_renewed_from is not null then
    -- Row lock: two renewals of the same membership can't both pass the checks below.
    select * into v_prev from public.memberships m where m.id = p_renewed_from for update;
    if v_prev.id is null or v_prev.student_id <> p_student_id then
      raise exception 'the membership being renewed was not found for this student';
    end if;
    if v_prev.lifecycle <> 'activated' then
      raise exception 'only an activated membership can be renewed';
    end if;
    if p_batch_id is null or v_prev.combo_id is not null
       or (select array_agg(mb.batch_id) from public.membership_batches mb where mb.membership_id = v_prev.id)
          is distinct from array[p_batch_id] then
      raise exception 'a renewal must be for the same batch';
    end if;
    if exists (select 1 from public.memberships m
               where m.renewed_from_membership_id = v_prev.id and m.lifecycle <> 'cancelled') then
      raise exception 'this membership has already been renewed';
    end if;
  end if;

  select d.days into v_days
  from public.durations d
  where d.id = p_duration_id and d.studio_id = v_studio_id and d.is_active;
  if v_days is null then
    raise exception 'duration not found';
  end if;

  if p_batch_id is not null then
    select bp.price_rupees into v_price
    from public.batch_prices bp
    join public.batches b on b.id = bp.batch_id
    where bp.batch_id = p_batch_id and bp.duration_id = p_duration_id
      and b.studio_id = v_studio_id and b.is_active;
    v_batch_ids := array[p_batch_id];
  else
    select cp.price_rupees into v_price
    from public.combo_prices cp
    join public.combos c on c.id = cp.combo_id
    where cp.combo_id = p_combo_id and cp.duration_id = p_duration_id
      and c.studio_id = v_studio_id and c.is_active;
    select array_agg(cb.batch_id) into v_batch_ids
    from public.combo_batches cb
    where cb.combo_id = p_combo_id;
    if exists (
      select 1 from public.combo_batches cb
      join public.batches b on b.id = cb.batch_id
      where cb.combo_id = p_combo_id and not b.is_active) then
      raise exception 'the combo includes an inactive batch';
    end if;
  end if;

  if v_price is null then
    raise exception 'no price is set for this batch/combo and duration';
  end if;
  if coalesce(cardinality(v_batch_ids), 0) = 0 then
    raise exception 'the combo has no batches';
  end if;
  if p_discount_rupees is null or p_discount_rupees < 0 or p_discount_rupees >= v_price then
    raise exception 'discount must be 0 or more and less than the price';
  end if;

  v_due := v_price - p_discount_rupees;
  if p_payment_rupees is null or p_payment_rupees <= 0 or p_payment_rupees > v_due then
    raise exception 'payment must be more than 0 and at most the amount due (Rs %)', v_due;
  end if;
  if p_payment_rupees = v_due and not p_activate then
    raise exception 'a fully paid membership is always activated';
  end if;
  if p_activate and p_start_date is null then
    raise exception 'a start date is required';
  end if;
  if not p_activate and p_start_date is not null then
    raise exception 'the start date is set when the membership is activated';
  end if;

  perform set_config('app.change_reason', case when p_renewed_from is null then 'membership created' else 'membership renewed' end, true);

  insert into public.memberships (
    studio_id, student_id, combo_id, duration_days, list_price_rupees, discount_rupees,
    lifecycle, start_date, created_by, renewed_from_membership_id)
  values (
    v_studio_id, p_student_id, p_combo_id, v_days, v_price, p_discount_rupees,
    case when p_activate then 'activated' else 'pending_activation' end, p_start_date, auth.uid(), p_renewed_from)
  returning id into v_membership_id;

  insert into public.membership_batches (studio_id, membership_id, batch_id)
  select v_studio_id, v_membership_id, b.batch_id
  from unnest(v_batch_ids) as b(batch_id);

  insert into public.enrollments (studio_id, student_id, batch_id, enrolled_on)
  select v_studio_id, p_student_id, b.batch_id, coalesce(p_start_date, private.studio_today(v_studio_id))
  from unnest(v_batch_ids) as b(batch_id)
  where not exists (
    select 1 from public.enrollments e
    where e.student_id = p_student_id and e.batch_id = b.batch_id and e.ended_on is null);

  return v_membership_id;
end;
$$;

drop function public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint);
create function public.create_membership(
  p_student_id        bigint,
  p_duration_id       bigint,
  p_payment_rupees    integer,
  p_payment_method    text,
  p_batch_id          bigint  default null,
  p_combo_id          bigint  default null,
  p_discount_rupees   integer default 0,
  p_paid_on           date    default null,
  p_activate          boolean default true,
  p_start_date        date    default null,
  p_reference         text    default null,
  p_notes             text    default null,
  p_renewed_from      bigint  default null,
  p_payer_guardian_id bigint  default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id     bigint;
  v_membership_id bigint;
  v_transaction   bigint;
begin
  select s.studio_id into v_studio_id
  from public.students s
  where s.id = p_student_id and s.archived_at is null;
  perform private.assert_studio_member(v_studio_id);
  perform private.assert_payer(p_student_id, p_payer_guardian_id);

  v_membership_id := private.create_membership_core(
    p_student_id, p_duration_id, p_payment_rupees, p_batch_id, p_combo_id, p_discount_rupees,
    p_activate, p_start_date, p_renewed_from);
  v_transaction := private.new_transaction(v_studio_id, p_payer_guardian_id);
  perform private.pay_membership(
    v_transaction, v_membership_id, p_payment_rupees, p_payment_method, p_paid_on, p_reference, p_notes, null);

  return v_membership_id;
end;
$$;

drop function public.record_payment(bigint, integer, text, date, text, text, date);
create function public.record_payment(
  p_membership_id       bigint,
  p_amount_rupees       integer,
  p_method              text,
  p_paid_on             date default null,
  p_reference           text default null,
  p_notes               text default null,
  p_activate_start_date date default null,
  p_payer_guardian_id   bigint default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m           public.memberships%rowtype;
  v_transaction bigint;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id;
  perform private.assert_studio_member(v_m.studio_id);
  perform private.assert_payer(v_m.student_id, p_payer_guardian_id);

  v_transaction := private.new_transaction(v_m.studio_id, p_payer_guardian_id);
  return private.pay_membership(
    v_transaction, p_membership_id, p_amount_rupees, p_method, p_paid_on, p_reference, p_notes, p_activate_start_date);
end;
$$;

-- One payment from one guardian covering several children.
-- p_lines: [{"student_id", "duration_id", "batch_id", "amount_rupees", "discount_rupees", "activate", "start_date", "renewed_from"}
--           (a new or renewed membership)  or  {"membership_id", "amount_rupees", "activate_start_date"} (part of a balance)]
create function public.take_family_payment(
  p_payer_guardian_id bigint,
  p_method            text,
  p_total_rupees      integer,
  p_lines             jsonb,
  p_paid_on           date default null,
  p_reference         text default null,
  p_notes             text default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_guardian    public.guardians%rowtype;
  v_membership  public.memberships%rowtype;
  v_student     public.students%rowtype;
  v_line        jsonb;
  v_sum         integer := 0;
  v_amount      integer;
  v_transaction bigint;
  v_id          bigint;
  v_ids         bigint[] := '{}';
begin
  select * into v_guardian from public.guardians g where g.id = p_payer_guardian_id;
  perform private.assert_studio_member(v_guardian.studio_id);

  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'add at least one line to the payment';
  end if;
  if p_total_rupees is null or p_total_rupees < 1 then
    raise exception 'enter the amount received';
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    if jsonb_typeof(v_line -> 'amount_rupees') is distinct from 'number' or (v_line ->> 'amount_rupees') !~ '^[1-9][0-9]*$' then
      raise exception 'each line needs a whole-rupee amount above 0';
    end if;
    if (v_line ? 'membership_id') = (v_line ? 'student_id') then
      raise exception 'each line is either a payment toward a balance (membership_id) or a new membership (student_id)';
    end if;
    v_sum := v_sum + (v_line ->> 'amount_rupees')::integer;
  end loop;
  if v_sum <> p_total_rupees then
    raise exception 'the lines add up to Rs % but Rs % was received', v_sum, p_total_rupees;
  end if;

  v_transaction := private.new_transaction(v_guardian.studio_id, p_payer_guardian_id);

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_amount := (v_line ->> 'amount_rupees')::integer;

    if v_line ? 'membership_id' then
      select * into v_membership from public.memberships m where m.id = (v_line ->> 'membership_id')::bigint;
      if v_membership.id is null or v_membership.studio_id <> v_guardian.studio_id then
        raise exception 'membership not found';
      end if;
      perform private.assert_payer(v_membership.student_id, p_payer_guardian_id);
      perform private.pay_membership(
        v_transaction, v_membership.id, v_amount, p_method, p_paid_on, p_reference, p_notes,
        (v_line ->> 'activate_start_date')::date);
      v_id := v_membership.id;
    else
      select * into v_student from public.students s where s.id = (v_line ->> 'student_id')::bigint;
      if v_student.id is null or v_student.studio_id <> v_guardian.studio_id or v_student.archived_at is not null then
        raise exception 'student not found';
      end if;
      perform private.assert_payer(v_student.id, p_payer_guardian_id);
      v_id := private.create_membership_core(
        v_student.id, (v_line ->> 'duration_id')::bigint, v_amount, (v_line ->> 'batch_id')::bigint, null,
        coalesce((v_line ->> 'discount_rupees')::integer, 0), (v_line ->> 'activate')::boolean,
        (v_line ->> 'start_date')::date, (v_line ->> 'renewed_from')::bigint);
      perform private.pay_membership(v_transaction, v_id, v_amount, p_method, p_paid_on, p_reference, p_notes, null);
    end if;
    v_ids := v_ids || v_id;
  end loop;

  return jsonb_build_object('transaction_id', v_transaction, 'membership_ids', to_jsonb(v_ids));
end;
$$;

create function public.void_transaction(p_transaction_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_t public.payment_transactions%rowtype;
begin
  select * into v_t from public.payment_transactions t where t.id = p_transaction_id for update;
  perform private.assert_studio_member(v_t.studio_id);

  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;
  if not exists (select 1 from public.payments p where p.transaction_id = p_transaction_id and p.voided_at is null) then
    raise exception 'every payment in this transaction is already voided';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason)
  where transaction_id = p_transaction_id and voided_at is null;
end;
$$;

-- =====================================================================
-- Membership renewal reminders
-- =====================================================================

alter table public.reminder_logs
  add column guardian_id bigint,
  add foreign key (studio_id, guardian_id) references public.guardians (studio_id, id);
alter table public.reminder_logs drop constraint reminder_logs_platform_check;
alter table public.reminder_logs add check (platform in ('ios', 'android', 'web'));

-- A child's reminder goes to the chosen guardian; an adult's to their own phone.
create function public.log_membership_reminder(
  p_membership_id bigint,
  p_guardian_id   bigint,
  p_message       text,
  p_sent          boolean,
  p_platform      text
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_mo        record;
  v_student   public.students%rowtype;
  v_phone     text;
  v_recipient text;
  v_log_id    bigint;
begin
  select * into v_mo from public.membership_overview mo where mo.id = p_membership_id;
  perform private.assert_studio_member(v_mo.studio_id);

  if p_sent is null then
    raise exception 'say whether the reminder was sent';
  end if;
  if v_mo.student_archived then
    raise exception 'this student is archived';
  end if;
  if v_mo.status not in ('expiring_soon', 'expires_today', 'recently_expired') or v_mo.is_renewed then
    raise exception 'this membership does not need a renewal reminder';
  end if;

  select * into v_student from public.students s where s.id = v_mo.student_id;
  if private.is_kid(v_student.studio_id, v_student.date_of_birth) then
    select g.phone into v_phone
    from public.student_guardians sg
    join public.guardians g on g.id = sg.guardian_id
    where sg.student_id = v_student.id and sg.guardian_id = p_guardian_id;
    if v_phone is null then
      raise exception 'choose one of this child''s guardians';
    end if;
    v_recipient := 'guardian';
  else
    if p_guardian_id is not null then
      raise exception 'an adult is reminded on their own phone';
    end if;
    v_phone := v_student.phone;
    v_recipient := 'student';
  end if;

  insert into public.reminder_logs (
    studio_id, membership_id, recipient, phone, message, reminder_kind, outcome, platform, guardian_id)
  values (
    v_mo.studio_id, p_membership_id, v_recipient, v_phone, p_message, v_mo.status,
    case when p_sent then 'owner_confirmed_sent' else 'owner_confirmed_not_sent' end, p_platform, p_guardian_id)
  returning id into v_log_id;

  return v_log_id;
end;
$$;

-- =====================================================================
-- Views
-- =====================================================================

-- Guardians show only for children; an adult's stored guardians stay hidden.
create view public.student_overview with (security_invoker = true) as
select
  st.id,
  st.studio_id,
  st.student_number,
  st.full_name,
  st.phone,
  st.email,
  st.date_of_birth,
  extract(year from age(t.today, st.date_of_birth))::integer as age_years,
  (extract(year from age(t.today, st.date_of_birth)) < 18) as is_kid,
  st.joined_on,
  st.archived_at,
  case
    when st.archived_at is not null then 'archived'
    when bool_or(mo.status = 'expires_today' and not mo.is_renewed) then 'expires_today'
    when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then 'active'
    when bool_or(mo.status = 'awaiting_activation') then 'awaiting_activation'
    when bool_or(mo.status = 'upcoming') then 'upcoming'
    when bool_or(mo.status = 'recently_expired') then 'recently_expired'
    when bool_or(mo.status = 'expired') then 'inactive'
    else 'new'
  end as status,
  coalesce(sum(mo.outstanding_rupees) filter (where mo.status <> 'cancelled'), 0)::integer as outstanding_rupees,
  max(mo.end_date) filter (where mo.status <> 'cancelled') as latest_end_date,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_phone,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_phone,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_id,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_id
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today;

-- Every stored link, including an adult's hidden ones; is_kid says whether it is currently in use.
create view public.student_guardian_overview with (security_invoker = true) as
select
  sg.studio_id,
  sg.student_id,
  st.student_number,
  st.full_name as student_name,
  (st.archived_at is not null) as student_archived,
  (extract(year from age((now() at time zone s.timezone)::date, st.date_of_birth)) < 18) as is_kid,
  sg.slot,
  g.id as guardian_id,
  g.full_name as guardian_name,
  g.phone as guardian_phone
from public.student_guardians sg
join public.students st on st.id = sg.student_id
join public.studios s on s.id = st.studio_id
join public.guardians g on g.id = sg.guardian_id;

create view public.payment_history with (security_invoker = true) as
select
  p.id as payment_id,
  p.studio_id,
  p.transaction_id,
  p.membership_id,
  m.student_id,
  st.student_number,
  st.full_name as student_name,
  p.amount_rupees,
  p.paid_on,
  p.method,
  p.reference,
  p.notes,
  p.created_at,
  p.voided_at,
  p.void_reason,
  t.payer_guardian_id,
  g.full_name as payer_name,
  g.phone as payer_phone
from public.payments p
join public.memberships m on m.id = p.membership_id
join public.students st on st.id = m.student_id
left join public.payment_transactions t on t.id = p.transaction_id
left join public.guardians g on g.id = t.payer_guardian_id;

-- =====================================================================
-- Security
-- =====================================================================

alter table public.guardians            enable row level security;
alter table public.student_guardians    enable row level security;
alter table public.payment_transactions enable row level security;

create policy guardians_select on public.guardians for select to authenticated
  using (private.is_studio_member(studio_id));
create policy student_guardians_select on public.student_guardians for select to authenticated
  using (private.is_studio_member(studio_id));
create policy payment_transactions_select on public.payment_transactions for select to authenticated
  using (private.is_studio_member(studio_id));

create trigger guardians_audit after insert or update or delete on public.guardians
  for each row execute function public.tg_audit();
create trigger student_guardians_audit after insert or update or delete on public.student_guardians
  for each row execute function public.tg_audit();
create trigger payment_transactions_audit after insert or update or delete on public.payment_transactions
  for each row execute function public.tg_audit();

-- Reminders are logged only through log_membership_reminder, which checks who may be messaged.
revoke insert on public.reminder_logs from authenticated;

revoke all on public.guardians, public.student_guardians, public.payment_transactions,
  public.student_overview, public.student_guardian_overview, public.payment_history from anon, authenticated;
grant select on public.guardians, public.student_guardians, public.payment_transactions,
  public.student_overview, public.student_guardian_overview, public.payment_history to authenticated;

revoke execute on function
  private.is_kid(bigint, date),
  private.check_student_contact(bigint),
  private.tg_student_contact(),
  private.set_student_guardians(bigint, bigint, jsonb),
  private.assert_payer(bigint, bigint),
  private.new_transaction(bigint, bigint),
  private.pay_membership(bigint, bigint, integer, text, date, text, text, date),
  private.create_membership_core(bigint, bigint, integer, bigint, bigint, integer, boolean, date, bigint)
from public, anon, authenticated;

revoke execute on function
  public.create_student(bigint, text, date, text, text, jsonb),
  public.update_student(bigint, text, date, text, text, jsonb),
  public.book_trial(bigint, date, text, text, text, text, text, text, text, text, text),
  public.log_trial_reminder(bigint, text, boolean, integer),
  public.convert_lead_to_student(bigint, date, text, jsonb, text, text),
  public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint, bigint),
  public.record_payment(bigint, integer, text, date, text, text, date, bigint),
  public.take_family_payment(bigint, text, integer, jsonb, date, text, text),
  public.void_transaction(bigint, text),
  public.log_membership_reminder(bigint, bigint, text, boolean, text)
from public, anon, authenticated;
grant execute on function
  public.create_student(bigint, text, date, text, text, jsonb),
  public.update_student(bigint, text, date, text, text, jsonb),
  public.book_trial(bigint, date, text, text, text, text, text, text, text, text, text),
  public.log_trial_reminder(bigint, text, boolean, integer),
  public.convert_lead_to_student(bigint, date, text, jsonb, text, text),
  public.create_membership(bigint, bigint, integer, text, bigint, bigint, integer, date, boolean, date, text, text, bigint, bigint),
  public.record_payment(bigint, integer, text, date, text, text, date, bigint),
  public.take_family_payment(bigint, text, integer, jsonb, date, text, text),
  public.void_transaction(bigint, text),
  public.log_membership_reminder(bigint, bigint, text, boolean, text)
to authenticated;
````

### `supabase/migrations/20261013000000_guardian_wording.sql`

````sql
-- Wording only: the trial reminder errors say "primary" and "secondary" guardian.
-- Needed only if 20261012000000 was applied before its wording changed; on a fresh database it changes nothing.

create or replace function public.log_trial_reminder(p_lead_id bigint, p_message text, p_sent boolean, p_slot integer default 1)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead   public.leads%rowtype;
  v_trial  public.trials%rowtype;
  v_phone  text;
  v_to     text;
  v_log_id bigint;
begin
  select * into v_lead from public.leads l where l.id = p_lead_id;
  perform private.assert_studio_member(v_lead.studio_id);

  if p_sent is null then
    raise exception 'say whether the reminder was sent';
  end if;
  if p_slot is null or p_slot not in (1, 2) then
    raise exception 'choose the primary or the secondary guardian';
  end if;
  if v_lead.converted_student_id is not null then
    raise exception 'this person is already a student';
  end if;
  select * into v_trial from public.trials t where t.lead_id = p_lead_id and not t.is_cancelled;
  if v_trial.id is null then
    raise exception 'this person has no trial to follow up';
  end if;
  -- Trial day through 14 days after it (same window as trial_overview.stage = 'follow_up').
  if private.studio_today(v_lead.studio_id) not between v_trial.trial_date and v_trial.trial_date + 14 then
    raise exception 'reminders can only be sent from the trial day until 14 days after it';
  end if;

  if v_lead.guardian_phone is null then
    if p_slot = 2 then
      raise exception 'there is no secondary guardian';
    end if;
    v_phone := v_lead.phone;
    v_to := 'trial_member';
  else
    if p_slot = 2 and v_lead.guardian2_phone is null then
      raise exception 'there is no secondary guardian';
    end if;
    v_phone := case when p_slot = 2 then v_lead.guardian2_phone else v_lead.guardian_phone end;
    v_to := 'guardian';
  end if;

  insert into public.trial_reminder_logs (studio_id, lead_id, trial_id, recipient, phone, message, outcome)
  values (
    v_lead.studio_id, p_lead_id, v_trial.id, v_to, v_phone, p_message,
    case when p_sent then 'owner_confirmed_sent' else 'owner_confirmed_not_sent' end)
  returning id into v_log_id;

  return v_log_id;
end;
$$;
````

### `supabase/migrations/20261014000000_cancel_membership_ends_enrolment.sql`

````sql
-- Cancelling a membership also ends the student's enrolment in its batches, unless another membership
-- (not cancelled) still covers that batch. Otherwise a cancelled membership kept counting toward batch capacity.

create or replace function public.cancel_membership(p_membership_id bigint, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);

  if v_m.lifecycle = 'cancelled' then
    raise exception 'membership is already cancelled';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.payments
  set voided_at = now(), voided_by = auth.uid(), void_reason = 'membership cancelled: ' || trim(p_reason)
  where membership_id = p_membership_id and voided_at is null;

  update public.memberships
  set lifecycle = 'cancelled', cancelled_at = now(), cancel_reason = trim(p_reason)
  where id = p_membership_id;

  update public.enrollments e
  set ended_on = greatest(e.enrolled_on, private.studio_today(v_m.studio_id))
  where e.student_id = v_m.student_id and e.ended_on is null
    and e.batch_id in (select mb.batch_id from public.membership_batches mb where mb.membership_id = p_membership_id)
    and not exists (
      select 1
      from public.memberships o
      join public.membership_batches ob on ob.membership_id = o.id
      where o.student_id = v_m.student_id and o.id <> p_membership_id and o.lifecycle <> 'cancelled'
        and ob.batch_id = e.batch_id);
end;
$$;
````

### `supabase/migrations/20261015000000_recently_renewed.sql`

````sql
-- "Recently renewed": a renewal that started within the last 7 days (counting its start date).
-- A student whose status would otherwise be Active shows it; expiring, awaiting and other warnings still win.

create or replace view public.membership_overview with (security_invoker = true) as
with paid as (
  select p.membership_id, sum(p.amount_rupees)::integer as paid_rupees
  from public.payments p
  where p.voided_at is null
  group by p.membership_id
)
select
  m.id,
  m.studio_id,
  m.student_id,
  m.combo_id,
  m.duration_days,
  m.list_price_rupees,
  m.discount_rupees,
  m.amount_due_rupees,
  coalesce(pd.paid_rupees, 0)                       as paid_rupees,
  m.amount_due_rupees - coalesce(pd.paid_rupees, 0) as outstanding_rupees,
  m.lifecycle,
  m.start_date,
  m.end_date,
  case when m.end_date >= t.today then m.end_date - t.today end as days_left,
  case
    when m.lifecycle = 'cancelled'                                          then 'cancelled'
    when m.lifecycle = 'pending_activation'                                 then 'awaiting_activation'
    when m.start_date > t.today                                             then 'upcoming'
    when m.end_date = t.today                                               then 'expires_today'
    when m.end_date > t.today and m.end_date - t.today <= s.expiring_soon_days then 'expiring_soon'
    when m.end_date > t.today                                               then 'active'
    when t.today - m.end_date <= s.recently_expired_days                    then 'recently_expired'
    else 'expired'
  end as status,
  m.created_at,
  exists (select 1 from public.memberships r
          where r.renewed_from_membership_id = m.id and r.lifecycle <> 'cancelled') as is_renewed,
  (st.archived_at is not null) as student_archived,
  (m.renewed_from_membership_id is not null and m.lifecycle = 'activated'
   and m.start_date between t.today - 7 and t.today) as recently_renewed
from public.memberships m
join public.studios s on s.id = m.studio_id
join public.students st on st.id = m.student_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join paid pd on pd.membership_id = m.id;

create or replace view public.student_overview with (security_invoker = true) as
select
  st.id,
  st.studio_id,
  st.student_number,
  st.full_name,
  st.phone,
  st.email,
  st.date_of_birth,
  extract(year from age(t.today, st.date_of_birth))::integer as age_years,
  (extract(year from age(t.today, st.date_of_birth)) < 18) as is_kid,
  st.joined_on,
  st.archived_at,
  case
    when st.archived_at is not null then 'archived'
    when bool_or(mo.status = 'expires_today' and not mo.is_renewed) then 'expires_today'
    when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then
      case when bool_or(mo.recently_renewed) then 'recently_renewed' else 'active' end
    when bool_or(mo.status = 'awaiting_activation') then 'awaiting_activation'
    when bool_or(mo.status = 'upcoming') then 'upcoming'
    when bool_or(mo.status = 'recently_expired') then 'recently_expired'
    when bool_or(mo.status = 'expired') then 'inactive'
    else 'new'
  end as status,
  coalesce(sum(mo.outstanding_rupees) filter (where mo.status <> 'cancelled'), 0)::integer as outstanding_rupees,
  max(mo.end_date) filter (where mo.status <> 'cancelled') as latest_end_date,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_phone,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_phone,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_id,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_id
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today;
````

### `supabase/migrations/20261016000000_pause_memberships.sql`

````sql
-- Pausing a membership: the owner puts it on hold for a number of days, months or years and the end date moves
-- later by the length of the pause. Resuming early takes the unused days back. A renewal that already exists is
-- moved by the same number of days. A paused student is listed in the attendance list as "Paused" but cannot be marked.

drop view public.student_overview;
drop view public.membership_overview;

-- end_date used to be start + duration - 1. pause_days is the total length of the pauses applied so far.
alter table public.memberships add column pause_days integer not null default 0 check (pause_days >= 0);
alter table public.memberships drop column end_date;
alter table public.memberships
  add column end_date date generated always as (start_date + (duration_days - 1 + pause_days)) stored;
create index memberships_end_date_idx on public.memberships (studio_id, end_date);

-- paused_from is the first paused day; resume_on is the first day back (the pause covers paused_from up to,
-- not including, resume_on). planned_resume_on keeps what was first agreed when a pause is ended early.
create table public.membership_pauses (
  id                bigint generated always as identity primary key,
  studio_id         bigint not null,
  membership_id     bigint not null,
  paused_from       date not null,
  planned_resume_on date not null,
  resume_on         date not null,
  length_amount     integer not null check (length_amount > 0),
  length_unit       text not null check (length_unit in ('days', 'months', 'years')),
  days              integer generated always as (resume_on - paused_from) stored,
  created_at        timestamptz not null default now(),
  created_by        uuid,
  check (planned_resume_on > paused_from),
  check (resume_on >= paused_from and resume_on <= planned_resume_on),
  unique (studio_id, id),
  foreign key (studio_id, membership_id) references public.memberships (studio_id, id)
);
create index membership_pauses_membership_idx on public.membership_pauses (membership_id);

create trigger membership_pauses_no_delete before delete on public.membership_pauses
  for each row execute function public.tg_block_delete();
create trigger membership_pauses_audit after insert or update or delete on public.membership_pauses
  for each row execute function public.tg_audit();

alter table public.membership_pauses enable row level security;
create policy membership_pauses_select on public.membership_pauses for select to authenticated
  using (private.is_studio_member(studio_id));

create or replace function public.tg_memberships_before_update()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if (new.id, new.studio_id, new.student_id, new.combo_id, new.duration_days,
      new.list_price_rupees, new.discount_rupees, new.created_at, new.created_by, new.renewed_from_membership_id)
     is distinct from
     (old.id, old.studio_id, old.student_id, old.combo_id, old.duration_days,
      old.list_price_rupees, old.discount_rupees, old.created_at, old.created_by, old.renewed_from_membership_id) then
    raise exception 'membership price and terms cannot be changed; cancel it and create a new one';
  end if;
  if old.lifecycle = 'cancelled' then
    raise exception 'membership is cancelled';
  end if;
  if old.lifecycle = 'activated' and new.lifecycle = 'pending_activation' then
    raise exception 'an activated membership cannot go back to awaiting activation';
  end if;
  if old.start_date is not null and new.start_date is distinct from old.start_date
     and coalesce(current_setting('app.change_reason', true), '') = '' then
    raise exception 'a reason is required to change the start date';
  end if;
  if new.pause_days is distinct from old.pause_days
     and coalesce(current_setting('app.change_reason', true), '') = '' then
    raise exception 'pause days can only change by pausing or resuming a membership';
  end if;
  return new;
end;
$$;

-- The pause days on a membership always equal the days of its recorded pauses; checked at commit.
create function private.check_pause_totals(p_membership_id bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_recorded integer;
  v_total    integer;
begin
  select m.pause_days into v_recorded from public.memberships m where m.id = p_membership_id;
  if v_recorded is null then
    return;
  end if;
  select coalesce(sum(p.days), 0) into v_total from public.membership_pauses p where p.membership_id = p_membership_id;
  if v_recorded <> v_total then
    raise exception 'the pause days of a membership must match its recorded pauses';
  end if;
end;
$$;

create function private.tg_pause_totals()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_table_name = 'memberships' then
    perform private.check_pause_totals(new.id);
  else
    perform private.check_pause_totals(case when tg_op = 'DELETE' then old.membership_id else new.membership_id end);
  end if;
  return null;
end;
$$;

create constraint trigger membership_pauses_totals after insert or update or delete on public.membership_pauses
  deferrable initially deferred for each row execute function private.tg_pause_totals();
create constraint trigger memberships_pause_totals after update of pause_days on public.memberships
  deferrable initially deferred for each row execute function private.tg_pause_totals();

-- Renewals of a paused membership (and renewals of those) move by the same number of days; negative days move them back.
create function private.shift_renewals(p_membership_id bigint, p_days integer)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id bigint;
  v_ids       bigint[];
begin
  with recursive chain as (
    select r.id from public.memberships r
    where r.renewed_from_membership_id = p_membership_id and r.lifecycle <> 'cancelled'
    union all
    select r.id from public.memberships r
    join chain c on r.renewed_from_membership_id = c.id
    where r.lifecycle <> 'cancelled')
  select array_agg(c.id) into v_ids from chain c;
  if v_ids is null then
    return;
  end if;

  select m.studio_id into v_studio_id from public.memberships m where m.id = p_membership_id;
  perform 1 from public.memberships r where r.id = any (v_ids) for update;
  if exists (select 1 from public.memberships r
             where r.id = any (v_ids) and r.lifecycle = 'activated' and r.start_date <= private.studio_today(v_studio_id)) then
    raise exception 'the renewal has already started, so this membership cannot be paused or resumed';
  end if;

  perform set_config('app.change_reason',
    case when p_days > 0 then 'moved because the earlier membership was paused'
         else 'moved back because the earlier membership was resumed early' end, true);
  update public.memberships r
  set start_date = r.start_date + p_days
  where r.id = any (v_ids) and r.lifecycle = 'activated';
end;
$$;

create function public.pause_membership(
  p_membership_id bigint,
  p_amount        integer,
  p_unit          text,
  p_start_date    date default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m      public.memberships%rowtype;
  v_today  date;
  v_start  date;
  v_resume date;
  v_days   integer;
  v_id     bigint;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);
  v_today := private.studio_today(v_m.studio_id);

  if v_m.lifecycle = 'cancelled' then
    raise exception 'a cancelled membership cannot be paused';
  end if;
  if v_m.lifecycle = 'pending_activation' then
    raise exception 'a membership awaiting activation cannot be paused';
  end if;
  if p_amount is null or p_amount < 1 then
    raise exception 'enter the pause length as a whole number above 0';
  end if;
  if p_unit is null or p_unit not in ('days', 'months', 'years') then
    raise exception 'choose days, months or years';
  end if;
  if (p_unit = 'days' and p_amount > 1826) or (p_unit = 'months' and p_amount > 60) or (p_unit = 'years' and p_amount > 5) then
    raise exception 'a pause can be at most 5 years';
  end if;

  v_start := coalesce(p_start_date, v_today);
  if v_m.end_date < v_today then
    raise exception 'this membership has already ended';
  end if;
  if v_start < v_today then
    raise exception 'a pause cannot start in the past';
  end if;
  if v_start > v_today + 30 then
    raise exception 'a pause can start at most 30 days from today';
  end if;
  if v_start < v_m.start_date then
    raise exception 'a pause cannot start before the membership does';
  end if;
  if v_start > v_m.end_date then
    raise exception 'a pause cannot start after the membership ends';
  end if;

  v_resume := case p_unit
    when 'days' then v_start + p_amount
    when 'months' then (v_start + make_interval(months => p_amount))::date
    else (v_start + make_interval(years => p_amount))::date end;
  v_days := v_resume - v_start;

  if exists (select 1 from public.membership_pauses p
             where p.membership_id = v_m.id and p.days > 0 and p.paused_from < v_resume and p.resume_on > v_start) then
    raise exception 'this membership already has a pause in that period';
  end if;

  perform private.shift_renewals(v_m.id, v_days);

  perform set_config('app.change_reason', 'membership paused', true);
  insert into public.membership_pauses (studio_id, membership_id, paused_from, planned_resume_on, resume_on, length_amount, length_unit, created_by)
  values (v_m.studio_id, v_m.id, v_start, v_resume, v_resume, p_amount, p_unit, auth.uid())
  returning id into v_id;
  update public.memberships set pause_days = pause_days + v_days where id = v_m.id;

  return jsonb_build_object(
    'pause_id', v_id, 'paused_from', v_start, 'resume_on', v_resume, 'days', v_days,
    'end_date', v_m.end_date + v_days);
end;
$$;

-- Ends the pause that is running today, or cancels the next one that has not started. The unused days are taken back.
create function public.resume_membership(p_membership_id bigint)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_m        public.memberships%rowtype;
  v_p        public.membership_pauses%rowtype;
  v_today    date;
  v_back_on  date;
  v_returned integer;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);
  v_today := private.studio_today(v_m.studio_id);

  if v_m.lifecycle = 'cancelled' then
    raise exception 'a cancelled membership has no pause to end';
  end if;

  select * into v_p from public.membership_pauses p
  where p.membership_id = v_m.id and p.days > 0 and p.paused_from <= v_today and p.resume_on > v_today
  order by p.paused_from limit 1;
  if v_p.id is null then
    select * into v_p from public.membership_pauses p
    where p.membership_id = v_m.id and p.days > 0 and p.paused_from > v_today
    order by p.paused_from limit 1;
  end if;
  if v_p.id is null then
    raise exception 'this membership has no pause to end';
  end if;

  v_back_on := greatest(v_today, v_p.paused_from);
  v_returned := v_p.resume_on - v_back_on;

  perform private.shift_renewals(v_m.id, -v_returned);

  perform set_config('app.change_reason', 'membership resumed', true);
  update public.membership_pauses set resume_on = v_back_on where id = v_p.id;
  update public.memberships set pause_days = pause_days - v_returned where id = v_m.id;

  return jsonb_build_object('pause_id', v_p.id, 'resume_on', v_back_on, 'returned_days', v_returned, 'end_date', v_m.end_date - v_returned);
end;
$$;

-- The start date of a membership with a pause that is running or still to come cannot be corrected.
create or replace function public.correct_membership_start_date(p_membership_id bigint, p_start_date date, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_m public.memberships%rowtype;
begin
  select * into v_m from public.memberships m where m.id = p_membership_id for update;
  perform private.assert_studio_member(v_m.studio_id);

  if v_m.lifecycle <> 'activated' then
    raise exception 'only an activated membership can have its start date corrected';
  end if;
  if p_start_date is null then
    raise exception 'a start date is required';
  end if;
  if coalesce(length(trim(p_reason)), 0) = 0 then
    raise exception 'a reason is required';
  end if;
  if exists (select 1 from public.membership_pauses p
             where p.membership_id = p_membership_id and p.days > 0 and p.resume_on > private.studio_today(v_m.studio_id)) then
    raise exception 'resume the pause before changing the start date';
  end if;

  perform set_config('app.change_reason', trim(p_reason), true);
  update public.memberships set start_date = p_start_date where id = p_membership_id;
end;
$$;

-- =====================================================================
-- Attendance: a paused student is listed (tagged) but cannot be marked and is never "not marked".
-- =====================================================================

drop function public.attendance_roster(bigint, date);
create function public.attendance_roster(p_batch_id bigint, p_session_date date)
returns table (student_id bigint, student_number integer, trial_id bigint, full_name text, is_trial boolean,
               attendance_status text, is_paused boolean, pause_days_left integer)
language sql stable security invoker set search_path = ''
as $$
  select st.id, st.student_number, null::bigint, st.full_name, false, a.status,
         (pz.resume_on is not null), (pz.resume_on - p_session_date)
  from public.students st
  join public.studios s on s.id = st.studio_id
  left join public.class_sessions cs on cs.batch_id = p_batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = st.id
  left join lateral (
    select p.resume_on
    from public.membership_pauses p
    join public.memberships pm on pm.id = p.membership_id
    join public.membership_batches pb on pb.membership_id = p.membership_id and pb.batch_id = p_batch_id
    where pm.student_id = st.id and pm.lifecycle = 'activated' and p.days > 0
      and p_session_date >= p.paused_from and p_session_date < p.resume_on
    order by p.resume_on desc limit 1
  ) pz on true
  where st.id in (
      select m.student_id
      from public.membership_batches mb
      join public.memberships m on m.id = mb.membership_id
      where mb.batch_id = p_batch_id
        and m.lifecycle = 'activated' and p_session_date between m.start_date and m.end_date)
    -- Same cut-off as archiving's end of enrolment: still listed on the day they were archived.
    and (st.archived_at is null or p_session_date <= (st.archived_at at time zone s.timezone)::date)
  union all
  select null::bigint, null::integer, tr.id, l.full_name, true, a.status, false, null::integer
  from public.trials tr
  join public.leads l on l.id = tr.lead_id
  left join public.class_sessions cs on cs.batch_id = tr.batch_id and cs.session_date = p_session_date
  left join public.attendance a on a.session_id = cs.id and a.trial_id = tr.id
  where tr.batch_id = p_batch_id and tr.trial_date = p_session_date and not tr.is_cancelled
  order by 5, 4;
$$;

create or replace function public.mark_attendance(p_batch_id bigint, p_session_date date, p_entries jsonb)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_studio_id  bigint;
  v_session_id bigint;
  v_invalid    integer;
begin
  select b.studio_id into v_studio_id from public.batches b where b.id = p_batch_id;
  perform private.assert_studio_member(v_studio_id);

  if p_session_date is null or p_session_date > private.studio_today(v_studio_id) then
    raise exception 'attendance cannot be marked for a future date';
  end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) = 0 then
    raise exception 'entries must be a non-empty array';
  end if;

  with roster as materialized (
    select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r where not r.is_paused
  )
  select count(*) into v_invalid
  from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint, status text)
  where num_nonnulls(e.student_id, e.trial_id) <> 1
     or e.status is null or e.status not in ('present', 'absent')
     or not exists (select 1 from roster r
                    where r.student_id is not distinct from e.student_id and r.trial_id is not distinct from e.trial_id);
  if v_invalid > 0 then
    raise exception '% attendance entries are invalid (no active membership on that date, membership paused, wrong trial, or bad status)', v_invalid;
  end if;

  -- Students and trials are checked separately: student #1 and trial #1 are different people.
  if (select count(e.student_id) <> count(distinct e.student_id) or count(e.trial_id) <> count(distinct e.trial_id)
      from jsonb_to_recordset(p_entries) as e(student_id bigint, trial_id bigint)) then
    raise exception 'each student or trial can appear only once';
  end if;

  perform set_config('app.change_reason', 'attendance marked', true);

  insert into public.class_sessions (studio_id, batch_id, session_date, created_by)
  values (v_studio_id, p_batch_id, p_session_date, auth.uid())
  on conflict (batch_id, session_date) do nothing;

  select cs.id into v_session_id
  from public.class_sessions cs
  where cs.batch_id = p_batch_id and cs.session_date = p_session_date;

  insert into public.attendance (studio_id, session_id, student_id, status, marked_by)
  select v_studio_id, v_session_id, e.student_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(student_id bigint, status text)
  where e.student_id is not null
  on conflict (session_id, student_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  insert into public.attendance (studio_id, session_id, trial_id, status, marked_by)
  select v_studio_id, v_session_id, e.trial_id, e.status, auth.uid()
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  where e.trial_id is not null
  on conflict (session_id, trial_id)
  do update set status = excluded.status, marked_at = now(), marked_by = excluded.marked_by;

  -- Attending a trial moves the lead forward so the follow-up becomes due.
  update public.leads l
  set status = 'trial_attended'
  from jsonb_to_recordset(p_entries) as e(trial_id bigint, status text)
  join public.trials tr on tr.id = e.trial_id
  where e.status = 'present' and l.id = tr.lead_id
    and l.status in ('new', 'contacted', 'trial_scheduled');

  return v_session_id;
end;
$$;

create or replace function public.student_attendance(p_student_id bigint)
returns table (batch_id bigint, batch_name text, class_date date, status text,
               membership_id bigint, membership_start date, membership_end date)
language sql stable security invoker set search_path = ''
as $$
  with days as (
    select mb.batch_id, m.id as membership_id, m.start_date, m.end_date, d::date as class_date
    from public.memberships m
    join public.membership_batches mb on mb.membership_id = m.id
    join public.students st on st.id = m.student_id
    join public.studios s on s.id = m.studio_id
    cross join lateral generate_series(m.start_date, least(m.end_date, private.studio_today(m.studio_id)), interval '1 day') d
    where m.student_id = p_student_id and m.lifecycle = 'activated'
      and (st.archived_at is null or d::date <= (st.archived_at at time zone s.timezone)::date)
      and not exists (select 1 from public.membership_pauses p
                      where p.membership_id = m.id and p.days > 0 and d::date >= p.paused_from and d::date < p.resume_on)
  )
  select dy.batch_id, b.name, dy.class_date, a.status, dy.membership_id, dy.start_date, dy.end_date
  from days dy
  join public.batches b on b.id = dy.batch_id
  left join public.class_sessions cs on cs.batch_id = dy.batch_id and cs.session_date = dy.class_date
  left join public.attendance a on a.session_id = cs.id and a.student_id = p_student_id
  where cs.id is not null
     or (b.is_active and dy.class_date < private.studio_today(b.studio_id)
         and exists (select 1 from public.batch_schedules bs
                     where bs.batch_id = dy.batch_id and bs.day_of_week = extract(isodow from dy.class_date)))
  order by dy.class_date desc, b.name;
$$;

create or replace function public.unmarked_classes(p_studio_id bigint)
returns table (batch_id bigint, batch_name text, class_date date)
language sql stable security invoker set search_path = ''
as $$
  select b.id, b.name, d::date
  from public.batches b
  cross join lateral generate_series(private.studio_today(b.studio_id) - 7, private.studio_today(b.studio_id) - 1, interval '1 day') d
  where b.studio_id = p_studio_id and b.is_active
    and exists (select 1 from public.batch_schedules bs where bs.batch_id = b.id and bs.day_of_week = extract(isodow from d))
    and not exists (select 1 from public.class_sessions cs where cs.batch_id = b.id and cs.session_date = d::date)
    and exists (select 1 from public.attendance_roster(b.id, d::date) r where not r.is_paused)
  order by d desc, b.name;
$$;

-- =====================================================================
-- Views: a running pause makes the status 'paused'
-- =====================================================================

create view public.membership_overview with (security_invoker = true) as
with paid as (
  select p.membership_id, sum(p.amount_rupees)::integer as paid_rupees
  from public.payments p
  where p.voided_at is null
  group by p.membership_id
)
select
  m.id,
  m.studio_id,
  m.student_id,
  m.combo_id,
  m.duration_days,
  m.list_price_rupees,
  m.discount_rupees,
  m.amount_due_rupees,
  coalesce(pd.paid_rupees, 0)                       as paid_rupees,
  m.amount_due_rupees - coalesce(pd.paid_rupees, 0) as outstanding_rupees,
  m.lifecycle,
  m.start_date,
  m.end_date,
  case when m.end_date >= t.today then m.end_date - t.today end as days_left,
  case
    when m.lifecycle = 'cancelled'                                          then 'cancelled'
    when m.lifecycle = 'pending_activation'                                 then 'awaiting_activation'
    when pz.paused_from <= t.today                                          then 'paused'
    when m.start_date > t.today                                             then 'upcoming'
    when m.end_date = t.today                                               then 'expires_today'
    when m.end_date > t.today and m.end_date - t.today <= s.expiring_soon_days then 'expiring_soon'
    when m.end_date > t.today                                               then 'active'
    when t.today - m.end_date <= s.recently_expired_days                    then 'recently_expired'
    else 'expired'
  end as status,
  m.created_at,
  exists (select 1 from public.memberships r
          where r.renewed_from_membership_id = m.id and r.lifecycle <> 'cancelled') as is_renewed,
  (st.archived_at is not null) as student_archived,
  (m.renewed_from_membership_id is not null and m.lifecycle = 'activated'
   and m.start_date between t.today - 7 and t.today) as recently_renewed,
  pz.paused_from as pause_from,
  pz.resume_on as pause_resume_on,
  case when pz.paused_from <= t.today then pz.resume_on - t.today end as pause_days_left
from public.memberships m
join public.studios s on s.id = m.studio_id
join public.students st on st.id = m.student_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join paid pd on pd.membership_id = m.id
left join lateral (
  select p.paused_from, p.resume_on
  from public.membership_pauses p
  where p.membership_id = m.id and p.days > 0 and p.resume_on > t.today
  order by p.paused_from limit 1
) pz on m.lifecycle = 'activated';

create view public.student_overview with (security_invoker = true) as
select
  st.id,
  st.studio_id,
  st.student_number,
  st.full_name,
  st.phone,
  st.email,
  st.date_of_birth,
  extract(year from age(t.today, st.date_of_birth))::integer as age_years,
  (extract(year from age(t.today, st.date_of_birth)) < 18) as is_kid,
  st.joined_on,
  st.archived_at,
  case
    when st.archived_at is not null then 'archived'
    when bool_or(mo.status = 'expires_today' and not mo.is_renewed) then 'expires_today'
    when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'
    when bool_or(mo.status in ('active', 'expiring_soon', 'expires_today')) then
      case when bool_or(mo.recently_renewed) then 'recently_renewed' else 'active' end
    when bool_or(mo.status = 'paused') then 'paused'
    when bool_or(mo.status = 'awaiting_activation') then 'awaiting_activation'
    when bool_or(mo.status = 'upcoming') then 'upcoming'
    when bool_or(mo.status = 'recently_expired') then 'recently_expired'
    when bool_or(mo.status = 'expired') then 'inactive'
    else 'new'
  end as status,
  coalesce(sum(mo.outstanding_rupees) filter (where mo.status <> 'cancelled'), 0)::integer as outstanding_rupees,
  max(mo.end_date) filter (where mo.status <> 'cancelled') as latest_end_date,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_phone,
  (select g.full_name from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_name,
  (select g.phone from public.student_guardians sg join public.guardians g on g.id = sg.guardian_id
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_phone,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 1 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian1_id,
  (select sg.guardian_id from public.student_guardians sg
   where sg.student_id = st.id and sg.slot = 2 and extract(year from age(t.today, st.date_of_birth)) < 18) as guardian2_id
from public.students st
join public.studios s on s.id = st.studio_id
cross join lateral (select (now() at time zone s.timezone)::date as today) t
left join public.membership_overview mo on mo.student_id = st.id
group by st.id, t.today;

-- =====================================================================
-- Security
-- =====================================================================

revoke all on public.membership_pauses, public.membership_overview, public.student_overview from anon, authenticated;
grant select on public.membership_pauses, public.membership_overview, public.student_overview to authenticated;

revoke execute on function
  private.check_pause_totals(bigint),
  private.tg_pause_totals(),
  private.shift_renewals(bigint, integer)
from public, anon, authenticated;

revoke execute on function
  public.pause_membership(bigint, integer, text, date),
  public.resume_membership(bigint),
  public.attendance_roster(bigint, date)
from public, anon, authenticated;
grant execute on function
  public.pause_membership(bigint, integer, text, date),
  public.resume_membership(bigint),
  public.attendance_roster(bigint, date)
to authenticated;
````

### `supabase/dev/reset_schema.sql`

````sql
-- DEV ONLY: removes every object created by the initial schema so the migration can be re-applied.
-- Refuses to run if the database contains any students or payments.

do $$
begin
  if to_regclass('public.students') is not null then
    if exists (select 1 from public.students) then
      raise exception 'ABORTED: students exist - this is not an empty dev database';
    end if;
  end if;
  if to_regclass('public.payments') is not null then
    if exists (select 1 from public.payments) then
      raise exception 'ABORTED: payments exist - this is not an empty dev database';
    end if;
  end if;
end;
$$;

drop view if exists
  public.todays_classes, public.batch_overview, public.student_overview, public.membership_overview;

drop table if exists
  public.audit_log, public.reminder_logs, public.trial_reminder_logs, public.attendance, public.class_sessions, public.payments,
  public.payment_transactions, public.student_guardians, public.guardians, public.membership_pauses,
  public.membership_batches, public.memberships, public.trials, public.leads, public.enrollments,
  public.students, public.id_counters, public.student_number_counters, public.combo_prices, public.combo_batches, public.combos,
  public.batch_prices, public.batch_schedules, public.batches, public.durations, public.instructors,
  public.studio_members, public.studios
cascade;

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.proname = any (array[
        'is_studio_member', 'assert_studio_member', 'studio_today', 'tg_default_studio_today',
        'tg_studios_validate', 'tg_students_assign_id', 'tg_students_assign_number', 'tg_students_validate', 'tg_students_archive',
        'tg_memberships_no_overlap', 'tg_block_delete', 'tg_block_update', 'tg_payments_before_insert',
        'tg_payments_before_update', 'tg_memberships_before_update', 'tg_audit', 'create_membership',
        'record_payment', 'activate_membership', 'correct_membership_start_date', 'cancel_membership',
        'void_payment', 'mark_attendance', 'attendance_roster', 'convert_lead_to_student', 'admin_create_studio',
        'assert_trial_slot', 'book_trial', 'rebook_trial', 'cancel_trial', 'log_trial_reminder',
        'is_kid', 'check_student_contact', 'tg_student_contact', 'set_student_guardians', 'create_student', 'update_student',
        'assert_payer', 'new_transaction', 'pay_membership', 'create_membership_core', 'take_family_payment',
        'void_transaction', 'log_membership_reminder', 'pause_membership', 'resume_membership', 'check_pause_totals',
        'tg_pause_totals', 'shift_renewals'])
  loop
    execute format('drop function %s', r.sig);
  end loop;
end;
$$;

-- Not cascade: if anything else was ever put in this schema, this fails instead of deleting it.
drop schema if exists private;

select 'Schema removed - you can now run the migration again' as result;
````

### `supabase/tests/package.json`

````json
{
  "name": "dlegacy-db-tests",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node schema.test.mjs && node smoke.local.mjs && node upgrade.test.mjs",
    "test:mutation": "node mutation.test.mjs",
    "test:all": "npm test && npm run test:mutation"
  },
  "devDependencies": {
    "@electric-sql/pglite": "0.5.8"
  }
}
````

### `supabase/tests/lib/supabase-standin.mjs`

````js
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

// The parts of Supabase the migrations rely on: auth schema, auth.uid(), API roles and their default grants.
const SUPABASE_STANDIN = `
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
    select coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
  $$;
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public, auth to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
`;

export async function createDatabase(migrationsDir = MIGRATIONS_DIR) {
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  if (files.length === 0) throw new Error(`No .sql migrations found in ${migrationsDir}`);
  const db = new PGlite();
  await db.exec(SUPABASE_STANDIN);
  for (const f of files) await db.exec(readFileSync(join(migrationsDir, f), 'utf8'));
  return db;
}
````

### `supabase/tests/schema.test.mjs`

````js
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
````

### `supabase/tests/smoke.local.mjs`

````js
// Runs smoke_test.sql (the script you paste into the Supabase SQL Editor) against a local database.
import { readFileSync } from 'node:fs';
import { createDatabase } from './lib/supabase-standin.mjs';

const PLACEHOLDER = '00000000-0000-0000-0000-000000000000';
const OWNER = '33333333-3333-3333-3333-333333333333';
const EXPECTED = 'ALL SMOKE TESTS PASSED - nothing was saved';

const sql = readFileSync(new URL('./smoke_test.sql', import.meta.url), 'utf8');
if (!sql.includes(PLACEHOLDER)) {
  console.log(`SMOKE ERROR: owner placeholder ${PLACEHOLDER} not found in smoke_test.sql`);
  process.exit(1);
}

const db = await createDatabase(process.argv[2]);
await db.query(`insert into auth.users (id) values ($1)`, [OWNER]);

try {
  const results = await db.exec(sql.replaceAll(PLACEHOLDER, OWNER));
  const message = results[results.length - 1].rows[0]?.result;
  const leftovers = (await db.query(`select count(*)::int as n from public.studios`)).rows[0].n;
  console.log(message);
  if (message !== EXPECTED || leftovers !== 0) {
    console.log(`SMOKE ERROR: expected "${EXPECTED}" and 0 studios left, got ${leftovers}`);
    process.exit(1);
  }
} catch (e) {
  console.log('SMOKE ERROR: ' + e.message);
  process.exit(1);
}
````

### `supabase/tests/upgrade.test.mjs`

````js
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
````

### `supabase/tests/mutation.test.mjs`

````js
// Breaks one business rule at a time in a copy of the migrations and checks schema.test.mjs notices.
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MIGRATIONS_DIR } from './lib/supabase-standin.mjs';

const SCHEMA_TEST = fileURLToPath(new URL('./schema.test.mjs', import.meta.url));

const MUTANTS = [
  ['no_overpayment_guard', 'if v_paid + new.amount_rupees > v_due then', 'if false then'],
  ['no_tenant_check_in_select', 'for select to authenticated using (private.is_studio_member(studio_id))', 'for select to authenticated using (true)'],
  ['off_by_one_end_date', 'start_date + (duration_days - 1 + pause_days)', 'start_date + (duration_days + pause_days)'],
  ['no_overlap_check', 'if v_conflict is not null then', 'if false then'],
  ['no_archive_end_enrolment', 'if old.archived_at is null and new.archived_at is not null then', 'if false then'],
  ['student_numbers_skip', 'set last_value = c.last_value + 1', 'set last_value = c.last_value + 2'],
  ['studio_today_leaks', '(auth.uid() is null or private.is_studio_member(p_studio_id))', 'true'],
  ['no_trial_lead_update', "and l.status in ('new', 'contacted', 'trial_scheduled')", 'and false'],
  ['trial_convert_keeps_upcoming', 'and t.trial_date >= private.studio_today(v_lead.studio_id)', 'and false'],
  ['shared_numbering', 'values (new.studio_id, 1)', 'values ((select min(s.id) from public.studios s), 1)'],
  ['attendance_dup_check_old',
    'count(e.student_id) <> count(distinct e.student_id) or count(e.trial_id) <> count(distinct e.trial_id)',
    'count(*) <> count(distinct coalesce(e.student_id, e.trial_id))'],
  ['roster_includes_unpaid', "m.lifecycle = 'activated' and p_session_date between m.start_date and m.end_date", "m.lifecycle <> 'cancelled'"],
  ['roster_ignores_membership_dates', 'and p_session_date between m.start_date and m.end_date', ''],
  ['roster_keeps_archived', 'p_session_date <= (st.archived_at at time zone s.timezone)::date', 'true'],
  ['attendance_save_unchecked', 'or not exists (select 1 from roster r', 'or false and not exists (select 1 from roster r'],
  ['history_view_leaks', 'create view public.attendance_history with (security_invoker = true) as', 'create view public.attendance_history as'],
  ['timeline_hides_unmarked', 'or (b.is_active and dy.class_date <', 'or (false and dy.class_date <'],
  ['unmarked_lists_empty_classes', 'and exists (select 1 from public.attendance_roster(b.id, d::date) r where not r.is_paused)', ''],
  ['renewal_any_batch', 'is distinct from array[p_batch_id] then', 'is distinct from array[p_batch_id] and false then'],
  ['renewal_twice', "raise exception 'this membership has already been renewed';", 'null;'],
  ['renewal_link_mutable', 'old.created_by, old.renewed_from_membership_id)', 'old.created_by, new.renewed_from_membership_id)'],
  ['renewed_flag_ignores_cancel', "where r.renewed_from_membership_id = m.id and r.lifecycle <> 'cancelled'", 'where r.renewed_from_membership_id = m.id'],
  ['restore_no_reenrol', 'elsif old.archived_at is not null and new.archived_at is null then', 'elsif false then'],
  ['restore_reopens_expired', "or (m.lifecycle = 'activated' and m.end_date >= private.studio_today(new.studio_id)))", "or m.lifecycle = 'activated')"],
  ['student_status_hides_expiring', "when bool_or(mo.status = 'expiring_soon' and not mo.is_renewed) then 'expiring_soon'", ''],
  ['student_expiring_ignores_renewal', "mo.status = 'expiring_soon' and not mo.is_renewed", "mo.status = 'expiring_soon'"],
  ['trial_window_off_by_one', "when tr.trial_date + 14 >= t.today then 'follow_up'", "when tr.trial_date + 13 >= t.today then 'follow_up'"],
  ['trial_any_weekday', "raise exception 'this batch has no class on that day';", 'null;'],
  ['trial_unbounded_backdate', 'if p_trial_date < private.studio_today(v_studio_id) - 7 then', 'if false then'],
  ['trial_cancel_after_attendance', "raise exception 'attendance has already been marked for this trial';", 'null;'],
  ['trial_cancel_past', 'if v_trial.trial_date < private.studio_today(v_studio_id) then', 'if false then'],
  ['trial_second_live', 'create unique index trials_one_live_per_lead_uq on public.trials (lead_id) where not is_cancelled;', 'create index trials_one_live_per_lead_uq on public.trials (lead_id) where not is_cancelled;'],
  ['trial_direct_writes', 'revoke insert, update on public.leads, public.trials from authenticated;', ''],
  ['trial_reminder_any_time', "raise exception 'reminders can only be sent from the trial day until 14 days after it';", 'null;'],
  ['adult_phone_not_required', 'elsif v_student.phone is null then', 'elsif false then'],
  ['kid_needs_no_guardian', 'if v_links = 0 then', 'if false then'],
  ['kid_may_have_phone', 'if v_student.phone is not null then', 'if false then'],
  ['kid_age_limit', 'extract(year from age(private.studio_today(p_studio_id), p_date_of_birth)) < 18;', 'extract(year from age(private.studio_today(p_studio_id), p_date_of_birth)) < 17;'],
  ['third_guardian_allowed', 'jsonb_array_length(p_guardians) not between 1 and 2', 'jsonb_array_length(p_guardians) not between 1 and 3'],
  ['same_guardian_twice', "raise exception 'the two guardians must have different phone numbers';", 'null;'],
  ['guardian_rename_not_shared', 'do update set full_name = excluded.full_name', 'do update set full_name = guardians.full_name'],
  ['adult_with_guardians', "raise exception 'an adult has no guardians';", 'null;'],
  ['payer_not_checked', "raise exception 'that person is not a guardian of this child';", 'null;'],
  ['payer_optional_for_kids', "raise exception 'choose which guardian paid';", 'null;'],
  ['adult_payer_allowed', "raise exception 'an adult pays for themselves; no guardian is recorded';", 'null;'],
  ['family_total_unchecked', 'if v_sum <> p_total_rupees then', 'if false then'],
  ['family_line_kind_unchecked', "if (v_line ? 'membership_id') = (v_line ? 'student_id') then", 'if false then'],
  ['family_amount_unchecked', "(v_line ->> 'amount_rupees') !~ '^[1-9][0-9]*$'", 'false'],
  ['void_transaction_does_nothing', 'where transaction_id = p_transaction_id and voided_at is null;', 'where transaction_id = p_transaction_id and false;'],
  ['void_transaction_twice', "raise exception 'every payment in this transaction is already voided';", 'null;'],
  ['reminder_any_status', "if v_mo.status not in ('expiring_soon', 'expires_today', 'recently_expired') or v_mo.is_renewed then", 'if false then'],
  ['reminder_to_stranger', "raise exception 'choose one of this child''s guardians';", 'null;'],
  ['reminder_archived_student', "raise exception 'this student is archived';", 'null;'],
  ['trial_second_guardian_phone', 'v_phone := case when p_slot = 2 then v_lead.guardian2_phone else v_lead.guardian_phone end;', 'v_phone := v_lead.guardian_phone;'],
  ['trial_two_guardians_same', 'add check (guardian2_phone is null or guardian2_phone <> guardian_phone)', 'add check (true)'],
  ['direct_reminder_insert', 'revoke insert on public.reminder_logs from authenticated;', ''],
  ['transactions_editable', 'create trigger payment_transactions_no_update before update on public.payment_transactions', 'create trigger payment_transactions_no_update before delete on public.payment_transactions'],
  ['guardians_leak', 'create policy guardians_select on public.guardians for select to authenticated', 'create policy guardians_select_any on public.guardians for select to authenticated using (true);\ncreate policy guardians_select on public.guardians for select to authenticated'],
  ['payment_history_leaks', 'create view public.payment_history with (security_invoker = true) as', 'create view public.payment_history as'],
  ['cancel_keeps_enrolment', 'set ended_on = greatest(e.enrolled_on, private.studio_today(v_m.studio_id))', 'set ended_on = null'],
  ['recent_renewal_window_short', 'and m.start_date between t.today - 7 and t.today) as recently_renewed', 'and m.start_date between t.today - 6 and t.today) as recently_renewed'],
  ['recent_renewal_includes_future', 'and m.start_date between t.today - 7 and t.today) as recently_renewed', 'and m.start_date >= t.today - 7) as recently_renewed'],
  ['recent_renewal_any_membership', "(m.renewed_from_membership_id is not null and m.lifecycle = 'activated'", "(m.lifecycle = 'activated'"],
  ['recent_renewal_counts_unstarted', "(m.renewed_from_membership_id is not null and m.lifecycle = 'activated'", '(m.renewed_from_membership_id is not null'],
  ['student_never_recently_renewed', "case when bool_or(mo.recently_renewed) then 'recently_renewed' else 'active' end", "'active'"],
  ['cancel_ends_shared_batch', "where o.student_id = v_m.student_id and o.id <> p_membership_id and o.lifecycle <> 'cancelled'", "where o.student_id = v_m.student_id and o.id <> p_membership_id and o.lifecycle <> 'cancelled' and false"],
  ['cancel_ignores_start_date', 'set ended_on = greatest(e.enrolled_on, private.studio_today(v_m.studio_id))', 'set ended_on = private.studio_today(v_m.studio_id)'],
  ['pause_months_counted_as_days', "when 'months' then (v_start + make_interval(months => p_amount))::date", "when 'months' then v_start + p_amount"],
  ['pause_in_the_past', 'if v_start < v_today then', 'if false then'],
  ['pause_start_window_open', 'if v_start > v_today + 30 then', 'if false then'],
  ['pause_before_membership_starts', 'if v_start < v_m.start_date then', 'if false then'],
  ['pause_after_membership_ends', 'if v_start > v_m.end_date then', 'if false then'],
  ['pause_overlap_allowed', "raise exception 'this membership already has a pause in that period';", 'null;'],
  ['pause_cancelled_membership', "raise exception 'a cancelled membership cannot be paused';", 'null;'],
  ['pause_awaiting_activation', "raise exception 'a membership awaiting activation cannot be paused';", 'null;'],
  ['pause_length_unbounded', "if (p_unit = 'days' and p_amount > 1826) or (p_unit = 'months' and p_amount > 60) or (p_unit = 'years' and p_amount > 5) then", 'if false then'],
  ['pause_zero_length', 'if p_amount is null or p_amount < 1 then', 'if p_amount is null then'],
  ['pause_unit_unchecked', "if p_unit is null or p_unit not in ('days', 'months', 'years') then", 'if false then'],
  ['pause_renewals_not_moved', 'perform private.shift_renewals(v_m.id, v_days);', ''],
  ['resume_renewals_not_moved', 'perform private.shift_renewals(v_m.id, -v_returned);', ''],
  ['pause_started_renewal_moves', "raise exception 'the renewal has already started, so this membership cannot be paused or resumed';", 'null;'],
  ['resume_returns_wrong_days', 'v_returned := v_p.resume_on - v_back_on;', 'v_returned := v_p.resume_on - v_p.paused_from;'],
  ['start_date_change_during_pause', "raise exception 'resume the pause before changing the start date';", 'null;'],
  ['paused_student_can_be_marked', 'select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r where not r.is_paused', 'select r.student_id, r.trial_id from public.attendance_roster(p_batch_id, p_session_date) r'],
  ['timeline_counts_paused_days', 'where p.membership_id = m.id and p.days > 0 and d::date >= p.paused_from and d::date < p.resume_on)', 'where false)'],
  ['paused_status_ignored', 'when pz.paused_from <= t.today', 'when false and pz.paused_from <= t.today'],
  ['pause_days_changed_freely', 'if new.pause_days is distinct from old.pause_days', 'if false and new.pause_days is distinct from old.pause_days'],
  ['pause_totals_unchecked', 'if v_recorded <> v_total then', 'if false then'],
  ['pauses_deletable', 'create trigger membership_pauses_no_delete before delete on public.membership_pauses', 'create trigger membership_pauses_no_delete before update on public.membership_pauses'],
  ['membership_overview_leaks', 'create view public.membership_overview with (security_invoker = true) as', 'create view public.membership_overview as'],
  ['pause_tables_open_to_anon', 'revoke all on public.membership_pauses, public.membership_overview, public.student_overview from anon, authenticated;', ''],
];

let caught = 0;
for (const [name, from, to] of MUTANTS) {
  const dir = mkdtempSync(join(tmpdir(), 'dlegacy-mutant-'));
  try {
    cpSync(MIGRATIONS_DIR, dir, { recursive: true });
    // Later migrations may redefine a function, so the rule is broken in every file that contains it.
    let applied = false;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql'))) {
      const src = readFileSync(join(dir, f), 'utf8');
      const mutated = src.replaceAll(from, to);
      if (mutated !== src) {
        writeFileSync(join(dir, f), mutated);
        applied = true;
      }
    }
    if (!applied) {
      console.log(`${name}: NOT APPLIED - pattern not found, update this mutant`);
      continue;
    }
    const run = spawnSync(process.execPath, [SCHEMA_TEST, dir], { encoding: 'utf8' });
    // Only failing checks count; a migration that doesn't even load proves nothing about the rule.
    const failed = /FAILED: (\d+)/.exec(run.stdout ?? '');
    if (run.status !== 0 && failed) {
      caught++;
      const first = (run.stdout.split('\n').find((l) => l.startsWith('  - ')) ?? '').trim();
      console.log(`${name}: caught (${failed[1]} failing checks, e.g. ${first})`);
    } else if (run.status === 0) {
      console.log(`${name}: SURVIVED - no check noticed the broken rule`);
    } else {
      console.log(`${name}: BROKEN - mutant did not run: ${(run.stderr || run.stdout).split('\n')[0]}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`\nMUTANTS CAUGHT: ${caught}/${MUTANTS.length}`);
if (caught !== MUTANTS.length) process.exit(1);
````

### `supabase/tests/smoke_test.sql`

````sql
-- Smoke test for the initial schema. Run in the Supabase SQL Editor.
-- Everything runs in one transaction and is rolled back: nothing is saved.
-- Before running: replace the UUID on the line marked "OWNER USER ID" with a real User UID
-- from Authentication -> Users.

begin;

select set_config('smoke.owner', '00000000-0000-0000-0000-000000000000', true); -- OWNER USER ID
set constraints all immediate;

-- ---------------------------------------------------------------------
-- Setup (as admin)
-- ---------------------------------------------------------------------
do $$
declare
  v_owner uuid := current_setting('smoke.owner')::uuid;
  v_studio bigint;
  v_other bigint;
  v_other_d30 bigint;
begin
  if not exists (select 1 from auth.users where id = v_owner) then
    raise exception 'SMOKE SETUP: replace the OWNER USER ID placeholder with a real User UID';
  end if;

  v_studio := private.admin_create_studio('SMOKE TEST STUDIO', v_owner);
  insert into public.studios (name) values ('SMOKE OTHER STUDIO') returning id into v_other;
  insert into public.durations (studio_id, days, label) values (v_other, 30, '1 month') returning id into v_other_d30;

  perform set_config('smoke.studio', v_studio::text, true);
  perform set_config('smoke.other_d30', v_other_d30::text, true);
end;
$$;

-- ---------------------------------------------------------------------
-- As the studio owner
-- ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', current_setting('smoke.owner'), 'role', 'authenticated')::text, true);

do $$
declare
  v_studio bigint := current_setting('smoke.studio')::bigint;
  v_today  date := private.studio_today(current_setting('smoke.studio')::bigint);
  v_d30 bigint; v_d90 bigint; v_batch bigint; v_batch2 bigint; v_combo bigint;
  v_stu bigint; v_kid bigint; v_m bigint; v_m2 bigint; v_mk bigint; v_pay bigint; v_gp bigint;
  v_lead bigint; v_trial bigint; v_conv bigint; v_s bigint;
  v_r jsonb; v_n integer; v_case record;
begin
  assert v_today is not null, 'SMOKE FAIL: studio_today returned null for the owner';

  select id into v_d30 from public.durations where studio_id = v_studio and days = 30;
  select id into v_d90 from public.durations where studio_id = v_studio and days = 90;
  assert v_d30 is not null and v_d90 is not null, 'SMOKE FAIL: default durations missing';

  insert into public.batches (studio_id, name, capacity) values (v_studio, 'Smoke Bollywood', 1) returning id into v_batch;
  insert into public.batches (studio_id, name) values (v_studio, 'Smoke HipHop') returning id into v_batch2;
  insert into public.batch_schedules (studio_id, batch_id, day_of_week, start_time, end_time)
    values (v_studio, v_batch, extract(isodow from v_today)::int, '18:00', '19:00');
  insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees) values
    (v_studio, v_batch, v_d30, 2000), (v_studio, v_batch, v_d90, 5000), (v_studio, v_batch2, v_d30, 2500);
  insert into public.combos (studio_id, name) values (v_studio, 'Smoke Combo') returning id into v_combo;
  insert into public.combo_batches (studio_id, combo_id, batch_id) values (v_studio, v_combo, v_batch), (v_studio, v_combo, v_batch2);
  insert into public.combo_prices (studio_id, combo_id, duration_id, price_rupees) values (v_studio, v_combo, v_d30, 4000);

  insert into public.students (studio_id, full_name, phone, date_of_birth)
    values (v_studio, 'Smoke Adult', '+919900000001', '1995-01-01') returning id into v_stu;
  -- This script runs with constraints immediate, so a child and the guardian are saved under deferred checking.
  set constraints all deferred;
  v_kid := public.create_student(v_studio, 'Smoke Kid', '2016-01-01',
    p_guardians => '[{"name": "Smoke Parent", "phone": "+919900000002"}]'::jsonb);
  set constraints all immediate;
  select g.id into v_gp from public.guardians g where g.studio_id = v_studio and g.phone = '+919900000002';
  assert v_gp is not null, 'SMOKE FAIL: guardian was not saved';
  -- The smoke studio is brand new, so its numbering must start at 1 regardless of other studios.
  perform 1 from public.students where id = v_stu and student_number = 1;
  assert found, 'SMOKE FAIL: first student in a new studio is not number 1';
  perform 1 from public.students where id = v_kid and student_number = 2;
  assert found, 'SMOKE FAIL: student numbers are not consecutive';

  -- Student validation
  begin
    insert into public.students (studio_id, full_name, date_of_birth) values (v_studio, 'No Phone', '2000-01-01');
    raise exception 'SMOKE FAIL: student with no phone was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%own phone%' then raise exception 'SMOKE FAIL: no-phone rule: %', sqlerrm; end if;
  end;
  begin
    insert into public.students (studio_id, full_name, phone, date_of_birth) values (v_studio, 'Future', '+919900000003', v_today + 1);
    raise exception 'SMOKE FAIL: future date of birth was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%future%' then raise exception 'SMOKE FAIL: future DOB rule: %', sqlerrm; end if;
  end;
  begin
    update public.studios set timezone = 'Mars/Base' where id = v_studio;
    raise exception 'SMOKE FAIL: invalid timezone was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%time zone%' then raise exception 'SMOKE FAIL: timezone rule: %', sqlerrm; end if;
  end;

  -- Full payment with discount
  v_m := public.create_membership(p_student_id => v_stu, p_duration_id => v_d30, p_payment_rupees => 1800,
           p_payment_method => 'upi', p_batch_id => v_batch, p_discount_rupees => 200, p_start_date => v_today);
  perform 1 from public.membership_overview
  where id = v_m and list_price_rupees = 2000 and discount_rupees = 200 and amount_due_rupees = 1800
    and outstanding_rupees = 0 and status = 'active' and days_left = 29;
  assert found, 'SMOKE FAIL: full payment membership has wrong values';
  perform 1 from public.enrollments where student_id = v_stu and batch_id = v_batch and ended_on is null;
  assert found, 'SMOKE FAIL: student was not auto-enrolled';

  -- Overlap on the same batch is blocked
  begin
    perform public.create_membership(p_student_id => v_stu, p_duration_id => v_d30, p_payment_rupees => 2000,
      p_payment_method => 'cash', p_batch_id => v_batch, p_start_date => v_today + 10);
    raise exception 'SMOKE FAIL: overlapping membership was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%overlapping%' then raise exception 'SMOKE FAIL: overlap rule: %', sqlerrm; end if;
  end;

  -- Partial combo payment, awaiting activation, then fully paid and activated
  v_mk := public.create_membership(p_student_id => v_kid, p_duration_id => v_d30, p_payment_rupees => 1000,
            p_payment_method => 'cash', p_combo_id => v_combo, p_activate => false, p_payer_guardian_id => v_gp);
  perform 1 from public.membership_overview where id = v_mk and status = 'awaiting_activation' and outstanding_rupees = 3000;
  assert found, 'SMOKE FAIL: partial combo membership has wrong values';
  select count(*) into v_n from public.membership_batches where membership_id = v_mk;
  assert v_n = 2, 'SMOKE FAIL: combo should cover 2 batches';
  begin
    perform public.record_payment(v_mk, 3001, 'upi', p_payer_guardian_id => v_gp);
    raise exception 'SMOKE FAIL: overpayment was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%exceeds the outstanding%' then raise exception 'SMOKE FAIL: overpayment rule: %', sqlerrm; end if;
  end;
  v_r := public.record_payment(v_mk, 3000, 'card', p_payer_guardian_id => v_gp);
  assert (v_r ->> 'outstanding_rupees')::int = 0 and (v_r ->> 'needs_activation')::boolean,
    'SMOKE FAIL: clearing the balance should ask for activation';
  perform public.activate_membership(v_mk, v_today);
  perform 1 from public.membership_overview where id = v_mk and status = 'active';
  assert found, 'SMOKE FAIL: activated membership is not active';

  perform 1 from public.batch_overview where id = v_batch and enrolled_count = 2 and is_full;
  assert found, 'SMOKE FAIL: capacity flag is wrong';

  -- Void a payment, then cancel the membership
  v_m2 := public.create_membership(p_student_id => v_stu, p_duration_id => v_d30, p_payment_rupees => 500,
            p_payment_method => 'cash', p_batch_id => v_batch2, p_start_date => v_today);
  select id into v_pay from public.payments where membership_id = v_m2;
  perform public.void_payment(v_pay, 'smoke test void');
  perform 1 from public.membership_overview where id = v_m2 and paid_rupees = 0 and outstanding_rupees = 2500;
  assert found, 'SMOKE FAIL: voided payment still counted';
  perform public.cancel_membership(v_m2, 'smoke test cancel');
  perform 1 from public.membership_overview where id = v_m2 and status = 'cancelled';
  assert found, 'SMOKE FAIL: cancelled membership has wrong status';

  -- Start date correction is audited with its reason
  perform public.correct_membership_start_date(v_m, v_today - 1, 'smoke correction');
  perform 1 from public.audit_log where row_id = v_m and reason = 'smoke correction';
  assert found, 'SMOKE FAIL: start date correction not audited';

  -- Status buckets
  for v_case in select * from (values (-22, 'expiring_soon'), (-29, 'expires_today'), (-33, 'recently_expired'),
                                      (-40, 'expired'), (5, 'upcoming')) as c(off, expected) loop
    insert into public.students (studio_id, full_name, phone, date_of_birth)
      values (v_studio, 'Smoke Status ' || v_case.off, '+9199000010' || lpad((v_case.off + 50)::text, 2, '0'), '1990-01-01')
      returning id into v_s;
    v_m2 := public.create_membership(p_student_id => v_s, p_duration_id => v_d30, p_payment_rupees => 2500,
              p_payment_method => 'cash', p_batch_id => v_batch2, p_start_date => v_today + v_case.off);
    perform 1 from public.membership_overview where id = v_m2 and status = v_case.expected;
    assert found, format('SMOKE FAIL: start offset %s should be %s', v_case.off, v_case.expected);
  end loop;

  -- Trial + attendance roster + marking
  v_trial := public.book_trial(v_batch, v_today, 'Smoke Lead', '+919900000099', p_source => 'walk-in');
  select lead_id into v_lead from public.trials where id = v_trial;
  select count(*) into v_n from public.attendance_roster(v_batch, v_today);
  assert v_n = 3, format('SMOKE FAIL: roster should have 2 students + 1 trial, got %s', v_n);
  perform public.mark_attendance(v_batch, v_today, jsonb_build_array(
    jsonb_build_object('student_id', v_stu, 'status', 'present'),
    jsonb_build_object('student_id', v_kid, 'status', 'absent'),
    jsonb_build_object('trial_id', v_trial, 'status', 'present')));
  select count(*) into v_n from public.attendance_roster(v_batch, v_today) where attendance_status is not null;
  assert v_n = 3, 'SMOKE FAIL: attendance not saved for all 3';
  perform 1 from public.leads where id = v_lead and status = 'trial_attended';
  assert found, 'SMOKE FAIL: trial attendance did not update the lead';
  perform 1 from public.todays_classes where batch_id = v_batch and attendance_taken;
  assert found, 'SMOKE FAIL: today''s classes does not show attendance taken';

  -- Lead conversion
  set constraints all deferred;
  v_conv := public.convert_lead_to_student(v_lead, '2015-05-05',
    p_guardians => '[{"name": "Lead Parent", "phone": "+919900000099"}]'::jsonb);
  set constraints all immediate;
  perform 1 from public.leads where id = v_lead and status = 'converted' and converted_student_id = v_conv;
  assert found, 'SMOKE FAIL: lead not marked converted';

  -- Archiving ends enrolments
  update public.students set archived_at = now() where id = v_kid;
  perform 1 from public.enrollments where student_id = v_kid and ended_on is null;
  assert not found, 'SMOKE FAIL: archived student still has open enrolments';

  -- Reminder log (only through the function, for a membership that is due)
  select m.id into v_m2 from public.memberships m join public.students s on s.id = m.student_id
    where s.studio_id = v_studio and s.full_name = 'Smoke Status -22';
  perform public.log_membership_reminder(v_m2, null, 'Smoke reminder', true, 'web');
  perform 1 from public.reminder_logs where membership_id = v_m2 and phone = '+919900001028' and recipient = 'student';
  assert found, 'SMOKE FAIL: reminder was not logged for the student phone';
  begin
    insert into public.reminder_logs (studio_id, membership_id, recipient, phone, message, reminder_kind, outcome, platform)
      values (v_studio, v_m, 'student', '+919900000001', 'Smoke reminder', 'expiring_soon', 'owner_confirmed_sent', 'android');
    raise exception 'SMOKE FAIL: direct reminder insert was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like 'permission denied%' then raise exception 'SMOKE FAIL: direct reminder insert: %', sqlerrm; end if;
  end;

  -- Money tables can't be written directly
  begin
    insert into public.payments (studio_id, membership_id, amount_rupees, paid_on, method) values (v_studio, v_m, 1, v_today, 'cash');
    raise exception 'SMOKE FAIL: direct payment insert was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like 'permission denied%' then raise exception 'SMOKE FAIL: direct payment insert: %', sqlerrm; end if;
  end;
  begin
    update public.memberships set discount_rupees = 0 where id = v_m;
    raise exception 'SMOKE FAIL: direct membership update was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like 'permission denied%' then raise exception 'SMOKE FAIL: direct membership update: %', sqlerrm; end if;
  end;
  begin
    delete from public.students where id = v_stu;
    raise exception 'SMOKE FAIL: student delete was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like 'permission denied%' then raise exception 'SMOKE FAIL: student delete: %', sqlerrm; end if;
  end;
  begin
    insert into public.leads (studio_id, full_name, phone) values (v_studio, 'Direct Lead', '+919900000098');
    raise exception 'SMOKE FAIL: direct lead insert was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like 'permission denied%' then raise exception 'SMOKE FAIL: direct lead insert: %', sqlerrm; end if;
  end;

  -- Rows can't point at another studio's data
  begin
    insert into public.batch_prices (studio_id, batch_id, duration_id, price_rupees)
      values (v_studio, v_batch2, current_setting('smoke.other_d30')::bigint, 100);
    raise exception 'SMOKE FAIL: cross-studio reference was allowed';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%foreign key%' then raise exception 'SMOKE FAIL: cross-studio reference: %', sqlerrm; end if;
  end;

  perform set_config('smoke.membership', v_m::text, true);
end;
$$;

-- ---------------------------------------------------------------------
-- As a logged-in user who is NOT a member of the studio
-- ---------------------------------------------------------------------
select set_config('request.jwt.claims',
  json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);

do $$
declare
  v_studio bigint := current_setting('smoke.studio')::bigint;
  v_n integer;
begin
  select count(*) into v_n from public.students where studio_id = v_studio;
  assert v_n = 0, 'SMOKE FAIL: outsider can see students';
  select count(*) into v_n from public.membership_overview where studio_id = v_studio;
  assert v_n = 0, 'SMOKE FAIL: outsider can see memberships';
  select count(*) into v_n from public.payments where studio_id = v_studio;
  assert v_n = 0, 'SMOKE FAIL: outsider can see payments';
  select count(*) into v_n from public.audit_log where studio_id = v_studio;
  assert v_n = 0, 'SMOKE FAIL: outsider can see the audit log';
  assert private.studio_today(v_studio) is null, 'SMOKE FAIL: studio_today answers for an outsider';

  begin
    perform public.record_payment(current_setting('smoke.membership')::bigint, 1, 'cash');
    raise exception 'SMOKE FAIL: outsider recorded a payment';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%not authorised%' then raise exception 'SMOKE FAIL: outsider payment: %', sqlerrm; end if;
  end;
  begin
    insert into public.students (studio_id, full_name, phone, date_of_birth) values (v_studio, 'Intruder', '+919900000777', '2000-01-01');
    raise exception 'SMOKE FAIL: outsider inserted a student';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%row-level security%' then raise exception 'SMOKE FAIL: outsider insert: %', sqlerrm; end if;
  end;
end;
$$;

-- ---------------------------------------------------------------------
-- As an anonymous (logged-out) caller
-- ---------------------------------------------------------------------
set local role anon;

do $$
begin
  begin
    perform 1 from public.students;
    raise exception 'SMOKE FAIL: anonymous user can read students';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like 'permission denied%' then raise exception 'SMOKE FAIL: anon read: %', sqlerrm; end if;
  end;
end;
$$;

-- ---------------------------------------------------------------------
-- As admin: financial history can't be deleted or rewritten
-- ---------------------------------------------------------------------
reset role;

do $$
declare
  v_m bigint := current_setting('smoke.membership')::bigint;
begin
  -- Internal helpers must not be reachable through the API (which only exposes the public schema).
  perform 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('is_studio_member', 'assert_studio_member', 'studio_today', 'admin_create_studio');
  assert not found, 'SMOKE FAIL: an internal helper function is in the public (API-exposed) schema';
  begin
    delete from public.payments where membership_id = v_m;
    raise exception 'SMOKE FAIL: admin deleted a payment';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%cannot be deleted%' then raise exception 'SMOKE FAIL: admin payment delete: %', sqlerrm; end if;
  end;
  begin
    update public.payments set amount_rupees = 1 where membership_id = v_m;
    raise exception 'SMOKE FAIL: admin edited a payment amount';
  exception when others then
    if sqlerrm like 'SMOKE FAIL%' or sqlerrm not like '%cannot be edited%' then raise exception 'SMOKE FAIL: admin payment edit: %', sqlerrm; end if;
  end;
end;
$$;

rollback;

select 'ALL SMOKE TESTS PASSED - nothing was saved' as result;
````
