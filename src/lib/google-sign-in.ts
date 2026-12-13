import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { friendlyAuthError, redirectParams } from './auth-redirect';
import { createLogger } from './log';
import { supabase } from './supabase';

const log = createLogger('auth');

// Returns an error message to show, or null when signed in (the session listener then swaps to the app) or cancelled.
export async function signInWithGoogle(): Promise<string | null> {
  // Web: the whole page goes to Google and comes back to this origin, where the client finishes the sign-in.
  if (Platform.OS === 'web') {
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
    return error ? friendlyAuthError(error.message) : null;
  }

  // Phones: Google opens in a browser sheet and returns to dlegacy:// with a code, exchanged here for a session.
  const redirectTo = Linking.createURL('/');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) return friendlyAuthError(error?.message ?? 'Could not start Google sign-in.');

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') {
    log.info('Google sign-in closed:', result.type);
    return null;
  }

  const params = redirectParams(result.url);
  if (params.error_description || params.error) return friendlyAuthError(params.error_description ?? params.error);
  if (!params.code) return 'Google sign-in did not return a code. Please try again.';
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(params.code);
  return exchangeError ? friendlyAuthError(exchangeError.message) : null;
}
