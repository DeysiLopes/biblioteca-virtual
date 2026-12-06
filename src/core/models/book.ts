export type BookStatus = 'Quero ler' | 'Lendo' | 'Lido' | 'Abandonado';

export interface Citacao {
  id: string;
  text: string;
  page: number;
  ts: number;
  updatedAt?: number;
}

export interface DeletedCitacao {
  id: string;
  ts: number;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  status: BookStatus;
  genero?: string | null;
  formato?: string | null;
  idioma?: string | null;
  tipo?: string | null; // e.g. "Estudo", "Lazer"
  paginas?: number | null;
  paginasLidas?: number | null;
  inicio?: string | null; // YYYY-MM-DD
  fim?: string | null;    // YYYY-MM-DD
  nota?: number;
  comentarios?: string;
  resenha?: string;
  resenhaSpoilers?: boolean;
  cover?: string;
  coverFileId?: string; // ID do arquivo da capa em Minha Biblioteca/capas no Drive
  codigo_isbn?: string | null;
  serieId?: string | null;    // identidade estável da saga (slug do nome)
  serieNome?: string | null;  // nome de exibição da saga
  serieOrdem?: number | null; // posição na saga (permite decimal p/ extras)
  serieTipo?: 'principal' | 'extra' | null;
  readingEpoch?: number;
  filaPosicao?: number | null; // posição na fila "Quero ler" (menor = topo); null/sem valor = fora da fila
  citacoes?: Citacao[];
  deletedCitacoes?: DeletedCitacao[];
  updatedAt?: number;
}
