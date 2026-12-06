import { Book, Citacao, DeletedCitacao } from '../models/book';
import { DiaryEntry } from '../models/diary';
import { UserLibraryData, DeletedBookTomb, SagaChoice } from '../models/user-data';
import {
  getAllBooks,
  getAllDiary,
  getMetaValue,
  setMetaValue,
  putBook,
  putBooksBatch,
  putDiaryBatch,
  persistBookAndDiaryAtomic,
  deleteBook as idbDeleteBook,
  clearStore,
} from './idb';
import { authService } from '../auth/google-auth';
import { driveService } from './drive';
import { syncChannel } from '../broadcast/channel';
import { migrateLegacySyncData } from './migration';
import { mergeSagaChoices, answerSaga } from '../business/saga';
import { showToast } from '../business/share';

let syncTimer: any = null;

/**
 * Mescla local → remoto: o remoto (mais novo) vence, mas campos que ele
 * simplesmente não tem (registro parcial/legado) herdam do local.
 * Campo presente e vazio no remoto é respeitado — pode ser intencional.
 */
function mergeBookFields(local: Book, remote: Book): Book {
  const merged = { ...remote };
  (Object.keys(local) as (keyof Book)[]).forEach((k) => {
    if (merged[k] === undefined && local[k] !== undefined) {
      (merged as any)[k] = local[k];
    }
  });
  const cit = mergeCitacoes(local, remote);
  if (cit) {
    merged.citacoes = cit.citacoes;
    merged.deletedCitacoes = cit.deletedCitacoes;
  }
  return merged;
}

/**
 * Reconcilia citações dos dois lados: união por id (o item com o último
 * toque mais recente vence) menos os tombstones unidos dos dois aparelhos.
 * Sem isso, uma exclusão se perde quando o outro lado vence o merge por
 * `updatedAt` do livro — a citação apagada ressuscita.
 * Um tombstone só apaga a citação se ela não foi editada depois da
 * exclusão (LWW por item).
 */
function mergeCitacoes(
  local: Book,
  remote: Book
): { citacoes?: Citacao[]; deletedCitacoes?: DeletedCitacao[] } | null {
  if (!local.citacoes && !remote.citacoes && !local.deletedCitacoes && !remote.deletedCitacoes) {
    return null;
  }

  const tombstones = new Map<string, number>();
  [...(local.deletedCitacoes ?? []), ...(remote.deletedCitacoes ?? [])].forEach((t) => {
    if (!t?.id) return;
    tombstones.set(t.id, Math.max(tombstones.get(t.id) ?? 0, t.ts ?? 0));
  });

  const byId = new Map<string, Citacao>();
  [...(local.citacoes ?? []), ...(remote.citacoes ?? [])].forEach((c) => {
    if (!c?.id) return;
    const cur = byId.get(c.id);
    if (!cur || (c.updatedAt ?? c.ts ?? 0) >= (cur.updatedAt ?? cur.ts ?? 0)) {
      byId.set(c.id, c);
    }
  });

  const citacoes = [...byId.values()]
    .filter((c) => {
      const del = tombstones.get(c.id);
      return del === undefined || del < (c.updatedAt ?? c.ts ?? 0);
    })
    .sort((a, b) => a.ts - b.ts);

  const deletedCitacoes = [...tombstones.entries()].map(([id, ts]) => ({ id, ts }));

  return {
    citacoes: citacoes.length ? citacoes : undefined,
    deletedCitacoes: deletedCitacoes.length ? deletedCitacoes : undefined,
  };
}

/**
 * O PWA do celular/tablet é o aparelho principal da usuária: em empate de
 * `updatedAt`, o merge em qualquer dispositivo prefere a versão que veio
 * do celular — lá o local vence o empate; nos outros, o remoto (que pode
 * ser o celular) vence. Empates são raros (mesmo ms), mas quando
 * acontecem resolvem sempre a favor do mobile.
 */
function isMobileDevice(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent ?? '')
  );
}

const normKey = (s?: string | null) =>
  (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();


/**
 * Identidades estáveis do livro para deduplicar o merge: ISBN (quando
 * existir) E título+autor normalizados — ambos indexados, porque um lado
 * pode ter ISBN e o outro não. O mesmo livro pode ter IDs diferentes em
 * cada aparelho (importações geram IDs novos).
 */
function bookKeys(b: Book): string[] {
  const keys: string[] = [];
  const isbn = normKey(b.codigo_isbn).replace(/[^0-9x]/g, '');
  if (isbn) keys.push(`isbn:${isbn}`);
  const t = normKey(b.title);
  if (t) keys.push(`ta:${t}|${normKey(b.author)}`);
  return keys;
}

/** Lápide de um livro excluído: id + todas as identidades estáveis. */
export function tombstoneForBook(b: Book, ts = Date.now()): DeletedBookTomb {
  return { id: b.id, keys: [`id:${b.id}`, ...bookKeys(b)], ts };
}

/** União de lápides por id — fica a mais recente e une as chaves. */
export function mergeTombstones(
  a: DeletedBookTomb[],
  b: DeletedBookTomb[]
): DeletedBookTomb[] {
  const map = new Map<string, DeletedBookTomb>();
  [...a, ...b].forEach((t) => {
    if (!t?.id) return;
    const prev = map.get(t.id);
    if (!prev) map.set(t.id, { ...t, keys: [...(t.keys ?? [])] });
    else if (t.ts > prev.ts) map.set(t.id, { ...t, keys: [...new Set([...(t.keys ?? []), ...prev.keys])] });
    else prev.keys = [...new Set([...prev.keys, ...(t.keys ?? [])])];
  });
  return [...map.values()];
}

/**
 * O livro morre se alguma identidade dele bate com a lápide E ele não foi
 * tocado depois dela — updatedAt > ts significa re-adição/edição posterior.
 */
export function isBookTombstoned(b: Book, tombs: DeletedBookTomb[]): boolean {
  if (!tombs.length) return false;
  const keys = new Set([`id:${b.id}`, ...bookKeys(b)]);
  return tombs.some(
    (t) => (b.updatedAt || 0) <= t.ts && t.keys.some((k) => keys.has(k))
  );
}

export class LibrarySyncManager {
  private inMemoryBooks: Book[] = [];
  private inMemoryDiary: DiaryEntry[] = [];
  private deletedBooks: DeletedBookTomb[] = [];
  private sagaChoices: SagaChoice[] = [];
  private isLoaded: boolean = false;
  private isSyncing: boolean = false;
  /** Há mudanças locais que ainda não subiram (push falhou ou app fechou no debounce). */
  private pushDirty: boolean = false;

  public async initialize(): Promise<{ books: Book[]; diary: DiaryEntry[] }> {
    // 1. Carrega do IndexedDB
    let localBooks = await getAllBooks();
    let localDiary = await getAllDiary();

    // Purga registros-fantasma sem título (legados de versões antigas que
    // liam o sync.json — lá os livros só têm estado de leitura)
    const ghosts = localBooks.filter((b) => !b.title?.trim());
    if (ghosts.length) {
      localBooks = localBooks.filter((b) => b.title?.trim());
      await Promise.all(ghosts.map((g) => idbDeleteBook(g.id)));
    }

    // Se estiver totalmente vazio, tenta carregar semente de books.json / data/sync.json
    // (pulada quando o usuário limpou os dados locais de propósito).
    // Os arquivos legados só existem em dev — em produção são gitignored e
    // cada visitante novo receberia 404s de graça no console.
    const wiped = await getMetaValue<boolean>('localWiped');
    if (localBooks.length === 0 && !wiped && import.meta.env.DEV) {
      try {
        const [booksRes, syncRes] = await Promise.allSettled([
          fetch('./books.json'),
          fetch('./data/sync.json'),
        ]);

        // Caminho ausente devolve o index.html (SPA fallback / 404 do Pages): só aceita JSON
        const tryJson = async (res: PromiseSettledResult<Response>) => {
          if (res.status !== 'fulfilled' || !res.value.ok) return null;
          if (!res.value.headers.get('content-type')?.includes('application/json')) return null;
          try {
            return await res.value.json();
          } catch {
            return null;
          }
        };

        const catalog: Book[] = ((await tryJson(booksRes)) as Book[] | null) ?? [];
        const legacySync = await tryJson(syncRes);

        if (legacySync) {
          const migrated = migrateLegacySyncData(legacySync, catalog);
          localBooks = migrated.books;
          localDiary = migrated.diary;
        } else if (catalog.length > 0) {
          localBooks = catalog;
        }

        if (localBooks.length > 0) {
          await putBooksBatch(localBooks);
        }
        if (localDiary.length > 0) {
          await putDiaryBatch(localDiary);
        }
      } catch (err) {
        console.warn('Erro ao carregar dados iniciais locais:', err);
      }
    }

    this.inMemoryBooks = localBooks;
    this.inMemoryDiary = localDiary;
    this.isLoaded = true;
    this.pushDirty = !!(await getMetaValue<boolean>('pendingPush'));
    this.deletedBooks =
      (await getMetaValue<DeletedBookTomb[]>('deletedBooks')) ?? [];
    this.sagaChoices =
      (await getMetaValue<SagaChoice[]>('sagaChoices')) ?? [];

    // 2. Sincroniza com o Drive agora (se autenticado) e toda vez que o
    // usuário fizer login nesta sessão — sem precisar clicar em nada
    this.bindAuthSync();

    return { books: this.inMemoryBooks, diary: this.inMemoryDiary };
  }

  private authSyncBound = false;
  private lastSyncedUserId: string | null = null;

  private bindAuthSync(): void {
    if (this.authSyncBound) return;
    this.authSyncBound = true;

    authService.subscribe((state) => {
      const uid = state.isAuthenticated ? state.user?.id ?? null : null;
      if (uid && uid !== this.lastSyncedUserId) {
        this.lastSyncedUserId = uid;
        void this.syncAfterLogin();
      }
      if (!uid) this.lastSyncedUserId = null;
    });

    // Salvar e fechar o app em <800ms perdia o push pra sempre: ao esconder
    // a página com um push pendente no debounce, dispara na hora.
    // Ao voltar pra aba (ou reconectar), puxa o Drive — é assim que o
    // Edge vê as mudanças feitas no celular sem clicar em Sync.
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && syncTimer) {
          clearTimeout(syncTimer);
          syncTimer = null;
          void this.pushNow();
        }
        if (document.visibilityState === 'visible') void this.pullIfStale();
      });
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => void this.pullIfStale());
    }
  }

  /** Pull barato ao refocar a aba — no máximo 1x por minuto. */
  private lastPullAt = 0;
  private async pullIfStale(): Promise<void> {
    if (this.isSyncing || Date.now() - this.lastPullAt < 60_000) return;
    this.lastPullAt = Date.now();
    await this.pullFromDriveQuietly();
  }

  /** Registrado pela interface: decide se limpa o local antes do 1º sync. */
  private firstSyncPrompt: ((localCount: number) => Promise<'wipe' | 'merge'>) | null = null;
  public setFirstSyncPrompt(fn: typeof this.firstSyncPrompt): void {
    this.firstSyncPrompt = fn;
  }

  /**
   * Ao logar com livros locais, pergunta se a pessoa quer limpar tudo e
   * baixar só o Drive ou mesclar (sem duplicar). Sem livros locais, ou
   * sem interface registrada, vai direto para o merge.
   */
  private async syncAfterLogin(): Promise<void> {
    const uid = authService.getAuthState().user?.id ?? 'anon';
    const askedKey = `bib_sync_asked_${uid}`;
    const alreadyAsked = (() => {
      try {
        return localStorage.getItem(askedKey) === '1';
      } catch {
        return false;
      }
    })();

    // A pergunta só aparece uma vez por usuário por aparelho — depois disso
    // todo login vai direto para o merge (deduplicado)
    if (this.inMemoryBooks.length > 0 && this.firstSyncPrompt && !alreadyAsked) {
      try {
        const choice = await this.firstSyncPrompt(this.inMemoryBooks.length);
        try {
          localStorage.setItem(askedKey, '1');
        } catch {}
        if (choice === 'wipe') {
          await this.resetLocalData();
        }
      } catch (e) {
        console.warn('Prompt de sincronização falhou — mesclando:', e);
      }
    }
    await this.pullFromDriveQuietly({ notify: true });
  }

  /**
   * Apaga todos os dados locais (livros, diário, meta). Não toca na sessão
   * (sessionStorage) — se a pessoa estiver logada, pode baixar do Drive em
   * seguida. A flag 'localWiped' impede que a semente legada volte.
   */
  public async resetLocalData(): Promise<void> {
    this.inMemoryBooks = [];
    this.inMemoryDiary = [];
    await Promise.all([
      clearStore('books'),
      clearStore('diary'),
      clearStore('meta'),
      clearStore('covers'),
    ]);
    await setMetaValue('localWiped', true);
    syncChannel.broadcast({ type: 'LIBRARY_UPDATED', timestamp: Date.now() });
  }

  public getBooks(): Book[] {
    return [...this.inMemoryBooks];
  }

  public getDiary(): DiaryEntry[] {
    return [...this.inMemoryDiary];
  }

  /** Erros de Drive que significam "token recusado" — vale tentar grant novo. */
  private static AUTH_ERR = /401|403|Unauthorized|Forbidden|não autenticado/i;
  private isAuthError(err: unknown): boolean {
    return err instanceof Error && LibrarySyncManager.AUTH_ERR.test(err.message);
  }

  /**
   * Garante um token válido ANTES de chamar o Drive: renova em silêncio se o
   * atual expirou. Sem isso o sync tentava com token morto e o usuário via
   * "não consegui baixar" mesmo logado.
   */
  private async ensureFreshToken(): Promise<boolean> {
    const auth = authService.getAuthState();
    if (!auth.isAuthenticated || !auth.user) return false;
    if (auth.isMock || !authService.isTokenExpired()) return true;
    const ok = await authService.trySilentLogin();
    return ok && authService.getAuthState().isAuthenticated;
  }

  public async pullFromDriveQuietly(opts: { notify?: boolean } = {}): Promise<boolean> {
    if (!(await this.ensureFreshToken())) return false;

    try {
      this.isSyncing = true;
      await this.doPull();
      return true;
    } catch (err) {
      console.warn('Erro ao sincronizar com Google Drive:', err);
      if (!this.isAuthError(err)) {
        if (opts.notify) {
          showToast('Não consegui baixar a biblioteca do Drive — verifica a conexão ou conecta de novo.');
        }
        return false;
      }
    } finally {
      this.isSyncing = false;
    }

    // 401/403: token morreu no meio do caminho (revogado, ou emitido com
    // consentimento antigo sem drive.file). Força um grant novo e tenta UMA
    // vez; se persistir, derruba a sessão — aí o login manual com consent
    // é quem re-concede o escopo certo.
    if (await authService.trySilentLogin({ force: true })) {
      try {
        this.isSyncing = true;
        await this.doPull();
        return true;
      } catch (err) {
        console.warn('Retry do sync com o Drive falhou:', err);
        if (this.isAuthError(err)) authService.dropSession();
      } finally {
        this.isSyncing = false;
      }
    } else {
      authService.dropSession();
    }
    if (opts.notify) {
      showToast('Sua sessão do Google expirou — conecta de novo pra sincronizar com o Drive.');
    }
    return false;
  }

  private async doPull(): Promise<void> {
    const auth = authService.getAuthState();
    const driveData = await driveService.downloadLibrary(auth.user!.id);
      if (driveData) {
        // Merge baseado no updatedAt de cada livro — ignora registros
        // fantasma sem título vindos de arquivos legados
        const mergedBooksMap = new Map<string, Book>();
        this.inMemoryBooks.forEach(b => mergedBooksMap.set(b.id, b));

        // Índice por identidade (ISBN ou título+autor): o mesmo livro pode
        // existir local e no Drive com IDs diferentes — sem isso duplica
        const keyToLocalId = new Map<string, string>();
        this.inMemoryBooks.forEach((b) => {
          bookKeys(b).forEach((k) => {
            if (!keyToLocalId.has(k)) keyToLocalId.set(k, b.id);
          });
        });
        const diaryIdRemap = new Map<string, string>();
        const droppedLocalIds: string[] = [];

        // books pode vir como array ou como dicionário {id: livro} (legado)
        const driveBooks: Book[] = Array.isArray(driveData.books)
          ? driveData.books
          : Object.entries((driveData as any).books || {}).map(
              ([id, b]) => ({ id, ...(b as object) }) as Book
            );

        // Convergência: se o merge deixou algo que o Drive não tem, o estado
        // unido sobe de volta — senão o aparelho baixa mas nunca contribui
        const driveIds = new Set<string>();
        const driveKeys = new Set<string>();
        let needPush = false;

        driveBooks.forEach(dbBook => {
          if (!dbBook?.id || !dbBook.title?.trim()) return;
          driveIds.add(dbBook.id);
          bookKeys(dbBook).forEach((k) => driveKeys.add(k));
          let local = mergedBooksMap.get(dbBook.id);
          if (!local) {
            const altId = bookKeys(dbBook)
              .map((k) => keyToLocalId.get(k))
              .find((id) => id && id !== dbBook.id);
            if (altId && altId !== dbBook.id) {
              local = mergedBooksMap.get(altId);
              if (local) {
                // O ID do Drive é canônico entre os aparelhos: o registro
                // local sai e o diário que apontava para ele é remapeado
                mergedBooksMap.delete(altId);
                droppedLocalIds.push(altId);
                diaryIdRemap.set(altId, dbBook.id);
              }
            }
          }
          if (!local) {
            mergedBooksMap.set(dbBook.id, dbBook);
          } else if (
            (dbBook.updatedAt || 0) > (local.updatedAt || 0) ||
            ((dbBook.updatedAt || 0) === (local.updatedAt || 0) && !isMobileDevice())
          ) {
            mergedBooksMap.set(dbBook.id, mergeBookFields(local, dbBook));
          } else {
            // Local mais novo (ou empate no celular) vence, mas fica com
            // o ID do Drive
            mergedBooksMap.set(dbBook.id, { ...mergeBookFields(dbBook, local), id: dbBook.id });
            needPush = true;
          }
        });

        // Lápides de exclusão: unem local + remota e derrubam o livro em
        // qualquer aparelho. Sem isso a exclusão num dispositivo voltava
        // pelo outro (o merge é por união)
        const remoteTombs: DeletedBookTomb[] =
          driveData.meta?.deletedBooks ?? [];
        if (remoteTombs.length) {
          this.deletedBooks = mergeTombstones(this.deletedBooks, remoteTombs);
          await setMetaValue('deletedBooks', this.deletedBooks);
        }
        if (this.deletedBooks.length) {
          const victims = [...mergedBooksMap.values()].filter((b) =>
            isBookTombstoned(b, this.deletedBooks)
          );
          victims.forEach((v) => {
            mergedBooksMap.delete(v.id);
            droppedLocalIds.push(v.id);
            needPush = true;
          });
        }

        // Respostas Sim/Não de saga: união por chave, a mais nova vence;
        // escolha local que o remoto não tem precisa subir
        const remoteChoices: SagaChoice[] =
          driveData.meta?.sagaChoices ?? [];
        const mergedChoices = mergeSagaChoices(this.sagaChoices, remoteChoices);
        if (mergedChoices.length !== this.sagaChoices.length) {
          this.sagaChoices = mergedChoices;
          await setMetaValue('sagaChoices', this.sagaChoices);
        }
        const choiceKey = (c: SagaChoice) =>
          `${c.sagaId}|${c.bookId}|${c.epoch ?? 0}|${c.updatedAt}`;
        const remoteChoiceKeys = new Set(remoteChoices.map(choiceKey));
        if (
          !needPush &&
          this.sagaChoices.some((c) => !remoteChoiceKeys.has(choiceKey(c)))
        ) {
          needPush = true;
        }

        // Livro local que o Drive desconhece (nem por id nem por identidade)
        // só existe aqui — precisa subir pra convergir
        if (!needPush) {
          needPush = this.inMemoryBooks.some(
            (b) => !driveIds.has(b.id) && !bookKeys(b).some((k) => driveKeys.has(k))
          );
        }

        // Diário por união de IDs (+ remapeamento dos livros deduplicados)
        // Aceita array ou dicionário {id: entry}; ausente vira [] em vez de
        // quebrar o merge inteiro
        const driveDiary: DiaryEntry[] = Array.isArray(driveData.diary)
          ? driveData.diary
          : Object.entries((driveData as any).diary || {}).map(
              ([id, d]) => ({ id, ...(d as object) }) as DiaryEntry
            );

        const diaryMap = new Map<string, DiaryEntry>();
        this.inMemoryDiary.forEach(d => diaryMap.set(d.id, d));
        const driveDiaryIds = new Set(driveDiary.map((d) => d?.id));
        driveDiary.forEach(d => {
          const local = diaryMap.get(d.id);
          if (!local || (d.ts || 0) >= (local.ts || 0)) {
            diaryMap.set(d.id, d);
          }
        });
        if (!needPush) {
          needPush =
            droppedLocalIds.length > 0 ||
            this.inMemoryDiary.some((d) => !driveDiaryIds.has(d.id));
        }

        this.inMemoryBooks = Array.from(mergedBooksMap.values());
        this.inMemoryDiary = Array.from(diaryMap.values())
          .map((d) =>
            diaryIdRemap.has(d.bookId)
              ? { ...d, bookId: diaryIdRemap.get(d.bookId)! }
              : d
          )
          .sort(
            (a, b) => (b.date === a.date ? String(b.id).localeCompare(String(a.id)) : b.date < a.date ? -1 : 1)
          );

        await putBooksBatch(this.inMemoryBooks);
        await putDiaryBatch(this.inMemoryDiary);
        await Promise.all(droppedLocalIds.map((id) => idbDeleteBook(id)));
        await setMetaValue('lastSyncAt', Date.now());

        syncChannel.broadcast({ type: 'LIBRARY_UPDATED', timestamp: Date.now() });

        // O merge baixou e uniu — se este aparelho ficou com algo que o
        // Drive não tem (ou um push anterior ficou pendente), sobe a união
        if (needPush || this.pushDirty) this.schedulePushToDrive();
      } else {
        // Arquivo ainda não existe no Drive: sobe o conteúdo local inicial.
        // Só quando há algo a compartilhar — nunca sobrescreve remoto com
        // biblioteca vazia (ex.: logo após uma limpeza local)
        if (this.inMemoryBooks.length > 0 || this.inMemoryDiary.length > 0) {
          await this.schedulePushToDrive(true);
        }
      }
  }

  public async saveBook(book: Book, diaryEntry?: DiaryEntry): Promise<void> {
    // 1. Atualiza memória
    const bIndex = this.inMemoryBooks.findIndex(b => b.id === book.id);
    if (bIndex >= 0) {
      this.inMemoryBooks[bIndex] = book;
    } else {
      this.inMemoryBooks.push(book);
    }

    if (diaryEntry) {
      this.inMemoryDiary.unshift(diaryEntry);
    }

    // 2. Persiste atômico no IndexedDB
    await persistBookAndDiaryAtomic(book, diaryEntry);

    // 3. Notifica abas
    syncChannel.broadcast({ type: 'LIBRARY_UPDATED', timestamp: Date.now() });

    // 4. Agenda envio ao Drive (debounce de 800ms)
    this.schedulePushToDrive();
  }

  public async saveBatch(books: Book[], diary: DiaryEntry[] = []): Promise<void> {
    const booksMap = new Map<string, Book>(this.inMemoryBooks.map(b => [b.id, b]));
    books.forEach(b => booksMap.set(b.id, b));
    this.inMemoryBooks = Array.from(booksMap.values());

    const diaryMap = new Map<string, DiaryEntry>(this.inMemoryDiary.map(d => [d.id, d]));
    diary.forEach(d => diaryMap.set(d.id, d));
    this.inMemoryDiary = Array.from(diaryMap.values());

    await putBooksBatch(this.inMemoryBooks);
    if (diary.length > 0) {
      await putDiaryBatch(this.inMemoryDiary);
    }

    syncChannel.broadcast({ type: 'LIBRARY_UPDATED', timestamp: Date.now() });
    this.schedulePushToDrive();
  }

  /** Respostas Sim/Não das perguntas de saga (null = sem resposta). */
  public getSagaChoices(): SagaChoice[] {
    return this.sagaChoices;
  }

  /** Grava resposta de continuação/variação e propaga pelo meta. */
  public async setSagaAnswer(input: {
    sagaId: string;
    bookId: string;
    epoch?: number;
    continueSaga?: 0 | 1 | null;
    varyGenre?: 0 | 1 | null;
  }): Promise<void> {
    this.sagaChoices = answerSaga(this.sagaChoices, input);
    await setMetaValue('sagaChoices', this.sagaChoices);
    syncChannel.broadcast({ type: 'LIBRARY_UPDATED', timestamp: Date.now() });
    this.schedulePushToDrive();
  }

  public async removeBook(id: string): Promise<void> {
    const book = this.inMemoryBooks.find((b) => b.id === id);
    this.inMemoryBooks = this.inMemoryBooks.filter(b => b.id !== id);
    await idbDeleteBook(id);
    if (book) {
      // Lápide propagada no meta — senão o livro ressurgia de outro
      // aparelho no próximo merge (o merge é por união)
      this.deletedBooks = mergeTombstones(this.deletedBooks, [
        tombstoneForBook(book),
      ]);
      await setMetaValue('deletedBooks', this.deletedBooks);
    }
    syncChannel.broadcast({ type: 'LIBRARY_UPDATED', timestamp: Date.now() });
    this.schedulePushToDrive();
  }

  public schedulePushToDrive(immediate: boolean = false): void {
    const auth = authService.getAuthState();
    if (!auth.isAuthenticated || !auth.user) {
      // Salvo deslogado: marca pendência — sobe no próximo login/pull
      this.markPushDirty();
      return;
    }

    if (syncTimer) clearTimeout(syncTimer);

    if (immediate) {
      void this.pushNow();
    } else {
      syncTimer = setTimeout(() => {
        syncTimer = null;
        void this.pushNow();
      }, 800);
    }
  }

  private markPushDirty(): void {
    this.pushDirty = true;
    setMetaValue('pendingPush', true).catch(() => {});
  }

  private async pushNow(): Promise<void> {
    this.markPushDirty();
    const payload: UserLibraryData = {
      version: 1,
      updatedAt: Date.now(),
      books: this.inMemoryBooks.filter((b) => b.title?.trim()),
      diary: this.inMemoryDiary,
      meta: {
        lastSyncAt: Date.now(),
        deletedBooks: this.deletedBooks.length ? this.deletedBooks : undefined,
        sagaChoices: this.sagaChoices.length ? this.sagaChoices : undefined,
      },
    };
    try {
      if (!(await this.ensureFreshToken())) return;
      await driveService.uploadLibrary(authService.getAuthState().user!.id, payload);
      this.pushDirty = false;
      setMetaValue('pendingPush', false).catch(() => {});
    } catch (err) {
      // Token recusado (401/403) — renova o grant e tenta uma vez antes de desistir
      if (this.isAuthError(err) && (await authService.trySilentLogin({ force: true }))) {
        try {
          await driveService.uploadLibrary(authService.getAuthState().user!.id, payload);
          this.pushDirty = false;
          setMetaValue('pendingPush', false).catch(() => {});
          return;
        } catch (retryErr) {
          if (this.isAuthError(retryErr)) authService.dropSession();
        }
      }
      console.error('Falha ao subir biblioteca para o Drive:', err);
    }
  }

  /** Pull + push explícito ("Sincronizar agora"): baixa o remoto, une e sobe o resultado. */
  public async syncNow(): Promise<boolean> {
    const ok = await this.pullFromDriveQuietly({ notify: true });
    if (!ok || !authService.getAuthState().isAuthenticated) return false;
    const hadPending = !!syncTimer;
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    if (this.pushDirty || hadPending) await this.pushNow();
    return !this.pushDirty;
  }

  /**
   * Baixa o arquivo biblioteca-<userId>.json diretamente para o usuário (FR-16 / AC-11).
   */
  public exportDriveBackup(): void {
    const auth = authService.getAuthState();
    const userId = auth.user ? auth.user.id : 'offline';
    const payload: UserLibraryData = {
      version: 1,
      updatedAt: Date.now(),
      books: this.inMemoryBooks,
      diary: this.inMemoryDiary,
      meta: {
        lastSyncAt: Date.now(),
        deletedBooks: this.deletedBooks.length ? this.deletedBooks : undefined,
        sagaChoices: this.sagaChoices.length ? this.sagaChoices : undefined,
      },
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `biblioteca-${userId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}

export const syncManager = new LibrarySyncManager();
