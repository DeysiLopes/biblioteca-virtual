import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { gbFetchByISBN, gbSearchByTitleAuthor } from '../core/business/google-books';
import { fetchBookByISBN, searchBookByTitleAuthor } from '../core/business/book-metadata';

const jsonResponse = (data: any, ok = true) =>
  Promise.resolve({ ok, json: () => Promise.resolve(data) } as Response);

const gbVolume = (volumeInfo: any) => ({ volumeInfo });

const domCasmurroGB = {
  title: 'Dom Casmurro',
  authors: ['Machado de Assis'],
  pageCount: 256,
  language: 'pt-BR',
  categories: ['Fiction'],
  industryIdentifiers: [
    { type: 'ISBN_10', identifier: '8535902774' },
    { type: 'ISBN_13', identifier: '9788535902778' },
  ],
  imageLinks: { thumbnail: 'http://books.google.com/capa.jpg&edge=curl' },
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Google Books — busca por ISBN', () => {
  it('mapeia volumeInfo: ISBN-13 preferido, capa https sem edge=curl, idioma pt', async () => {
    (fetch as any).mockResolvedValueOnce(jsonResponse({ items: [gbVolume(domCasmurroGB)] }));

    const r = await gbFetchByISBN('978-85-359-0277-8');
    expect(r?.isbn).toBe('9788535902778');
    expect(r?.cover).toBe('https://books.google.com/capa.jpg');
    expect(r?.paginas).toBe(256);
    expect(r?.idioma).toBe('Português');
    expect(r?.genero).toBe('Ficção'); // categories passam pelo mapper canônico pt-BR
    expect((fetch as any).mock.calls[0][0]).toContain('q=isbn%3A9788535902778');
  });

  it('retorna null quando não há items', async () => {
    (fetch as any).mockResolvedValueOnce(jsonResponse({ items: [] }));
    expect(await gbFetchByISBN('9780000000000')).toBeNull();
  });

  it('retorna null em falha de rede sem propagar', async () => {
    (fetch as any).mockRejectedValueOnce(new Error('offline'));
    expect(await gbFetchByISBN('9788535902778')).toBeNull();
  });
});

describe('Google Books — busca por título/autor', () => {
  it('aceita título compatível e devolve melhor candidato', async () => {
    (fetch as any).mockResolvedValueOnce(
      jsonResponse({ items: [gbVolume(domCasmurroGB)] })
    );
    const r = await gbSearchByTitleAuthor('Dom Casmurro', 'Machado de Assis');
    expect(r?.isbn).toBe('9788535902778');
    expect((fetch as any).mock.calls[0][0]).toContain('inauthor');
  });

  it('rejeita título incompatível', async () => {
    (fetch as any).mockResolvedValueOnce(
      jsonResponse({ items: [gbVolume({ ...domCasmurroGB, title: 'Outra Obra' })] })
    );
    // os 3 attempts (intitle+inauthor, intitle, q livre) — todos trazem a obra errada
    (fetch as any)
      .mockResolvedValueOnce(jsonResponse({ items: [] }))
      .mockResolvedValueOnce(jsonResponse({ items: [] }));
    expect(await gbSearchByTitleAuthor('Dom Casmurro')).toBeNull();
  });
});

describe('Cadeia de provedores (book-metadata)', () => {
  it('OL encontra primeiro — nem chama o Google Books', async () => {
    (fetch as any).mockResolvedValueOnce(
      jsonResponse({ title: 'X', authors: [], covers: [55] })
    );
    const r = await fetchBookByISBN('9788535902778');
    expect(r?.source).toBe('Open Library');
    expect((fetch as any).mock.calls.length).toBe(1);
  });

  it('OL falha (404) → cai no Google Books', async () => {
    (fetch as any)
      .mockResolvedValueOnce({ ok: false, status: 404 }) // OL miss
      .mockResolvedValueOnce(jsonResponse({ items: [gbVolume(domCasmurroGB)] })); // GB hit

    const r = await fetchBookByISBN('9788535902778');
    expect(r?.source).toBe('Google Books');
    expect(r?.isbn).toBe('9788535902778');
    expect((fetch as any).mock.calls[1][0]).toContain('googleapis.com');
  });

  it('OL limitada (429) → tenta GB; GB salva sem propagar erro', async () => {
    (fetch as any)
      .mockResolvedValueOnce({ ok: false, status: 429 })
      .mockResolvedValueOnce(jsonResponse({ items: [gbVolume(domCasmurroGB)] }));

    const r = await fetchBookByISBN('9788535902778');
    expect(r?.source).toBe('Google Books');
  });

  it('onProvider avisa quando muda de fonte', async () => {
    (fetch as any)
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce(jsonResponse({ items: [gbVolume(domCasmurroGB)] }));
    const seen: string[] = [];
    await fetchBookByISBN('9788535902778', (s) => seen.push(s));
    expect(seen).toEqual(['Open Library', 'Google Books']);
  });

  it('title+author: OL erra → GB acerta por título compatível', async () => {
    (fetch as any)
      // OL: 3 tentativas vazias (title+author, title, q)
      .mockResolvedValueOnce(jsonResponse({ docs: [] }))
      .mockResolvedValueOnce(jsonResponse({ docs: [] }))
      .mockResolvedValueOnce(jsonResponse({ docs: [] }))
      // GB acerta de primeira
      .mockResolvedValueOnce(jsonResponse({ items: [gbVolume(domCasmurroGB)] }));

    const r = await searchBookByTitleAuthor('Dom Casmurro', 'Machado de Assis');
    expect(r?.source).toBe('Google Books');
  });

  it('ambos falham → null', async () => {
    (fetch as any)
      .mockResolvedValueOnce({ ok: false, status: 404 })
      .mockResolvedValueOnce(jsonResponse({ items: [] }));
    expect(await fetchBookByISBN('9780000000000')).toBeNull();
  });
});
