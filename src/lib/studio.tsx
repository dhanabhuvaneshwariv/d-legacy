import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';

import { createLogger } from './log';
import { supabase } from './supabase';

const log = createLogger('studio');

// Must match studio_members.role: an owner can do everything; staff can do what their role's permissions list.
export type MemberKind = 'owner' | 'staff';

// roleName/permissions: the staff member's role (studio_roles); instructorId: the instructor profile the login is
// linked to, if any (own pay, pre-selected on attendance).
export type Studio = {
  id: number;
  name: string;
  kind: MemberKind;
  roleName: string | null;
  permissions: string[];
  instructorId: number | null;
};

type StudioState = { studio: Studio | null; error: string | null; isLoading: boolean };

const StudioContext = createContext<StudioState | null>(null);

// One studio per login; row-level security only returns the studio this login belongs to, and its own membership row.
export function StudioProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<StudioState>({ studio: null, error: null, isLoading: true });

  useEffect(() => {
    let firstLoad = true;
    const load = () =>
      Promise.all([
        supabase.from('studios').select('id, name').order('id').limit(1).maybeSingle(),
        supabase.from('studio_members').select('studio_id, role, instructor_id, studio_roles(name, permissions)').limit(1).maybeSingle(),
      ]).then(([s, m]) => {
        const error = s.error ?? m.error;
        const row = s.data as { id: number; name: string } | null;
        const member = m.data as unknown as {
          role: MemberKind;
          instructor_id: number | null;
          studio_roles: { name: string; permissions: string[] } | null;
        } | null;
        const studio: Studio | null =
          row && member
            ? {
                ...row,
                kind: member.role,
                roleName: member.studio_roles?.name ?? null,
                permissions: member.studio_roles?.permissions ?? [],
                instructorId: member.instructor_id,
              }
            : null;
        if (error) log.warn('Could not load the studio:', error.message);
        else if (!studio) log.warn('This login is not linked to any studio');
        else log.info('Loaded studio', studio);
        // A failed reload (e.g. offline) keeps what was loaded before.
        if (firstLoad || !error) setState({ studio, error: error?.message ?? null, isLoading: false });
        firstLoad = false;
      });
    void load();
    // The owner may change this person's role or remove their access while the app is open; the database applies that
    // at once, and the app catches up when it comes back to the foreground.
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void load();
    });
    return () => subscription.remove();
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
