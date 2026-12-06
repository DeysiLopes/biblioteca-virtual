import { Book } from '../models/book';
import { SagaChoice } from '../models/user-data';
import { normalizeGenre } from './genres';
import { SEM_GENERO } from './shelf-groups';

const norm = (s?: string | null) =>
  (s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

/** Identidade estável da saga a partir do nome informado pela pessoa. */
export function sagaIdOf(nome?: string | null): string | null {
  const n = norm(nome);
  return n ? n.replace(/\s+/g, '-').slice(0, 60) : null;
}

/** Preenche serieId a partir de serieNome; limpa tudo se nome sumiu. */
export function applySagaName(b: Book, nome?: string | null): Book {
  const name = nome?.trim() || null;
  return {
    ...b,
    serieNome: name,
    serieId: name ? sagaIdOf(name) : null,
    serieOrdem: name ? (b.serieOrdem ?? null) : null,
    serieTipo: name ? (b.serieTipo ?? 'principal') : null,
  };
}

/** Volumes da mesma saga em ordem de leitura (ordem nula vai pro fim). */
export function volumesOf(books: Book[], sagaId: string): Book[] {
  return books
    .filter((b) => b.serieId === sagaId)
    .sort(
      (a, b) =>
        (a.serieOrdem ?? Number.MAX_SAFE_INTEGER) -
          (b.serieOrdem ?? Number.MAX_SAFE_INTEGER) ||
        a.title.localeCompare(b.title, 'pt')
    );
}

/**
 * Próximo volume principal confirmado do livro: menor ordem maior que a
 * dele na mesma saga. "Confirmado" = volume principal já cadastrado —
 * sem fonte externa de série, não inventamos volume.
 */
export function nextVolume(book: Book, books: Book[]): Book | null {
  if (!book.serieId || book.serieOrdem == null) return null;
  return (
    volumesOf(books, book.serieId).find(
      (v) =>
        v.id !== book.id &&
        v.serieTipo !== 'extra' &&
        (v.serieOrdem ?? 0) > book.serieOrdem!
    ) ?? null
  );
}

/**
 * Volume anterior mais próximo na mesma saga (qualquer tipo — uma
 * novella 1.5 também é narrativa anterior). Base da recapitulação
 * "com spoilers" antes de continuar a saga.
 */
export function prevVolume(book: Book, books: Book[]): Book | null {
  if (!book.serieId || book.serieOrdem == null) return null;
  const earlier = volumesOf(books, book.serieId).filter(
    (v) => v.id !== book.id && (v.serieOrdem ?? 0) < book.serieOrdem!
  );
  return earlier[earlier.length - 1] ?? null;
}

/**
 * Escolha mais recente registrada para a saga — a resposta mais nova
 * cancela a antiga (regra "não gostei no volume 2"). Filtrável por
 * livro/epoch quando houver decisões paralelas.
 */
export function latestSagaChoice(
  choices: SagaChoice[],
  sagaId: string,
  bookId?: string
): SagaChoice | null {
  let best: SagaChoice | null = null;
  for (const c of choices) {
    if (c.sagaId !== sagaId) continue;
    if (bookId && c.bookId !== bookId) continue;
    if (!best || c.updatedAt > best.updatedAt) best = c;
  }
  return best;
}

/** Une escolhas de dois aparelhos: a mais nova por chave vence. */
export function mergeSagaChoices(
  a: SagaChoice[],
  b: SagaChoice[]
): SagaChoice[] {
  const map = new Map<string, SagaChoice>();
  for (const c of [...a, ...b]) {
    if (!c?.sagaId || !c.bookId) continue;
    const key = `${c.sagaId}|${c.bookId}|${c.epoch ?? 0}`;
    const prev = map.get(key);
    if (!prev || c.updatedAt >= prev.updatedAt) map.set(key, c);
  }
  return [...map.values()].sort((x, y) => x.updatedAt - y.updatedAt);
}

/** Grava resposta (0/1) numa pergunta; null remove a resposta daquela pergunta. */
export function answerSaga(
  choices: SagaChoice[],
  input: {
    sagaId: string;
    bookId: string;
    epoch?: number;
    continueSaga?: 0 | 1 | null;
    varyGenre?: 0 | 1 | null;
  },
  now = Date.now()
): SagaChoice[] {
  const key = (c: SagaChoice) =>
    `${c.sagaId}|${c.bookId}|${c.epoch ?? 0}`;
  const target = `${input.sagaId}|${input.bookId}|${input.epoch ?? 0}`;
  const prev = choices.find((c) => key(c) === target);
  const next: SagaChoice = {
    sagaId: input.sagaId,
    bookId: input.bookId,
    epoch: input.epoch,
    continueSaga:
      input.continueSaga === undefined
        ? (prev?.continueSaga ?? null)
        : input.continueSaga,
    varyGenre:
      input.varyGenre === undefined ? (prev?.varyGenre ?? null) : input.varyGenre,
    updatedAt: now,
  };
  return [...choices.filter((c) => key(c) !== target), next];
}

/**
 * Saga recusada = última decisão continueSaga=0. O corte usa a ordem do
 * livro onde a pessoa disse não: volumes à frente saem das sugestões.
 */
export function refusedCutoff(
  choices: SagaChoice[],
  books: Book[],
  sagaId: string
): number | null {
  const c = latestSagaChoice(choices, sagaId);
  if (!c || c.continueSaga !== 0) return null;
  const ref = books.find((b) => b.id === c.bookId);
  return ref?.serieOrdem ?? 0;
}

/**
 * Sagas aceitas → próximo volume em "Quero ler" como primeira indicação.
 * "Continuar [saga]: volume N". Não toca filaPosicao.
 */
export function continueSagaSuggestions(
  books: Book[],
  choices: SagaChoice[]
): { book: Book; reason: string }[] {
  const byId = new Map(books.map((b) => [b.id, b]));
  const wanted = new Map<string, SagaChoice>();
  for (const c of choices) {
    const prev = wanted.get(c.sagaId);
    if (!prev || c.updatedAt > prev.updatedAt) wanted.set(c.sagaId, c);
  }
  const out: { book: Book; reason: string }[] = [];
  for (const [, c] of wanted) {
    if (c.continueSaga !== 1) continue;
    const ref = byId.get(c.bookId);
    if (!ref?.serieId) continue;
    // "Sim" respondido no próximo volume (Quero ler) sugere ele mesmo;
    // respondido num volume em leitura sugere o seguinte.
    const target =
      ref.status === 'Quero ler' ? ref
        : ref.serieOrdem == null ? null
        : nextVolume(ref, books);
    if (target && target.status === 'Quero ler') {
      const nome = target.serieNome ?? ref.serieNome;
      out.push({
        book: target,
        reason:
          `Continuar ${nome}` +
          (target.serieOrdem != null ? `: volume ${target.serieOrdem}` : ''),
      });
    }
  }
  return out.sort((a, b) => (a.book.filaPosicao ?? 1e9) - (b.book.filaPosicao ?? 1e9));
}

/**
 * Pool de candidatos elegíveis à indicação: "Quero ler" fora das sagas
 * recusadas. O corte inclui o próprio volume da recusa — a pergunta
 * hoje é feita no livro "Quero ler", então "Não" ali tira ele também.
 */
export function eligibleQueue(books: Book[], choices: SagaChoice[]): Book[] {
  const queue = books.filter((b) => b.status === 'Quero ler');
  const refused = new Map<string, number>();
  for (const c of choices) {
    if (!c.sagaId) continue;
    const corte = refusedCutoff(choices, books, c.sagaId);
    if (corte == null) continue;
    const prev = refused.get(c.sagaId);
    if (prev == null || corte < prev) refused.set(c.sagaId, corte);
  }
  if (!refused.size) return queue;
  return queue.filter((b) => {
    if (!b.serieId) return true;
    const corte = refused.get(b.serieId);
    if (corte == null) return true;
    return (b.serieOrdem ?? 0) < corte;
  });
}

/** Recusa mais recente entre todas as sagas (base da rota variar/mesmo). */
export function latestRefusalChoice(choices: SagaChoice[]): SagaChoice | null {
  let best: SagaChoice | null = null;
  for (const c of choices) {
    if (c.continueSaga !== 0) continue;
    if (!best || c.updatedAt > best.updatedAt) best = c;
  }
  return best;
}

/**
 * Decide a rota de indicação após a pergunta "Quer variar de gênero?"
 * (só existe depois de um Não para continuar):
 *   Sim → gênero DIFERENTE do livro de referência
 *   Não → mesmo gênero, mas fora da saga recusada
 *   null → rota normal (não presume preferência)
 */
export function routeAfterRefusal(
  choices: SagaChoice[],
  refBook: Book
): { mode: 'vary' | 'same' | 'none'; genre: string | null } {
  const c = refBook.serieId
    ? latestSagaChoice(choices, refBook.serieId, refBook.id)
    : null;
  const genre = normalizeGenre(refBook.genero) || null;
  if (!c || c.continueSaga !== 0) return { mode: 'none', genre };
  if (c.varyGenre === 1) return { mode: 'vary', genre };
  if (c.varyGenre === 0) return { mode: 'same', genre };
  return { mode: 'none', genre };
}

/** Livros elegíveis por modo — usado pela camada de indicação. */
export function filterByMode(
  candidates: Book[],
  mode: 'vary' | 'same' | 'none',
  genre: string | null
): Book[] {
  if (mode === 'none' || !genre) return candidates;
  const g = (b: Book) => normalizeGenre(b.genero) || SEM_GENERO;
  return candidates.filter((b) =>
    mode === 'vary' ? g(b) !== genre : g(b) === genre
  );
}
