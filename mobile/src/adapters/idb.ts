// Adapter nativo de src/core/storage/idb.ts — mesma API sobre AsyncStorage.
// Redirecionado pelo metro.config.js quando o código compartilhado importa ./idb.
//
// Layout das chaves (espelha as stores do IDB):
//   bib:books   → Record<id, Book>
//   bib:diary   → Record<id, DiaryEntry>
//   bib:meta:<k> → valor isolado por chave de meta
//   bib:covers:<name> → reservado (capas usam URL remota no mobile)
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Book } from '../../../src/core/models/book';
import { DiaryEntry } from '../../../src/core/models/diary';
import { normalizeGenre } from '../../../src/core/business/genres';

const BOOKS_KEY = 'bib:books';
const DIARY_KEY = 'bib:diary';
const META_PREFIX = 'bib:meta:';

async function readTable<T extends { id: string }>(key: string): Promise<Record<string, T>> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, T>;
  } catch {
    return {};
  }
}

export async function getAllBooks(): Promise<Book[]> {
  // mesma limpeza preguiçosa de gêneros do idb web
  const books = Object.values(await readTable<Book>(BOOKS_KEY));
  for (const b of books) {
    const g = normalizeGenre(b.genero);
    if (g !== b.genero) b.genero = g;
  }
  return books;
}

export async function putBook(book: Book): Promise<void> {
  const table = await readTable<Book>(BOOKS_KEY);
  table[book.id] = book;
  await AsyncStorage.setItem(BOOKS_KEY, JSON.stringify(table));
}

export async function putBooksBatch(books: Book[]): Promise<void> {
  const table = await readTable<Book>(BOOKS_KEY);
  for (const b of books) table[b.id] = b;
  await AsyncStorage.setItem(BOOKS_KEY, JSON.stringify(table));
}

export async function deleteBook(id: string): Promise<void> {
  const table = await readTable<Book>(BOOKS_KEY);
  delete table[id];
  await AsyncStorage.setItem(BOOKS_KEY, JSON.stringify(table));
}

export async function getAllDiary(): Promise<DiaryEntry[]> {
  return Object.values(await readTable<DiaryEntry>(DIARY_KEY));
}

export async function putDiaryEntry(entry: DiaryEntry): Promise<void> {
  const table = await readTable<DiaryEntry>(DIARY_KEY);
  table[entry.id] = entry;
  await AsyncStorage.setItem(DIARY_KEY, JSON.stringify(table));
}

export async function putDiaryBatch(entries: DiaryEntry[]): Promise<void> {
  const table = await readTable<DiaryEntry>(DIARY_KEY);
  for (const e of entries) table[e.id] = e;
  await AsyncStorage.setItem(DIARY_KEY, JSON.stringify(table));
}

// Gravação atômica livro+diário — regra de negócio preservada (ver AGENTS.md raiz).
export async function persistBookAndDiaryAtomic(book: Book, diaryEntry?: DiaryEntry): Promise<void> {
  const books = await readTable<Book>(BOOKS_KEY);
  books[book.id] = book;
  const pairs: [string, string][] = [[BOOKS_KEY, JSON.stringify(books)]];
  if (diaryEntry) {
    const diary = await readTable<DiaryEntry>(DIARY_KEY);
    diary[diaryEntry.id] = diaryEntry;
    pairs.push([DIARY_KEY, JSON.stringify(diary)]);
  }
  await AsyncStorage.multiSet(pairs);
}

export async function getCoverBlob(_name: string): Promise<Blob | null> {
  return null; // capas vêm da URL remota (Open Library / book.cover)
}

export async function putCoverBlob(_name: string, _blob: Blob): Promise<void> {
  // no-op no mobile — capas do Drive entram quando o sync for ativado
}

export async function clearStore(name: 'books' | 'diary' | 'meta' | 'covers'): Promise<void> {
  if (name === 'books') await AsyncStorage.removeItem(BOOKS_KEY);
  else if (name === 'diary') await AsyncStorage.removeItem(DIARY_KEY);
  else if (name === 'meta') {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(META_PREFIX));
    await AsyncStorage.multiRemove(keys);
  }
  // covers: sem store local
}

export async function getMetaValue<T>(key: string): Promise<T | null> {
  const raw = await AsyncStorage.getItem(META_PREFIX + key);
  if (!raw) return null;
  try {
    return (JSON.parse(raw) as { v: T }).v;
  } catch {
    return null;
  }
}

export async function setMetaValue<T>(key: string, value: T): Promise<void> {
  await AsyncStorage.setItem(META_PREFIX + key, JSON.stringify({ k: key, v: value }));
}
