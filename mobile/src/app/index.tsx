import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { BookStatus } from '../../../src/core/models/book';
import { BookCard } from '../components/BookCard';
import { useLibraryMobile } from '../lib/library';
import { authService, AuthState } from '../adapters/google-auth';
import { colors, spacing } from '../lib/theme';

const SECTIONS: { status: BookStatus; title: string }[] = [
  { status: 'Lendo', title: '📖 Lendo agora' },
  { status: 'Quero ler', title: '🔖 Quero ler' },
  { status: 'Lido', title: '✅ Lidos' },
  { status: 'Abandonado', title: '📦 Abandonados' },
];

export default function EstanteScreen() {
  const { loaded, byStatus } = useLibraryMobile();
  const [auth, setAuth] = useState<AuthState>(authService.getAuthState());

  useEffect(() => authService.subscribe(setAuth), []);

  const header = (
    <View style={styles.topBar}>
      <Pressable style={styles.addBtn} onPress={() => router.push('/adicionar')}>
        <Text style={styles.addBtnText}>✚ Adicionar livro</Text>
      </Pressable>
      {auth.isAuthenticated ? (
        <Pressable style={styles.authBtn} onPress={() => authService.logout()}>
          <Text style={styles.authText} numberOfLines={1}>
            ☁️ {auth.user?.name ?? 'Google'} · sair
          </Text>
        </Pressable>
      ) : (
        <Pressable style={styles.authBtn} onPress={() => void authService.login()}>
          <Text style={styles.authText}>☁️ Conectar Google</Text>
        </Pressable>
      )}
    </View>
  );

  if (!loaded) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} size="large" />
      </View>
    );
  }

  const sections = SECTIONS.map(({ status, title }) => ({
    title,
    data: byStatus(status),
  })).filter((s) => s.data.length > 0);

  if (sections.length === 0) {
    return (
      <View style={{ flex: 1 }}>
        {header}
        <View style={styles.center}>
          <Text style={styles.emptyIcon}>🐈‍⬛</Text>
          <Text style={styles.emptyTitle}>Estante vazia</Text>
          <Text style={styles.emptyText}>
            Sua biblioteca ainda não tem livros neste aparelho. Quando o sync com o
            Google Drive for configurado, seus livros aparecem aqui.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <SectionList
      sections={sections}
      keyExtractor={(book) => book.id}
      ListHeaderComponent={header}
      renderItem={({ item }) => (
        <BookCard book={item} onPress={() => router.push(`/livro/${item.id}`)} />
      )}
      renderSectionHeader={({ section }) => (
        <Text style={styles.sectionTitle}>
          {section.title} <Text style={styles.sectionCount}>{section.data.length}</Text>
        </Text>
      )}
      contentContainerStyle={styles.list}
      stickySectionHeadersEnabled={false}
    />
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  addBtn: {
    backgroundColor: colors.accent,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
  },
  addBtnText: { color: colors.bg, fontWeight: '800', fontSize: 14 },
  authBtn: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.wood,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    flexShrink: 1,
  },
  authText: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  emptyIcon: { fontSize: 48, marginBottom: spacing.md },
  emptyTitle: { color: colors.ink, fontSize: 20, fontWeight: '700', marginBottom: spacing.sm },
  emptyText: { color: colors.ink2, fontSize: 14, textAlign: 'center', lineHeight: 20 },
  list: { paddingTop: spacing.sm, paddingBottom: spacing.xl },
  sectionTitle: {
    color: colors.gold,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginHorizontal: spacing.md,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  sectionCount: { color: colors.ink2, fontWeight: '400' },
});
