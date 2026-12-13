import { Choices, Muted, SectionHeader } from '@/components/ui';
import { guardianLabel, type GuardianLink, type Sibling } from '@/lib/guardians';

// 'guardian:<id>' for a saved guardian, 'slot:<1|2>' for a guardian typed on a registration that is not saved yet,
// 'sibling:<id>' for a brother or sister, and 'self' for the child.
export type PayerValue = string;
export type PayerOption = { value: PayerValue; label: string };

export const guardianPayer = (guardianId: number): PayerValue => `guardian:${guardianId}`;

export const guardianChoices = (links: GuardianLink[]): PayerOption[] =>
  links.map((g) => ({ value: guardianPayer(g.guardian_id), label: guardianLabel(g) }));

const parse = (value: PayerValue | null) => {
  const [kind, id] = (value ?? '').split(':');
  return { kind, id: Number(id) };
};

// What the payment functions take: the paying guardian or sibling, or neither when the student paid (always for an adult).
export function payerArgs(value: PayerValue | null) {
  const { kind, id } = parse(value);
  return {
    p_payer_guardian_id: kind === 'guardian' ? id : null,
    p_payer_student_id: kind === 'sibling' ? id : null,
  };
}

// What register_student takes: a new child's guardians have no id yet, so the paying one is named by slot.
export function registrationPayerArgs(value: PayerValue | null) {
  const { kind, id } = parse(value);
  return {
    p_payer_guardian_slot: kind === 'slot' ? id : null,
    p_payer_student_id: kind === 'sibling' ? id : null,
  };
}

// Shown only for a child: which guardian, brother or sister is paying, or the child themselves.
export function PayerChoice({
  guardians,
  siblings,
  studentName,
  value,
  onChange,
}: {
  guardians: PayerOption[];
  siblings: Sibling[];
  studentName: string;
  value: PayerValue | null;
  onChange: (value: PayerValue) => void;
}) {
  return (
    <>
      <SectionHeader>Paid by</SectionHeader>
      <Muted>Choose who is paying.</Muted>
      <Choices
        options={[
          ...guardians,
          { value: 'self', label: `${studentName} (the student)` },
          ...siblings.map((s) => ({ value: `sibling:${s.student_id}`, label: `#${s.student_number} ${s.student_name} (sibling)` })),
        ]}
        value={value}
        onChange={onChange}
      />
      {guardians.length === 0 && <Muted>This child has no guardian saved. Add one in the student&apos;s details.</Muted>}
    </>
  );
}
