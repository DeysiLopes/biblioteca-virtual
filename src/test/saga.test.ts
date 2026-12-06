import { describe, it, expect } from 'vitest';
import { Book } from '../core/models/book';
import { SagaChoice } from '../core/models/user-data';
import {
  sagaIdOf,
  applySagaName,
  volumesOf,
  nextVolume,
  prevVolume,
  latestSagaChoice,
  mergeSagaChoices,
  answerSaga,
  refusedCutoff,
  eligibleQueue,
  continueSagaSuggestions,
  latestRefusalChoice,
  routeAfterRefusal,
  filterByMode,
} from '../core/business/saga';
import { nextRecommendations } from '../core/business/reading-recommendations';

let seq = 0;
function bk(partial: Partial<Book>): Book {
  seq += 1;
  return {
    id: `b${seq}`,
    title: `Livro ${seq}`,
    author: 'Autor',
    status: 'Quero ler',
    genero: 'Fantasia',
    ...partial,
  };
}

const sagaBook = (id: string, ordem: number, partial: Partial<Book> = {}) =>
  bk({
    id,
    title: `Vol${ordem}`,
    serieNome: 'A Saga',
    serieId: 'a-saga',
    serieOrdem: ordem,
    serieTipo: 'principal',
    ...partial,
  });

const choice = (partial: Partial<SagaChoice>): SagaChoice => ({
  sagaId: 'a-saga',
  bookId: 'x',
  continueSaga: null,
  varyGenre: null,
  updatedAt: 1000,
  ...partial,
});

describe('saga — identidade', () => {
  it('sagaIdOf normaliza nome (acento, caixa, espaços)', () => {
    expect(sagaIdOf('Crônicas de Gelo')).toBe('cronicas-de-gelo');
    expect(sagaIdOf('  Mistborn  ')).toBe('mistborn');
    expect(sagaIdOf('')).toBeNull();
    expect(sagaIdOf(null)).toBeNull();
  });

  it('applySagaName preenche serieId/tipo padrão e limpa sem nome', () => {
    const b = bk({});
    const withSaga = applySagaName(b, 'Mistborn');
    expect(withSaga.serieId).toBe('mistborn');
    expect(withSaga.serieTipo).toBe('principal');
    const cleared = applySagaName({ ...withSaga, serieOrdem: 3 }, '');
    expect(cleared.serieId).toBeNull();
    expect(cleared.serieOrdem).toBeNull();
    expect(cleared.serieTipo).toBeNull();
  });
});

describe('saga — volumes', () => {
  it('volumesOf ordena por serieOrdem (decimal no meio)', () => {
    const v3 = sagaBook('v3', 3);
    const v1 = sagaBook('v1', 1);
    const v25 = sagaBook('v25', 2.5, { serieTipo: 'extra' });
    const v2 = sagaBook('v2', 2);
    expect(volumesOf([v3, v1, v25, v2], 'a-saga').map((b) => b.serieOrdem)).toEqual([
      1, 2, 2.5, 3,
    ]);
  });

  it('nextVolume acha o próximo principal e pula extras', () => {
    const v1 = sagaBook('v1', 1);
    const v15 = sagaBook('v15', 1.5, { serieTipo: 'extra' });
    const v2 = sagaBook('v2', 2);
    const v3 = sagaBook('v3', 3);
    expect(nextVolume(v1, [v1, v15, v2, v3])?.id).toBe('v2');
    expect(nextVolume(v3, [v1, v15, v2, v3])).toBeNull();
  });

  it('nextVolume exige serieId e ordem', () => {
    const sem = bk({ serieNome: 'X', serieId: null });
    expect(nextVolume(sem, [sem])).toBeNull();
    const semOrdem = sagaBook('s', 1, { serieOrdem: null });
    expect(nextVolume(semOrdem, [semOrdem, sagaBook('s2', 2)])).toBeNull();
  });

  it('prevVolume acha o anterior mais próximo (extra 2.5 conta)', () => {
    const v1 = sagaBook('v1', 1);
    const v25 = sagaBook('v25', 2.5, { serieTipo: 'extra' });
    const v2 = sagaBook('v2', 2);
    const v3 = sagaBook('v3', 3);
    expect(prevVolume(v3, [v1, v25, v2, v3])?.id).toBe('v25');
    expect(prevVolume(v2, [v1, v25, v2, v3])?.id).toBe('v1');
    expect(prevVolume(v1, [v1, v25, v2, v3])).toBeNull();
  });

  it('prevVolume exige serieId e ordem', () => {
    const sem = bk({ serieNome: 'X', serieId: null });
    expect(prevVolume(sem, [sem])).toBeNull();
    const semOrdem = sagaBook('s', 1, { serieOrdem: null });
    expect(prevVolume(semOrdem, [semOrdem, sagaBook('s0', 0)])).toBeNull();
  });
});

describe('saga — respostas', () => {
  it('answerSaga grava por saga+livro+epoch e atualiza a mesma chave', () => {
    let c = answerSaga([], { sagaId: 'a-saga', bookId: 'b1', epoch: 1, continueSaga: 1 }, 100);
    expect(c).toHaveLength(1);
    expect(c[0].continueSaga).toBe(1);
    c = answerSaga(c, { sagaId: 'a-saga', bookId: 'b1', epoch: 1, continueSaga: 0 }, 200);
    expect(c).toHaveLength(1);
    expect(c[0].continueSaga).toBe(0);
    expect(c[0].updatedAt).toBe(200);
  });

  it('answerSaga: null = sem resposta (terceiro estado, não "Não")', () => {
    const c = answerSaga(
      [],
      { sagaId: 'a', bookId: 'b', continueSaga: null, varyGenre: null },
      100
    );
    expect(c[0].continueSaga).toBeNull();
    expect(c[0].varyGenre).toBeNull();
  });

  it('latestSagaChoice: resposta mais recente cancela a antiga (não gostei no vol 2)', () => {
    const c = [
      choice({ bookId: 'v1', continueSaga: 1, updatedAt: 100 }),
      choice({ bookId: 'v2', continueSaga: 0, updatedAt: 200 }),
    ];
    expect(latestSagaChoice(c, 'a-saga')?.continueSaga).toBe(0);
    expect(latestSagaChoice(c, 'a-saga', 'v1')?.continueSaga).toBe(1);
  });

  it('mergeSagaChoices une aparelhos por chave, mais novo vence', () => {
    const local = [choice({ bookId: 'b', continueSaga: 1, updatedAt: 100 })];
    const remote = [choice({ bookId: 'b', continueSaga: 0, updatedAt: 300 })];
    const merged = mergeSagaChoices(local, remote);
    expect(merged).toHaveLength(1);
    expect(merged[0].continueSaga).toBe(0);
  });
});

describe('saga — elegibilidade e rotas', () => {
  it('"Não" no vol 1 exclui o volume da decisão e os posteriores', () => {
    const v1 = sagaBook('v1', 1);
    const v2 = sagaBook('v2', 2);
    const v3 = sagaBook('v3', 3);
    const avulso = bk({ id: 'x' });
    const choices = [choice({ bookId: 'v1', continueSaga: 0, updatedAt: 100 })];
    const ids = eligibleQueue([v1, v2, v3, avulso], choices).map((b) => b.id);
    expect(ids).toEqual(['x']); // a pergunta é no Quero ler: "Não" tira o vol 1 também
  });

  it('"Não" no vol 2 mantém vol 1, exclui vol 2 e 3', () => {
    const v1 = sagaBook('v1', 1);
    const v2 = sagaBook('v2', 2);
    const v3 = sagaBook('v3', 3);
    const choices = [choice({ bookId: 'v2', continueSaga: 0, updatedAt: 100 })];
    const ids = eligibleQueue([v1, v2, v3], choices).map((b) => b.id);
    expect(ids).toEqual(['v1']);
  });

  it('voltar atrás (Sim depois do Não) reabilita a saga', () => {
    const v2 = sagaBook('v2', 2);
    const v3 = sagaBook('v3', 3);
    const choices = [
      choice({ bookId: 'v2', continueSaga: 0, updatedAt: 100 }),
      choice({ bookId: 'v2', continueSaga: 1, updatedAt: 200 }),
    ];
    const ids = eligibleQueue([v2, v3], choices).map((b) => b.id);
    expect(ids).toEqual(['v2', 'v3']);
    expect(refusedCutoff(choices, [v2, v3], 'a-saga')).toBeNull();
  });

  it('Sim p/ continuar sugere o próximo volume em Quero ler com motivo', () => {
    const v1 = sagaBook('v1', 1, { status: 'Lido' });
    const v2 = sagaBook('v2', 2, { filaPosicao: 5 });
    const v3 = sagaBook('v3', 3);
    const choices = [choice({ bookId: 'v1', continueSaga: 1, updatedAt: 100 })];
    const sug = continueSagaSuggestions([v1, v2, v3], choices);
    expect(sug).toHaveLength(1);
    expect(sug[0].book.id).toBe('v2'); // vol 2, não o 3
    expect(sug[0].reason).toBe('Continuar A Saga: volume 2');
  });

  it('"Sim" respondido no próprio livro Quero ler sugere ele mesmo', () => {
    const v1 = sagaBook('v1', 1, { status: 'Lido' });
    const v2 = sagaBook('v2', 2);
    const v3 = sagaBook('v3', 3);
    const choices = [choice({ bookId: 'v2', continueSaga: 1, updatedAt: 100 })];
    const sug = continueSagaSuggestions([v1, v2, v3], choices);
    expect(sug).toHaveLength(1);
    expect(sug[0].book.id).toBe('v2'); // ele mesmo, não o vol 3
    expect(sug[0].reason).toBe('Continuar A Saga: volume 2');
  });

  it('Sim p/ continuar não sugere volume que não está em Quero ler', () => {
    const v1 = sagaBook('v1', 1, { status: 'Lido' });
    const v2 = sagaBook('v2', 2, { status: 'Lendo' });
    const choices = [choice({ bookId: 'v1', continueSaga: 1, updatedAt: 100 })];
    expect(continueSagaSuggestions([v1, v2], choices)).toHaveLength(0);
  });

  it('rota pós-recusa: vary=1 → outro gênero; vary=0 → mesmo gênero', () => {
    const ref = sagaBook('v1', 1, { genero: 'Fantasia' });
    const vary = [choice({ bookId: 'v1', continueSaga: 0, varyGenre: 1, updatedAt: 100 })];
    const same = [choice({ bookId: 'v1', continueSaga: 0, varyGenre: 0, updatedAt: 100 })];
    const adiada = [choice({ bookId: 'v1', continueSaga: 0, varyGenre: null, updatedAt: 100 })];
    expect(routeAfterRefusal(vary, ref).mode).toBe('vary');
    expect(routeAfterRefusal(same, ref).mode).toBe('same');
    expect(routeAfterRefusal(adiada, ref).mode).toBe('none');
    expect(latestRefusalChoice(vary)?.varyGenre).toBe(1);
  });

  it('filterByMode filtra por gênero do livro de referência', () => {
    const fant = bk({ id: 'f', genero: 'Fantasia' });
    const hist = bk({ id: 'h', genero: 'História' });
    expect(filterByMode([fant, hist], 'vary', 'Fantasia').map((b) => b.id)).toEqual(['h']);
    expect(filterByMode([fant, hist], 'same', 'Fantasia').map((b) => b.id)).toEqual(['f']);
    expect(filterByMode([fant, hist], 'none', 'Fantasia')).toHaveLength(2);
  });
});

describe('nextRecommendations com respostas de saga', () => {
  it('"Sim" para continuar entra primeiro, acima da fila manual', () => {
    const v1 = sagaBook('v1', 1, { status: 'Lido' });
    const v2 = sagaBook('v2', 2);
    const fixado = bk({ id: 'top', filaPosicao: 0 });
    const choices = [choice({ bookId: 'v1', continueSaga: 1, updatedAt: 100 })];
    const recs = nextRecommendations([v1, v2, fixado], [], Date.now(), 3, choices);
    expect(recs[0].book.id).toBe('v2');
    expect(recs[0].reason).toContain('Continuar');
    expect(fixado.filaPosicao).toBe(0); // fila manual intacta
  });

  it('"Não" tira os próximos volumes das indicações', () => {
    const v1 = sagaBook('v1', 1, { status: 'Lido' });
    const v2 = sagaBook('v2', 2);
    const v3 = sagaBook('v3', 3);
    const avulso = bk({ id: 'x', filaPosicao: 0 });
    const choices = [choice({ bookId: 'v1', continueSaga: 0, updatedAt: 100 })];
    const ids = nextRecommendations([v1, v2, v3, avulso], [], Date.now(), 3, choices).map(
      (r) => r.book.id
    );
    expect(ids).not.toContain('v2');
    expect(ids).not.toContain('v3');
    expect(ids).toContain('x');
  });

  it('"Não" + "Quer variar? Sim" prioriza outro gênero', () => {
    const v1 = sagaBook('v1', 1, { status: 'Lido', genero: 'Fantasia' });
    const v2 = sagaBook('v2', 2);
    const fant = bk({ id: 'f', genero: 'Fantasia' });
    const hist = bk({ id: 'h', genero: 'História' });
    const choices = [
      choice({ bookId: 'v1', continueSaga: 0, varyGenre: 1, updatedAt: 100 }),
    ];
    const ids = nextRecommendations([v1, v2, fant, hist], [], Date.now(), 3, choices).map(
      (r) => r.book.id
    );
    expect(ids).toContain('h');
    expect(ids).not.toContain('f');
    expect(ids).not.toContain('v2');
  });

  it('"Não" + "Quer variar? Não" sugere mesmo gênero fora da saga', () => {
    const v1 = sagaBook('v1', 1, { status: 'Lido', genero: 'Fantasia' });
    const v2 = sagaBook('v2', 2);
    const fant = bk({ id: 'f', genero: 'Fantasia' });
    const hist = bk({ id: 'h', genero: 'História' });
    const choices = [
      choice({ bookId: 'v1', continueSaga: 0, varyGenre: 0, updatedAt: 100 }),
    ];
    const ids = nextRecommendations([v1, v2, fant, hist], [], Date.now(), 3, choices).map(
      (r) => r.book.id
    );
    expect(ids).toContain('f');
    expect(ids).not.toContain('h');
    expect(ids).not.toContain('v2');
  });

  it('resposta adiada (null) não presume preferência', () => {
    const v1 = sagaBook('v1', 1, { status: 'Lido' });
    const v2 = sagaBook('v2', 2, { filaPosicao: 0 });
    const choices = [choice({ bookId: 'v1', continueSaga: null, updatedAt: 100 })];
    const recs = nextRecommendations([v1, v2], [], Date.now(), 3, choices);
    expect(recs.map((r) => r.book.id)).toEqual(['v2']);
  });
});
