// Adapter nativo de src/core/auth/google-auth.ts — mesma API pública.
//
// Fluxo (OAuth para app instalado, Google):
//   login()          → expo-auth-session + PKCE → auth code → troca por
//                      access token (~1h) + refresh token (meses)
//   trySilentLogin() → access token válido? usa. Expirou? renova via refresh
//                      token — sem nenhuma tela. Só pede login de novo quando
//                      o refresh token morre (revogado ou ~6 meses inativo).
//   Tokens           → expo-secure-store (Keystore do Android, não AsyncStorage).
//
// Pré-requisito (ver todo.md): OAuth client "Android" no Google Cloud com
// package com.deysi.biblioteca + SHA-1 do eas credentials, e
// EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID no .env do mobile.
// O redirect segue a convenção AppAuth: com.googleusercontent.apps.<id>:/oauth2redirect,
// registrada como intent-filter no app.config.js quando a env está definida.
//
// ⚠️ Não funciona no Expo Go (o redirect é exp://, que o Google rejeita) —
// login exige development build (eas build --profile development).
import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import Constants, { ExecutionEnvironment } from 'expo-constants';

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

const CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? '';
const SCOPES = [
  'openid',
  'profile',
  'email',
  'https://www.googleapis.com/auth/drive.file',
];
const DISCOVERY: AuthSession.DiscoveryDocument = {
  authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenEndpoint: 'https://oauth2.googleapis.com/token',
  revocationEndpoint: 'https://oauth2.googleapis.com/revoke',
};

const K_USER = 'gauth_user';
const K_ACCESS = 'gauth_access';
const K_EXP = 'gauth_exp';
const K_REFRESH = 'gauth_refresh';

const ANON: AuthState = {
  isAuthenticated: false,
  user: null,
  accessToken: null,
  expiresAt: null,
  isMock: false,
};

/** Redirect no padrão AppAuth do OAuth Android (reversed client id). */
function redirectUri(): string {
  return `com.googleusercontent.apps.${CLIENT_ID}:/oauth2redirect`;
}

function isExpoGo(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}

class GoogleAuthService {
  private state: AuthState = ANON;
  private listeners: Set<AuthListener> = new Set();

  public getAuthState(): AuthState {
    return this.state;
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    listener(this.getAuthState());
    return () => this.listeners.delete(listener);
  }

  public async login(): Promise<boolean> {
    if (!CLIENT_ID) {
      console.warn(
        'Login Google não configurado: defina EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ' +
          '(OAuth client Android no Google Cloud — ver todo.md).'
      );
      return false;
    }
    if (isExpoGo()) {
      console.warn(
        'Login Google não funciona no Expo Go — gere um development build ' +
          '(npx eas-cli build --profile development --platform android).'
      );
      return false;
    }

    const request = new AuthSession.AuthRequest({
      clientId: CLIENT_ID,
      scopes: SCOPES,
      redirectUri: redirectUri(),
      responseType: AuthSession.ResponseType.Code,
      usePKCE: true,
      // access_type=offline garante o refresh token; prompt=consent garante
      // que ele venha de novo mesmo para quem já autorizou antes.
      extraParams: { access_type: 'offline', prompt: 'consent' },
    });

    const result = await request.promptAsync(DISCOVERY);
    if (result.type !== 'success' || !result.params.code) return false;

    const token = await AuthSession.exchangeCodeAsync(
      {
        clientId: CLIENT_ID,
        code: result.params.code,
        redirectUri: redirectUri(),
        extraParams: request.codeVerifier
          ? { code_verifier: request.codeVerifier }
          : undefined,
      },
      DISCOVERY
    );

    const user = await fetchUserInfo(token.accessToken);
    await this.persist(user, token.accessToken, token.expiresIn, token.refreshToken);
    return true;
  }

  /**
   * Mesma API do serviço web. Restaura do SecureStore: access token fresco
   * entra direto; expirado renova via refresh token (meses de duração).
   * `force` pula o atalho do token válido — usado quando o Drive recusou um
   * token que o relógio ainda dizia bom (revogado ou escopo antigo).
   */
  public async trySilentLogin(opts: { force?: boolean } = {}): Promise<boolean> {
    if (!opts.force && this.state.isAuthenticated && !this.isTokenExpired()) return true;

    const [userJson, access, exp, refresh] = await Promise.all([
      SecureStore.getItemAsync(K_USER),
      SecureStore.getItemAsync(K_ACCESS),
      SecureStore.getItemAsync(K_EXP),
      SecureStore.getItemAsync(K_REFRESH),
    ]);

    const user = userJson ? (JSON.parse(userJson) as GoogleUser) : null;
    const expiresAt = exp ? Number(exp) : null;

    if (user && access && expiresAt && Date.now() < expiresAt - 60000) {
      this.updateState({ isAuthenticated: true, user, accessToken: access, expiresAt });
      return true;
    }
    if (!refresh) return false;

    try {
      const token = await AuthSession.refreshAsync(
        { clientId: CLIENT_ID, refreshToken: refresh },
        DISCOVERY
      );
      await this.persist(user ?? (await fetchUserInfo(token.accessToken)),
        token.accessToken, token.expiresIn, token.refreshToken ?? refresh);
      return true;
    } catch {
      await this.clearStore();
      this.updateState(ANON);
      return false;
    }
  }

  /**
   * Paridade com o serviço web: a API recusou o token de forma definitiva
   * (401/403) — derruba a sessão pra UI pedir login manual. Usuário e
   * refresh token ficam no SecureStore pra uma próxima tentativa silenciosa.
   */
  public dropSession(): void {
    void Promise.all([
      SecureStore.deleteItemAsync(K_ACCESS),
      SecureStore.deleteItemAsync(K_EXP),
    ]);
    this.updateState(ANON);
  }

  public logout(): void {
    const token = this.state.accessToken;
    if (token) {
      AuthSession.revokeAsync({ token }, DISCOVERY).catch(() => {});
    }
    void this.clearStore();
    this.updateState(ANON);
  }

  public isTokenExpired(): boolean {
    if (!this.state.expiresAt) return true;
    return Date.now() > this.state.expiresAt - 60000;
  }

  private async persist(
    user: GoogleUser,
    accessToken: string,
    expiresIn: number | undefined,
    refreshToken: string | undefined
  ): Promise<void> {
    const expiresAt = Date.now() + (expiresIn ?? 3600) * 1000;
    await Promise.all([
      SecureStore.setItemAsync(K_USER, JSON.stringify(user)),
      SecureStore.setItemAsync(K_ACCESS, accessToken),
      SecureStore.setItemAsync(K_EXP, String(expiresAt)),
      ...(refreshToken ? [SecureStore.setItemAsync(K_REFRESH, refreshToken)] : []),
    ]);
    this.updateState({ isAuthenticated: true, user, accessToken, expiresAt });
  }

  private async clearStore(): Promise<void> {
    await Promise.all([
      SecureStore.deleteItemAsync(K_USER),
      SecureStore.deleteItemAsync(K_ACCESS),
      SecureStore.deleteItemAsync(K_EXP),
      SecureStore.deleteItemAsync(K_REFRESH),
    ]);
  }

  private updateState(next: Partial<AuthState>): void {
    this.state = { ...this.state, ...next };
    this.listeners.forEach((l) => l(this.state));
  }
}

async function fetchUserInfo(accessToken: string): Promise<GoogleUser> {
  const res = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`userinfo falhou: ${res.status}`);
  const data = (await res.json()) as {
    sub: string;
    email?: string;
    name?: string;
    picture?: string;
  };
  return {
    id: data.sub,
    email: data.email ?? '',
    name: data.name ?? data.email ?? 'Usuário',
    picture: data.picture,
  };
}

export const authService = new GoogleAuthService();
