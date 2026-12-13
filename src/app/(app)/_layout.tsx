import { Stack } from 'expo-router';
import { Text, View } from 'react-native';

import { Button, HomeButton, Spinner } from '@/components/ui';
import { StudioProvider, useStudio } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { makeStyles, useAppTheme } from '@/lib/theme';

function StackHomeButton() {
  return <HomeButton />;
}

export default function AppLayout() {
  return (
    <StudioProvider>
      <StudioGate />
    </StudioProvider>
  );
}

function StudioGate() {
  const { studio, error, isLoading } = useStudio();
  const styles = useStyles();
  const theme = useAppTheme();

  if (isLoading) return <View style={styles.center}><Spinner /></View>;
  if (!studio) {
    return (
      <View style={styles.center}>
        <Text style={styles.message}>{error ?? 'This login is not linked to a studio yet.'}</Text>
        <Button label="Sign out" variant="plain" onPress={() => supabase.auth.signOut()} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: theme.chrome },
        headerTintColor: theme.chromeText,
        // The back arrow returns one screen; this returns straight to Today.
        headerRight: StackHomeButton,
        contentStyle: { backgroundColor: theme.background },
      }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="batch/[id]" options={{ title: 'Batch' }} />
      <Stack.Screen name="student/new" options={{ title: 'New student' }} />
      <Stack.Screen name="student/[id]" options={{ title: 'Edit student' }} />
      <Stack.Screen name="student-view/[id]" options={{ title: 'Student' }} />
      <Stack.Screen name="trial/new" options={{ title: 'Book trial' }} />
      <Stack.Screen name="enroll/[studentId]" options={{ title: 'Enrol' }} />
      <Stack.Screen name="family-payment" options={{ title: 'Family payment' }} />
      <Stack.Screen name="student-attendance/[studentId]" options={{ title: 'Attendance history' }} />
      <Stack.Screen name="instructor/[id]" options={{ title: 'Instructor' }} />
      <Stack.Screen name="instructor-view/[id]" options={{ title: 'Instructor' }} />
      <Stack.Screen name="instructor-payment" options={{ title: 'Record payment' }} />
    </Stack>
  );
}

const useStyles = makeStyles((t) => ({
  center: { flex: 1, justifyContent: 'center', padding: 24, gap: 16, backgroundColor: t.background },
  message: { textAlign: 'center', fontSize: 16, color: t.text },
}));
