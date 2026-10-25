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
