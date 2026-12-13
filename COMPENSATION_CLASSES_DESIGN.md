# Compensatory classes: design

**Status: built (migrations `20261024000000_compensation_classes.sql` and `20261025000000_compensation_pairs.sql`). Zumba runs as open access for now; the
business may still change it to credits (see "Zumba").**

Wording: screens only say **Compensation**, **Compensatory class** and **Add compensation** (or **Add <group>
member** for an open-access group), and the database uses `compensation_*` names.

## The problem
The studio gives nothing back for a missed class today. The business wants a student who misses a class to be able to
attend another session instead, and a student who comes for a compensatory class must appear in that session's
attendance list.

## Alternative considered: extra days per batch
The first idea was to set, on each batch, which batches can compensate for it, and to choose between an extra day of
extension or a compensatory class. It was not chosen:

1. **Batch-to-batch links don't scale.** Three Zumba batches need six links, and it is easy to add Morning → Evening
   but forget Evening → Morning. Groups avoid both.
2. **An extra day is not a class.** Most days have no class for a given batch. Extending a membership also moves
   renewals, changes the "Expiring soon" tag and shifts reminders. Time off is already handled by **Pause**.

## The rules (agreed)

### Compensation groups
- Every batch meets twice a week, as a weekday pair (Tue/Thu or Wed/Fri) or a weekend pair (Sat/Sun). A class may run
  as both, e.g. Freestyle L-1 on Tue/Thu and on Sat/Sun: those two are **partners**.
- The owner puts partner batches into a **compensation group** in the batch editor, e.g. "Freestyle L-1" =
  Freestyle L-1 Weekday + Freestyle L-1 Weekend. Groups have no size limit, so a third time slot can join later.
- A batch with **no partner** (e.g. Freestyle L-3, weekday only) stays in no group: it gives and takes no compensation
  while a membership runs (a 1-month member still gets the extra class, see Credits).
- **One batch per group per student:** a student can't hold current memberships in two *different* batches of the
  same group. Enrolling, registering or restoring into a second one is refused with a clear message. Renewing the same
  batch is fine, and switching batch is possible once the old membership ends or is cancelled.

### Credits
1. **Every marked absence earns 1 credit** for the membership that covers that class. No credit until the class is
   marked absent; nothing can be planned ahead.
2. **During the membership** a credit is used by coming to a session of **another batch in the same group**, any time
   until the credit expires (no weekly limit).
3. **1-month packages (31 days or less)**: when the membership ends, **at most one** unused credit becomes the
   **extra class** for the 7 days after the end date. It can be used in a session of the student's own batch or of
   another batch in its group. All other unused credits expire at the end date.
   - For a batch with **no partner** this extra class (in its own batch) is the only compensation: it exists if they
     missed at least one class, however many they missed.
   - **Lost on renewal:** if the student has renewed the same batch, the extra class is gone once the renewal starts.
4. **3, 6 and 12-month packages** (more than 31 days): all credits expire at the end date. No extra class. A
   batch with no partner gets no compensation at all, and its students see no credits.
5. The package rule is copied onto each membership when it is sold (like the price), from a setting on its duration
   (`one_extra_class` for 31 days or less, `per_miss_until_end` for longer). The setting is changed in Supabase, not
   in the app. Changing it later only affects new memberships. Existing memberships get the rule from their own length.
6. A pause moves the end date, so it moves the credits' expiry too. **No compensation while paused.**
7. **The app only shows credits when there is something the student can use.**

### Using a credit (no booking step)
- The student turns up. On that session's attendance screen the manager taps **"+ Add compensation"**.
- The list shows only students who have a usable credit **from a batch in this batch's group** (or from this batch
  itself, for a 1-month extra class), fit this batch's **age group**, aren't **paused** that day and aren't
  **archived**.
- Adding them marks them present and uses the credit of **the batch they missed**. The only case with two memberships
  to choose from is a membership in its extra-class week next to the next one in the same batch, which can't happen
  because the extra class is lost on renewal.
- On the list they are tagged **"Compensatory class"**. Removing a student added by mistake gives the credit back.
- Compensatory classes also show on Today ("From other batches today"), in the monthly register and in the student's
  attendance history (under their own batch, not counted in its percentages). The student page shows the credits
  left, e.g. "Bolly L1 Weekday: 2 compensation credits · use by 30 Nov".

### Corrections and debt
- **Correcting an absence to Present is always allowed**, even if its credit was already used. The membership's
  balance can then go below 0, and the next misses fill it back up first (attendance stays truthful; the free class
  is paid back by the next miss).
- A debt still owed when a membership ends **carries to the student's next membership in a batch of the same group**,
  renewal or not.
- **Cancelled membership:** its unused credits disappear and any debt is dropped. Compensatory classes already
  attended stay in the attendance history.

## How it is built
- **Balance per membership:** balance = absences earned − compensatory classes used + debt carried in (0 or less),
  with the 1-month cap after the end date. Every credit of a membership expires on the same day, so a compensatory
  class doesn't need to point at one specific missed class; it points at the membership whose credit it used.
- **Tables and columns:** `compensation_groups(id, studio_id, name, access)` with access `credits` or `open`;
  `batches.compensation_group_id` (nullable); `durations.compensation_rule` and `memberships.compensation_rule`
  (copied when sold, never changed; null on memberships sold before the migration, which use their length);
  `attendance.compensation_membership_id` and `compensation_kind` (`credit` or `open`), set on a compensatory class,
  which is always present.
- **Balances:** `compensation_credits(student)`, one row per activated membership: earned, used during and after it,
  debt carried in, balance, and when a renewal of the same batch starts.
- **Functions:** `compensation_candidates(batch, date)` (who can be added), `add_compensation(batch, date, membership)`
  and `remove_compensation(attendance)`. All the rules are in `private.compensation_check`. `attendance_roster` also
  lists compensatory classes, and `mark_attendance` refuses them (they are added and removed on their own). The
  one-batch-per-group rule is a trigger on `membership_batches`, so it covers enrolment, registration, renewal, family
  payments and restore.
- **When a rule is checked:** at the moment a compensatory class is added. So a group change applies from
  then on, and compensatory classes already recorded stay as they are.
- **Untouched:** memberships' prices, end dates and renewals, the tags and the nightly auto-archive.
- RLS, audit, composite foreign keys, tests and mutants follow the existing migrations.

## Zumba: open access
Zumba meets Mon, Wed and Fri at 7:00 AM, 8:30 AM and 7:15 PM. The app holds one class per day per batch, so each time
slot is its own batch (each meeting Mon, Wed and Fri), all three in one compensation group "Zumba" set to
**Open access**:

- Zumba 7:00 AM, Zumba 8:30 AM, Zumba 7:15 PM (named by time, so the attendance screen is clear).
- Each slot keeps its own attendance list, capacity and register; a student is enrolled in a slot and is listed only
  there.
- The manager adds a member of another slot with **"+ Add Zumba member"** (the button names the group). They are tagged
  **"From Zumba 7:00 AM"** (their own slot) and saved as present. No credits, no limit, same day or any day.
- Rules for an open group: only while the membership runs (no extra week), not while paused. There is no age check
  and no one-batch-per-group rule, so a student may be enrolled in more than one slot. Absences in their own slot earn
  nothing.

**If the business later wants credits for Zumba:** one SQL update switches the group
(`update public.compensation_groups set access = 'credits' where name = 'Zumba';`, see the setup guide). Past
absences then count as credits at once, and the visits already recorded stay as open-access visits (they don't use
credits). The 1-month extra class, the one-batch-per-group rule and the age check apply from then on. If Zumba needs
rules of its own (e.g. same-day only, or a weekly cap), that is a small change to `private.compensation_check` plus
tests: roughly half a day.

## Where it lives
- **Database:** `supabase/migrations/20261024000000_compensation_classes.sql`; the current versions of
  `private.compensation_check` (every rule for adding a compensatory class) and `public.compensation_credits(student)`
  (the balances) are in `20261025000000_compensation_pairs.sql`.
- **Batch editor** (`src/app/(app)/batch/[id].tsx` and `src/components/compensation-group-picker.tsx`): choosing or
  creating the compensation group (credits or open access).
- **Attendance** (`src/app/(app)/(tabs)/attendance.tsx` and `src/components/add-compensation.tsx`): the tags,
  "+ Add compensation" / "+ Add <group> member" and Remove. The register and the student's attendance history show them
  too.
- **Student page** (`src/app/(app)/student-view/[id].tsx`, wording in `src/lib/compensation.ts`): the credits left and
  their use-by date.
- **Today:** "From other batches today" on each class.
- **Settings in Supabase:** each duration's rule and each group's access (see the setup guide).
- Combo memberships (no screens in the app) take no part.
- **Tests:** `supabase/tests/schema.test.mjs`, `supabase/tests/mutation.test.mjs` (a mutant per rule) and
  `supabase/tests/upgrade.test.mjs`.

## How to check it on screen
  1. Mark an absence, and see the credit on the student page.
  2. Add the student as a compensation in the other batch of the group, and see them tagged on that session's list.
  3. Let a 1-month membership end with an unused credit, and add the extra class in the week after.
  4. Correct an absence to Present after its credit was used, and see the next miss give no credit.
