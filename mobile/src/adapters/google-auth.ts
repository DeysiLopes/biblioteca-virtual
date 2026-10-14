// Adapter nativo de src/core/auth/google-auth.ts — mesma API.
//
// O fluxo real (expo-auth-session + PKCE) precisa de credenciais OAuth
// próprias do app Android (client ID por package name + SHA-1), que ainda
// não existem — ver todo.md. Enquanto isso, login() informa o bloqueio e
// o resto do app funciona local-first normalmente.
export interface GoogleUser {
  id: string;
  email: string;
  name: string;
  picture?: string;
}

export interface AuthState {
  isAuthenticated: boolean;
  user: GoogleUser | null;
  accessToken: string | null;
  expiresAt: number | null;
  isMock: boolean;
}

type AuthListener = (state: AuthState) => void;

class GoogleAuthService {
  private state: AuthState = {
    isAuthenticated: false,
    user: null,
    accessToken: null,
    expiresAt: null,
    isMock: false,
  };
  private listeners: Set<AuthListener> = new Set();

  public getAuthState(): AuthState {
    return this.state;
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public async login(): Promise<boolean> {
    console.warn(
      'Login Google indisponível no mobile: configure o OAuth client Android ' +
        '(EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID) — ver todo.md.'
    );
    return false;
  }

  public logout(): void {
    this.updateState({
      isAuthenticated: false,
      user: null,
      accessToken: null,
      expiresAt: null,
      isMock: false,
    });
  }

  public isTokenExpired(): boolean {
    if (!this.state.expiresAt) return true;
    return Date.now() > this.state.expiresAt - 60000;
  }

  private updateState(next: AuthState): void {
    this.state = next;
    this.listeners.forEach((l) => l(next));
  }
}

export const authService = new GoogleAuthService();
