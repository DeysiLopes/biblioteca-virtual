/**
 * Cadeia de provedores de metadados de livros.
 *
 * Ordem: Open Library → Google Books (o segundo cobre muito mais edições
 * brasileiras — antes um miss na OL desistia na hora).
 * `source` marca quem encontrou, pra UI poder mostrar a origem.
 */
import { Book } from '../models/book';
import {
  fetchBookByISBN as olFetchByISBN,
  searchBookByTitleAuthor as olSearchByTitleAuthor,
  titlesMatch,
  OpenLibraryRateLimitError,
  OpenLibrarySearchResult,
} from './open-library';
import { gbFetchByISBN, gbSearchByTitleAuthor } from './google-books';

export type MetadataSource = 'Open Library' | 'Google Books';

export interface BookMetadata extends OpenLibrarySearchResult {
  source?: MetadataSource;
}

/** Callback opcional: chamado quando a busca passa para o próximo provedor. */
export type OnProvider = (source: MetadataSource) => void;

export async function fetchBookByISBN(
  isbn: string,
  onProvider?: OnProvider
): Promise<BookMetadata | null> {
  let rateLimited: OpenLibraryRateLimitError | null = null;

  onProvider?.('Open Library');
  try {
    const ol = await olFetchByISBN(isbn);
    if (ol) return { ...ol, source: 'Open Library' };
  } catch (e) {
    if (e instanceof OpenLibraryRateLimitError) rateLimited = e;
    else throw e;
  }

  onProvider?.('Google Books');
  const gb = await gbFetchByISBN(isbn);
  if (gb) return { ...gb, source: 'Google Books' };

  // Os dois falharam: se a OL limitou, propaga pra quem trata retentativa
  if (rateLimited) throw rateLimited;
  return null;
}

/**
 * Limpa lixo típico de título vindo do scan de reels: ": prefixo",
 * "(series)", "(Book 2)", "#3", trailing "series". Devolve variantes
 * únicas pra retentar a busca — a original sempre primeiro.
 */
function titleVariants(title: string): string[] {
  const cleaned = title
    .replace(/^\s*[:\-–—#]+\s*/, '')
    .replace(/\s*[([{]\s*(series|série|livro\s*\d+|book\s*\d+|vol\.?\s*\d+|#\d+)[)\]}]\s*$/i, '')
    .replace(/\s+(series|série|trilogy|trilogia)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const prefix = title.split(/[:：]/)[0].trim();
  return [...new Set([title.trim(), cleaned, prefix])].filter(
    (t) => t.length >= 3 && titlesMatch(t, title)
  );
}

export async function searchBookByTitleAuthor(
  title: string,
  author?: string,
  onProvider?: OnProvider
): Promise<BookMetadata | null> {
  let rateLimited: OpenLibraryRateLimitError | null = null;

  // Cada variante passa pela cadeia completa OL → GB
  for (const t of titleVariants(title)) {
    onProvider?.('Open Library');
    try {
      const ol = await olSearchByTitleAuthor(t, author);
      if (ol) return { ...ol, source: 'Open Library' };
    } catch (e) {
      if (e instanceof OpenLibraryRateLimitError) rateLimited = e;
      else throw e;
    }

    onProvider?.('Google Books');
    const gb = await gbSearchByTitleAuthor(t, author);
    if (gb) return { ...gb, source: 'Google Books' };
  }

  if (rateLimited) throw rateLimited;
  return null;
}

/**
 * Busca metadados do livro: por ISBN quando já existe um (edição exata),
 * senão por título + autor — tentando cada provedor em ordem.
 * Falhas viram null; limite 429 da OL propaga só se o Google também falhar.
 */
export async function findMetadataForBook(
  book: Book,
  onProvider?: OnProvider
): Promise<BookMetadata | null> {
  if (book.codigo_isbn) {
    const byIsbn = await fetchBookByISBN(book.codigo_isbn, onProvider);
    if (byIsbn) return byIsbn;
  }
  if (!book.codigo_isbn || !book.cover || !book.author || !book.paginas) {
    return searchBookByTitleAuthor(book.title, book.author, onProvider);
  }
  return null;
}
