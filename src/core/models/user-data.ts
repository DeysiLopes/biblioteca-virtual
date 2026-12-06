import { Book } from './book';
import { DiaryEntry } from './diary';

/**
 * Lápide de livro excluído: marca que um livro (por id e identidades
 * isbn/título+autor) foi removido em `ts`. Sem ela, uma exclusão se
 * perde — o merge é por união e o outro aparelho devolve o livro.
 * Um livro recriado depois (updatedAt > ts) sobrevive à lápide.
 */
export interface DeletedBookTomb {
  id: string;
  keys: string[];
  ts: number;
}

export interface UserMeta {
  reminder?: { time: string };
  lastSyncAt?: number;
  migratedFromSyncJson?: boolean;
  deletedBooks?: DeletedBookTomb[];
}

export interface UserLibraryData {
  version: number;
  updatedAt: number;
  books: Book[];
  diary: DiaryEntry[];
  meta?: UserMeta;
}
