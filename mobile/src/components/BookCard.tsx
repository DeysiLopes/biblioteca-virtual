import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Book } from '../../../src/core/models/book';
import { calculatePercentage } from '../../../src/core/business/progress';
import { remoteCoverUrl } from '../lib/covers';
import { colors, radius, spacing } from '../lib/theme';

export function BookCard({ book, onPress }: { book: Book; onPress: () => void }) {
  const cover = remoteCoverUrl(book);
  const pct = calculatePercentage(book.paginasLidas, book.paginas);

  return (
    <Pressable style={({ pressed }) => [styles.card, pressed && styles.pressed]} onPress={onPress}>
      {cover ? (
        <Image source={{ uri: cover }} style={styles.cover} resizeMode="cover" />
      ) : (
        <View style={[styles.cover, styles.coverFallback]}>
          <Text style={styles.coverLetter}>{book.title.charAt(0).toUpperCase()}</Text>
        </View>
      )}
      <View style={styles.info}>
        <Text style={styles.title} numberOfLines={2}>
          {book.title}
        </Text>
        <Text style={styles.author} numberOfLines={1}>
          {book.author}
        </Text>
        {book.paginas ? (
          <View style={styles.progressRow}>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, { width: `${pct}%` }]} />
            </View>
            <Text style={styles.progressText}>
              {book.paginasLidas || 0}/{book.paginas}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.wood2,
    padding: spacing.sm,
    marginHorizontal: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.md,
  },
  pressed: { opacity: 0.75 },
  cover: { width: 44, height: 64, borderRadius: 4, backgroundColor: colors.wood2 },
  coverFallback: { alignItems: 'center', justifyContent: 'center' },
  coverLetter: { color: colors.gold, fontSize: 20, fontWeight: '700' },
  info: { flex: 1, gap: 2 },
  title: { color: colors.ink, fontSize: 15, fontWeight: '700' },
  author: { color: colors.ink2, fontSize: 12 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 4 },
  progressBar: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.wood2,
    overflow: 'hidden',
  },
  progressFill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  progressText: { color: colors.ink2, fontSize: 11 },
  chevron: { color: colors.ink2, fontSize: 22 },
});
