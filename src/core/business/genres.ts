/**
 * Gêneros canônicos do app (pt-BR) + mapeamento dos subjects/categories
 * que as APIs devolvem. O problema que resolve: Open Library devolve
 * *tópicos* ("Political corruption", "franchise:Red Rising", "New York
 * Times bestseller", "Civilians in war") e não gêneros — salvar isso
 * polui o filtro da Estante com lixo em inglês.
 */

/** Subjects que nunca são gênero — franquia, edição, listas, tópicos. */
const NON_GENRE = /:|bestsell|new york times|award|prize|translation|textbook|examination|curricula|study and teaching|in literature/i;

// Ordem importa: padrões específicos antes dos genéricos ("Fiction" no fim).
const GENRE_PATTERNS: [RegExp, string][] = [
  [/fantasy|fantasia|dark fantasy|epic fantasy|romantasy|romantasia|romantisia|sword and sorcery/i, 'Fantasia'],
  [/science.?fiction|sci-?fi|ficção científica|ficcao cientifica|dystopia|space opera|cyberpunk/i, 'Ficção científica'],
  [/horror|terror/i, 'Terror'],
  [/mystery|mistério|misterio|detective|crime|policial|noir/i, 'Mistério'],
  [/thriller|suspense|espionage/i, 'Suspense'],
  [/romance|romantic|love stor|conto de fadas|chick lit/i, 'Romance'],
  [/young adult|jovem adulto|\bya\b|juvenile fiction|juvenil/i, 'Jovem adulto'],
  [/graphic novel|comics|comic book|\bhq\b|mangá|manga|bande dessinée/i, 'HQ e mangá'],
  [/poetry|poesia|poem/i, 'Poesia'],
  [/biograph|memoir|autobiograph|biografia|personal narrative/i, 'Biografia'],
  [/history|história|historia|historical/i, 'História'],
  [/philosoph|filosofia/i, 'Filosofia'],
  [/politic|política|politica|society|sociology|social science|ideolog/i, 'Política e sociedade'],
  [/self.?help|autoajuda|self.?improvement|self.?development/i, 'Autoajuda'],
  [/business|negócios|negocios|economics|economia|management|entrepreneurship/i, 'Negócios'],
  [/religion|religião|spirituality|espiritualidade/i, 'Religião'],
  [/children|infantil|picture book/i, 'Infantil'],
  [/literary|literatura|contemporary fiction/i, 'Literatura'],
  [/fiction|ficção|ficcao|novel|stories|literature/i, 'Ficção'],
  [/nonfiction|non-fiction|não-ficção|nao-ficcao|essay/i, 'Não-ficção'],
];

/**
 * Devolve o gênero canônico pt-BR do primeiro subject/categoria válido,
 * na ordem dada pela API (o primeiro costuma ser o mais relevante).
 * Retorna undefined se nada mapear — melhor vazio que lixo.
 */
export function canonicalGenre(raw: (string | undefined | null)[] | undefined | null): string | undefined {
  if (!raw) return undefined;
  for (const item of raw) {
    if (!item || NON_GENRE.test(item)) continue;
    for (const [pattern, genre] of GENRE_PATTERNS) {
      if (pattern.test(item)) return genre;
    }
  }
  return undefined;
}

/**
 * True quando o valor guardado é lixo de subject (franchise:, bestseller,
 * tópico com ':') que não devia ter entrado como gênero — usado pra
 * limpar dados antigos e liberar reescrita no enriquecimento.
 */
export function isGarbageGenre(genero: string | null | undefined): boolean {
  if (!genero?.trim()) return false;
  if (NON_GENRE.test(genero)) return true;
  // subject cru em inglês que não virou canônico ("Revenge", "Race relations")
  return !GENRE_PATTERNS.some(([p]) => p.test(genero)) && /[a-z]/i.test(genero);
}

/** Normaliza um gênero guardado: canônico se mapear; null se for lixo; senão mantém. */
export function normalizeGenre(genero: string | null | undefined): string | null {
  if (!genero?.trim()) return genero ?? null;
  const mapped = canonicalGenre([genero]);
  if (mapped) return mapped;
  return isGarbageGenre(genero) ? null : genero;
}
