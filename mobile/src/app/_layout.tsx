import '../lib/polyfill';
import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { LibraryProvider } from '../lib/library';
import { colors } from '../lib/theme';
import { authService } from '../adapters/google-auth';

const RENEW_INTERVAL_MS = 2 * 60 * 1000;

export default function RootLayout() {
  // Re-login silencioso: refresh token no SecureStore renova o access token
  // sem tela — mesmo comportamento do trySilentLogin do PWA.
  useEffect(() => {
    void authService.trySilentLogin();
    const interval = setInterval(() => {
      if (authService.getAuthState().isAuthenticated && authService.isTokenExpired()) {
        void authService.trySilentLogin();
      }
    }, RENEW_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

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
        <Stack.Screen name="adicionar" options={{ title: 'Adicionar livro' }} />
      </Stack>
    </LibraryProvider>
  );
}
