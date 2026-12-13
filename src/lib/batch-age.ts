// A batch's age group (batches.age_group). Must match private.assert_batches_fit_age in the database.
export type AgeGroup = 'kids' | 'adults' | 'all';

// The choices for "Age group" when editing a batch.
export const AGE_GROUP_CHOICES: { value: AgeGroup; label: string }[] = [
  { value: 'kids', label: 'Kids (below 20)' },
  { value: 'adults', label: 'Adults (20 and above)' },
  { value: 'all', label: 'All' },
];

// Kids batches take under-20s, Adults batches take 20 and above, and All batches take anyone.
export const batchFitsAge = (batch: { age_group: AgeGroup }, isKid: boolean) =>
  batch.age_group === 'all' || batch.age_group === (isKid ? 'kids' : 'adults');

export const ageGroupNote = (isKid: boolean) =>
  isKid ? 'Showing Kids (below 20) and All batches.' : 'Showing Adults (20 and above) and All batches.';

// Why a batch can't be chosen for someone of this age.
export const wrongAgeReason = (batch: { name: string; age_group: AgeGroup }) =>
  batch.age_group === 'kids'
    ? `${batch.name} is a Kids (below 20) batch.`
    : `${batch.name} is an Adults (20 and above) batch.`;
