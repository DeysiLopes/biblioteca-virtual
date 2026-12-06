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

/**
 * Resposta registrada às perguntas de continuação/variação de uma saga.
 * Sem resposta = ausência do campo (null), não um "Não" presumido.
 * Vale a decisão com maior updatedAt por saga+livro+epoch.
 */
export interface SagaChoice {
  sagaId: string;
  bookId: string;
  epoch?: number;
  continueSaga?: 0 | 1 | null;
  varyGenre?: 0 | 1 | null;
  updatedAt: number;
}

export interface UserMeta {
  reminder?: { time: string };
  lastSyncAt?: number;
  migratedFromSyncJson?: boolean;
  deletedBooks?: DeletedBookTomb[];
  sagaChoices?: SagaChoice[];
}

export interface UserLibraryData {
  version: number;
  updatedAt: number;
  books: Book[];
  diary: DiaryEntry[];
  meta?: UserMeta;
}
