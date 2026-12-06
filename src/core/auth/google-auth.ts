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

const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.file';
const STORAGE_KEYS = ['bib_user', 'bib_token', 'bib_exp', 'bib_mock'] as const;

class GoogleAuthService {
  private state: AuthState = {
    isAuthenticated: false,
    user: null,
    accessToken: null,
    expiresAt: null,
    isMock: false,
  };

  /** Usuário lembrado entre sessões mesmo sem token válido (base do re-login silencioso). */
  private savedUser: GoogleUser | null = null;

  private listeners: Set<AuthListener> = new Set();
  private tokenClient: any = null;
  private pendingResolve: ((ok: boolean) => void) | null = null;
  private silentPromise: Promise<boolean> | null = null;

  constructor() {
    this.initFromStorage();
  }

  private initFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      // Migração one-shot: versões antigas salvavam em sessionStorage
      // (morria ao fechar o navegador — motivo do re-login a cada abertura).
      for (const key of STORAGE_KEYS) {
        const v = sessionStorage.getItem(key);
        if (v !== null && localStorage.getItem(key) === null) {
          localStorage.setItem(key, v);
        }
        sessionStorage.removeItem(key);
      }

      const savedUser = localStorage.getItem('bib_user');
      const savedToken = localStorage.getItem('bib_token');
      const savedExp = localStorage.getItem('bib_exp');
      if (savedUser) this.savedUser = JSON.parse(savedUser);

      if (savedUser && savedToken && savedExp) {
        const expiresAt = parseInt(savedExp, 10);
        if (Date.now() < expiresAt) {
          this.state = {
            isAuthenticated: true,
            user: this.savedUser,
            accessToken: savedToken,
            expiresAt,
            isMock: localStorage.getItem('bib_mock') === 'true',
          };
        }
      }
    } catch {
      // storage indisponível
    }
  }

  public getAuthState(): AuthState {
    return { ...this.state };
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    listener(this.getAuthState());
    return () => this.listeners.delete(listener);
  }

  private updateState(newState: Partial<AuthState>) {
    this.state = { ...this.state, ...newState };
    if (this.state.isAuthenticated && this.state.user) {
      this.savedUser = this.state.user;
    }
    if (typeof window !== 'undefined') {
      try {
        if (this.state.isAuthenticated && this.state.user) {
          localStorage.setItem('bib_user', JSON.stringify(this.state.user));
          if (this.state.accessToken) localStorage.setItem('bib_token', this.state.accessToken);
          if (this.state.expiresAt) localStorage.setItem('bib_exp', String(this.state.expiresAt));
          localStorage.setItem('bib_mock', String(this.state.isMock));
        } else {
          // bib_user sobrevive enquanto há usuário lembrado (savedUser) —
          // é a base do re-login silencioso na próxima abertura. Só sai
          // junto quando savedUser é null (logout explícito).
          const keys: readonly string[] = this.savedUser
            ? ['bib_token', 'bib_exp', 'bib_mock']
            : STORAGE_KEYS;
          for (const key of keys) localStorage.removeItem(key);
        }
      } catch {
        // storage quota
      }
    }
    this.listeners.forEach((l) => l(this.getAuthState()));
  }

  private waitForGIS(timeoutMs = 8000): Promise<any> {
    return new Promise((resolve) => {
      const start = Date.now();
      const check = () => {
        const g = (window as any).google;
        if (g?.accounts?.oauth2) return resolve(g);
        if (Date.now() - start > timeoutMs) return resolve(null);
        setTimeout(check, 200);
      };
      check();
    });
  }

  private ensureTokenClient(google: any, clientId: string): boolean {
    if (!this.tokenClient) {
      this.tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: SCOPES,
        callback: (resp: any) => this.handleTokenResponse(resp),
      });
    }
    return true;
  }

  private async handleTokenResponse(tokenResponse: any) {
    const resolve = this.pendingResolve;
    this.pendingResolve = null;
    if (!resolve) return;

    if (tokenResponse.error) {
      // 'immediate_failed'/'interaction_required' no modo silencioso é esperado —
      // significa que precisa de login manual, não é erro de verdade.
      if (tokenResponse.error !== 'immediate_failed' && tokenResponse.error !== 'interaction_required') {
        console.error('Erro na autenticação Google:', tokenResponse.error);
      }
      resolve(false);
      return;
    }

    const accessToken = tokenResponse.access_token;
    const expiresIn = parseInt(tokenResponse.expires_in, 10) || 3600;
    const expiresAt = Date.now() + expiresIn * 1000;

    try {
      const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (userRes.ok) {
        const userData = await userRes.json();
        this.updateState({
          isAuthenticated: true,
          user: {
            id: userData.sub,
            email: userData.email,
            name: userData.name || userData.email,
            picture: userData.picture,
          },
          accessToken,
          expiresAt,
          isMock: false,
        });
        resolve(true);
        return;
      }
    } catch (err) {
      console.warn('Erro ao obter perfil do usuário:', err);
    }

    // userinfo falhou (offline etc.) — mantém o usuário lembrado pra UI não perder o nome
    this.updateState({
      isAuthenticated: true,
      user: this.savedUser || { id: 'unknown_sub', email: 'usuario@google.com', name: 'Usuário' },
      accessToken,
      expiresAt,
      isMock: false,
    });
    resolve(true);
  }

  public async login(): Promise<boolean> {
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;

    // Sem clientId configurado → modo mock local transparente
    if (!clientId) {
      console.info('VITE_GOOGLE_CLIENT_ID não configurado. Entrando em modo Mock Auth.');
      this.updateState({
        isAuthenticated: true,
        user: {
          id: 'user_local_dev',
          email: 'leitor@biblioteca.local',
          name: 'Leitor Local',
        },
        accessToken: 'mock_token_dev',
        expiresAt: Date.now() + 3600 * 1000 * 24, // 24h
        isMock: true,
      });
      return true;
    }

    const google = await this.waitForGIS();
    if (!google) {
      console.error('Google Identity Services script não carregado.');
      return false;
    }

    this.ensureTokenClient(google, clientId);
    return new Promise((resolve) => {
      this.pendingResolve = resolve;
      this.tokenClient.requestAccessToken({ prompt: 'consent' });
    });
  }

  /**
   * Re-login silencioso: renova o token sem popup enquanto a sessão Google
   * do navegador estiver viva e o consentimento já tiver sido dado.
   * Falha → false (aí sim o login manual é necessário).
   */
  public trySilentLogin(opts: { force?: boolean } = {}): Promise<boolean> {
    if (this.silentPromise) return this.silentPromise;
    this.silentPromise = this.doSilentLogin(opts.force ?? false).finally(() => {
      this.silentPromise = null;
    });
    return this.silentPromise;
  }

  /**
   * O token foi recusado pelo Google de forma definitiva (401/403 — revogado
   * ou emitido com consentimento antigo sem drive.file). Derruba a sessão pra
   * UI pedir login manual de verdade; o usuário lembrado continua salvo.
   */
  public dropSession(): void {
    this.updateState({
      isAuthenticated: false,
      user: null,
      accessToken: null,
      expiresAt: null,
      isMock: false,
    });
  }

  private async doSilentLogin(force: boolean): Promise<boolean> {
    if (!force && this.state.isAuthenticated && !this.isTokenExpired()) return true;
    if (!this.savedUser) return false;

    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId) {
      // modo mock: restaura a sessão dev se o usuário lembrado era o mock
      if (this.savedUser.id === 'user_local_dev') {
        this.updateState({
          isAuthenticated: true,
          user: this.savedUser,
          accessToken: 'mock_token_dev',
          expiresAt: Date.now() + 3600 * 1000 * 24,
          isMock: true,
        });
        return true;
      }
      return false;
    }

    const google = await this.waitForGIS();
    if (!google) return false;

    this.ensureTokenClient(google, clientId);
    const granted = await new Promise<boolean>((resolve) => {
      this.pendingResolve = resolve;
      try {
        this.tokenClient.requestAccessToken({ prompt: '' });
      } catch {
        this.pendingResolve = null;
        resolve(false);
      }
    });
    // Token morto e o grant silencioso não rolou (sessão Google caiu ou
    // consentimento revogado): volta pra "desconectada" em vez de ficar
    // autenticada com um token que o Drive recusa em toda chamada.
    if (!granted && this.isTokenExpired()) this.dropSession();
    return granted;
  }

  public logout(): void {
    const token = this.state.accessToken;
    if (token && !this.state.isMock && (window as any).google?.accounts?.oauth2?.revoke) {
      try {
        (window as any).google.accounts.oauth2.revoke(token, () => {});
      } catch {
        // revoke error
      }
    }
    this.savedUser = null;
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
    return Date.now() > this.state.expiresAt - 60000; // 1 min buffer
  }
}

export const authService = new GoogleAuthService();
