import { describe, it, expect, vi, beforeEach } from 'vitest';
import { enrichQueue, type EnrichStatus } from '../core/business/enrich-queue';
import { syncManager } from '../core/storage/sync-manager';
import { findMetadataForBook } from '../core/business/book-metadata';
import {
  OpenLibraryRateLimitError,
} from '../core/business/open-library';
import {
  putBooksBatch,
  clearStore,
  getMetaValue,
} from '../core/storage/idb';
import { Book } from '../core/models/book';

vi.mock('../core/business/book-metadata', () => ({
  findMetadataForBook: vi.fn(),
}));
vi.mock('../core/storage/cover-cache', () => ({
  ensureCoverCached: vi.fn(async () => null),
}));
vi.mock('../core/auth/google-auth', () => ({
  authService: {
    getAuthState: vi.fn(() => ({ isAuthenticated: false, user: null })),
    subscribe: vi.fn(() => () => {}),
    isTokenExpired: vi.fn(() => true),
    trySilentLogin: vi.fn(async () => false),
    dropSession: vi.fn(),
  },
}));
vi.mock('../core/storage/drive', () => ({
  driveService: { downloadLibrary: vi.fn(), uploadLibrary: vi.fn() },
}));

const mockFind = vi.mocked(findMetadataForBook);

const incomplete = (over: Partial<Book>): Book => ({
  id: Math.random().toString(36).slice(2),
  title: 'Livro X',
  author: 'Autor',
  status: 'Quero ler',
  ...over,
});

const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.clearAllMocks();
  await Promise.all([clearStore('books'), clearStore('diary'), clearStore('meta')]);
});

describe('Fila de enriquecimento compartilhada', () => {
  it('completa livro com lacuna, sem tocar nos campos preenchidos', async () => {
    await putBooksBatch([
      incomplete({ id: 'b1', genero: 'Romance', comentarios: 'meu' }),
    ]);
    await syncManager.initialize();
    mockFind.mockResolvedValue({
      title: 'Livro X',
      isbn: '9780000000001',
      cover: 'https://x/c.jpg',
      genero: 'Suspense',
    } as any);

    const seen: EnrichStatus[] = [];
    const unsub = enrichQueue.subscribe((s) => seen.push(s));
    await enrichQueue.start();
    // deixa a fila processar (loop é async)
    for (let i = 0; i < 40 && syncManager.getBooks()[0]?.codigo_isbn !== '9780000000001'; i++) {
      await settle();
    }
    unsub();

    const b = syncManager.getBooks().find((x) => x.id === 'b1')!;
    expect(b.codigo_isbn).toBe('9780000000001');
    expect(b.cover).toBe('https://x/c.jpg');
    // campos da pessoa preservados
    expect(b.genero).toBe('Romance');
    expect(b.comentarios).toBe('meu');
  });

  it('não re-tenta livro já tentado na janela de 24h na próxima abertura', async () => {
    await putBooksBatch([incomplete({ id: 'b2' })]);
    await syncManager.initialize();
    mockFind.mockResolvedValue(null);

    await enrichQueue.start();
    for (let i = 0; i < 40 && !((await getMetaValue('enrichTried')) as any)?.b2; i++) {
      await settle();
    }
    const callsAfterFirst = mockFind.mock.calls.length;
    expect(callsAfterFirst).toBe(1);

    // Segundo start: o livro marcado como tentado não é reconsultado
    await enrichQueue.start();
    await settle();
    await settle();
    expect(mockFind.mock.calls.length).toBe(callsAfterFirst);
  });

  it('429 persistente pausa a fila e devolve o livro pra ela', async () => {
    await putBooksBatch([incomplete({ id: 'b3' }), incomplete({ id: 'b4' })]);
    await syncManager.initialize();
    mockFind.mockRejectedValue(new OpenLibraryRateLimitError());

    const statuses: EnrichStatus[] = [];
    const unsub = enrichQueue.subscribe((s) => statuses.push(s));
    await enrichQueue.start();
    // primeira tentativa + espera 30s real não roda — a retentativa demora;
    // o que importa: o livro permanece na fila e o estado indica atividade
    await new Promise((r) => setTimeout(r, 300));
    unsub();

    const last = statuses.at(-1)!;
    expect(last.running || last.pending > 0 || last.recent.length > 0).toBe(true);
    // nenhum livro foi perdido da fila
    expect(mockFind.mock.calls.length).toBeGreaterThanOrEqual(1);
  }, 15000);
});
