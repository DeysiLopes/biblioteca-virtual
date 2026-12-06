import type { GrammarChecker, GrammarSuggestion } from './dictation';

/**
 * Adaptador HTTP do verificador gramatical — LanguageTool Core
 * auto-hospedado (`POST /v2/check`). A API pública gratuita proíbe
 * requisições automatizadas, então o endpoint precisa ser uma instância
 * própria, configurada em `meta` (`ltEndpoint`) ou `VITE_LT_ENDPOINT`.
 * Sem endpoint válido, o checker devolve 'unconfigured' e nada é enviado.
 */

interface LTMatch {
  offset: number;
  length: number;
  message?: string;
  shortMessage?: string;
  replacements?: { value: string }[];
  context?: { text: string; offset: number; length: number };
  rule?: { description?: string };
}

interface LTDeps {
  endpoint: string;
  /** token opcional exigido pelo proxy HTTPS (Worker) — vai em X-Bib-Token */
  token?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class LanguageToolError extends Error {
  constructor(public status: number | 'network' | 'timeout') {
    super(`LanguageTool falhou (${status})`);
  }
}

/** Config do endpoint — meta `ltEndpoint` > env de dev. */
export function languageToolEndpoint(
  metaValue: string | null | undefined
): string | null {
  const ep = (metaValue ?? import.meta.env?.VITE_LT_ENDPOINT ?? '').trim();
  return ep || null;
}

export function createLanguageToolChecker(deps: LTDeps): GrammarChecker {
  const f = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 8000;
  const base = deps.endpoint.replace(/\/+$/, '');

  return {
    async check(text, language, signal) {
      if (!text.trim()) return [];

      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(new Error('timeout')), timeoutMs);
      const onAbort = () => ctrl.abort();
      signal?.addEventListener('abort', onAbort);
      try {
        const res = await f(`${base}/v2/check`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            ...(deps.token ? { 'X-Bib-Token': deps.token } : {}),
          },
          body: new URLSearchParams({ language, text }).toString(),
          signal: ctrl.signal,
        });
        if (!res.ok) throw new LanguageToolError(res.status);
        const data = (await res.json()) as { matches?: LTMatch[] };
        const out: GrammarSuggestion[] = [];
        for (const m of data.matches ?? []) {
          const replacement = m.replacements?.[0]?.value;
          const original = text.slice(m.offset, m.offset + m.length);
          if (replacement === undefined || !original) continue;
          out.push({
            offset: m.offset,
            length: m.length,
            original,
            replacement,
            reason: m.shortMessage || m.message || m.rule?.description || 'Sugestão',
          });
        }
        return out;
      } catch (err) {
        if (err instanceof LanguageToolError) throw err;
        const name = (err as Error)?.name;
        throw new LanguageToolError(name === 'AbortError' ? 'timeout' : 'network');
      } finally {
        clearTimeout(t);
        signal?.removeEventListener('abort', onAbort);
      }
    },
  };
}

let cachedChecker: GrammarChecker | null | undefined;

/**
 * Checker configurado ou null — carrega o endpoint de `meta` uma vez.
 * null = sem instância configurada: nada sai do aparelho e a UI avisa
 * "Sugestões gramaticais indisponíveis" (nunca outro provedor).
 */
export async function resolveGrammarChecker(
  getMeta: (key: string) => Promise<unknown>
): Promise<GrammarChecker | null> {
  if (cachedChecker !== undefined) return cachedChecker;
  const ep = languageToolEndpoint((await getMeta('ltEndpoint')) as string | null);
  const token =
    ((await getMeta('ltToken')) as string | null) ??
    import.meta.env?.VITE_LT_TOKEN ??
    null;
  cachedChecker = ep ? createLanguageToolChecker({ endpoint: ep, token }) : null;
  return cachedChecker;
}

/** Testes e mudança de configuração resetam o cache. */
export function _resetGrammarCheckerCache() {
  cachedChecker = undefined;
}
