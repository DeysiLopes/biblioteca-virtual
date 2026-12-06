import { Book, BookStatus } from '../models/book';
import { normalizeGenre } from './genres';
import { sortQueue } from './queue';

/** Rótulo da faixa para livros sem gênero identificável. */
export const SEM_GENERO = 'Sem gênero';

export interface ShelfGenreGroup {
  genre: string;
  books: Book[];
}

export interface ShelfStatusGroup {
  status: BookStatus;
  groups: ShelfGenreGroup[];
}

export const SHELF_STATUS_ORDER: BookStatus[] = [
  'Lendo',
  'Quero ler',
  'Lido',
  'Abandonado',
];

/**
 * Agrupa a estante para exibição: status como primeiro nível (ordem fixa)
 * e, dentro de cada um, uma faixa por gênero normalizado. Em "Quero ler"
 * a ordem da fila (filaPosicao) vale dentro de cada faixa; nos demais
 * status mantém a ordem relativa atual. Não regrava Book — só agrupa.
 * Faixas ordenadas alfabeticamente, "Sem gênero" sempre por último.
 */
export function groupShelfByStatusAndGenre(
  books: Book[],
  opts: { genre?: string; author?: string } = {}
): ShelfStatusGroup[] {
  const filtered = books.filter((b) => {
    if (opts.genre && b.genero !== opts.genre) return false;
    if (opts.author && b.author !== opts.author) return false;
    return true;
  });

  return SHELF_STATUS_ORDER.map((status) => {
    const list = filtered.filter((b) => b.status === status);

    // "Lendo" e "Abandonado" ficam em faixa única — poucos livros ou
    // prateleira de encerrados; separar por gênero só fragmentaria
    if (status === 'Lendo' || status === 'Abandonado') {
      return {
        status,
        groups: list.length ? [{ genre: 'Todos', books: list }] : [],
      };
    }

    const byGenre = new Map<string, Book[]>();
    for (const b of list) {
      const key = normalizeGenre(b.genero)?.trim() || SEM_GENERO;
      const arr = byGenre.get(key);
      if (arr) arr.push(b);
      else byGenre.set(key, [b]);
    }

    const groups: ShelfGenreGroup[] = [...byGenre.entries()]
      .map(([genre, items]) => ({
        genre,
        books: status === 'Quero ler' ? sortQueue(items) : items,
      }))
      .sort((a, b) => {
        if (a.genre === SEM_GENERO) return 1;
        if (b.genre === SEM_GENERO) return -1;
        return a.genre.localeCompare(b.genre, 'pt');
      });

    return { status, groups };
  });
}
