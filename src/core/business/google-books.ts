/**
 * Google Books — segundo provedor de metadados (cobertura bem maior
 * para edições brasileiras que a Open Library).
 *
 * API pública sem chave: https://www.googleapis.com/books/v1/volumes?q=...
 * Retorna o mesmo shape da Open Library para o applyMetadata servir igual.
 */
import { normalizeIsbn, titlesMatch, OpenLibrarySearchResult } from './open-library';
import { canonicalGenre } from './genres';

const GB_LANG_MAP: Record<string, string> = {
  'pt-br': 'Português', 'pt': 'Português',
  'en': 'Inglês', 'en-us': 'Inglês', 'en-gb': 'Inglês',
  'es': 'Espanhol', 'fr': 'Francês', 'it': 'Italiano', 'de': 'Alemão',
  'ja': 'Japonês', 'ru': 'Russo', 'zh': 'Chinês', 'nl': 'Holandês', 'la': 'Latim',
};

function mapLanguage(code: string | undefined): string | undefined {
  if (!code) return undefined;
  return GB_LANG_MAP[code.toLowerCase()] || undefined;
}

function pickIsbn(identifiers: any[] | undefined): string | undefined {
  if (!Array.isArray(identifiers)) return undefined;
  const clean = (t: string) => {
    const id = identifiers.find((x) => x?.type === t);
    return id ? normalizeIsbn(id.identifier) : undefined;
  };
  return clean('ISBN_13') || clean('ISBN_10') || clean('OTHER');
}

function normalizeCover(url: string | undefined): string | undefined {
  if (!url) return undefined;
  // Google serve http e anexa edge=curl que quebra em alguns clients
  return url.replace(/^http:\/\//, 'https://').replace(/&edge=curl/g, '');
}

function mapVolume(volume: any): OpenLibrarySearchResult | null {
  const v = volume?.volumeInfo;
  if (!v?.title) return null;
  return {
    title: v.title,
    author: Array.isArray(v.authors) ? v.authors[0] : undefined,
    paginas: typeof v.pageCount === 'number' && v.pageCount > 0 ? v.pageCount : undefined,
    cover: normalizeCover(v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail),
    isbn: pickIsbn(v.industryIdentifiers),
    genero: canonicalGenre(v.categories),
    idioma: mapLanguage(v.language),
  };
}

/**
 * API key opcional — sem ela as consultas dividem a quota diária do projeto
 * público do Google (estoura rápido em bibliotecas grandes). Definir
 * VITE_GOOGLE_API_KEY (web) ou EXPO_PUBLIC_GOOGLE_API_KEY (mobile) com a
 * Books API habilitada no projeto dá quota dedicada.
 */
function apiKey(): string {
  const web = import.meta.env?.VITE_GOOGLE_API_KEY;
  const rn =
    typeof process !== 'undefined' ? process.env?.EXPO_PUBLIC_GOOGLE_API_KEY : undefined;
  return (web || rn || '').trim();
}

async function gbSearch(params: URLSearchParams): Promise<any[]> {
  try {
    const key = apiKey();
    if (key) params.set('key', key);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`https://www.googleapis.com/books/v1/volumes?${params.toString()}`, {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!res.ok) {
      // 429 = quota do dia (sem key) — loga pra não falhar em silêncio
      const body = await res.text().catch(() => '');
      console.warn(`Google Books respondeu ${res.status}: ${body.slice(0, 160)}`);
      return [];
    }
    const data = await res.json();
    return Array.isArray(data.items) ? data.items : [];
  } catch (err) {
    console.warn('Google Books falhou:', err instanceof Error ? err.message : err);
    return [];
  }
}

/** Melhor candidato: prefere quem tem ISBN + capa ao mesmo tempo. */
function pickBest(volumes: any[]): OpenLibrarySearchResult | null {
  const mapped = volumes.map(mapVolume).filter((v): v is OpenLibrarySearchResult => !!v);
  if (!mapped.length) return null;
  mapped.sort((a, b) => {
    const score = (x: OpenLibrarySearchResult) => (x.isbn ? 2 : 0) + (x.cover ? 1 : 0);
    return score(b) - score(a);
  });
  return mapped[0];
}

/** Consulta por ISBN no Google Books. */
export async function gbFetchByISBN(isbn: string): Promise<OpenLibrarySearchResult | null> {
  const cleanIsbn = normalizeIsbn(isbn);
  if (!cleanIsbn) return null;
  const items = await gbSearch(new URLSearchParams({ q: `isbn:${cleanIsbn}` }));
  return pickBest(items);
}

/**
 * Busca por título (+autor quando houver) no Google Books.
 * Mesma regra da OL: só aceita título compatível (titlesMatch).
 */
export async function gbSearchByTitleAuthor(
  title: string,
  author?: string
): Promise<OpenLibrarySearchResult | null> {
  if (!title?.trim()) return null;

  const realAuthor = author?.trim() || '';
  const attempts: URLSearchParams[] = [];
  if (realAuthor) {
    attempts.push(new URLSearchParams({ q: `intitle:${title.trim()} inauthor:${realAuthor}` }));
  }
  attempts.push(new URLSearchParams({ q: `intitle:${title.trim()}` }));
  attempts.push(new URLSearchParams({
    q: realAuthor ? `${title.trim()} ${realAuthor}` : title.trim(),
  }));

  for (const params of attempts) {
    params.set('maxResults', '10');
    params.set('printType', 'books');
    const items = await gbSearch(params);
    const matching = items.filter((v) => titlesMatch(v?.volumeInfo?.title || '', title));
    const best = pickBest(matching);
    if (best) return best;
  }
  return null;
}
