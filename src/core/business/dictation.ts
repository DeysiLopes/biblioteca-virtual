/**
 * Núcleo compartilhado de ditado e sugestões gramaticais — usado pelo
 * caderno de resenhas e pelo editor de citações. Puro e testável:
 * sem DOM, sem SpeechRecognition, sem fetch. Relógio, sleep e
 * verificador são injetados.
 */

/* ---------- Ditado: acumular trechos finais sem duplicata ---------- */

export interface TranscriptResult {
  /** índice do resultado no evento (resultIndex + i) — deduplica */
  index: number;
  text: string;
  final: boolean;
}

export interface DictationState {
  /** texto que já estava no campo quando o microfone ligou */
  base: string;
  /** trechos finais já processados, em ordem */
  finals: string[];
  /** índices já vistos — resultado final entra uma vez só */
  seen: Set<number>;
  /** parcial atual (não entra no texto salvo) */
  interim: string;
  listening: boolean;
}

export const startDictation = (base: string): DictationState => ({
  base,
  finals: [],
  seen: new Set(),
  interim: '',
  listening: true,
});

const joinParts = (parts: string[]): string => parts.filter(Boolean).join(' ');

/** Texto comprometido (base + finais) — o que vai pro campo/salvamento. */
export const committedText = (s: DictationState): string =>
  joinParts([s.base, joinParts(s.finals)]);

/** Texto de exibição (inclui o parcial, só visual). */
export const displayText = (s: DictationState): string =>
  joinParts([committedText(s), s.interim]);

export function pushResult(s: DictationState, r: TranscriptResult): DictationState {
  // Dedup só vale pra resultado final: o parcial com o mesmo índice vem
  // antes do final dele — marcar o índice no parcial engoliria o final.
  if (!r.final) return { ...s, interim: r.text };
  if (s.seen.has(r.index)) return s;
  return {
    ...s,
    seen: new Set(s.seen).add(r.index),
    finals: [...s.finals, r.text.trim()].filter(Boolean),
    interim: '',
  };
}

export const stopDictation = (s: DictationState): DictationState => ({
  ...s,
  listening: false,
  interim: '',
});

/* ---------- Sugestões gramaticais ---------- */

export interface GrammarSuggestion {
  offset: number;
  length: number;
  original: string;
  replacement: string;
  reason: string;
}

export interface GrammarChecker {
  check(text: string, language: string, signal?: AbortSignal): Promise<GrammarSuggestion[]>;
}

/** Aplica a sugestão apenas se o intervalo ainda corresponder ao original. */
export function applySuggestion(text: string, s: GrammarSuggestion): string | null {
  if (text.slice(s.offset, s.offset + s.length) !== s.original) return null;
  return text.slice(0, s.offset) + s.replacement + text.slice(s.offset + s.length);
}

/* ---------- Orquestrador com debounce, revisão e pausa em falha ---------- */

export type GrammarStatus = 'idle' | 'checking' | 'ok' | 'unavailable';

export interface GrammarSnapshot {
  status: GrammarStatus;
  suggestions: GrammarSuggestion[];
}

export interface GrammarSession {
  update(text: string): void;
  /** aplica sugestão validando o texto atual; devolve o novo texto ou null */
  apply(s: GrammarSuggestion, currentText: string): string | null;
  subscribe(cb: (snap: GrammarSnapshot) => void): () => void;
  dispose(): void;
}

interface SessionDeps {
  checker: GrammarChecker | null;
  language?: string;
  debounceMs?: number;
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  signal?: AbortSignal;
}

/**
 * Orquestra as verificações de UM editor: debounce após estabilização,
 * descarta respostas fora de ordem, pausa em falha por `pauseMs` e marca
 * 'unavailable' sem trocar de provedor. Nunca altera o texto sozinho.
 */
export function createGrammarSession(deps: SessionDeps): GrammarSession {
  const debounceMs = deps.debounceMs ?? 1200;
  const pauseMs = deps.pauseMs ?? 60_000;
  const language = deps.language ?? 'pt-BR';
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let revision = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pausedUntil = 0;
  let currentText = '';
  let snap: GrammarSnapshot = {
    status: deps.checker ? 'idle' : 'unavailable',
    suggestions: [],
  };
  const subs = new Set<(s: GrammarSnapshot) => void>();
  const emit = () => subs.forEach((cb) => cb(snap));

  const now = () => Date.now();

  async function runCheck(rev: number, text: string) {
    if (!deps.checker || deps.signal?.aborted) return;
    snap = { ...snap, status: 'checking' };
    emit();
    try {
      const suggestions = await deps.checker.check(text, language, deps.signal);
      if (rev !== revision || deps.signal?.aborted) return; // resposta atrasada
      snap = { status: 'ok', suggestions };
      emit();
    } catch {
      if (rev !== revision || deps.signal?.aborted) return;
      pausedUntil = now() + pauseMs;
      snap = { ...snap, status: 'unavailable' };
      emit();
    }
  }

  return {
    update(text: string) {
      currentText = text;
      revision += 1;
      snap = { ...snap, suggestions: snap.suggestions.filter((s) => applySuggestion(text, s) !== null) };
      if (!deps.checker || deps.signal?.aborted || !text.trim() || now() < pausedUntil) {
        if (now() < pausedUntil) snap = { ...snap, status: 'unavailable' };
        emit();
        return;
      }
      if (timer) clearTimeout(timer);
      const rev = revision;
      timer = setTimeout(() => void runCheck(rev, text), debounceMs);
    },
    apply(s: GrammarSuggestion, text: string): string | null {
      const next = applySuggestion(text, s);
      if (next === null) return null;
      // reaplicada: remove a sugestão usada e revalida as demais
      revision += 1;
      snap = {
        ...snap,
        suggestions: snap.suggestions.filter((x) => x !== s && applySuggestion(next, x) !== null),
      };
      emit();
      return next;
    },
    subscribe(cb) {
      subs.add(cb);
      cb(snap);
      return () => subs.delete(cb);
    },
    dispose() {
      revision += 1;
      if (timer) clearTimeout(timer);
      subs.clear();
    },
  };
}
