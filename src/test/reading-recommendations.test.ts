import { describe, it, expect } from 'vitest';
import { Book } from '../core/models/book';
import { DiaryEntry } from '../core/models/diary';
import {
  genreActivity,
  lastReadGenre,
  detectConcentration,
  varietyQueue,
  similarQueue,
  orderedQueue,
  nextRecommendations,
  orderGenreGroups,
} from '../core/business/reading-recommendations';
import { SEM_GENERO } from '../core/business/shelf-groups';

const DAY = 86_400_000;
const NOW = Date.UTC(2025, 11, 10, 12);

const book = (over: Partial<Book>): Book => ({
  id: Math.random().toString(36).slice(2),
  title: 'Livro',
  author: 'Autor',
  status: 'Quero ler',
  genero: null,
  paginasLidas: 100, // budget: livro com 0 págs não contribui pro diário
  readingEpoch: 0,
  ...over,
});

const entry = (bookId: string, daysAgo: number, pages = 10, epoch = 0): DiaryEntry => ({
  id: Math.random().toString(36).slice(2),
  bookId,
  date: new Date(NOW - daysAgo * DAY).toISOString().slice(0, 10),
  pages,
  ts: NOW - daysAgo * DAY,
  readingEpoch: epoch,
});

describe('genreActivity', () => {
  it('conta dias distintos por gênero e ignora registros fora da janela', () => {
    const b1 = book({ genero: 'Fantasia' });
    const b2 = book({ genero: 'Suspense' });
    const books = [b1, b2];
    const diary = [
      entry(b1.id, 1), entry(b1.id, 1), // mesmo dia conta 1
      entry(b1.id, 3),
      entry(b2.id, 5),
      entry(b1.id, 45), // fora da janela de 30d
    ];
    const a = genreActivity(books, diary, NOW, 30);
    expect(a.get('Fantasia')?.days).toBe(2);
    expect(a.get('Suspense')?.days).toBe(1);
  });

  it('ignora livros excluídos, epoch antigo e livro sem gênero', () => {
    const gone = book({ genero: 'Fantasia' });
    const oldEpoch = book({ genero: 'Suspense', readingEpoch: 1 });
    const noGenre = book({});
    const books = [oldEpoch, noGenre]; // 'gone' não está em books
    const diary = [
      entry(gone.id, 1),
      entry(oldEpoch.id, 1, 10, 0), // epoch 0 != epoch atual 1
      entry(noGenre.id, 1),
    ];
    expect(genreActivity(books, diary, NOW, 30).size).toBe(0);
  });
});

describe('lastReadGenre', () => {
  it('devolve o gênero do registro válido mais recente', () => {
    const b1 = book({ genero: 'Fantasia' });
    const b2 = book({ genero: 'Terror' });
    expect(
      lastReadGenre([b1, b2], [entry(b1.id, 10), entry(b2.id, 2)])
    ).toBe('Terror');
  });
  it('null sem diário ou sem gênero confiável', () => {
    const b = book({});
    expect(lastReadGenre([b], [])).toBeNull();
    expect(lastReadGenre([b], [entry(b.id, 1)])).toBeNull();
  });
});

describe('detectConcentration', () => {
  it('dispara com >=14 dias distintos e >=70% dos dias lidos', () => {
    const b = book({ genero: 'Fantasia', paginasLidas: 300 });
    const outro = book({ genero: 'Terror' });
    const diary = [
      ...Array.from({ length: 14 }, (_, i) => entry(b.id, i + 1)),
      entry(outro.id, 20), // 15 dias lidos, 14 de Fantasia = 93%
    ];
    const c = detectConcentration([b, outro], diary, NOW);
    expect(c?.genre).toBe('Fantasia');
    expect(c?.share).toBeCloseTo(14 / 15);
  });
  it('não dispara abaixo dos limites', () => {
    const b = book({ genero: 'Fantasia', paginasLidas: 300 });
    const outro = book({ genero: 'Terror', paginasLidas: 200 });
    // 14 dias mas <70% dos dias lidos
    const diaryShare = [
      ...Array.from({ length: 14 }, (_, i) => entry(b.id, i + 1)),
      ...Array.from({ length: 10 }, (_, i) => entry(outro.id, i + 15)),
    ];
    expect(detectConcentration([b, outro], diaryShare, NOW)).toBeNull();
    // 100% mas <14 dias
    const diaryDays = Array.from({ length: 10 }, (_, i) => entry(b.id, i + 1));
    expect(detectConcentration([b], diaryDays, NOW)).toBeNull();
  });
});

describe('fila ordenada e sugestões', () => {
  const manual = book({ title: 'Manual', filaPosicao: 0, genero: 'Terror' });
  const fan = book({ title: 'Fan1', genero: 'Fantasia' });
  const fan2 = book({ title: 'Fan2', genero: 'Fantasia' });
  const suspense = book({ title: 'Sus', genero: 'Suspense' });

  it('orderedQueue: manual primeiro, depois afinidade, desempate pela fila', () => {
    const lido = book({ genero: 'Fantasia', status: 'Lido', paginasLidas: 100 });
    // última leitura: Fantasia
    const ordered = orderedQueue([suspense, fan2, manual, fan], 'Fantasia');
    // manual primeiro; depois afinidade Fantasia na ordem estável da fila (Fan2, Fan1); resto por último
    expect(ordered.map((b) => b.title)).toEqual(['Manual', 'Fan2', 'Fan1', 'Sus']);
    expect(lido.status).toBe('Lido'); // livro de outro status nunca entra
  });

  it('similarQueue: mesmo gênero do selecionado, nunca o próprio', () => {
    const sugs = similarQueue(fan, [fan, fan2, suspense, manual], []);
    expect(sugs.map((b) => b.title)).toEqual(['Fan2']);
  });

  it('similarQueue sem gênero/histórico: ordem da fila sem o selecionado', () => {
    const a = book({ title: 'A', filaPosicao: 0 });
    const b = book({ title: 'B' });
    const sugs = similarQueue(a, [a, b], []);
    expect(sugs.map((x) => x.title)).toEqual(['B']);
  });

  it('varietyQueue: gêneros menos lidos primeiro, exclui o dominante', () => {
    const dominant = book({ genero: 'Fantasia', status: 'Lido', paginasLidas: 50 });
    const qFan = book({ title: 'QFan', genero: 'Fantasia' });
    const qHist = book({ title: 'QHist', genero: 'História' });
    const qTer = book({ title: 'QTer', genero: 'Terror' });
    const books = [dominant, qFan, qHist, qTer];
    // Fantasia muito lido, Terror lido 2 dias, História 0 dias → História primeiro
    const diary = [
      ...Array.from({ length: 5 }, (_, i) => entry(dominant.id, i + 1)),
      ...Array.from({ length: 2 }, (_, i) => entry(qTer.id, i + 40)),
    ];
    const v = varietyQueue(books, diary, NOW, 'Fantasia');
    expect(v.map((b) => b.title)).toEqual(['QHist', 'QTer']);
    expect(v).not.toContain(qFan);
  });

  it('nextRecommendations: topo manual + afinidade + para variar na concentração', () => {
    const lido = book({ genero: 'Fantasia', status: 'Lido', paginasLidas: 500 });
    const manual = book({ title: 'M', filaPosicao: 0, genero: 'Terror' });
    const fan = book({ title: 'F', genero: 'Fantasia' });
    const hist = book({ title: 'H', genero: 'História' });
    const hist2 = book({ title: 'H2', genero: 'História' });
    const books = [lido, manual, fan, hist, hist2];
    const diary = Array.from({ length: 14 }, (_, i) => entry(lido.id, i + 1));
    const recs = nextRecommendations(books, diary, NOW);
    expect(recs[0].book.title).toBe('M');
    expect(recs[0].reason).toContain('topo');
    expect(recs[1].book.title).toBe('F');
    expect(recs[1].reason).toContain('Fantasia');
    // concentração em Fantasia: o último lugar vai pra "Para variar" (H2 —
    // primeiro elegível que ainda não aparece nas recomendações)
    expect(recs[2].book.title).toBe('H2');
    expect(recs[2].reason).toContain('Para variar');
    expect(recs.length).toBe(3);
  });
});

describe('orderGenreGroups', () => {
  it('gêneros mais lidos primeiro, "Sem gênero" por último', () => {
    const groups = [
      { genre: SEM_GENERO, books: [book({})] },
      { genre: 'Terror', books: [book({})] },
      { genre: 'Fantasia', books: [book({})] },
    ];
    const activity = new Map([
      ['Fantasia', { genre: 'Fantasia', days: 5, pages: 100 }],
      ['Terror', { genre: 'Terror', days: 2, pages: 40 }],
    ]);
    const ordered = orderGenreGroups(groups, activity);
    expect(ordered.map((g) => g.genre)).toEqual(['Fantasia', 'Terror', SEM_GENERO]);
  });
});
