// Scan de livro por foto/print — espelha o fluxo "Identificar por foto"
// da aba manual do PWA (src/pages/AddBookPage.tsx):
//   imagem → ExtractedFrame → LLM (extractBooksFromFrames do core) →
//   findMetadataForBook completa capa/ISBN/páginas.
// O core llm/frames usa createImageBitmap/canvas (browser) — aqui o frame
// é gerado pelo expo-image-manipulator, mesma saída (dataURL JPEG).
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { ExtractedFrame, ScannedBook } from '../../../src/core/business/llm/types';
import {
  extractBooksFromFrames,
  loadLLMConfig,
  saveLLMConfig,
  LLMConfig,
} from '../../../src/core/business/llm/extract';
import { findMetadataForBook, BookMetadata } from '../../../src/core/business/book-metadata';
import { Book } from '../../../src/core/models/book';

const MAX_FRAME_WIDTH = 768;

export type PhotoSource = 'camera' | 'gallery';

export async function loadScanConfig(): Promise<LLMConfig> {
  return loadLLMConfig();
}

export async function saveScanConfig(config: LLMConfig): Promise<void> {
  return saveLLMConfig(config);
}

/** Abre câmera/galeria e retorna a URI da imagem escolhida (null = cancelado). */
export async function pickBookPhoto(source: PhotoSource): Promise<string | null> {
  const opts: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 0.85,
    allowsEditing: false,
  };
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Permissão de câmera negada.');
    const result = await ImagePicker.launchCameraAsync(opts);
    return result.canceled ? null : result.assets[0].uri;
  }
  const result = await ImagePicker.launchImageLibraryAsync(opts);
  return result.canceled ? null : result.assets[0].uri;
}

/** Reduz a imagem e devolve um frame JPEG no formato que o LLM consome. */
export async function photoToFrame(uri: string): Promise<ExtractedFrame> {
  const context = ImageManipulator.manipulate(uri);
  context.resize({ width: MAX_FRAME_WIDTH, height: null });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    format: SaveFormat.JPEG,
    compress: 0.85,
    base64: true,
  });
  if (!saved.base64) throw new Error('Não consegui processar a imagem.');
  return { dataUrl: `data:image/jpeg;base64,${saved.base64}` };
}

/** Foto → candidatos de livro via LLM de visão (mesma chamada do PWA). */
export async function scanBookPhoto(uri: string): Promise<ScannedBook[]> {
  const config = await loadLLMConfig();
  if (!config.apiKey.trim()) {
    throw new Error('Configure a API key da IA (⚙️ abaixo) pra identificar por foto.');
  }
  const frame = await photoToFrame(uri);
  return extractBooksFromFrames(config, [frame]);
}

/** Metadados do candidato escolhido — mesma cadeia OL → Google Books do PWA. */
export async function fetchCandidateMetadata(
  candidate: ScannedBook
): Promise<BookMetadata | null> {
  try {
    return await findMetadataForBook({
      title: candidate.title,
      author: candidate.author ?? '',
    } as Book);
  } catch {
    return null;
  }
}
