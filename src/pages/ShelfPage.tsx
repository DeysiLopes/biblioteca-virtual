import React, { useState, useMemo, useRef } from 'react';
import { useLibrary } from '../hooks/useLibrary';
import { Book, BookStatus } from '../core/models/book';
import { GenreShelf } from '../components/book/GenreShelf';
import { BookModal } from '../components/book/BookModal';
import { topQueuePosition } from '../core/business/queue';
import { applyBookProgressUpdate } from '../core/business/progress';
import { showToast } from '../core/business/share';
import { QuoteOfDayCard } from '../components/quotes/QuoteOfDayCard';
import { groupShelfByStatusAndGenre } from '../core/business/shelf-groups';
import {
  genreActivity,
  lastReadGenre,
  orderedQueue,
  orderGenreGroups,
} from '../core/business/reading-recommendations';
import { QueueRecommendations } from '../components/book/QueueRecommendations';

// Ordem das prateleiras: o que está sendo lido primeiro, abandonados por último
const SHELF_SECTIONS: { status: BookStatus; title: string }[] = [
  { status: 'Lendo', title: 'Lendo agora' },
  { status: 'Quero ler', title: 'Quero ler' },
  { status: 'Lido', title: 'Lidos' },
  { status: 'Abandonado', title: 'Abandonados' },
];

export const ShelfPage: React.FC = () => {
  const { books, diary, sagaChoices, summary, saveBook } = useLibrary();

  const [selectedGenre, setSelectedGenre] = useState<string>('');
  const [selectedAuthor, setSelectedAuthor] = useState<string>('');
  const [focusStatus, setFocusStatus] = useState<string>('Todos');
  const [activeBook, setActiveBook] = useState<Book | null>(null);
  const [modalRect, setModalRect] = useState<DOMRect | null>(null);

  // Gêneros e autores únicos disponíveis para os dropdowns
  const genres = useMemo(() => {
    const set = new Set<string>();
    books.forEach((b) => {
      if (b.genero && b.genero.trim()) set.add(b.genero.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt'));
  }, [books]);

  const authors = useMemo(() => {
    const set = new Set<string>();
    books.forEach((b) => {
      if (b.author && b.author.trim()) set.add(b.author.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt'));
  }, [books]);

  // Filtragem real: só gênero e autor
  const filteredBooks = useMemo(
    () =>
      books.filter((b) => {
        if (selectedGenre && b.genero !== selectedGenre) return false;
        if (selectedAuthor && b.author !== selectedAuthor) return false;
        return true;
      }),
    [books, selectedGenre, selectedAuthor]
  );

  const shelvesRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Partial<Record<BookStatus, HTMLElement | null>>>({});

  // Perfil de leitura recente — calculado só pra visualização, nada gravado
  const activity = useMemo(
    () => genreActivity(books, diary, Date.now(), 30),
    [books, diary]
  );
  const lastGenre = useMemo(() => lastReadGenre(books, diary), [books, diary]);

  // Status é o primeiro nível; dentro de cada seção, faixas por gênero
  // reordenadas por atividade recente ("Sem gênero" continua por último)
  const sections = useMemo(
    () =>
      groupShelfByStatusAndGenre(filteredBooks).map((s) => ({
        ...s,
        groups: orderGenreGroups(s.groups, activity),
      })),
    [filteredBooks, activity]
  );

  // Atalho "Próximos da fila": topo manual, depois afinidade com a última leitura
  const queueShortcut = useMemo(
    () => orderedQueue(filteredBooks, lastGenre).slice(0, 10),
    [filteredBooks, lastGenre]
  );

  // Arrastar um livro para uma seção: muda o status; no "Quero ler" vai pro topo da fila
  const [dragOverStatus, setDragOverStatus] = useState<BookStatus | null>(null);
  const DROPPABLE: BookStatus[] = ['Lendo', 'Quero ler'];

  const handleDrop = async (status: BookStatus, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverStatus(null);
    const book = books.find((b) => b.id === e.dataTransfer.getData('text/plain'));
    if (!book) return;
    if (book.status === status && status !== 'Quero ler') return;

    // Mesmas regras de transição do modal — um "Lido" completo não
    // regressa para "Lendo": se a regra negou, não salva nem avisa
    const { updatedBook } = applyBookProgressUpdate(
      book,
      book.paginasLidas || 0,
      undefined,
      status
    );
    if (updatedBook.status !== status) return;
    if (status === 'Quero ler') {
      updatedBook.filaPosicao = topQueuePosition(
        books.filter((b) => b.id !== book.id)
      );
    } else {
      updatedBook.filaPosicao = null;
    }
    await saveBook(updatedBook);
    showToast(
      status === 'Lendo'
        ? `"${book.title}" foi para a estante de Lendo 📖`
        : `"${book.title}" é o próximo da fila ⭐`
    );
  };

  // Botões de status viram atalhos de rolagem até a prateleira correspondente
  const scrollToStatus = (st: string) => {
    setFocusStatus(st);
    if (st === 'Todos') {
      shelvesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    sectionRefs.current[st as BookStatus]?.scrollIntoView({
      behavior: 'smooth',
      block: 'start',
    });
  };

  const total = books.length;
  const lendo = books.filter((b) => b.status === 'Lendo').length;
  const lidos = books.filter((b) => b.status === 'Lido').length;
  const hoje = summary?.hoje || 0;

  return (
    <div className="shelf-page">
      {/* Filtros */}
      <div className="filters" id="filters">
        <div className="status-filters">
          {['Todos', 'Lendo', 'Quero ler', 'Lido', 'Abandonado'].map((st) => (
            <button
              key={st}
              className={`pill ${focusStatus === st ? 'on' : ''}`}
              onClick={() => scrollToStatus(st)}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="filter-field">
          <label htmlFor="genreSelect">Gênero:</label>
          <select
            id="genreSelect"
            value={selectedGenre}
            onChange={(e) => setSelectedGenre(e.target.value)}
          >
            <option value="">Todos os gêneros</option>
            {genres.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        <div className="filter-field">
          <label htmlFor="authorSelect">Autor:</label>
          <select
            id="authorSelect"
            value={selectedAuthor}
            onChange={(e) => setSelectedAuthor(e.target.value)}
          >
            <option value="">Todos os autores</option>
            {authors.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Citação do dia — derivada das citações salvas, 100% local */}
      <QuoteOfDayCard
        books={books}
        onOpenBook={(book, rect) => {
          setModalRect(rect);
          setActiveBook(book);
        }}
      />

      {/* Estatísticas rápidas da estante */}
      <div className="statsRow" id="statsShelf">
        <span>
          <b>{total}</b> na biblioteca
        </span>{' '}
        ·{' '}
        <span>
          <b>{lendo}</b> lendo
        </span>{' '}
        ·{' '}
        <span>
          <b>{lidos}</b> lidos
        </span>{' '}
        ·{' '}
        <span>
          Hoje <b>{hoje}</b> págs
        </span>
      </div>

      {/* Estante: rolagem vertical entre os status, faixas horizontais por gênero */}
      <div id="shelves" ref={shelvesRef}>
        {sections.map(({ status, groups }, si) => {
          if (groups.length === 0) return null;
          const { title } = SHELF_SECTIONS.find((s) => s.status === status)!;
          const count = groups.reduce((acc, g) => acc + g.books.length, 0);
          const droppable = DROPPABLE.includes(status);
          return (
            <section
              className={`shelf-section${dragOverStatus === status ? ' drag-over' : ''}`}
              key={status}
              ref={(el) => {
                sectionRefs.current[status] = el;
              }}
              onDragOver={
                droppable
                  ? (e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      if (dragOverStatus !== status) setDragOverStatus(status);
                    }
                  : undefined
              }
              onDragLeave={
                droppable
                  ? (e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverStatus(null);
                      }
                    }
                  : undefined
              }
              onDrop={droppable ? (e) => handleDrop(status, e) : undefined}
            >
              <h2>
                {title} <span>{count} {count === 1 ? 'livro' : 'livros'}</span>
              </h2>

              {status === 'Quero ler' && (
                <QueueRecommendations
                  books={filteredBooks}
                  diary={diary}
                  sagaChoices={sagaChoices}
                  onOpenBook={(book) => {
                    setModalRect(null);
                    setActiveBook(book);
                  }}
                />
              )}

              {status === 'Quero ler' && queueShortcut.length > 1 && (
                <ol className="queue-shortcut" aria-label="Próximos da fila">
                  <span className="queue-shortcut-label">⭐ Próximos da fila:</span>
                  {queueShortcut.map((b, i) => (
                    <li key={b.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setModalRect(null);
                          setActiveBook(b);
                        }}
                      >
                        {i + 1}. {b.title}
                      </button>
                    </li>
                  ))}
                </ol>
              )}

              {groups.map((g, gi) => (
                <GenreShelf
                  key={`${status}-${g.genre}`}
                  title={g.genre}
                  books={g.books}
                  showCat={si === 0 && gi === 0}
                  onBookClick={(book, rect) => {
                    setModalRect(rect);
                    setActiveBook(book);
                  }}
                  onBookDragStart={(book, e) => {
                    e.dataTransfer.setData('text/plain', book.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onBookDragEnd={() => setDragOverStatus(null)}
                />
              ))}
            </section>
          );
        })}

        {filteredBooks.length === 0 && (
          <p id="empty" style={{ textAlign: 'center', padding: '40px 0', color: 'var(--ink2)' }}>
            Nenhum livro encontrado para os filtros selecionados.
            {(selectedGenre || selectedAuthor) && (
              <>
                {' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setSelectedGenre('');
                    setSelectedAuthor('');
                  }}
                >
                  Limpar filtros
                </button>
              </>
            )}
          </p>
        )}
      </div>

      {activeBook && (
        <BookModal
          book={activeBook}
          allBooks={books}
          isOpen={true}
          sourceRect={modalRect}
          onClose={() => setActiveBook(null)}
          onSave={saveBook}
          onSelectBook={(id) => {
            const found = books.find((b) => b.id === id);
            if (found) setActiveBook(found);
          }}
        />
      )}
    </div>
  );
};
