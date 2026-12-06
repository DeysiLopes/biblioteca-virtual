import { Book } from '../models/book';
import { DiaryEntry } from '../models/diary';
import { SagaChoice } from '../models/user-data';
import { getDashboardEntries } from './dashboard';
import { normalizeGenre } from './genres';
import { sortQueue } from './queue';
import { SEM_GENERO, type ShelfGenreGroup } from './shelf-groups';
import {
  continueSagaSuggestions,
  eligibleQueue,
  filterByMode,
  latestRefusalChoice,
  routeAfterRefusal,
} from './saga';

const DAY_MS = 86_400_000;

/** Atividade de leitura agregada por gênero numa janela de dias. */
export interface GenreActivity {
  genre: string;
  /** dias distintos com leitura (vários registros no mesmo dia contam 1) */
  days: number;
  /** páginas totais na janela — desempate */
  pages: number;
}

interface ReadingProfile {
  /** gênero do registro válido mais recente */
  lastGenre: string | null;
  /** atividade por gênero nos últimos 30 dias (para ordenar faixas) */
  activity30: Map<string, GenreActivity>;
  /** dias de leitura por gênero nos últimos 90 dias (para "Para variar") */
  days90: Map<string, number>;
  /** concentração prolongada: mesmo gênero em >=14 dias e >=70% dos dias lidos */
  concentratedGenre: string | null;
}

const dayKey = (d: DiaryEntry): string =>
  /^\d{4}-\d{2}-\d{2}/.test(d.date)
    ? d.date.slice(0, 10)
    : new Date(d.ts).toISOString().slice(0, 10);

/**
 * Agrega dias distintos e páginas por gênero nos últimos `daysBack` dias.
 * Usa getDashboardEntries — ignora epochs antigos, livros excluídos e
 * páginas acima do progresso atual. Livros sem gênero confiável não
 * entram (não inventamos categoria).
 */
export function genreActivity(
  books: Book[],
  diary: DiaryEntry[],
  refDate: number,
  daysBack = 30
): Map<string, GenreActivity> {
  const byId = new Map(books.map((b) => [b.id, b]));
  const cutoff = refDate - daysBack * DAY_MS;
  const daySeen = new Map<string, Set<string>>();
  const out = new Map<string, GenreActivity>();

  for (const d of getDashboardEntries(books, diary)) {
    if (d.ts < cutoff) continue;
    const genre = normalizeGenre(byId.get(d.bookId)?.genero ?? null);
    if (!genre) continue;

    const day = dayKey(d);
    const seen = daySeen.get(genre) ?? new Set<string>();
    daySeen.set(genre, seen);
    if (seen.has(day)) continue;
    seen.add(day);

    const a = out.get(genre) ?? { genre, days: 0, pages: 0 };
    a.days += 1;
    a.pages += d.pages;
    out.set(genre, a);
  }
  return out;
}

/** Gênero normalizado da última leitura válida (maior ts), ou null. */
export function lastReadGenre(books: Book[], diary: DiaryEntry[]): string | null {
  const byId = new Map(books.map((b) => [b.id, b]));
  let best: DiaryEntry | null = null;
  for (const d of getDashboardEntries(books, diary)) {
    if (!best || d.ts > best.ts) best = d;
  }
  return best ? normalizeGenre(byId.get(best.bookId)?.genero ?? null) : null;
}

/**
 * Concentração prolongada: um mesmo gênero em >= `minDays` dias distintos
 * E em >= `minShare` dos dias com leitura na janela. Parâmetros testáveis,
 * não verdades sobre hábitos.
 */
export function detectConcentration(
  books: Book[],
  diary: DiaryEntry[],
  refDate: number,
  daysBack = 30,
  minDays = 14,
  minShare = 0.7
): { genre: string; days: number; share: number } | null {
  const activity = genreActivity(books, diary, refDate, daysBack);
  if (!activity.size) return null;

  const byId = new Map(books.map((b) => [b.id, b]));
  const cutoff = refDate - daysBack * DAY_MS;
  const allDays = new Set<string>();
  for (const d of getDashboardEntries(books, diary)) {
    if (d.ts < cutoff) continue;
    if (!byId.has(d.bookId)) continue;
    allDays.add(dayKey(d));
  }
  const totalDays = allDays.size;
  if (!totalDays) return null;

  let best: { genre: string; days: number; share: number } | null = null;
  for (const a of activity.values()) {
    const share = a.days / totalDays;
    if (a.days >= minDays && share >= minShare && (!best || a.days > best.days)) {
      best = { genre: a.genre, days: a.days, share };
    }
  }
  return best;
}

function queueByGenre(books: Book[]): Map<string, Book[]> {
  const out = new Map<string, Book[]>();
  for (const b of sortQueue(books.filter((x) => x.status === 'Quero ler'))) {
    const g = normalizeGenre(b.genero) || SEM_GENERO;
    const arr = out.get(g);
    if (arr) arr.push(b);
    else out.set(g, [b]);
  }
  return out;
}

/**
 * "Para variar": livros de Quero ler em gêneros != do dominante,
 * priorizando os menos lidos nos últimos 90 dias; a fila manual desempata.
 */
export function varietyQueue(
  books: Book[],
  diary: DiaryEntry[],
  refDate: number,
  excludeGenre?: string | null
): Book[] {
  const exclude = excludeGenre ?? detectConcentration(books, diary, refDate)?.genre ?? null;
  const activity = genreActivity(books, diary, refDate, 90);
  const groups = queueByGenre(books);

  return [...groups.entries()]
    .filter(([g]) => g !== SEM_GENERO && g !== exclude)
    .sort(([ga], [gb]) => {
      const da = activity.get(ga)?.days ?? 0;
      const db = activity.get(gb)?.days ?? 0;
      return da - db || ga.localeCompare(gb, 'pt');
    })
    .flatMap(([, items]) => items);
}

/**
 * "Parecidos": livros de Quero ler do mesmo gênero do selecionado (ou da
 * última leitura, sem seleção); sem gênero/histórico, a ordem da fila.
 * Nunca devolve o próprio livro selecionado.
 */
export function similarQueue(
  selected: Book | null,
  books: Book[],
  diary: DiaryEntry[]
): Book[] {
  const queue = sortQueue(books.filter((b) => b.status === 'Quero ler'));
  const target =
    normalizeGenre(selected?.genero ?? null) ?? lastReadGenre(books, diary);
  return queue.filter(
    (b) => b.id !== selected?.id && (!target || normalizeGenre(b.genero) === target)
  );
}

/**
 * Ordem visual da fila "Quero ler": posições manuais (filaPosicao) primeiro,
 * depois afinidade com a última leitura, desempate estável pela fila.
 * Não regrava filaPosicao — só ordena para exibição.
 */
export function orderedQueue(books: Book[], lastGenre: string | null): Book[] {
  const queue = sortQueue(books.filter((b) => b.status === 'Quero ler'));
  const manual = queue.filter((b) => typeof b.filaPosicao === 'number');
  const rest = queue.filter((b) => typeof b.filaPosicao !== 'number');
  if (!lastGenre) return [...manual, ...rest];
  const affinity = rest.filter((b) => normalizeGenre(b.genero) === lastGenre);
  const others = rest.filter((b) => normalizeGenre(b.genero) !== lastGenre);
  return [...manual, ...affinity, ...others];
}

export interface Recommendation {
  book: Book;
  reason: string;
}

/**
 * "Sua próxima leitura": até `limit` livros de Quero ler com justificativa.
 * Topo manual > afinidade com última leitura > resto da fila; em caso de
 * concentração prolongada, reserva um lugar para "Para variar".
 */
export function nextRecommendations(
  books: Book[],
  diary: DiaryEntry[],
  refDate: number,
  limit = 3,
  choices: SagaChoice[] = []
): Recommendation[] {
  const last = lastReadGenre(books, diary);
  // Sagas recusadas saem do pool; volumes posteriores ao "Não" ficam de fora
  const eligible = eligibleQueue(books, choices);
  let ordered = orderedQueue(eligible, last);

  // "Quer variar de gênero?" decide a rota depois de recusar uma saga:
  // Sim → outro gênero; Não → mesmo gênero fora da saga; null → rota normal
  const refusal = latestRefusalChoice(choices);
  const refBook = refusal ? books.find((b) => b.id === refusal.bookId) : null;
  if (refBook) {
    const { mode, genre } = routeAfterRefusal(choices, refBook);
    ordered = filterByMode(ordered, mode, genre);
  }

  // "Sim" para continuar entra primeiro mesmo sobre fila manual — a
  // preferência explícita vence sem regravar filaPosicao
  const sagaFirst = continueSagaSuggestions(books, choices);
  const taken = new Set(sagaFirst.map((s) => s.book.id));

  const recs: Recommendation[] = [
    ...sagaFirst,
    ...ordered
      .filter((b) => !taken.has(b.id))
      .map((book) => ({
        book,
        reason:
          typeof book.filaPosicao === 'number'
            ? 'Está no topo da sua fila'
            : last && normalizeGenre(book.genero) === last
              ? `Você leu ${last} recentemente`
              : 'Próximo da sua fila',
      })),
  ].slice(0, limit);

  const concentrated = detectConcentration(books, diary, refDate);
  if (concentrated) {
    const candidate = varietyQueue(eligible, diary, refDate, concentrated.genre).find(
      (b) => !recs.some((r) => r.book.id === b.id)
    );
    if (candidate) {
      const rec: Recommendation = {
        book: candidate,
        reason: `Para variar: ${normalizeGenre(candidate.genero) ?? 'outro gênero'} ainda pouco lido`,
      };
      if (recs.length < limit) recs.push(rec);
      else recs[recs.length - 1] = rec;
    }
  }
  return recs;
}

/** Resumo discreto e explicável do perfil recente (nada persistido). */
export function readingProfile(
  books: Book[],
  diary: DiaryEntry[],
  refDate: number
): ReadingProfile {
  const activity30 = genreActivity(books, diary, refDate, 30);
  const activity90 = genreActivity(books, diary, refDate, 90);
  const days90 = new Map([...activity90.values()].map((a) => [a.genre, a.days]));
  return {
    lastGenre: lastReadGenre(books, diary),
    activity30,
    days90,
    concentratedGenre: detectConcentration(books, diary, refDate)?.genre ?? null,
  };
}

/**
 * Reordena as faixas de gênero de uma seção por atividade recente
 * (dias desc, páginas desc, nome pt-BR). "Sem gênero" sempre por último.
 */
export function orderGenreGroups(
  groups: ShelfGenreGroup[],
  activity: Map<string, GenreActivity>
): ShelfGenreGroup[] {
  return [...groups].sort((a, b) => {
    if (a.genre === SEM_GENERO) return 1;
    if (b.genre === SEM_GENERO) return -1;
    const aa = activity.get(a.genre);
    const bb = activity.get(b.genre);
    return (
      (bb?.days ?? 0) - (aa?.days ?? 0) ||
      (bb?.pages ?? 0) - (aa?.pages ?? 0) ||
      a.genre.localeCompare(b.genre, 'pt')
    );
  });
}
