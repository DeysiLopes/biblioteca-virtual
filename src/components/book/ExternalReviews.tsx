import React, { useEffect, useRef, useState } from 'react';
import { Book } from '../../core/models/book';
import {
  searchExternalReviews,
  type ExternalReview,
} from '../../core/business/external-reviews';

type LoadState = 'idle' | 'loading' | 'done' | 'error';

/**
 * "Resenhas de leitores" — seção separada da resenha pessoal. Busca só
 * quando a pessoa abre; guarda contra corrida ao trocar de livro; texto
 * externo renderizado como texto puro (React escapa — nunca HTML).
 */
export const ExternalReviews: React.FC<{ book: Book }> = ({ book }) => {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<LoadState>('idle');
  const [results, setResults] = useState<ExternalReview[]>([]);
  const reqRef = useRef(0);

  useEffect(() => {
    if (!open) return;
    const reqId = ++reqRef.current;
    setState('loading');
    setResults([]);
    searchExternalReviews(book)
      .then((r) => {
        if (reqRef.current !== reqId) return; // livro trocou — ignora
        setResults(r);
        setState('done');
      })
      .catch(() => {
        if (reqRef.current !== reqId) return;
        setState('error');
      });
  }, [open, book]);

  // Trocar de livro com a seção aberta rebusca naturalmente: o efeito
  // acima roda de novo, `reqId` novo invalida respostas atrasadas.

  return (
    <div className="field ext-reviews" style={{ marginTop: 12 }}>
      <button
        type="button"
        className={`pill ${open ? 'on' : ''}`}
        onClick={() => setOpen((v) => !v)}
      >
        📚 Resenhas de leitores {open ? '▲' : '▼'}
      </button>

      {open && (
        <div className="ext-reviews-body">
          <p className="ext-reviews-warn">
            ⚠️ Pode conter spoilers — a classificação das fontes não é verificada.
          </p>
          {state === 'loading' && <p className="ext-reviews-note">Buscando…</p>}
          {state === 'error' && (
            <p className="ext-reviews-note">Não consegui buscar agora — o resto do livro segue normal.</p>
          )}
          {state === 'done' && results.length === 0 && (
            <p className="ext-reviews-note">Nenhuma fonte encontrou resenha pra esse livro.</p>
          )}
          {state === 'done' &&
            results.map((r) => (
              <div key={`${r.source}-${r.url}`} className="ext-review-item">
                <a href={r.url} target="_blank" rel="noopener noreferrer">
                  {r.title} ↗
                </a>
                <span className="ext-review-src">{r.source}</span>
                {r.body && <p className="ext-review-text">{r.body}</p>}
                {r.excerpt && <p className="ext-review-text ext-review-excerpt">{r.excerpt}</p>}
              </div>
            ))}
        </div>
      )}
    </div>
  );
};
