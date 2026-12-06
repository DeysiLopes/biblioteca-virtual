import { useState, useEffect } from 'react';
import { authService, AuthState } from '../core/auth/google-auth';

const REFRESH_CHECK_MS = 2 * 60 * 1000;

export function useAuth() {
  const [authState, setAuthState] = useState<AuthState>(authService.getAuthState());

  useEffect(() => {
    const unsubscribe = authService.subscribe((state) => {
      setAuthState(state);
    });

    // Ao abrir o app: restaura a sessão sem pedir login de novo.
    // Só pede interação se a sessão Google do navegador morreu de vez.
    authService.trySilentLogin();

    // Token GIS dura ~1h — renova sozinho em sessões longas abertas.
    const interval = setInterval(() => {
      if (authService.getAuthState().isAuthenticated && authService.isTokenExpired()) {
        authService.trySilentLogin();
      }
    }, REFRESH_CHECK_MS);

    return () => {
      unsubscribe();
      clearInterval(interval);
    };
  }, []);

  return {
    ...authState,
    login: () => authService.login(),
    logout: () => authService.logout(),
  };
}
