import { SplashScreen, Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { createLogger, logUncaughtErrors } from '@/lib/log';
import { SessionProvider, useSession } from '@/lib/session';
import { AppThemeProvider } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();
logUncaughtErrors();

const log = createLogger('nav');

export default function RootLayout() {
  const pathname = usePathname();
  useEffect(() => {
    log.debug('Screen:', pathname);
  }, [pathname]);

  return (
    <AppThemeProvider>
      <SessionProvider>
        <StatusBar style="light" />
        <RootNavigator />
      </SessionProvider>
    </AppThemeProvider>
  );
}

function RootNavigator() {
  const { session, isLoading } = useSession();
  if (isLoading) return null;
  SplashScreen.hide();

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!!session}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!session}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}
