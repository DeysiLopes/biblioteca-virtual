import { describe, it, expect } from 'vitest';
import {
  groupShelfByStatusAndGenre,
  SEM_GENERO,
} from '../core/business/shelf-groups';
import { Book } from '../core/models/book';

const book = (over: Partial<Book>): Book => ({
  id: Math.random().toString(36).slice(2),
  title: 'Livro',
  author: 'Autor',
  status: 'Quero ler',
  ...over,
});

describe('Estante por gênero — agrupamento', () => {
  it('status é o primeiro nível, na ordem fixa Lendo → Quero ler → Lido → Abandonado', () => {
    const books = [
      book({ status: 'Abandonado' }),
      book({ status: 'Lido' }),
      book({ status: 'Quero ler' }),
      book({ status: 'Lendo' }),
    ];
    const sections = groupShelfByStatusAndGenre(books);
    expect(sections.map((s) => s.status)).toEqual([
      'Lendo',
      'Quero ler',
      'Lido',
      'Abandonado',
    ]);
    sections.forEach((s) => expect(s.groups).toHaveLength(1));
  });

  it('"Lendo" e "Abandonado" ficam em faixa única, sem separar por gênero', () => {
    const books = [
      book({ title: 'F', genero: 'Fantasia', status: 'Lendo' }),
      book({ title: 'T', genero: 'Terror', status: 'Lendo' }),
      book({ title: 'S', status: 'Lendo' }), // sem gênero
      book({ title: 'AF', genero: 'Fantasia', status: 'Abandonado' }),
      book({ title: 'AT', genero: 'Terror', status: 'Abandonado' }),
    ];
    const sections = groupShelfByStatusAndGenre(books);
    const lendo = sections.find((s) => s.status === 'Lendo')!;
    const aband = sections.find((s) => s.status === 'Abandonado')!;
    expect(lendo.groups).toHaveLength(1);
    expect(lendo.groups[0].genre).toBe('Todos');
    expect(lendo.groups[0].books.map((b) => b.title)).toEqual(['F', 'T', 'S']);
    expect(aband.groups).toHaveLength(1);
    expect(aband.groups[0].genre).toBe('Todos');
    expect(aband.groups[0].books.map((b) => b.title)).toEqual(['AF', 'AT']);
  });

  it('agrupa por gênero dentro do status, sem misturar status na faixa', () => {
    const books = [
      book({ title: 'F1', genero: 'Fantasia' }),
      book({ title: 'R1', genero: 'Romance' }),
      book({ title: 'F2', genero: 'Fantasia' }),
      book({ title: 'LidoFantasia', genero: 'Fantasia', status: 'Lido' }),
    ];
    const queroLer = groupShelfByStatusAndGenre(books).find(
      (s) => s.status === 'Quero ler'
    )!;
    expect(queroLer.groups.map((g) => g.genre)).toEqual(['Fantasia', 'Romance']);
    expect(
      queroLer.groups.find((g) => g.genre === 'Fantasia')!.books.map((b) => b.title)
    ).toEqual(['F1', 'F2']);
    // livro Lido não aparece na faixa de Quero ler
    expect(
      queroLer.groups.flatMap((g) => g.books).map((b) => b.title)
    ).not.toContain('LidoFantasia');
    // e aparece na seção dele
    const lido = groupShelfByStatusAndGenre(books).find(
      (s) => s.status === 'Lido'
    )!;
    expect(lido.groups[0].books[0].title).toBe('LidoFantasia');
  });

  it('livro sem gênero vai pra faixa própria, sempre por último', () => {
    const books = [
      book({ title: 'Z', genero: 'Terror' }),
      book({ title: 'S1', genero: null }),
      book({ title: 'S2' }),
      book({ title: 'A', genero: 'Suspense' }),
    ];
    const groups = groupShelfByStatusAndGenre(books).find(
      (s) => s.status === 'Quero ler'
    )!.groups;
    expect(groups.map((g) => g.genre)).toEqual([
      'Suspense',
      'Terror',
      SEM_GENERO,
    ]);
    expect(groups.at(-1)!.books.map((b) => b.title).sort()).toEqual(['S1', 'S2']);
  });

  it('em Quero ler, cada faixa preserva a ordem da fila (filaPosicao)', () => {
    const books = [
      book({ title: 'Terceiro', genero: 'Fantasia', filaPosicao: 3 }),
      book({ title: 'Primeiro', genero: 'Fantasia', filaPosicao: 1 }),
      book({ title: 'Segundo', genero: 'Fantasia', filaPosicao: 2 }),
      book({ title: 'SemPosicao', genero: 'Fantasia' }),
    ];
    const fantasia = groupShelfByStatusAndGenre(books)
      .find((s) => s.status === 'Quero ler')!
      .groups.find((g) => g.genre === 'Fantasia')!;
    expect(fantasia.books.map((b) => b.title)).toEqual([
      'Primeiro',
      'Segundo',
      'Terceiro',
      'SemPosicao',
    ]);
  });

  it('filtros de gênero e autor combinam antes do agrupamento', () => {
    const books = [
      book({ title: 'Alvo', genero: 'Fantasia', author: 'Ursula' }),
      book({ title: 'Fora1', genero: 'Romance', author: 'Ursula' }),
      book({ title: 'Fora2', genero: 'Fantasia', author: 'Machado' }),
    ];
    const out = groupShelfByStatusAndGenre(books, {
      genre: 'Fantasia',
      author: 'Ursula',
    });
    const all = out.flatMap((s) => s.groups.flatMap((g) => g.books));
    expect(all.map((b) => b.title)).toEqual(['Alvo']);
  });

  it('gênero com variação normaliza na mesma faixa ("Fantasy" → "Fantasia")', () => {
    const books = [
      book({ title: 'A', genero: 'Fantasia' }),
      book({ title: 'B', genero: 'Fantasy' }),
    ];
    const groups = groupShelfByStatusAndGenre(books).find(
      (s) => s.status === 'Quero ler'
    )!.groups;
    expect(groups).toHaveLength(1);
    expect(groups[0].books.map((b) => b.title).sort()).toEqual(['A', 'B']);
  });

  it('biblioteca vazia → todas as seções sem faixas', () => {
    const out = groupShelfByStatusAndGenre([]);
    expect(out.every((s) => s.groups.length === 0)).toBe(true);
  });
});
