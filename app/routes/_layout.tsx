import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { EntitlementsProvider } from '../services/entitlements-context';
import { palette } from '../ui/theme';

/**
 * Root layout.
 *
 * GestureHandlerRootView has to wrap everything for drag-to-play in M3, so it
 * goes in now rather than being retrofitted once cards are already moving.
 */
export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: palette.background }}>
      <SafeAreaProvider>
        <EntitlementsProvider>
          <StatusBar style="light" />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: palette.background },
              animation: 'fade',
            }}
          />
        </EntitlementsProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
