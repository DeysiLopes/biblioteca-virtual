import { describe, it, expect, vi } from 'vitest';
import {
  startDictation,
  pushResult,
  stopDictation,
  committedText,
  displayText,
  applySuggestion,
  createGrammarSession,
  type GrammarChecker,
  type GrammarSuggestion,
} from '../core/business/dictation';

const sug = (over: Partial<GrammarSuggestion>): GrammarSuggestion => ({
  offset: 0,
  length: 3,
  original: 'ele',
  replacement: 'Ele',
  reason: 'Maiúscula inicial',
  ...over,
});

describe('ditado — acúmulo de trechos', () => {
  it('resultado final entra uma vez; parcial nunca compromete', () => {
    let s = startDictation('texto base');
    s = pushResult(s, { index: 0, text: 'primeiro tre', final: false });
    expect(displayText(s)).toBe('texto base primeiro tre');
    expect(committedText(s)).toBe('texto base');

    s = pushResult(s, { index: 0, text: 'primeiro trecho', final: true });
    expect(committedText(s)).toBe('texto base primeiro trecho');
    expect(s.interim).toBe('');

    // mesmo index de novo — não duplica
    s = pushResult(s, { index: 0, text: 'primeiro trecho', final: true });
    expect(committedText(s)).toBe('texto base primeiro trecho');

    s = pushResult(s, { index: 1, text: 'segundo', final: true });
    expect(committedText(s)).toBe('texto base primeiro trecho segundo');
  });

  it('stop limpa parcial e marca listening=false', () => {
    let s = startDictation('');
    s = pushResult(s, { index: 0, text: 'algo', final: false });
    s = stopDictation(s);
    expect(s.listening).toBe(false);
    expect(s.interim).toBe('');
    expect(committedText(s)).toBe('');
  });
});

describe('applySuggestion', () => {
  it('aplica só se o intervalo ainda corresponder ao original', () => {
    const s = sug({ offset: 0, length: 3, original: 'ele', replacement: 'Ele' });
    expect(applySuggestion('ele foi embora', s)).toBe('Ele foi embora');
    // texto mudou — intervalo não bate mais
    expect(applySuggestion('Ele foi embora', s)).toBeNull();
    expect(applySuggestion('x ele foi', { ...s, offset: 2 })).toBe('x Ele foi');
  });
});

describe('sessão de gramática', () => {
  it('debounce chama o checker uma vez após estabilizar', async () => {
    const checker: GrammarChecker = { check: vi.fn(async () => [sug({})]) };
    const session = createGrammarSession({ checker, debounceMs: 10 });
    const snaps: string[] = [];
    session.subscribe((s) => snaps.push(s.status));

    session.update('ele foi');
    session.update('ele foi embora'); // invalida a anterior
    await new Promise((r) => setTimeout(r, 30));

    expect(checker.check).toHaveBeenCalledTimes(1);
    expect(snaps.at(-1)).toBe('ok');
    session.dispose();
  });

  it('resposta fora de ordem é descartada', async () => {
    let resolve1: (v: GrammarSuggestion[]) => void = () => {};
    const checker: GrammarChecker = {
      check: vi
        .fn()
        .mockImplementationOnce(() => new Promise((r) => { resolve1 = r; }))
        .mockImplementation(async () => []),
    };
    const session = createGrammarSession({ checker, debounceMs: 5 });
    let last: GrammarSuggestion[] = [];
    session.subscribe((s) => { last = s.suggestions; });

    session.update('ele foi');
    await new Promise((r) => setTimeout(r, 15));
    session.update('ele foi embora');
    await new Promise((r) => setTimeout(r, 15));

    resolve1([sug({})]); // resposta atrasada da revisão 1
    await new Promise((r) => setTimeout(r, 5));
    expect(last).toEqual([]); // vale a revisão 2
    session.dispose();
  });

  it('falha do checker pausa e marca indisponível — sem outro provedor', async () => {
    const checker: GrammarChecker = { check: vi.fn(async () => { throw new Error('down'); }) };
    const session = createGrammarSession({ checker, debounceMs: 5, pauseMs: 60_000 });
    let status = '';
    session.subscribe((s) => { status = s.status; });

    session.update('texto');
    await new Promise((r) => setTimeout(r, 15));
    expect(status).toBe('unavailable');

    // nova tentativa dentro da pausa nem consulta
    session.update('texto 2');
    await new Promise((r) => setTimeout(r, 15));
    expect(checker.check).toHaveBeenCalledTimes(1);
    session.dispose();
  });

  it('sem checker configurado nasce indisponível', () => {
    const session = createGrammarSession({ checker: null });
    let status = '';
    session.subscribe((s) => { status = s.status; });
    expect(status).toBe('unavailable');
    session.dispose();
  });

  it('apply remove a sugestão usada e revalida as demais', async () => {
    const s1 = sug({ offset: 0, length: 3, original: 'ele', replacement: 'Ele' });
    const s2 = sug({ offset: 4, length: 3, original: 'foi', replacement: 'fora' });
    const checker: GrammarChecker = { check: vi.fn(async () => [s1, s2]) };
    const session = createGrammarSession({ checker, debounceMs: 5 });
    let last: GrammarSuggestion[] = [];
    session.subscribe((s) => { last = s.suggestions; });

    session.update('ele foi');
    await new Promise((r) => setTimeout(r, 15));
    expect(last).toHaveLength(2);

    const next = session.apply(s1, 'ele foi');
    expect(next).toBe('Ele foi');
    expect(last).toHaveLength(1); // s2 continua válida
    // aplicar de novo no texto já corrigido: recusa
    expect(session.apply(s1, next!)).toBeNull();
    session.dispose();
  });
});
