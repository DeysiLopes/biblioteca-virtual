import '../lib/polyfill';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { LibraryProvider } from '../lib/library';
import { colors } from '../lib/theme';

export default function RootLayout() {
  return (
    <LibraryProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.paper },
          headerTintColor: colors.ink,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="index" options={{ title: '📚 Minha Biblioteca' }} />
        <Stack.Screen name="livro/[id]" options={{ title: 'Livro' }} />
      </Stack>
    </LibraryProvider>
  );
}
