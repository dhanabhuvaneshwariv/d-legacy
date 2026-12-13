import { useEffect, useState } from 'react';

import { ageOn, isValidIsoDate, normalizePhone, PHONE, studioToday } from '@/lib/format';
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

// Must match private.is_kid in the database: anyone under this age has guardians instead of their own phone.
export const GUARDIAN_AGE = 20;

// The database decides who needs guardians; this mirrors it so the form can show the right fields while typing.
export function isKidDob(dob: string): boolean | null {
  if (!isValidIsoDate(dob)) return null;
  return ageOn(dob, studioToday()) < GUARDIAN_AGE;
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

export type Sibling = Pick<GuardianLink, 'student_id' | 'student_number' | 'student_name'>;

// Brothers and sisters: other current children under 20 who share one of this child's guardians.
export async function fetchSiblings(studentId: number, guardians: Pick<GuardianLink, 'guardian_id'>[]) {
  const lists = await Promise.all(guardians.map((g) => fetchChildrenOfGuardian(g.guardian_id)));
  const siblings = new Map<number, Sibling>();
  for (const c of lists.flatMap((l) => l.data)) {
    if (c.student_id !== studentId) siblings.set(c.student_id, { student_id: c.student_id, student_number: c.student_number, student_name: c.student_name });
  }
  return [...siblings.values()].sort((a, b) => a.student_number - b.student_number);
}

// A child's payment is made by one of their guardians, by a brother or sister, or by the child; an adult pays for
// themselves. The database enforces all of it.
// A null student (a registration not saved yet) has no saved payer details.
export function usePayer(studentId: number | null) {
  const [payer, setPayer] = useState<{ isKid: boolean; guardians: GuardianLink[]; siblings: Sibling[] } | null>(null);
  useEffect(() => {
    if (studentId === null) return;
    let live = true;
    (async () => {
      const [s, g] = await Promise.all([
        supabase.from('student_overview').select('is_kid').eq('id', studentId).single(),
        fetchGuardianLinks(studentId),
      ]);
      if (s.error) return;
      const isKid = (s.data as { is_kid: boolean }).is_kid;
      const siblings = isKid ? await fetchSiblings(studentId, g.data) : [];
      if (live) setPayer({ isKid, guardians: g.data, siblings });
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
