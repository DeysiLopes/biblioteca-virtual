import { describe, it, expect, vi, beforeEach } from 'vitest';
import { syncManager } from '../core/storage/sync-manager';
import { driveService } from '../core/storage/drive';
import { authService } from '../core/auth/google-auth';
import {
  putBooksBatch,
  putDiaryBatch,
  getAllBooks,
  getAllDiary,
  getMetaValue,
  clearStore,
} from '../core/storage/idb';
import { Book } from '../core/models/book';

vi.mock('../core/auth/google-auth', () => ({
  authService: {
    getAuthState: vi.fn(() => ({
      isAuthenticated: true,
      user: { id: 'user-1', name: 'Teste' },
    })),
    subscribe: vi.fn(() => () => {}),
    isTokenExpired: vi.fn(() => false),
    trySilentLogin: vi.fn(async () => true),
    dropSession: vi.fn(),
  },
}));

vi.mock('../core/storage/drive', () => ({
  driveService: {
    downloadLibrary: vi.fn(),
    uploadLibrary: vi.fn().mockResolvedValue(undefined),
  },
}));

const mockDownload = vi.mocked(driveService.downloadLibrary);

const local = (over: Partial<Book>): Book => ({
  id: 'local-x',
  title: 'Livro',
  author: 'Autor',
  status: 'Lendo',
  updatedAt: 100,
  ...over,
});

beforeEach(async () => {
  vi.clearAllMocks();
  await Promise.all([clearStore('books'), clearStore('diary'), clearStore('meta')]);
});

describe('Sync — deduplicação local × Drive', () => {
  it('mesmo livro com IDs diferentes (título+autor) vira um só — fica o ID do Drive e o diário é remapeado', async () => {
    await putBooksBatch([
      local({ id: 'local-1', title: 'Dom Casmurro', author: 'Machado de Assis', resenha: 'ótimo', paginasLidas: 256 }),
    ]);
    await putDiaryBatch([{ id: 'd1', bookId: 'local-1', date: '2024-01-01', pages: 10, ts: 1 }]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        { id: 'remote-9', title: 'dom casmurro', author: 'machado de assis', status: 'Lido', codigo_isbn: '9788500', updatedAt: 200 },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();

    const books = syncManager.getBooks();
    expect(books).toHaveLength(1);
    expect(books[0].id).toBe('remote-9');
    // campo que o remoto não tem herda do local
    expect(books[0].resenha).toBe('ótimo');
    expect(books[0].paginasLidas).toBe(256);

    // diário local aponta para o ID canônico do Drive
    expect(syncManager.getDiary()[0].bookId).toBe('remote-9');

    // o registro local antigo sai do IndexedDB (não ressurge no próximo load)
    expect((await getAllBooks()).map((b) => b.id)).toEqual(['remote-9']);
  });

  it('deduplica por ISBN mesmo com títulos diferentes', async () => {
    await putBooksBatch([
      local({ id: 'l-isbn', title: 'Game of Love', codigo_isbn: '9781234567', updatedAt: 1 }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        { id: 'r-isbn', title: 'A Game of Love and Betrayal', codigo_isbn: '9781234567', status: 'Lido', updatedAt: 2 },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    const books = syncManager.getBooks();
    expect(books).toHaveLength(1);
    expect(books[0].id).toBe('r-isbn');
  });

  it('local mais novo vence nos campos, mas o ID canônico do Drive é mantido', async () => {
    await putBooksBatch([
      local({ id: 'l-novo', title: 'Memórias Póstumas', author: 'Machado', paginasLidas: 300, updatedAt: 999 }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        { id: 'r-velho', title: 'Memórias Póstumas', author: 'Machado', paginasLidas: 10, cover: 'http://x/c.jpg', updatedAt: 100 },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    const books = syncManager.getBooks();
    expect(books).toHaveLength(1);
    expect(books[0].id).toBe('r-velho');
    expect(books[0].paginasLidas).toBe(300); // local mais novo vence
    expect(books[0].cover).toBe('http://x/c.jpg'); // campo só do remoto herda
  });

  it('livros distintos dos dois lados permanecem', async () => {
    await putBooksBatch([
      local({ id: 'l1', title: 'Livro A', author: 'X' }),
      local({ id: 'l2', title: 'Livro B', author: 'Y' }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        { id: 'r1', title: 'Livro A', author: 'X', updatedAt: 500 }, // duplicata do l1
        { id: 'r2', title: 'Livro C', author: 'Z', updatedAt: 500 },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    const titles = syncManager.getBooks().map((b) => b.title).sort();
    expect(titles).toEqual(['Livro A', 'Livro B', 'Livro C']);
  });
});

describe('Sync — exclusão de citações (tombstones)', () => {
  it('citação apagada localmente não ressuscita quando o remoto (mais novo) ainda a tem', async () => {
    await putBooksBatch([
      local({
        id: 'l-del',
        citacoes: [],
        deletedCitacoes: [{ id: 'q1', ts: 900 }],
        updatedAt: 100,
      }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        {
          id: 'l-del',
          title: 'Livro',
          author: 'Autor',
          status: 'Lendo',
          citacoes: [{ id: 'q1', text: 'trecho', page: 10, ts: 500 }],
          updatedAt: 200, // remoto mais novo — antes do fix, a citação voltava
        },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    const b = syncManager.getBooks()[0];
    expect(b.citacoes ?? []).toHaveLength(0);
    expect(b.deletedCitacoes?.some((t) => t.id === 'q1')).toBe(true);
  });

  it('exclusão remota vence citação antiga local (propagação para outro aparelho)', async () => {
    await putBooksBatch([
      local({
        id: 'l-prop',
        citacoes: [{ id: 'q1', text: 'trecho', page: 10, ts: 500 }],
        updatedAt: 100,
      }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        {
          id: 'l-prop',
          title: 'Livro',
          author: 'Autor',
          status: 'Lendo',
          citacoes: [],
          deletedCitacoes: [{ id: 'q1', ts: 900 }],
          updatedAt: 200,
        },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    const b = syncManager.getBooks()[0];
    expect(b.citacoes ?? []).toHaveLength(0);
  });

  it('une citações novas dos dois lados e remove só a apagada', async () => {
    await putBooksBatch([
      local({
        id: 'l-uni',
        citacoes: [
          { id: 'q-del', text: 'apagada', page: 1, ts: 100 },
          { id: 'q-local', text: 'nova local', page: 5, ts: 300 },
        ],
        deletedCitacoes: [{ id: 'q-del', ts: 900 }],
        updatedAt: 500,
      }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        {
          id: 'l-uni',
          title: 'Livro',
          author: 'Autor',
          status: 'Lendo',
          citacoes: [
            { id: 'q-del', text: 'apagada', page: 1, ts: 100 },
            { id: 'q-remote', text: 'nova remota', page: 8, ts: 400 },
          ],
          updatedAt: 600,
        },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    const b = syncManager.getBooks()[0];
    const ids = (b.citacoes ?? []).map((c) => c.id).sort();
    expect(ids).toEqual(['q-local', 'q-remote']); // q-del apagada, as duas novas unidas
  });

  it('citação editada depois do tombstone sobrevive (LWW por item)', async () => {
    await putBooksBatch([
      local({
        id: 'l-lww',
        citacoes: [],
        deletedCitacoes: [{ id: 'q1', ts: 900 }],
        updatedAt: 100,
      }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        {
          id: 'l-lww',
          title: 'Livro',
          author: 'Autor',
          status: 'Lendo',
          // outro aparelho editou a citação depois da exclusão (não viu o tombstone)
          citacoes: [{ id: 'q1', text: 'editada', page: 10, ts: 500, updatedAt: 1000 }],
          updatedAt: 200,
        },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    const b = syncManager.getBooks()[0];
    expect(b.citacoes?.[0]?.text).toBe('editada');
  });
});

describe('Sync — token recusado pelo Drive', () => {
  it('401 → força grant novo e tenta de novo UMA vez (sem toast de falha)', async () => {
    await syncManager.initialize();
    mockDownload
      .mockRejectedValueOnce(new Error('Erro ao baixar arquivo do Drive: 401 Unauthorized'))
      .mockResolvedValue({ books: [local({ id: 'r1', title: 'Remoto' })], diary: [] } as any);

    await syncManager.pullFromDriveQuietly();

    expect(mockDownload).toHaveBeenCalledTimes(2);
    expect(authService.trySilentLogin).toHaveBeenCalledWith({ force: true });
    expect(authService.dropSession).not.toHaveBeenCalled();
    expect(syncManager.getBooks()[0].id).toBe('r1');
  });

  it('401 persistente (grant novo também recusado) → derruba a sessão pro login manual', async () => {
    await syncManager.initialize();
    mockDownload.mockRejectedValue(new Error('Erro ao baixar arquivo do Drive: 401 Unauthorized'));

    await syncManager.pullFromDriveQuietly();

    expect(mockDownload).toHaveBeenCalledTimes(2);
    expect(authService.dropSession).toHaveBeenCalled();
  });

  it('erro não-auth (rede/500) → não tenta renovar token nem derruba sessão', async () => {
    await syncManager.initialize();
    mockDownload.mockRejectedValue(new Error('Erro ao baixar arquivo do Drive: 500'));

    await syncManager.pullFromDriveQuietly();

    expect(mockDownload).toHaveBeenCalledTimes(1);
    expect(authService.dropSession).not.toHaveBeenCalled();
  });
});

describe('Sync — limpar dados locais', () => {
  it('resetLocalData apaga livros, diário e marca localWiped (semente não volta)', async () => {
    await putBooksBatch([local({ id: 'x1' })]);
    await putDiaryBatch([{ id: 'd1', bookId: 'x1', date: '2024-01-01', pages: 5, ts: 1 }]);
    await syncManager.initialize();
    expect(syncManager.getBooks().length).toBeGreaterThan(0);

    await syncManager.resetLocalData();

    expect(syncManager.getBooks()).toHaveLength(0);
    expect(syncManager.getDiary()).toHaveLength(0);
    expect(await getAllBooks()).toHaveLength(0);
    expect(await getAllDiary()).toHaveLength(0);
    expect(await getMetaValue('localWiped')).toBe(true);
  });
});

describe('Sync — convergência (aparelho contribui de volta)', () => {
  it('livro local ausente no Drive → merge sobe a união de volta', async () => {
    await putBooksBatch([local({ id: 'only-local', title: 'Só Local', author: 'A' })]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [local({ id: 'only-remote', title: 'Só Remoto', author: 'B', updatedAt: 200 })],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    await new Promise((r) => setTimeout(r, 1000));

    expect(driveService.uploadLibrary).toHaveBeenCalledTimes(1);
    const payload = vi.mocked(driveService.uploadLibrary).mock.calls[0][1];
    expect(payload.books.map((b: Book) => b.id).sort()).toEqual(['only-local', 'only-remote']);
    expect(await getMetaValue('pendingPush')).toBe(false);
  });

  it('merge sem novidade local (Drive já tinha tudo) → não dispara push', async () => {
    await putBooksBatch([local({ id: 'same-1', title: 'Mesmo', updatedAt: 100 })]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [local({ id: 'same-1', title: 'Mesmo', updatedAt: 200 })],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    await new Promise((r) => setTimeout(r, 1000));

    expect(driveService.uploadLibrary).not.toHaveBeenCalled();
  });

  it('syncNow: pull + push do estado unido na hora (sem esperar o debounce)', async () => {
    await putBooksBatch([local({ id: 'm1', title: 'Meu Livro' })]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({ books: [], diary: [] } as any);

    const ok = await syncManager.syncNow();

    expect(ok).toBe(true);
    expect(driveService.uploadLibrary).toHaveBeenCalled();
    const payload = vi.mocked(driveService.uploadLibrary).mock.calls[0][1];
    expect(payload.books.map((b: Book) => b.id)).toEqual(['m1']);
  });

  it('salvar deslogado marca pendingPush — próximo pull empurra a pendência', async () => {
    const authMock = vi.mocked(authService.getAuthState);
    await syncManager.initialize();

    authMock.mockReturnValue({ isAuthenticated: false, user: null } as any);
    await syncManager.saveBook(local({ id: 'offline-1', title: 'Feito Offline' }));
    expect(await getMetaValue('pendingPush')).toBe(true);
    expect(driveService.uploadLibrary).not.toHaveBeenCalled();

    authMock.mockReturnValue({
      isAuthenticated: true,
      user: { id: 'user-1', name: 'Teste' },
    } as any);
    mockDownload.mockResolvedValue({ books: [], diary: [] } as any);

    await syncManager.pullFromDriveQuietly();
    await new Promise((r) => setTimeout(r, 1000));

    expect(driveService.uploadLibrary).toHaveBeenCalled();
    expect(await getMetaValue('pendingPush')).toBe(false);
  });
});

describe('Sync — hierarquia de merge', () => {
  it('empate de updatedAt: no desktop o remoto vence (pode ser o celular)', async () => {
    await putBooksBatch([
      local({ id: 't1', title: 'Empatado', status: 'Lendo', updatedAt: 500 }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        { id: 't1', title: 'Empatado', status: 'Abandonado', updatedAt: 500 },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    expect(syncManager.getBooks()[0].status).toBe('Abandonado');
  });

  it('empate de updatedAt: no celular o LOCAL vence (aparelho principal)', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Linux; Android 13)' });
    try {
      await putBooksBatch([
        local({ id: 't2', title: 'Empatado', status: 'Abandonado', updatedAt: 500 }),
      ]);
      await syncManager.initialize();

      mockDownload.mockResolvedValue({
        books: [
          { id: 't2', title: 'Empatado', status: 'Lendo', updatedAt: 500 },
        ],
        diary: [],
      } as any);

      await syncManager.pullFromDriveQuietly();
      expect(syncManager.getBooks()[0].status).toBe('Abandonado');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('edição real mais nova do celular vence registro enriquecido no Edge', async () => {
    // Cenário do bug: celular marcou "Abandonado" às T1=200; o Edge tinha
    // o livro enriquecido mas com updatedAt antigo T0=100 (enriquecimento
    // não bumpa mais o relógio). O remoto só é "mais novo" de verdade
    // quando alguém editou de fato — metadado não conta.
    await putBooksBatch([
      local({
        id: 'bell',
        title: 'Belladonna',
        status: 'Abandonado',
        updatedAt: 200,
      }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [
        {
          id: 'bell',
          title: 'Belladonna',
          status: 'Lendo',
          codigo_isbn: '9786555658385',
          updatedAt: 100,
        },
      ],
      diary: [],
    } as any);

    await syncManager.pullFromDriveQuietly();
    const b = syncManager.getBooks()[0];
    expect(b.status).toBe('Abandonado');
    // e o ISBN do Edge ainda é herdado no merge
    expect(b.codigo_isbn).toBe('9786555658385');
  });
});

describe('Sync — tombstone de livro excluído', () => {
  it('lápide remota derruba a cópia local (id diferente, mesma identidade)', async () => {
    await putBooksBatch([
      local({ id: 'dev-celular', title: 'Livro Morto', author: 'X', updatedAt: 100 }),
      local({ id: 'dev-vivo', title: 'Livro Vivo', author: 'Y', updatedAt: 100 }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [],
      diary: [],
      meta: {
        deletedBooks: [
          { id: 'dev-edge', keys: ['id:dev-edge', 'ta:livro morto|x'], ts: 999 },
        ],
      },
    } as any);

    await syncManager.pullFromDriveQuietly();

    const books = syncManager.getBooks();
    expect(books.map((b) => b.title)).toEqual(['Livro Vivo']);
    expect((await getAllBooks()).map((b) => b.title)).toEqual(['Livro Vivo']);
  });

  it('livro re-adicionado depois da lápide sobrevive (updatedAt > ts)', async () => {
    await putBooksBatch([
      local({ id: 'dev-celular', title: 'Livro Morto', author: 'X', updatedAt: 2000 }),
    ]);
    await syncManager.initialize();

    mockDownload.mockResolvedValue({
      books: [],
      diary: [],
      meta: {
        deletedBooks: [
          { id: 'dev-edge', keys: ['id:dev-edge', 'ta:livro morto|x'], ts: 999 },
        ],
      },
    } as any);

    await syncManager.pullFromDriveQuietly();
    expect(syncManager.getBooks()).toHaveLength(1);
  });

  it('removeBook grava lápide que viaja no meta do push', async () => {
    await putBooksBatch([
      local({ id: 'm1', title: 'Saiu da Estante', author: 'Z', codigo_isbn: '111' }),
    ]);
    await syncManager.initialize();
    await syncManager.removeBook('m1');

    await new Promise((r) => setTimeout(r, 1000));

    const payload = vi.mocked(driveService.uploadLibrary).mock.calls[0][1];
    const tombs = payload.meta?.deletedBooks ?? [];
    expect(tombs).toHaveLength(1);
    expect(tombs[0].id).toBe('m1');
    expect(tombs[0].keys).toContain('id:m1');
    expect(tombs[0].keys).toContain('isbn:111');
    expect(tombs[0].keys).toContain('ta:saiu da estante|z');
  });
});
