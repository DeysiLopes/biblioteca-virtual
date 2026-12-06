import { describe, expect, it } from 'vitest';
import { canonicalGenre, isGarbageGenre, normalizeGenre } from '../core/business/genres';

describe('canonicalGenre — subjects das APIs → gênero canônico pt-BR', () => {
  it('mapeia categorias comuns para pt-BR', () => {
    expect(canonicalGenre(['Fiction'])).toBe('Ficção');
    expect(canonicalGenre(['Fantasy'])).toBe('Fantasia');
    expect(canonicalGenre(['Science Fiction'])).toBe('Ficção científica');
    expect(canonicalGenre(['Mystery'])).toBe('Mistério');
    expect(canonicalGenre(['Horror'])).toBe('Terror');
    expect(canonicalGenre(['Thriller/Suspense'])).toBe('Suspense');
    expect(canonicalGenre(['Biography/Memoir'])).toBe('Biografia');
    expect(canonicalGenre(['Poetry'])).toBe('Poesia');
    expect(canonicalGenre(['Politics/Society'])).toBe('Política e sociedade');
  });

  it('pega o primeiro subject válido da lista', () => {
    expect(canonicalGenre(['franchise:Red Rising', 'Fantasy', 'Fiction'])).toBe('Fantasia');
  });

  it('subjects compostos mapeiam pelo conteúdo', () => {
    expect(canonicalGenre(['Fiction, fantasy, epic'])).toBe('Fantasia');
    expect(canonicalGenre(['Fiction, suspense'])).toBe('Suspense');
    expect(canonicalGenre(['Romantisia'])).toBe('Fantasia'); // subgênero romantasy
  });

  it('rejeita subjects que não são gênero (edição/franquia/lista/tópico)', () => {
    expect(canonicalGenre(['franchise:Red Rising'])).toBeUndefined();
    expect(canonicalGenre(['series:Hierarchy'])).toBeUndefined();
    expect(canonicalGenre(['New York Times bestseller'])).toBeUndefined();
    expect(canonicalGenre(['Revenge'])).toBeUndefined();
    expect(canonicalGenre(['Civilians in war'])).toBeUndefined();
    expect(canonicalGenre([])).toBeUndefined();
    expect(canonicalGenre(undefined)).toBeUndefined();
    expect(canonicalGenre([null, undefined])).toBeUndefined();
  });
});

describe('normalizeGenre — limpeza de dados antigos', () => {
  it('converte gênero cru em canônico', () => {
    expect(normalizeGenre('Fantasy')).toBe('Fantasia');
    expect(normalizeGenre('Literary Fiction')).toBe('Literatura');
  });

  it('limpa subjects que nunca foram gênero', () => {
    expect(normalizeGenre('franchise:Red Rising')).toBeNull();
    expect(normalizeGenre('New York Times bestseller')).toBeNull();
    expect(normalizeGenre('Race relations')).toBeNull();
    expect(normalizeGenre('Revenge')).toBeNull();
  });

  it('mantém o que já está canônico e preserva vazio', () => {
    expect(normalizeGenre('Romance')).toBe('Romance');
    expect(normalizeGenre(null)).toBeNull();
    expect(normalizeGenre(undefined)).toBeNull();
  });
});

describe('isGarbageGenre', () => {
  it('reconhece subjects que não são gênero', () => {
    expect(isGarbageGenre('series:Hierarchy')).toBe(true);
    expect(isGarbageGenre('Civilians in war')).toBe(true);
    expect(isGarbageGenre('Political corruption')).toBe(false); // mapeia → Política e sociedade
    expect(isGarbageGenre('Fantasia')).toBe(false);
    expect(isGarbageGenre(null)).toBe(false);
  });
});

describe('titlesMatch — conectivos localizados', () => {
  it('"and" ≡ "&" em título inglês', async () => {
    const { titlesMatch } = await import('../core/business/open-library');
    expect(titlesMatch('Jonathan Strange and Mr Norrell', 'Jonathan Strange & Mr. Norrell')).toBe(true);
    expect(titlesMatch('A República do Dragão', 'A República do Dragão')).toBe(true);
    expect(titlesMatch('Empire of the Vampire', 'Empire of Vampire')).toBe(true);
    expect(titlesMatch('Dom Casmurro', 'O Alienista')).toBe(false);
    expect(titlesMatch('X', 'Jonathan Strange and Mr Norrell')).toBe(false);
  });
});
