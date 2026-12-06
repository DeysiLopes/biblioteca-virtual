import React, { useCallback, useEffect, useState } from 'react';
import { Book } from '../../core/models/book';
import { SagaChoice } from '../../core/models/user-data';
import { nextVolume, prevVolume, latestSagaChoice } from '../../core/business/saga';
import { syncManager } from '../../core/storage/sync-manager';
import { syncChannel } from '../../core/broadcast/channel';

interface Props {
  book: Book;
  allBooks: Book[];
}

type Bit = 0 | 1 | null;

/**
 * Card contextual da ficha: "Quer continuar a saga?" → "Quer variar de
 * gênero?" (só após Não). Não é popup nem some — responder mais tarde é
 * possível aqui mesmo; clicar na resposta marcada volta para sem-resposta.
 */
export const SagaPrompt: React.FC<Props> = ({ book, allBooks }) => {
  const [choices, setChoices] = useState<SagaChoice[]>(() =>
    syncManager.getSagaChoices()
  );

  useEffect(() => {
    const unsub = syncChannel.subscribe((m) => {
      if (m.type === 'LIBRARY_UPDATED') setChoices(syncManager.getSagaChoices());
    });
    return unsub;
  }, []);

  const answer = useCallback(
    (patch: { continueSaga?: Bit; varyGenre?: Bit }) => {
      if (!book.serieId) return;
      void syncManager.setSagaAnswer({
        sagaId: book.serieId,
        bookId: book.id,
        epoch: book.readingEpoch ?? 0,
        ...patch,
      });
    },
    [book]
  );

  if (!book.serieId) return null;
  // Lido não recebe a pergunta — a ficha dele oferece recapitulação.
  if (book.status === 'Lido') return null;

  const next = nextVolume(book, allBooks);
  const prev = prevVolume(book, allBooks);
  // Lendo → pergunta sobre o próximo volume; Quero ler → pergunta só
  // quando um volume anterior já foi lido/está sendo lido.
  const inReading = book.status === 'Lendo' && !!next;
  const continuing =
    book.status === 'Quero ler' &&
    !!prev &&
    (prev.status === 'Lido' || prev.status === 'Lendo');
  if (!inReading && !continuing) return null;
  // livro que o "Sim" promove: o próximo (lendo agora) ou este (já na fila)
  const promoted = continuing ? book : next!;

  // resposta da ficha atual; se respondida em outro volume, mostra a última
  const choice =
    latestSagaChoice(choices, book.serieId, book.id) ??
    latestSagaChoice(choices, book.serieId);
  const cont: Bit = choice?.continueSaga ?? null;
  const vary: Bit = choice?.varyGenre ?? null;

  const toggle = (cur: Bit, v: 0 | 1): Bit => (cur === v ? null : v);

  return (
    <div className="saga-prompt" data-saga={book.serieId}>
      <div className="saga-prompt-head">
        📚 <b>{book.serieNome}</b>
        {book.serieOrdem != null && <span> · volume {book.serieOrdem}</span>}
      </div>

      {inReading && next && (
        <p className="saga-next">
          Próximo volume: <b>{next.title}</b>
          {next.serieOrdem != null && ` (vol. ${next.serieOrdem})`}
        </p>
      )}
      {continuing && prev && (
        <p className="saga-next">
          Você já leu <b>{prev.title}</b>
          {prev.serieOrdem != null && ` (vol. ${prev.serieOrdem})`}.
        </p>
      )}

      <p className="saga-question">
        {continuing
          ? 'Quer continuar a saga com este volume?'
          : 'Quer continuar a saga com o próximo volume?'}
      </p>
      <div className="rec-modes">
        <button
          type="button"
          className={`pill ${cont === 1 ? 'on' : ''}`}
          onClick={() => answer({ continueSaga: toggle(cont, 1), varyGenre: toggle(cont, 1) === 0 ? vary : null })}
        >
          Sim
        </button>
        <button
          type="button"
          className={`pill ${cont === 0 ? 'on' : ''}`}
          onClick={() => answer({ continueSaga: toggle(cont, 0), varyGenre: toggle(cont, 0) === 0 ? vary : null })}
        >
          Não
        </button>
      </div>

      {cont === 1 && (
        <p className="saga-hint">
          ✓ <b>{promoted.title}</b> aparece primeiro nas suas indicações.
        </p>
      )}

      {cont === 0 && (
        <>
          <p className="saga-question">Quer variar de gênero?</p>
          <div className="rec-modes">
            <button
              type="button"
              className={`pill ${vary === 1 ? 'on' : ''}`}
              onClick={() => answer({ varyGenre: toggle(vary, 1) })}
            >
              Sim
            </button>
            <button
              type="button"
              className={`pill ${vary === 0 ? 'on' : ''}`}
              onClick={() => answer({ varyGenre: toggle(vary, 0) })}
            >
              Não
            </button>
          </div>
          <p className="saga-hint">
            {vary === 1
              ? 'Indicações priorizam outro gênero.'
              : vary === 0
                ? 'Indicações seguem no mesmo gênero, fora desta saga.'
                : `Volumes seguintes de ${book.serieNome} fora das sugestões — dá pra mudar quando quiser.`}
          </p>
        </>
      )}
    </div>
  );
};
