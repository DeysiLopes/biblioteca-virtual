import React, { useEffect, useRef, useState } from 'react';
import { Book } from '../../core/models/book';
import { BookCard } from './BookCard';
import { ShelfCat } from '../common/ShelfCat';

interface GenreShelfProps {
  title: string;
  books: Book[];
  showCat?: boolean;
  onBookClick: (book: Book, rect: DOMRect | null) => void;
  onBookDragStart?: (book: Book, e: React.DragEvent) => void;
  onBookDragEnd?: () => void;
}

const reducedMotion = () =>
  typeof matchMedia !== 'undefined' &&
  matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Faixa horizontal de livros de um gênero dentro de uma seção de status.
 * Rola por toque/trackpad (overflow-x nativo), teclado (scroller focável)
 * e botões ‹ › quando há conteúdo oculto. Não captura a roda vertical.
 */
export const GenreShelf: React.FC<GenreShelfProps> = ({
  title,
  books,
  showCat,
  onBookClick,
  onBookDragStart,
  onBookDragEnd,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState(false);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const check = () => setCanScroll(el.scrollWidth > el.clientWidth + 4);
    check();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', check);
      return () => window.removeEventListener('resize', check);
    }
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [books.length]);

  const nav = (dir: 1 | -1) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.round(el.clientWidth * 0.85),
      behavior: reducedMotion() ? 'auto' : 'smooth',
    });
  };

  return (
    <div className="genre-strip">
      <h3>
        {title}{' '}
        <span>
          {books.length} {books.length === 1 ? 'livro' : 'livros'}
        </span>
        {canScroll && (
          <span className="strip-nav">
            <button
              type="button"
              className="strip-btn"
              onClick={() => nav(-1)}
              aria-label={`Livros anteriores de ${title}`}
            >
              ‹
            </button>
            <button
              type="button"
              className="strip-btn"
              onClick={() => nav(1)}
              aria-label={`Próximos livros de ${title}`}
            >
              ›
            </button>
          </span>
        )}
      </h3>
      <div className="shelf">
        <div className="shelf-wood">
          {showCat && <ShelfCat />}
          <div
            className="books strip-scroll"
            ref={scrollerRef}
            tabIndex={0}
            role="region"
            aria-label={`Livros de ${title} — role horizontalmente`}
          >
            {books.map((b, mi) => (
              <BookCard
                key={b.id}
                book={b}
                modeIndex={mi}
                draggable
                onDragStart={(e) => onBookDragStart?.(b, e)}
                onDragEnd={onBookDragEnd}
                onClick={(e) => {
                  const rect = (e.currentTarget as HTMLElement)
                    .querySelector('.cover-wrap')
                    ?.getBoundingClientRect();
                  onBookClick(b, rect ?? null);
                }}
              />
            ))}
            <div className="deco">
              <div className="dbookend" />
              <div className="dstack" />
            </div>
          </div>
        </div>
        <div className="rail" />
      </div>
    </div>
  );
};
