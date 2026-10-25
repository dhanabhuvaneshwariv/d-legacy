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
