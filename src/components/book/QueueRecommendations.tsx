import React, { useMemo, useState } from 'react';
import { Book } from '../../core/models/book';
import { DiaryEntry } from '../../core/models/diary';
import { SagaChoice } from '../../core/models/user-data';
import {
  nextRecommendations,
  readingProfile,
  similarQueue,
  varietyQueue,
  orderedQueue,
} from '../../core/business/reading-recommendations';
import { eligibleQueue } from '../../core/business/saga';
import { normalizeGenre } from '../../core/business/genres';
import { useBookCoverUrl } from '../../hooks/useBookCoverUrl';

interface Props {
  books: Book[];
  diary: DiaryEntry[];
  sagaChoices: SagaChoice[];
  onOpenBook: (book: Book) => void;
}

const RecItem: React.FC<{ book: Book; reason: string; onOpenBook: Props['onOpenBook'] }> = ({
  book,
  reason,
  onOpenBook,
}) => {
  const cover = useBookCoverUrl(book);
  return (
    <button type="button" className="rec-item" onClick={() => onOpenBook(book)}>
      {cover ? (
        <img src={cover} alt="" className="rec-cover" loading="lazy" />
      ) : (
        <span className="rec-cover rec-cover-empty" aria-hidden>
          📖
        </span>
      )}
      <span className="rec-info">
        <span className="rec-title">{book.title}</span>
        <span className="rec-reason">{reason}</span>
      </span>
    </button>
  );
};

/**
 * Indicações da fila "Quero ler": próxima leitura sugerida, perfil discreto
 * e seletor Parecidos/Para variar. Tudo calculado localmente de books+diary
 * — nada é persistido nem altera a fila manual.
 */
export const QueueRecommendations: React.FC<Props> = ({ books, diary, sagaChoices, onOpenBook }) => {
  // Sagas recusadas ficam fora de toda sugestão (elegíveis, não da fila real)
  const eligible = useMemo(() => eligibleQueue(books, sagaChoices), [books, sagaChoices]);
  const queue = useMemo(() => orderedQueue(books, null), [books]);
  const recs = useMemo(
    () => nextRecommendations(books, diary, Date.now(), 3, sagaChoices),
    [books, diary, sagaChoices]
  );
  const profile = useMemo(
    () => readingProfile(books, diary, Date.now()),
    [books, diary]
  );

  const [pickedId, setPickedId] = useState('');
  const [mode, setMode] = useState<'parecidos' | 'variar'>('parecidos');
  const picked = books.find((b) => b.id === pickedId) ?? null;

  const suggestions = useMemo(() => {
    if (!picked) return [];
    return mode === 'parecidos'
      ? similarQueue(picked, eligible, diary)
      : varietyQueue(eligible, diary, Date.now()).filter((b) => b.id !== picked.id);
  }, [picked, mode, eligible, diary]);

  const topGenres = [...profile.activity30.values()]
    .sort((a, b) => b.days - a.days || b.pages - a.pages)
    .slice(0, 3)
    .map((a) => a.genre);

  if (!queue.length) return null;

  return (
    <div className="queue-recs">
      {recs.length > 0 && (
        <>
          <span className="queue-shortcut-label">✨ Sua próxima leitura:</span>
          <div className="rec-list">
            {recs.map((r) => (
              <RecItem key={r.book.id} book={r.book} reason={r.reason} onOpenBook={onOpenBook} />
            ))}
          </div>
        </>
      )}

      {(profile.lastGenre || topGenres.length > 0) && (
        <p className="rec-profile">
          {profile.lastGenre && <>Último gênero lido: <b>{profile.lastGenre}</b></>}
          {topGenres.length > 0 && (
            <>{profile.lastGenre ? ' · ' : ''}Ritmo do mês: <b>{topGenres.join(', ')}</b></>
          )}
          {profile.concentratedGenre && (
            <> · 💡 Bastante {profile.concentratedGenre} seguido — vale variar</>
          )}
        </p>
      )}

      <div className="rec-picker">
        <select
          value={pickedId}
          onChange={(e) => {
            setPickedId(e.target.value);
            setMode('parecidos');
          }}
          aria-label="Escolha um livro da sua fila"
        >
          <option value="">Escolha um livro da sua fila…</option>
          {queue.map((b) => (
            <option key={b.id} value={b.id}>
              {b.title}
            </option>
          ))}
        </select>

        {picked && (
          <>
            <div className="rec-modes">
              <button
                type="button"
                className={`pill ${mode === 'parecidos' ? 'on' : ''}`}
                onClick={() => setMode('parecidos')}
              >
                Parecidos
              </button>
              <button
                type="button"
                className={`pill ${mode === 'variar' ? 'on' : ''}`}
                onClick={() => setMode('variar')}
              >
                Para variar
              </button>
            </div>
            {suggestions.length > 0 ? (
              <div className="rec-suggestions">
                {suggestions.slice(0, 6).map((b) => (
                  <button key={b.id} type="button" className="link-btn" onClick={() => onOpenBook(b)}>
                    {b.title}
                    {normalizeGenre(b.genero) ? ` · ${normalizeGenre(b.genero)}` : ''}
                  </button>
                ))}
              </div>
            ) : (
              <p className="rec-empty">
                {mode === 'parecidos'
                  ? 'Sem outro livro do mesmo gênero na fila.'
                  : 'Sem outro gênero elegível na fila pra variar.'}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
};
