import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, ErrorText, Field } from '@/components/ui';
import { friendlyAuthError, redirectParams } from '@/lib/auth-redirect';
import { INVITE_CODE, INVITE_CODE_LENGTH, PASSWORD_RULE, passwordIsStrong } from '@/lib/auth-settings';
import { signInWithGoogle } from '@/lib/google-sign-in';
import { createTemporaryClient, supabase } from '@/lib/supabase';
import { makeStyles } from '@/lib/theme';

// Web: a refused Google sign-in comes back to this page with the reason in the address.
function webRedirectError() {
  if (Platform.OS !== 'web') return null;
  const params = redirectParams(window.location.href);
  const reason = params.error_description ?? params.error;
  return reason ? friendlyAuthError(reason) : null;
}

export default function SignIn() {
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Each way of signing in shows its own error next to it.
  const [emailError, setEmailError] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(webRedirectError);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [inviteMode, setInviteMode] = useState(false);

  // Once shown, tidy the reason out of the address so a reload doesn't show it again.
  useEffect(() => {
    if (Platform.OS === 'web' && /[?#&]error/.test(window.location.href)) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function signIn() {
    setBusy(true);
    setEmailError(null);
    setGoogleError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    // On success the session listener swaps this screen for the app.
    if (error) setEmailError(error.message);
    setBusy(false);
  }

  async function signInGoogle() {
    setGoogleBusy(true);
    setEmailError(null);
    setGoogleError(null);
    setGoogleError(await signInWithGoogle());
    setGoogleBusy(false);
  }

  if (inviteMode) return <AcceptInvite onBack={() => setInviteMode(false)} />;

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.body}>
        <View style={styles.header}>
          <Text style={styles.brand}>
            D<Text style={styles.apostrophe}>&apos;</Text>LEGACY
          </Text>
          <View style={styles.rule} />
          <Text style={styles.subtitle}>Studio manager</Text>
        </View>
        <Text style={styles.heading}>Sign in with Email</Text>
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          textContentType="password"
          onSubmitEditing={signIn}
        />
        {emailError && <ErrorText>{emailError}</ErrorText>}
        <Button label="Sign in" onPress={signIn} busy={busy} disabled={!email.trim() || !password || googleBusy} />
        <View style={styles.or}>
          <View style={styles.orLine} />
          <Text style={styles.orText}>or</Text>
          <View style={styles.orLine} />
        </View>
        <Button label="Continue with Google" onPress={signInGoogle} busy={googleBusy} disabled={busy} />
        {googleError && <ErrorText>{googleError}</ErrorText>}
        <Button label="I have an invite code" variant="plain" onPress={() => setInviteMode(true)} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// Staff accept the owner's invite: email + the code + a new password. The code is checked on a temporary client (see
// createTemporaryClient), the password set there, and only then does the app sign in with it.
function AcceptInvite({ onBack }: { onBack: () => void }) {
  const styles = useStyles();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function accept() {
    setError(null);
    const cleanEmail = email.trim().toLowerCase();
    const token = code.replace(/\s/g, '');
    if (!cleanEmail) return setError('Enter your email.');
    if (!INVITE_CODE.test(token)) return setError(`Enter the ${INVITE_CODE_LENGTH}-digit code from the studio owner.`);
    if (!passwordIsStrong(password)) return setError(`Choose a password with ${PASSWORD_RULE}.`);
    if (password !== confirm) return setError('The two passwords don’t match.');
    setBusy(true);
    const temp = createTemporaryClient();
    // A new login's code is an invite. Someone who already had a login gets a password-reset ('recovery') code from the
    // invite-staff function. 'email' is a last try for any other sign-in code.
    const first = await temp.auth.verifyOtp({ email: cleanEmail, token, type: 'invite' });
    let verified = first;
    if (verified.error) verified = await temp.auth.verifyOtp({ email: cleanEmail, token, type: 'recovery' });
    if (verified.error) verified = await temp.auth.verifyOtp({ email: cleanEmail, token, type: 'email' });
    if (verified.error || !verified.data.session) {
      setBusy(false);
      // Only a wrong or expired code gets the friendly message; anything else (e.g. too many attempts) says what happened.
      const problem = first.error ?? verified.error;
      const wrongCode = !problem || problem.code === 'otp_expired' || /expired|invalid/i.test(problem.message);
      return setError(wrongCode ? 'That code is wrong or has expired. Ask the studio owner for a new one.' : (problem?.message ?? 'Could not check the code.'));
    }
    const updated = await temp.auth.updateUser({ password });
    if (updated.error) {
      setBusy(false);
      return setError(
        updated.error.code === 'weak_password'
          ? `Supabase didn't accept that password. Choose one with ${PASSWORD_RULE}.`
          : updated.error.message,
      );
    }
    await temp.auth.signOut({ scope: 'local' });
    // On success the session listener swaps this screen for the app.
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    setBusy(false);
    if (signInError) setError(signInError.message);
  }

  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.body}>
        <Text style={styles.heading}>Accept your invite</Text>
        <Text style={styles.hint}>Enter the email the studio owner invited and {`the ${INVITE_CODE_LENGTH}-digit code they shared, then choose your password.`}</Text>
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
        <Field label="Invite code" value={code} onChangeText={setCode} keyboardType="number-pad" placeholder={`${INVITE_CODE_LENGTH} digits`} maxLength={INVITE_CODE_LENGTH} />
        <Field label="New password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="new-password" textContentType="newPassword" />
        <Field label="Confirm password" value={confirm} onChangeText={setConfirm} secureTextEntry autoComplete="new-password" onSubmitEditing={accept} />
        <Text style={styles.hint}>{`Password: ${PASSWORD_RULE}.`}</Text>
        {error && <ErrorText>{error}</ErrorText>}
        <Button label="Set password and sign in" onPress={accept} busy={busy} />
        <Button label="Back to sign in" variant="plain" onPress={onBack} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const useStyles = makeStyles((t) => ({
  screen: { flex: 1, backgroundColor: t.background },
  body: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  header: { alignItems: 'center', marginBottom: 16, gap: 8 },
  brand: { fontSize: 32, fontWeight: '700', letterSpacing: 4, color: t.dark ? t.text : t.muted },
  apostrophe: { color: t.accent },
  rule: { width: 64, height: 2, backgroundColor: t.chromeAccent },
  subtitle: { fontSize: 14, letterSpacing: 2, textTransform: 'uppercase', color: t.muted },
  heading: { fontSize: 16, fontWeight: '600', color: t.text },
  hint: { fontSize: 14, color: t.muted },
  or: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  orLine: { flex: 1, height: 1, backgroundColor: t.border },
  orText: { fontSize: 13, color: t.muted, textTransform: 'uppercase', letterSpacing: 1 },
}));
