// Invites someone to the studio with one of its roles: creates their login (or finds an existing one), links it to the studio and
// returns a code (its length is the project's Email OTP Length: 8, matching INVITE_CODE_LENGTH in src/lib/auth-settings.ts) for them to enter in the app ("I have an invite code"). It runs on Supabase as an Edge
// Function because creating logins needs the secret key, which must never be in the app.
//
// Request (from the app, signed in as the owner): { studioId, email, roleId, instructorId? } (instructorId: optional link
// to the person's instructor profile).
// Response: { email, code } or { error }.
import { createClient } from 'npm:@supabase/supabase-js@2.117.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// New API keys come as a JSON dictionary (SUPABASE_PUBLISHABLE_KEYS / SUPABASE_SECRET_KEYS); older projects have the
// legacy single keys.
function projectKey(dictionaryName: string, legacyName: string) {
  try {
    const keys = JSON.parse(Deno.env.get(dictionaryName) ?? '{}') as Record<string, string>;
    if (keys.default) return keys.default;
  } catch {
    // fall through to the legacy key
  }
  return Deno.env.get(legacyName) ?? '';
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);
  try {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const asCaller = createClient(url, projectKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY'), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: who, error: whoError } = await asCaller.auth.getUser();
    if (whoError || !who.user) return json({ error: 'Please sign in again.' }, 401);

    const body = (await req.json().catch(() => ({}))) as { studioId?: number; email?: string; roleId?: number; instructorId?: number | null };
    const email = (body.email ?? '').trim().toLowerCase();
    if (!Number.isInteger(body.studioId)) return json({ error: 'Missing studio.' }, 400);
    if (!EMAIL.test(email)) return json({ error: 'Enter a valid email.' }, 400);
    if (!Number.isInteger(body.roleId)) return json({ error: 'Choose a role.' }, 400);

    // The caller must be this studio's owner (a login can read only its own membership row).
    const { data: me } = await asCaller
      .from('studio_members')
      .select('role')
      .eq('studio_id', body.studioId)
      .eq('user_id', who.user.id)
      .maybeSingle();
    if (me?.role !== 'owner') return json({ error: 'Only the studio owner can invite staff.' }, 403);
    if (email === (who.user.email ?? '').toLowerCase()) return json({ error: 'That is your own email.' }, 400);

    const admin = createClient(url, projectKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // A new email (or one invited but not yet accepted) gets an invite, which creates the login. An existing login gets
    // a password-reset code instead: with "Require current password when updating" on, only a reset lets someone who
    // already has a password (e.g. removed and invited again, or who forgot it) set a new one.
    let link = await admin.auth.admin.generateLink({ type: 'invite', email });
    if (link.error) link = await admin.auth.admin.generateLink({ type: 'recovery', email });
    if (link.error || !link.data.user) return json({ error: link.error?.message ?? 'Could not create the login.' }, 400);
    const userId = link.data.user.id;
    const code = link.data.properties.email_otp;

    const { data: existing } = await admin
      .from('studio_members')
      .select('studio_id, role')
      .eq('user_id', userId)
      .maybeSingle();
    if (existing) {
      // Inviting someone already in this studio again just gives them a new code.
      if (existing.studio_id === body.studioId && existing.role !== 'owner') return json({ email, code });
      return json({ error: 'This email already has access to a studio.' }, 409);
    }

    const { error: addError } = await admin.rpc('add_staff_member', {
      p_studio_id: body.studioId,
      p_user_id: userId,
      p_role_id: body.roleId,
      p_instructor_id: body.instructorId ?? null,
      p_invited_by: who.user.id,
    });
    if (addError) return json({ error: addError.message }, 400);
    return json({ email, code });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
