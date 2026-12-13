// Values that mirror the Supabase project's settings in Authentication → Sign In / Providers → Email.
// The app can't read those settings, so they are repeated here: if one changes in Supabase, change it here too.

// Email OTP Length (Supabase allows 6 to 10).
export const INVITE_CODE_LENGTH = 8;
export const INVITE_CODE = new RegExp(`^\\d{${INVITE_CODE_LENGTH}}$`);

// Email OTP expiration, in minutes (Supabase shows seconds: 900 = 15 minutes).
export const INVITE_CODE_MINUTES = 15;

// Minimum password length, and Password requirements "Lowercase, uppercase letters, digits and symbols". The symbols are
// Supabase's list; a backslash is left out, so the app is never more lenient than Supabase.
export const MIN_PASSWORD = 8;
export const PASSWORD_SYMBOLS = `!@#$%^&*()_+-=[]{};':"|<>?,./\`~`;
export const PASSWORD_RULE = `at least ${MIN_PASSWORD} characters, with a lowercase and an uppercase letter, a number and a symbol (such as ! @ # $)`;

export function passwordIsStrong(p: string) {
  return (
    p.length >= MIN_PASSWORD &&
    /[a-z]/.test(p) &&
    /[A-Z]/.test(p) &&
    /[0-9]/.test(p) &&
    [...p].some((c) => PASSWORD_SYMBOLS.includes(c))
  );
}
