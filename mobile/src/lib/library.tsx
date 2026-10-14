// Camada de dados do app mobile — espelha o papel do useLibrary da web,
// mas falando com o adapter AsyncStorage (src/adapters/idb.ts) em vez do
// IndexedDB. Regras de negócio vêm do core compartilhado, sem cópia.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Book, BookStatus } from '../../../src/core/models/book';
import { DiaryEntry } from '../../../src/core/models/diary';
import { applyBookProgressUpdate } from '../../../src/core/business/progress';
import {
  deleteBook as dbDeleteBook,
  getAllBooks,
  getAllDiary,
  persistBookAndDiaryAtomic,
  putBook,
} from '../../../src/core/storage/idb';

interface LibraryContextValue {
  loaded: boolean;
  books: Book[];
  diary: DiaryEntry[];
  byStatus: (status: BookStatus) => Book[];
  getBook: (id: string) => Book | undefined;
  saveBook: (book: Book) => Promise<void>;
  removeBook: (id: string) => Promise<void>;
  /** Progresso segue a regra de negócio compartilhada (total lido, epoch, diário). */
  updateProgress: (bookId: string, pagesRead: number) => Promise<void>;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [books, setBooks] = useState<Book[]>([]);
  const [diary, setDiary] = useState<DiaryEntry[]>([]);

  useEffect(() => {
    Promise.all([getAllBooks(), getAllDiary()])
      .then(([b, d]) => {
        setBooks(b);
        setDiary(d);
      })
      .finally(() => setLoaded(true));
  }, []);

  const byStatus = useCallback(
    (status: BookStatus) =>
      books
        .filter((b) => b.status === status)
        .sort((a, b) => {
          // fila "Quero ler" respeita filaPosicao; demais por título
          if (status === 'Quero ler') {
            const pa = typeof a.filaPosicao === 'number' ? a.filaPosicao : Number.MAX_SAFE_INTEGER;
            const pb = typeof b.filaPosicao === 'number' ? b.filaPosicao : Number.MAX_SAFE_INTEGER;
            if (pa !== pb) return pa - pb;
          }
          return a.title.localeCompare(b.title, 'pt-BR');
        }),
    [books]
  );

  const getBook = useCallback((id: string) => books.find((b) => b.id === id), [books]);

  const saveBook = useCallback(async (book: Book) => {
    const next = { ...book, updatedAt: Date.now() };
    await putBook(next);
    setBooks((prev) => {
      const i = prev.findIndex((b) => b.id === next.id);
      if (i >= 0) {
        const copy = [...prev];
        copy[i] = next;
        return copy;
      }
      return [...prev, next];
    });
  }, []);

  const removeBook = useCallback(async (id: string) => {
    await dbDeleteBook(id);
    setBooks((prev) => prev.filter((b) => b.id !== id));
    setDiary((prev) => prev.filter((d) => d.bookId !== id));
  }, []);

  const updateProgress = useCallback(
    async (bookId: string, pagesRead: number) => {
      const book = books.find((b) => b.id === bookId);
      if (!book) return;
      const { updatedBook, newDiaryEntry } = applyBookProgressUpdate(book, pagesRead);
      await persistBookAndDiaryAtomic(updatedBook, newDiaryEntry);
      setBooks((prev) => prev.map((b) => (b.id === updatedBook.id ? updatedBook : b)));
      if (newDiaryEntry) setDiary((prev) => [newDiaryEntry, ...prev]);
    },
    [books]
  );

  const value = useMemo<LibraryContextValue>(
    () => ({ loaded, books, diary, byStatus, getBook, saveBook, removeBook, updateProgress }),
    [loaded, books, diary, byStatus, getBook, saveBook, removeBook, updateProgress]
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibraryMobile(): LibraryContextValue {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error('useLibraryMobile fora do LibraryProvider');
  return ctx;
}
