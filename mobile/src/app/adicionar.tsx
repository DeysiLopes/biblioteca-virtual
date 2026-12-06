// Adicionar livro — espelho mobile da aba manual do PWA (src/pages/AddBookPage).
// Hierarquia de fallback igual à web:
//   📷 Foto/print → IA identifica → metadados automáticos
//   🔢 ISBN → Open Library → Google Books
//   ✍️ Manual — último recurso
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Book, BookStatus } from '../../../src/core/models/book';
import { findMetadataForBook } from '../../../src/core/business/book-metadata';
import { ScannedBook, LLMProvider, LLM_PROVIDERS } from '../../../src/core/business/llm/types';
import { useLibraryMobile } from '../lib/library';
import {
  fetchCandidateMetadata,
  loadScanConfig,
  pickBookPhoto,
  saveScanConfig,
  scanBookPhoto,
  PhotoSource,
} from '../lib/photo-scan';
import { colors, radius, spacing } from '../lib/theme';

type Mode = 'foto' | 'isbn' | 'manual';

const STATUS_OPTIONS: BookStatus[] = ['Quero ler', 'Lendo'];

export default function AdicionarScreen() {
  const { books, saveBook } = useLibraryMobile();

  const [mode, setMode] = useState<Mode>('foto');
  const [message, setMessage] = useState('');

  // formulário
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [isbn, setIsbn] = useState('');
  const [paginas, setPaginas] = useState('');
  const [cover, setCover] = useState('');
  const [status, setStatus] = useState<BookStatus>('Quero ler');
  const [saving, setSaving] = useState(false);

  // foto
  const [scanning, setScanning] = useState(false);
  const [candidates, setCandidates] = useState<ScannedBook[]>([]);
  const [photoUri, setPhotoUri] = useState<string | null>(null);

  // ISBN
  const [isbnInput, setIsbnInput] = useState('');
  const [isbnLoading, setIsbnLoading] = useState(false);

  // config da IA (mesmas meta keys do PWA — llmProvider/llmApiKey)
  const [showConfig, setShowConfig] = useState(false);
  const [provider, setProvider] = useState<LLMProvider>('gemini');
  const [apiKey, setApiKey] = useState('');

  useEffect(() => {
    void loadScanConfig().then((c) => {
      setProvider(c.provider);
      setApiKey(c.apiKey);
    });
  }, []);

  const applyMeta = useCallback(
    async (meta: Awaited<ReturnType<typeof findMetadataForBook>>, label: string) => {
      if (!meta) {
        setMessage(`"${label}" identificado — complete o que faltar e salve.`);
        return;
      }
      if (meta.cover) setCover(meta.cover);
      if (meta.isbn) setIsbn(meta.isbn);
      if (meta.paginas != null) setPaginas(String(meta.paginas));
      setMessage(`✨ Metadados do ${meta.source} aplicados. Confira e salve.`);
    },
    []
  );

  const applyCandidate = useCallback(
    async (candidate: ScannedBook) => {
      setTitle(candidate.title);
      if (candidate.author) setAuthor(candidate.author);
      setCandidates([]);
      setMessage(`Identifiquei "${candidate.title}" — completando metadados…`);
      await applyMeta(await fetchCandidateMetadata(candidate), candidate.title);
    },
    [applyMeta]
  );

  const handlePhoto = useCallback(
    async (source: PhotoSource) => {
      setScanning(true);
      setCandidates([]);
      setMessage('Analisando a imagem com a IA…');
      try {
        const uri = await pickBookPhoto(source);
        if (!uri) {
          setMessage('');
          return;
        }
        setPhotoUri(uri);
        const found = await scanBookPhoto(uri);
        if (!found.length) {
          setMessage('A IA não identificou livro nessa imagem — tente outra foto ou preencha manualmente.');
          return;
        }
        if (found.length === 1) {
          await applyCandidate(found[0]);
        } else {
          setCandidates(found);
          setMessage(`Achei ${found.length} livros — toca no certo pra preencher.`);
        }
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'Não consegui ler a imagem.');
      } finally {
        setScanning(false);
      }
    },
    [applyCandidate]
  );

  const handleIsbn = useCallback(async () => {
    const digits = isbnInput.replace(/[^0-9Xx]/g, '');
    if (digits.length < 10) {
      setMessage('ISBN precisa de 10 ou 13 dígitos.');
      return;
    }
    setIsbnLoading(true);
    setMessage('Buscando na Open Library → Google Books…');
    try {
      const meta = await findMetadataForBook({ codigo_isbn: digits } as Book);
      if (!meta || !meta.title) {
        setMessage('ISBN não encontrado nas duas fontes — preencha manualmente.');
        setMode('manual');
        return;
      }
      setTitle(meta.title);
      if (meta.author) setAuthor(meta.author);
      setIsbn(digits);
      await applyMeta(meta, digits);
    } catch {
      setMessage('Falha na busca — preencha manualmente.');
      setMode('manual');
    } finally {
      setIsbnLoading(false);
    }
  }, [isbnInput, applyMeta]);

  const handleSave = useCallback(async () => {
    if (!title.trim()) {
      setMessage('O título é obrigatório.');
      return;
    }
    setSaving(true);
    try {
      const positions = books
        .filter((b) => b.status === 'Quero ler' && typeof b.filaPosicao === 'number')
        .map((b) => b.filaPosicao as number);
      const book: Book = {
        id: crypto.randomUUID(),
        title: title.trim(),
        author: author.trim(),
        status,
        codigo_isbn: isbn.trim() || null,
        paginas: paginas ? Number(paginas) : null,
        cover: cover || undefined,
        paginasLidas: 0,
        readingEpoch: 1,
        citacoes: [],
        filaPosicao: status === 'Quero ler' ? Math.max(0, ...positions) + 1 : null,
        updatedAt: Date.now(),
      };
      await saveBook(book);
      router.back();
    } finally {
      setSaving(false);
    }
  }, [books, title, author, isbn, paginas, cover, status, saveBook]);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {/* Seletor de modo */}
      <View style={styles.modeRow}>
        {([
          ['foto', '📷 Foto'],
          ['isbn', '🔢 ISBN'],
          ['manual', '✍️ Manual'],
        ] as [Mode, string][]).map(([m, label]) => (
          <Pressable
            key={m}
            style={[styles.pill, mode === m && styles.pillOn]}
            onPress={() => setMode(m)}
          >
            <Text style={[styles.pillText, mode === m && styles.pillTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {!!message && <Text style={styles.message}>{message}</Text>}

      {mode === 'foto' && (
        <View style={styles.card}>
          <Text style={styles.hint}>
            Foto da capa ou print de uma recomendação — a IA identifica e completa os dados.
          </Text>
          <View style={styles.row}>
            <Pressable
              style={[styles.accentBtn, scanning && styles.disabled]}
              disabled={scanning}
              onPress={() => handlePhoto('camera')}
            >
              <Text style={styles.accentBtnText}>📸 Câmera</Text>
            </Pressable>
            <Pressable
              style={[styles.accentBtn, scanning && styles.disabled]}
              disabled={scanning}
              onPress={() => handlePhoto('gallery')}
            >
              <Text style={styles.accentBtnText}>🖼️ Galeria</Text>
            </Pressable>
          </View>
          {scanning && <ActivityIndicator color={colors.accent} style={{ marginTop: spacing.md }} />}
          {photoUri && !scanning && (
            <Image source={{ uri: photoUri }} style={styles.preview} resizeMode="cover" />
          )}
          {candidates.length > 0 && (
            <View style={styles.candidates}>
              {candidates.map((c, i) => (
                <Pressable
                  key={`${c.title}-${i}`}
                  style={styles.pill}
                  onPress={() => applyCandidate(c)}
                >
                  <Text style={styles.pillText}>
                    {c.title}
                    {c.author ? ` — ${c.author}` : ''}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          {/* Config da IA — mesmas meta keys do PWA */}
          <Pressable style={styles.configToggle} onPress={() => setShowConfig((v) => !v)}>
            <Text style={styles.configToggleText}>
              {showConfig ? '▾' : '▸'} ⚙️ Configurar IA
            </Text>
          </Pressable>
          {showConfig && (
            <View style={styles.configBox}>
              <View style={styles.row}>
                {LLM_PROVIDERS.map((p) => (
                  <Pressable
                    key={p.id}
                    style={[styles.pill, provider === p.id && styles.pillOn]}
                    onPress={() => setProvider(p.id)}
                  >
                    <Text style={[styles.pillText, provider === p.id && styles.pillTextOn]}>
                      {p.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <TextInput
                style={styles.input}
                placeholder="API key"
                placeholderTextColor={colors.ink2}
                secureTextEntry
                value={apiKey}
                onChangeText={setApiKey}
              />
              <Pressable
                style={styles.accentBtn}
                onPress={async () => {
                  await saveScanConfig({ provider, apiKey });
                  setMessage('API key salva neste aparelho.');
                }}
              >
                <Text style={styles.accentBtnText}>Salvar</Text>
              </Pressable>
            </View>
          )}
        </View>
      )}

      {mode === 'isbn' && (
        <View style={styles.card}>
          <Text style={styles.hint}>
            ISBN de 10 ou 13 dígitos — busca na Open Library, com Google Books de reserva.
          </Text>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              placeholder="Ex: 9788535902778"
              placeholderTextColor={colors.ink2}
              keyboardType="numeric"
              value={isbnInput}
              onChangeText={setIsbnInput}
            />
            <Pressable
              style={[styles.accentBtn, isbnLoading && styles.disabled]}
              disabled={isbnLoading}
              onPress={handleIsbn}
            >
              <Text style={styles.accentBtnText}>{isbnLoading ? '…' : 'Buscar'}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* Formulário — sempre visível, preenchido por foto/ISBN ou à mão */}
      <View style={styles.card}>
        <Text style={styles.label}>Título *</Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholderTextColor={colors.ink2}
        />
        <Text style={styles.label}>Autor(a)</Text>
        <TextInput
          style={styles.input}
          value={author}
          onChangeText={setAuthor}
          placeholderTextColor={colors.ink2}
        />
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>ISBN</Text>
            <TextInput
              style={styles.input}
              value={isbn}
              onChangeText={setIsbn}
              keyboardType="numeric"
              placeholderTextColor={colors.ink2}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Páginas</Text>
            <TextInput
              style={styles.input}
              value={paginas}
              onChangeText={setPaginas}
              keyboardType="numeric"
              placeholderTextColor={colors.ink2}
            />
          </View>
        </View>
        <Text style={styles.label}>Status</Text>
        <View style={styles.row}>
          {STATUS_OPTIONS.map((s) => (
            <Pressable
              key={s}
              style={[styles.pill, status === s && styles.pillOn]}
              onPress={() => setStatus(s)}
            >
              <Text style={[styles.pillText, status === s && styles.pillTextOn]}>{s}</Text>
            </Pressable>
          ))}
        </View>
        {!!cover && <Image source={{ uri: cover }} style={styles.cover} resizeMode="cover" />}

        <Pressable
          style={[styles.saveBtn, (saving || !title.trim()) && styles.disabled]}
          disabled={saving || !title.trim()}
          onPress={handleSave}
        >
          <Text style={styles.saveBtnText}>
            {saving ? 'Salvando…' : '✚ Adicionar à estante'}
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: spacing.lg, gap: spacing.md },
  modeRow: { flexDirection: 'row', gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  card: {
    backgroundColor: colors.paper2,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.wood2,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  hint: { color: colors.ink2, fontSize: 13, lineHeight: 18 },
  label: { color: colors.ink2, fontSize: 12, marginTop: spacing.xs },
  input: {
    backgroundColor: colors.paper,
    color: colors.ink,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.wood2,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 15,
  },
  pill: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.wood,
  },
  pillOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  pillText: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  pillTextOn: { color: colors.bg },
  accentBtn: {
    backgroundColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
  },
  accentBtnText: { color: colors.bg, fontWeight: '700', fontSize: 14 },
  saveBtn: {
    backgroundColor: colors.accent,
    borderRadius: radius.sm,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  saveBtnText: { color: colors.bg, fontWeight: '800', fontSize: 15 },
  disabled: { opacity: 0.5 },
  message: {
    color: colors.gold,
    fontSize: 14,
    lineHeight: 20,
  },
  preview: {
    width: '100%',
    height: 180,
    borderRadius: radius.sm,
    marginTop: spacing.sm,
  },
  cover: { width: 96, height: 144, borderRadius: radius.sm, alignSelf: 'center' },
  candidates: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  configToggle: { marginTop: spacing.sm },
  configToggleText: { color: colors.ink2, fontSize: 13, fontWeight: '600' },
  configBox: { gap: spacing.sm, marginTop: spacing.xs },
});
