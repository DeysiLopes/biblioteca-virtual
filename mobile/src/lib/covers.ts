// URL remota da capa — replica de cover-cache.ts (a versão web com cache
// de Blob não se aplica ao RN; aqui a Image sempre busca a URL remota).
import { Book } from '../../../src/core/models/book';
import { normalizeIsbn } from '../../../src/core/business/open-library';

export function remoteCoverUrl(book: Book): string {
  if (book.cover) return book.cover;
  const isbn = normalizeIsbn(book.codigo_isbn || '');
  return isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg` : '';
}
