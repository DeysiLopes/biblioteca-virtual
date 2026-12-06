import { Book } from '../models/book';

/**
 * Resenha externa devolvida por um provedor. `body`/`excerpt` só existem
 * quando a fonte autoriza exibição — hoje nenhum provedor licenciado
 * entrega texto, então os resultados são links de busca identificados.
 */
export interface ExternalReview {
  source: string;
  title: string;
  url: string;
  excerpt?: string;
  body?: string;
  /** 'unverified' = a fonte não sinaliza ausência de spoilers */
  spoilerLabel?: 'unverified' | 'marked-safe';
  language?: string;
}

export interface ReviewProvider {
  name: string;
  search(book: Book, signal?: AbortSignal): Promise<ExternalReview[]>;
}

const q = encodeURIComponent;

const query = (book: Book, extra = ''): string => {
  const parts = [book.title, book.author, extra].filter(Boolean).join(' ');
  return q(parts);
};

/**
 * Provedores de link — não existe API pública/licenciada que entregue
 * texto de resenhas de leitores embutível num PWA estático (Open Library
 * só expõe notas; Goodreads encerrou a API; Google Books não retorna
 * corpo de resenhas). A interface fica pronta pra um provedor real.
 */
const linkProviders: ReviewProvider[] = [
  {
    name: 'StoryGraph',
    async search(book) {
      const url = book.codigo_isbn
        ? `https://app.thestorygraph.com/browse?search_term=${q(book.codigo_isbn)}`
        : `https://app.thestorygraph.com/browse?search_term=${query(book)}`;
      return [
        {
          source: 'The StoryGraph',
          title: 'Resenhas de leitores',
          url,
          spoilerLabel: 'unverified',
        },
      ];
    },
  },
  {
    name: 'Goodreads',
    async search(book) {
      return [
        {
          source: 'Goodreads',
          title: 'Resenhas de leitores',
          url: `https://www.goodreads.com/search?q=${query(book)}`,
          spoilerLabel: 'unverified',
        },
      ];
    },
  },
  {
    name: 'Busca geral',
    async search(book) {
      return [
        {
          source: 'Google',
          title: 'Resenhas e opiniões sobre o livro',
          url: `https://www.google.com/search?q=${query(book, 'resenha sem spoilers')}`,
          spoilerLabel: 'unverified',
        },
      ];
    },
  },
];

/**
 * Provedores de recapitulação COM spoilers — o inverso das resenhas:
 * aqui spoiler é o objetivo (refrescar a memória antes de continuar a
 * saga). Wikipédia tem resumo de enredo completo; The Recaptains é um
 * site dedicado a recaps de livros de série (inglês).
 */
const recapProviders: ReviewProvider[] = [
  {
    name: 'Wikipédia',
    async search(book) {
      return [
        {
          source: 'Wikipédia',
          title: 'Resumo completo do enredo',
          url: `https://pt.wikipedia.org/w/index.php?search=${query(book)}`,
          spoilerLabel: 'unverified',
        },
      ];
    },
  },
  {
    name: 'The Recaptains',
    async search(book) {
      return [
        {
          source: 'The Recaptains',
          title: 'Recap do livro (em inglês)',
          url: `https://therecaptains.com/?s=${query(book)}`,
          spoilerLabel: 'unverified',
        },
      ];
    },
  },
  {
    name: 'Busca geral',
    async search(book) {
      return [
        {
          source: 'Google',
          title: 'Resumos completos e recapitulações',
          url: `https://www.google.com/search?q=${query(book, 'resumo completo')}`,
          spoilerLabel: 'unverified',
        },
      ];
    },
  },
];

/**
 * Busca resenhas externas em todos os provedores. Erro de um provedor
 * não derruba os demais — retorna o que conseguir. Respeita `signal`.
 */
export async function searchExternalReviews(
  book: Book,
  opts: { signal?: AbortSignal; providers?: ReviewProvider[] } = {}
): Promise<ExternalReview[]> {
  const providers = opts.providers ?? linkProviders;
  const results = await Promise.allSettled(
    providers.map((p) => p.search(book, opts.signal))
  );
  if (opts.signal?.aborted) return [];
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

/**
 * Recapitulação com spoilers do livro alvo (volume anterior ou o
 * próprio, para quem já leu) — mesma forma da busca de resenhas.
 */
export async function searchSagaRecap(
  book: Book,
  opts: { signal?: AbortSignal; providers?: ReviewProvider[] } = {}
): Promise<ExternalReview[]> {
  const providers = opts.providers ?? recapProviders;
  const results = await Promise.allSettled(
    providers.map((p) => p.search(book, opts.signal))
  );
  if (opts.signal?.aborted) return [];
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}
