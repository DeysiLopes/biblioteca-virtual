import React, { useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { calculatePercentage } from '../../../../src/core/business/progress';
import { remoteCoverUrl } from '../../lib/covers';
import { useLibraryMobile } from '../../lib/library';
import { colors, radius, spacing } from '../../lib/theme';

export default function LivroScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getBook, updateProgress } = useLibraryMobile();
  const book = getBook(id || '');
  const [pages, setPages] = useState('');

  if (!book) {
    return (
      <View style={styles.center}>
        <Text style={styles.muted}>Livro não encontrado.</Text>
      </View>
    );
  }

  const pct = calculatePercentage(book.paginasLidas, book.paginas);
  const cover = remoteCoverUrl(book);
  const citacoes = (book.citacoes || []).filter(
    (c) => !(book.deletedCitacoes || []).some((d) => d.id === c.id)
  );

  const submitPages = () => {
    const n = parseInt(pages, 10);
    if (!Number.isNaN(n) && n >= 0) {
      updateProgress(book.id, n);
      setPages('');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen options={{ title: book.title }} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          {cover ? (
            <Image source={{ uri: cover }} style={styles.cover} resizeMode="cover" />
          ) : (
            <View style={[styles.cover, styles.coverFallback]}>
              <Text style={styles.coverLetter}>{book.title.charAt(0).toUpperCase()}</Text>
            </View>
          )}
          <View style={styles.headerInfo}>
            <Text style={styles.title}>{book.title}</Text>
            <Text style={styles.author}>{book.author}</Text>
            <View style={styles.statusChip}>
              <Text style={styles.statusText}>{book.status}</Text>
            </View>
            {book.genero ? <Text style={styles.meta}>{book.genero}</Text> : null}
            {book.codigo_isbn ? <Text style={styles.meta}>ISBN {book.codigo_isbn}</Text> : null}
          </View>
        </View>

        {book.paginas ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Progresso</Text>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, { width: `${pct}%` }]} />
            </View>
            <Text style={styles.progressText}>
              {book.paginasLidas || 0} de {book.paginas} páginas · {pct}%
            </Text>
            <View style={styles.progressInputRow}>
              <TextInput
                style={styles.input}
                value={pages}
                onChangeText={setPages}
                onSubmitEditing={submitPages}
                keyboardType="number-pad"
                placeholder="Páginas lidas (total)"
                placeholderTextColor={colors.ink2}
                returnKeyType="done"
              />
            </View>
            <Text style={styles.hint}>Digita o total já lido — o app cuida do resto.</Text>
          </View>
        ) : null}

        <View style={styles.block}>
          <Text style={styles.blockTitle}>Citações · {citacoes.length}</Text>
          {citacoes.length === 0 ? (
            <Text style={styles.muted}>Nenhuma citação ainda.</Text>
          ) : (
            citacoes.slice(0, 3).map((c) => (
              <Text key={c.id} style={styles.quote} numberOfLines={2}>
                “{c.text}” <Text style={styles.quotePage}>— p.{c.page}</Text>
              </Text>
            ))
          )}
        </View>

        {book.comentarios ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>Comentários</Text>
            <Text style={styles.body}>{book.comentarios}</Text>
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing.md, paddingBottom: spacing.xl },
  header: { flexDirection: 'row', gap: spacing.lg, marginBottom: spacing.lg },
  cover: { width: 110, height: 160, borderRadius: radius.sm, backgroundColor: colors.wood2 },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  coverLetter: { color: colors.gold, fontSize: 40, fontWeight: '700' },
  headerInfo: { flex: 1, gap: 4 },
  title: { color: colors.ink, fontSize: 20, fontWeight: '800' },
  author: { color: colors.ink2, fontSize: 14 },
  statusChip: {
    alignSelf: 'flex-start',
    backgroundColor: colors.paper2,
    borderColor: colors.accent,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginTop: 4,
  },
  statusText: { color: colors.accent, fontSize: 12, fontWeight: '700' },
  meta: { color: colors.ink2, fontSize: 12, marginTop: 2 },
  block: {
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.wood2,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  blockTitle: { color: colors.gold, fontSize: 13, fontWeight: '800', letterSpacing: 0.6, marginBottom: spacing.sm },
  progressBar: { height: 6, borderRadius: 3, backgroundColor: colors.wood2, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3, backgroundColor: colors.accent },
  progressText: { color: colors.ink2, fontSize: 12, marginTop: spacing.sm },
  progressInputRow: { marginTop: spacing.sm },
  input: {
    backgroundColor: colors.paper2,
    borderColor: colors.wood,
    borderWidth: 1,
    borderRadius: radius.sm,
    color: colors.ink,
    fontSize: 16,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  hint: { color: colors.ink2, fontSize: 11, marginTop: spacing.xs },
  quote: { color: colors.ink, fontSize: 13, fontStyle: 'italic', marginTop: spacing.xs },
  quotePage: { color: colors.ink2, fontStyle: 'normal' },
  body: { color: colors.ink, fontSize: 14, lineHeight: 20 },
  muted: { color: colors.ink2, fontSize: 13 },
});
