// Reading what Google sign-in sends back. No app imports, so it can be tested on its own.

// Supabase refuses a Google account that has no login here, because new sign-ups are turned off.
const NOT_ALLOWED = /signups? not allowed|user not found|not allowed for this instance/i;

export function friendlyAuthError(message: string) {
  return NOT_ALLOWED.test(message) ? 'This Google account is not allowed to sign in to this studio.' : message;
}

// The query string and fragment of a redirect URL as key/value pairs (React Native's URL has no searchParams).
export function redirectParams(url: string): Record<string, string> {
  const params: Record<string, string> = {};
  for (const part of url.split(/[?#]/).slice(1).join('&').split('&')) {
    const [key, ...rest] = part.split('=');
    if (key) params[decodeURIComponent(key)] = decodeURIComponent(rest.join('=').replace(/\+/g, ' '));
  }
  return params;
}
