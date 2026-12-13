import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router/js-tabs';
import type { ComponentProps } from 'react';
import { Pressable, Text, type ColorValue } from 'react-native';

import { HomeButton } from '@/components/ui';
import { useStudio } from '@/lib/studio';
import { supabase } from '@/lib/supabase';
import { useAppTheme } from '@/lib/theme';

type IconName = ComponentProps<typeof Ionicons>['name'];

function icon(name: IconName) {
  // The tab bar passes the theme's tint colours (strings); React Native's ColorValue type also allows null and numbers, which the icon does not.
  return function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Ionicons name={name} color={typeof color === 'string' ? color : undefined} size={size} />;
  };
}

function SignOutButton() {
  const theme = useAppTheme();
  return (
    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => supabase.auth.signOut()} style={{ marginRight: 16 }}>
      <Text style={{ color: theme.chromeAccent, fontSize: 15 }}>Sign out</Text>
    </Pressable>
  );
}

function TabHomeButton() {
  return <HomeButton inset={16} />;
}

export default function TabsLayout() {
  const { studio } = useStudio();
  const theme = useAppTheme();

  return (
    <Tabs
      screenOptions={({ route }) => ({
        // Every tab except Today itself gets a way back to Today.
        headerLeft: route.name === 'index' ? undefined : TabHomeButton,
        headerRight: SignOutButton,
        headerStyle: { backgroundColor: theme.chrome },
        headerTintColor: theme.chromeText,
        tabBarStyle: { backgroundColor: theme.chrome, borderTopColor: theme.border },
        tabBarActiveTintColor: theme.chromeAccent,
        tabBarInactiveTintColor: theme.chromeMuted,
        sceneStyle: { backgroundColor: theme.background },
      })}>
      <Tabs.Screen name="index" options={{ title: 'Today', headerTitle: studio?.name, tabBarIcon: icon('today-outline') }} />
      <Tabs.Screen
        name="attendance"
        options={{ title: 'Attendance', headerTitle: 'Mark Attendance', tabBarIcon: icon('checkmark-done-outline') }}
      />
      <Tabs.Screen name="students" options={{ title: 'Students', tabBarIcon: icon('people-outline') }} />
      <Tabs.Screen name="batches" options={{ title: 'Manage', tabBarIcon: icon('briefcase-outline') }} />
      <Tabs.Screen name="memberships" options={{ title: 'Memberships', tabBarIcon: icon('card-outline') }} />
    </Tabs>
  );
}
