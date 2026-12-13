import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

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
    // Google sign-in uses PKCE. On web, Google returns to the page with ?code=…, which the client exchanges itself;
    // on phones the code comes back from the browser sheet instead (see google-sign-in.ts).
    flowType: 'pkce',
    detectSessionInUrl: Platform.OS === 'web',
  },
  global: { fetch: loggingFetch },
});

// A short-lived client that keeps nothing: accepting an invite verifies the code and sets the password on it, so the
// app's own session (and the switch to the signed-in screens) only starts once the password is in place.
export function createTemporaryClient() {
  return createClient(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: loggingFetch },
  });
}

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
