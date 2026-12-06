import { Book } from '../models/book';
import {
  needsMetadata,
  applyMetadata,
  OpenLibraryRateLimitError,
} from './open-library';
import { findMetadataForBook } from './book-metadata';
import { ensureCoverCached } from '../storage/cover-cache';
import { syncManager } from '../storage/sync-manager';
import { getMetaValue, setMetaValue } from '../storage/idb';

export interface EnrichStatus {
  running: boolean;
  pending: number;
  done: number;
  failed: number;
  /** timestamp até quando a fila pausou por limite 429 (null = sem pausa) */
  pausedUntil: number | null;
  /** últimas linhas de resultado (ex.: "✓ Duna → ISBN …"), mais recente no fim */
  recent: string[];
}

/** Intervalo entre consultas — Open Library pede ~1 req/s em uso público. */
const BETWEEN_MS = 1500;
/** Espera antes da retentativa única quando a OL responde 429. */
const RATE_LIMIT_WAIT_MS = 30_000;
/** Pausa da fila quando o 429 persiste mesmo após a retentativa. */
const RATE_LIMIT_PAUSE_MS = 5 * 60_000;
/** Janela em que uma tentativa sem sucesso não se repete sozinha. */
const RETRY_AFTER_MS = 24 * 60 * 60_000;
const META_TRIED = 'enrichTried';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const offlineNow = () =>
  typeof navigator !== 'undefined' && navigator.onLine === false;
const pageHidden = () =>
  typeof document !== 'undefined' && document.visibilityState === 'hidden';

/**
 * Fila compartilhada de enriquecimento: completa ISBN/capa/gênero dos
 * livros com lacuna, aos poucos, enquanto o app está aberto e online.
 *
 * Vive fora da página de cadastro — a varredura roda depois do
 * carregamento inicial e sempre que novos livros entram (scan, import,
 * manual). Não promete execução com o app fechado: na próxima abertura
 * a fila elegível retoma. Tentativas ficam persistidas em `meta` pra não
 * refazer consulta sem resultado a cada abertura.
 */
class EnrichQueue {
  private ids: string[] = [];
  private queued = new Set<string>();
  private running = false;
  private pausedUntil = 0;
  private tried = new Map<string, number>();
  private triedLoaded = false;
  private recent: string[] = [];
  private done = 0;
  private failed = 0;
  private listeners = new Set<(s: EnrichStatus) => void>();
  private metaSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private wakeHooksBound = false;

  subscribe(fn: (s: EnrichStatus) => void): () => void {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  private snapshot(): EnrichStatus {
    return {
      running: this.running,
      pending: this.ids.length,
      done: this.done,
      failed: this.failed,
      pausedUntil: this.pausedUntil > Date.now() ? this.pausedUntil : null,
      recent: [...this.recent],
    };
  }

  private emit() {
    const s = this.snapshot();
    this.listeners.forEach((fn) => fn(s));
  }

  private log(line: string) {
    this.recent = [...this.recent.slice(-7), line];
  }

  private bindWakeHooks() {
    if (this.wakeHooksBound || typeof window === 'undefined') return;
    this.wakeHooksBound = true;
    window.addEventListener('online', () => void this.loop());
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.loop();
      });
    }
  }

  /** Scan incremental no load: enfileira só quem precisa e não foi tentado há pouco. */
  async start(): Promise<void> {
    await this.loadTried();
    this.bindWakeHooks();
    const candidates = syncManager
      .getBooks()
      .filter((b) => needsMetadata(b) && !this.triedRecently(b.id));
    this.enqueueIds(candidates.map((b) => b.id));
  }

  /** Livros recém-adicionados: tenta sempre (limpa tentativa anterior). */
  enqueue(books: Book[]): void {
    for (const b of books) {
      if (!needsMetadata(b)) continue;
      this.tried.delete(b.id);
      this.enqueueIds([b.id]);
    }
  }

  /** "Tentar novamente": limpa pausa e tentativas, reenfileira tudo que falta. */
  async retryAll(): Promise<void> {
    await this.loadTried();
    this.pausedUntil = 0;
    const candidates = syncManager.getBooks().filter(needsMetadata);
    candidates.forEach((b) => this.tried.delete(b.id));
    this.enqueueIds(candidates.map((b) => b.id));
  }

  private triedRecently(id: string): boolean {
    const t = this.tried.get(id);
    return t !== undefined && Date.now() - t < RETRY_AFTER_MS;
  }

  private enqueueIds(ids: string[]) {
    let added = false;
    for (const id of ids) {
      if (!this.queued.has(id)) {
        this.queued.add(id);
        this.ids.push(id);
        added = true;
      }
    }
    if (added) {
      this.emit();
      void this.loop();
    }
  }

  private async loadTried() {
    if (this.triedLoaded) return;
    this.triedLoaded = true;
    const saved = await getMetaValue<Record<string, number>>(META_TRIED);
    if (saved) Object.entries(saved).forEach(([k, v]) => this.tried.set(k, v));
  }

  /** Persiste o mapa de tentativas com folga — não grava a cada livro. */
  private scheduleTriedSave() {
    if (this.metaSaveTimer) return;
    this.metaSaveTimer = setTimeout(() => {
      this.metaSaveTimer = null;
      const pruned = [...this.tried.entries()].filter(
        ([, ts]) => Date.now() - ts < 30 * 24 * 60 * 60_000
      );
      setMetaValue(META_TRIED, Object.fromEntries(pruned)).catch(() => {});
    }, 3000);
  }

  private markTried(id: string) {
    this.tried.set(id, Date.now());
    this.scheduleTriedSave();
  }

  private async loop(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.emit();
    try {
      while (this.ids.length) {
        // Pausas: limite de taxa, offline ou aba escondida — retoma quando
        // as condições voltam (hooks de online/visible ou o próximo start)
        if (Date.now() < this.pausedUntil || offlineNow() || pageHidden()) break;

        const id = this.ids[0];
        const current = syncManager.getBooks().find((b) => b.id === id);
        this.ids.shift();
        this.queued.delete(id);

        // Saiu da fila: edição manual pode ter completado ou removido o livro
        if (!current || !needsMetadata(current)) continue;

        const title = current.title || id;
        let meta;
        try {
          meta = await findMetadataForBook(current);
        } catch (e) {
          if (e instanceof OpenLibraryRateLimitError) {
            this.log('⏳ Limite da Open Library — esperando 30s…');
            this.emit();
            await sleep(RATE_LIMIT_WAIT_MS);
            try {
              meta = await findMetadataForBook(current);
            } catch (e2) {
              if (e2 instanceof OpenLibraryRateLimitError) {
                this.pausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
                this.log('🚫 Open Library limitando — fila pausada por 5 min.');
                // devolve o livro atual pra fila — retoma depois da pausa
                this.queued.add(id);
                this.ids.unshift(id);
                break;
              }
              meta = null;
            }
          } else {
            meta = null;
          }
        }

        // Aplica sobre a versão mais recente — edição feita durante a
        // consulta não é apagada (applyMetadata só preenche campo vazio)
        const freshest = syncManager.getBooks().find((b) => b.id === id);
        if (!freshest) continue;
        const updated = applyMetadata(freshest, meta ?? null);
        this.markTried(id);
        if (updated) {
          await syncManager.saveBook(updated);
          void ensureCoverCached(updated);
          this.done++;
          this.log(`✓ ${title}${meta?.isbn ? ` → ISBN ${meta.isbn}` : ' → dados completados'}`);
        } else {
          this.failed++;
          this.log(`— ${title}: ${meta ? 'sem campo novo' : 'sem correspondência'}`);
        }
        this.emit();

        if (this.ids.length) await sleep(BETWEEN_MS);
      }
    } finally {
      this.running = false;
      this.emit();
    }
  }
}

export const enrichQueue = new EnrichQueue();
