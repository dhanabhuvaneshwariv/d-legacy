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
