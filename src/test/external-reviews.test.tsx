import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { Book } from '../core/models/book';
import {
  searchExternalReviews,
  searchSagaRecap,
  type ReviewProvider,
  type ExternalReview,
} from '../core/business/external-reviews';
import { ExternalReviews } from '../components/book/ExternalReviews';

const hoisted = vi.hoisted(() => ({ real: null as any }));
vi.mock('../core/business/external-reviews', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../core/business/external-reviews')>();
  hoisted.real = mod.searchExternalReviews;
  return { ...mod, searchExternalReviews: vi.fn(mod.searchExternalReviews) };
});
const mockSearch = vi.mocked(searchExternalReviews);

const book = (over: Partial<Book>): Book => ({
  id: 'b1',
  title: 'O Nome do Vento',
  author: 'Patrick Rothfuss',
  status: 'Quero ler',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  // restaura a implementação real entre testes do adaptador
  mockSearch.mockImplementation(hoisted.real);
});

describe('searchExternalReviews', () => {
  it('provedores de link devolvem fontes identificadas com aviso', async () => {
    const res = await searchExternalReviews(book({}));
    expect(res.length).toBeGreaterThanOrEqual(3);
    expect(res.map((r) => r.source)).toContain('The StoryGraph');
    expect(res.map((r) => r.source)).toContain('Goodreads');
    expect(res.every((r) => r.spoilerLabel === 'unverified')).toBe(true);
    expect(res.every((r) => r.url.startsWith('https://'))).toBe(true);
  });

  it('usa ISBN no link do StoryGraph quando disponível', async () => {
    const res = await searchExternalReviews(book({ codigo_isbn: '9788576571016' }));
    const sg = res.find((r) => r.source === 'The StoryGraph')!;
    expect(decodeURIComponent(sg.url)).toContain('9788576571016');
  });

  it('erro de um provedor não derruba os demais', async () => {
    const providers: ReviewProvider[] = [
      { name: 'ok', search: async () => [{ source: 'ok', title: 't', url: 'https://x' }] },
      { name: 'ruim', search: async () => { throw new Error('down'); } },
    ];
    const res = await searchExternalReviews(book({}), { providers });
    expect(res).toHaveLength(1);
    expect(res[0].source).toBe('ok');
  });

  it('signal abortado devolve vazio', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const res = await searchExternalReviews(book({}), { signal: ctrl.signal });
    expect(res).toEqual([]);
  });
});

describe('searchSagaRecap', () => {
  it('devolve fontes de recapitulação com spoiler (Wikipédia, Recaptains, Google)', async () => {
    const res = await searchSagaRecap(book({}));
    expect(res.map((r) => r.source)).toEqual(['Wikipédia', 'The Recaptains', 'Google']);
    expect(decodeURIComponent(res[0].url)).toContain('wikipedia.org');
    expect(decodeURIComponent(res[2].url)).toContain('resumo completo');
  });

  it('respeita providers customizados e signal', async () => {
    const providers: ReviewProvider[] = [
      { name: 'meu', search: async () => [{ source: 'meu', title: 't', url: 'https://x' }] },
    ];
    const res = await searchSagaRecap(book({}), { providers });
    expect(res).toHaveLength(1);
    const ctrl = new AbortController();
    ctrl.abort();
    expect(await searchSagaRecap(book({}), { signal: ctrl.signal })).toEqual([]);
  });
});

describe('ExternalReviews (componente)', () => {
  it('variante recap: busca fontes de spoiler e copy muda', async () => {
    render(<ExternalReviews book={book({})} variant="recap" />);
    fireEvent.click(screen.getByText(/Recapitular a história/));
    expect(screen.getByText(/Spoilers liberados/)).toBeTruthy();
    const links = await screen.findAllByText(/↗/);
    expect(links.length).toBe(3);
    expect(document.querySelector('a[href*="wikipedia"]')).not.toBeNull();
  });


  it('busca só ao abrir e mostra aviso + links', async () => {
    render(<ExternalReviews book={book({})} />);
    expect(mockSearch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(/Resenhas de leitores/));
    expect(screen.getByText(/Pode conter spoilers/)).toBeTruthy();
    await waitFor(() => expect(mockSearch).toHaveBeenCalledTimes(1));
    const links = await screen.findAllByText(/↗/);
    expect(links.length).toBeGreaterThanOrEqual(3);
  });

  it('corrida: trocar de livro durante a busca não mostra resultado do anterior', async () => {
    let resolveA: (r: ExternalReview[]) => void = () => {};
    mockSearch.mockImplementationOnce(
      () => new Promise((r) => { resolveA = r; })
    );
    const { rerender } = render(<ExternalReviews book={book({ id: 'a' })} />);
    fireEvent.click(screen.getByText(/Resenhas de leitores/));

    // Troca o livro antes da resposta A chegar — rebusca pro novo livro
    rerender(<ExternalReviews book={book({ id: 'b', title: 'Outro' })} />);
    await waitFor(() => expect(mockSearch).toHaveBeenCalledTimes(2));
    // resposta atrasada do livro A é descartada
    act(() => {
      resolveA([{ source: 'x', title: 'RESULTADO ATRASADO', url: 'https://x' }]);
    });
    await waitFor(() =>
      expect(screen.queryByText('RESULTADO ATRASADO')).toBeNull()
    );
    // e os links do livro atual aparecem
    const links = await screen.findAllByText(/↗/);
    expect(links.length).toBeGreaterThanOrEqual(3);
    expect(document.querySelector('a[href*="Outro"]')).not.toBeNull();
  });
});
