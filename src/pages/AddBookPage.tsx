import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLibrary } from '../hooks/useLibrary';
import { Book, BookStatus } from '../core/models/book';
import { findMetadataForBook } from '../core/business/book-metadata';
import { importBooksContent } from '../core/business/csv-parser';
import { downloadBooksCSV } from '../core/business/csv-export';
import { enrichQueue, type EnrichStatus } from '../core/business/enrich-queue';
import { showToast } from '../core/business/share';
import { ReelScanner } from '../components/scan/ReelScanner';
import { ScannedBook } from '../core/business/llm/types';
import { extractFramesFromImageBlob } from '../core/business/llm/frames';
import { extractBooksFromFrames, loadLLMConfig } from '../core/business/llm/extract';
import { fetchBookByISBN } from '../core/business/book-metadata';

/** ISBN-10 (9 dígitos + dígito/X) ou ISBN-13, com ou sem hífens/espaços. */
const isIsbnLike = (s: string): boolean => {
  const clean = s.replace(/[\s-]/g, '');
  return /^\d{9}[\dXx]$/.test(clean) || /^\d{13}$/.test(clean);
};

/** "Título — Autor" / "Título - Autor" / só título. */
const splitTitleAuthor = (q: string): [string, string] => {
  const parts = q.split(/\s+—\s+|\s+–\s+|\s+-\s+/);
  return [parts[0].trim(), parts.length > 1 ? parts.slice(1).join(' ').trim() : ''];
};

export const AddBookPage: React.FC = () => {
  const navigate = useNavigate();
  const { books, saveBook, saveBatch } = useLibrary();

  // Entrada unificada: detecta ISBN vs título—autor
  const [quickInput, setQuickInput] = useState('');
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickMessage, setQuickMessage] = useState<string | null>(null);

  // Alternativas expansíveis (progressive disclosure — sem abas concorrentes)
  const [manualOpen, setManualOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [status, setStatus] = useState<BookStatus>('Quero ler');
  const [genero, setGenero] = useState('');
  const [paginas, setPaginas] = useState<number | ''>('');
  const [cover, setCover] = useState('');
  const [codigoIsbn, setCodigoIsbn] = useState('');
  const [comentarios, setComentarios] = useState('');
  const [saving, setSaving] = useState(false);

  // Scan por foto/print — último recurso antes de digitar manual
  const [photoScanning, setPhotoScanning] = useState(false);
  const [photoCandidates, setPhotoCandidates] = useState<ScannedBook[]>([]);

  const [importText, setImportText] = useState('');
  const [importReport, setImportReport] = useState<string | null>(null);

  // Estado da fila de enriquecimento compartilhada — observabilidade da
  // varredura automática (substitui a antiga aba "Capas & ISBN")
  const [enrich, setEnrich] = useState<EnrichStatus | null>(null);
  useEffect(() => enrichQueue.subscribe(setEnrich), []);

  const openManualWith = (seed: Partial<{
    title: string; author: string; genero: string; paginas: number;
    cover: string; isbn: string;
  }>) => {
    if (seed.title !== undefined) setTitle(seed.title);
    if (seed.author !== undefined) setAuthor(seed.author);
    if (seed.genero !== undefined) setGenero(seed.genero);
    if (seed.paginas !== undefined) setPaginas(seed.paginas);
    if (seed.cover !== undefined) setCover(seed.cover);
    if (seed.isbn !== undefined) setCodigoIsbn(seed.isbn);
    setManualOpen(true);
  };

  // Livros vindos do scan de reels: entram como "Quero ler" e a fila de
  // enriquecimento completa ISBN/capa em segundo plano
  const handleScanAdd = async (candidates: ScannedBook[]) => {
    const newBooks: Book[] = candidates.map((c) => ({
      id: crypto.randomUUID(),
      title: c.title.trim(),
      author: c.author?.trim() || '',
      status: 'Quero ler',
      genero: null,
      paginas: null,
      paginasLidas: 0,
      cover: '',
      codigo_isbn: null,
      comentarios: '',
      citacoes: [],
      deletedCitacoes: [],
      readingEpoch: 0,
      updatedAt: Date.now(),
    }));
    await saveBatch(newBooks);
    enrichQueue.enqueue(newBooks);
  };

  // Entrada unificada: ISBN vai direto às fontes; texto busca por título(+autor)
  const handleQuickSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickInput.trim();
    if (!q) return;

    setQuickLoading(true);
    setQuickMessage('Buscando metadados…');
    try {
      if (isIsbnLike(q)) {
        const result = await fetchBookByISBN(q);
        if (result) {
          openManualWith({
            title: result.title || '',
            author: result.author || '',
            cover: result.cover || '',
            isbn: result.isbn || q.replace(/[\s-]/g, ''),
            genero: result.genero || '',
            paginas: result.paginas,
          });
          setQuickMessage(`Encontrei no ${result.source} — confira e salve.`);
        } else {
          openManualWith({ isbn: q.replace(/[\s-]/g, '') });
          setQuickMessage('ISBN não encontrado — preencha os campos manualmente.');
        }
      } else {
        const [t, a] = splitTitleAuthor(q);
        const meta = await findMetadataForBook({ title: t, author: a } as Book);
        openManualWith({
          title: t,
          author: meta?.author || a,
          cover: meta?.cover || '',
          isbn: meta?.isbn || '',
          genero: meta?.genero || '',
          paginas: meta?.paginas,
        });
        setQuickMessage(
          meta
            ? `Encontrei no ${meta.source} — confira e salve.`
            : 'Sem correspondência confiável — preencha os campos manualmente.'
        );
      }
    } catch {
      openManualWith(isIsbnLike(q) ? {} : { title: splitTitleAuthor(q)[0] });
      setQuickMessage('Sem rede agora — preencha os campos manualmente (salva offline normal).');
    } finally {
      setQuickLoading(false);
    }
  };

  const applyPhotoCandidate = async (candidate: ScannedBook) => {
    setPhotoCandidates([]);
    setQuickMessage(`"${candidate.title}" identificado — buscando metadados…`);
    try {
      const meta = await findMetadataForBook({
        title: candidate.title,
        author: candidate.author || '',
      } as Book);
      openManualWith({
        title: candidate.title,
        author: meta?.author || candidate.author || '',
        cover: meta?.cover || '',
        isbn: meta?.isbn || '',
        genero: meta?.genero || '',
        paginas: meta?.paginas,
      });
      setQuickMessage(meta ? 'Metadados encontrados — confira e salve.' : 'Identificado — confira e salve.');
    } catch {
      openManualWith({ title: candidate.title, author: candidate.author || '' });
      setQuickMessage('Identificado — confira e salve.');
    }
  };

  const handlePhotoScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPhotoScanning(true);
    setPhotoCandidates([]);
    setQuickMessage('Analisando a imagem com a IA…');
    try {
      const config = await loadLLMConfig();
      if (!config.apiKey.trim()) {
        setQuickMessage('Configure uma API key de LLM no bloco do Scan de reel para identificar por foto.');
        return;
      }
      const frames = await extractFramesFromImageBlob(file);
      const candidates = await extractBooksFromFrames(config, frames);
      if (!candidates.length) {
        setQuickMessage('A IA não identificou livro nessa imagem — tente uma foto mais nítida ou preencha manualmente.');
        return;
      }
      if (candidates.length === 1) {
        await applyPhotoCandidate(candidates[0]);
      } else {
        setPhotoCandidates(candidates);
        setQuickMessage(`Achei ${candidates.length} livros na imagem — toca no certo pra preencher.`);
      }
    } catch (err) {
      console.error('Erro no scan por foto:', err);
      setQuickMessage('Não consegui ler a imagem — preencha manualmente ou tenta outra foto.');
    } finally {
      setPhotoScanning(false);
    }
  };

  // Salva primeiro, sem aguardar metadados — a fila compartilhada
  // completa ISBN/capa em segundo plano ("Completando dados…")
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      alert('O título do livro é obrigatório.');
      return;
    }

    setSaving(true);
    const newBook: Book = {
      id: crypto.randomUUID(),
      title: title.trim(),
      author: author.trim(),
      status,
      genero: genero.trim() || null,
      paginas: typeof paginas === 'number' ? paginas : null,
      paginasLidas: 0,
      cover: cover.trim() || '',
      codigo_isbn: codigoIsbn.replace(/[^0-9X]/gi, '').toUpperCase() || null,
      comentarios: comentarios.trim() || '',
      citacoes: [],
      deletedCitacoes: [],
      readingEpoch: 0,
      updatedAt: Date.now(),
    };

    try {
      await saveBook(newBook);
      enrichQueue.enqueue([newBook]);
      showToast(`"${title.trim()}" adicionado — completando dados em segundo plano ✨`);
      navigate('/estante');
    } catch (err) {
      console.error('Erro ao adicionar livro:', err);
      alert('Erro ao salvar o livro.');
    } finally {
      setSaving(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) setImportText(text);
    };
    reader.readAsText(file);
  };

  const handleExportCSV = () => {
    if (!books.length) {
      alert('A biblioteca está vazia — nada pra exportar ainda.');
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadBooksCSV(books, `minha-biblioteca-${stamp}.csv`);
  };

  const handleImportBatch = async () => {
    if (!importText.trim()) {
      alert('Cole o conteúdo CSV/JSON ou selecione um arquivo.');
      return;
    }

    const { added, skippedCount, errors } = importBooksContent(importText, books);

    if (added.length === 0) {
      setImportReport(
        `Nenhum novo livro adicionado. ${skippedCount} já existiam na biblioteca. ${
          errors.length ? `Erros: ${errors.join(', ')}` : ''
        }`
      );
      return;
    }

    await saveBatch(added);
    setImportReport(
      `✓ Sucesso! ${added.length} livro(s) importado(s). (${skippedCount} ignorados por duplicidade). ISBN/capas sendo completados em segundo plano.`
    );
    setImportText('');
    enrichQueue.enqueue(added);
  };

  const enrichVisible =
    enrich && (enrich.running || enrich.pending > 0 || enrich.recent.length > 0);

  return (
    <div className="add-book-page" style={{ maxWidth: 760, margin: '0 auto' }}>
      <h2 className="serif" style={{ fontSize: 28, margin: '0 0 16px', color: 'var(--ink)' }}>
        Adicionar Livros à Biblioteca
      </h2>

      {/* Ação principal: scan de reels com IA */}
      <ReelScanner books={books} onAdd={handleScanAdd} />

      {/* Estado da varredura automática de metadados — discreto */}
      {enrichVisible && (
        <div
          style={{
            marginTop: 14,
            background: 'oklch(0.24 0.04 40 / 0.8)',
            border: '1px solid var(--line)',
            borderRadius: 10,
            padding: '10px 14px',
            fontSize: 13,
            color: 'var(--ink)',
          }}
        >
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>
              {enrich!.running || enrich!.pending > 0
                ? `✨ Completando dados dos livros… (${enrich!.done + enrich!.failed}/${enrich!.done + enrich!.failed + enrich!.pending})`
                : `✨ Dados completados — ${enrich!.done} encontrado(s), ${enrich!.failed} sem resultado.`}
              {enrich!.pausedUntil &&
                ` · pausado até ${new Date(enrich!.pausedUntil).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}
            </span>
            {!enrich!.running && enrich!.failed > 0 && (
              <button
                type="button"
                className="link-btn"
                onClick={() => void enrichQueue.retryAll()}
              >
                Tentar novamente
              </button>
            )}
          </div>
          {enrich!.recent.length > 0 && (
            <div
              style={{
                marginTop: 6,
                fontFamily: 'monospace',
                fontSize: 11.5,
                lineHeight: 1.6,
                color: 'var(--ink2)',
                whiteSpace: 'pre-wrap',
              }}
            >
              {enrich!.recent.join('\n')}
            </div>
          )}
        </div>
      )}

      {quickMessage && (
        <div
          style={{
            marginTop: 14,
            background: 'oklch(0.24 0.04 40 / 0.8)',
            border: '1px solid var(--accent)',
            borderRadius: 8,
            padding: '10px 14px',
            fontSize: 14,
          }}
        >
          {quickMessage}
        </div>
      )}

      {/* Alternativas compactas — sem competir com o scan */}
      <section
        style={{
          marginTop: 20,
          background: 'var(--paper2)',
          padding: 20,
          borderRadius: 12,
          border: '1px solid var(--line)',
        }}
      >
        <h3 className="serif" style={{ margin: '0 0 10px', fontSize: 19, color: 'var(--ink)' }}>
          Ou adicione de outro jeito
        </h3>
        <form onSubmit={handleQuickSearch} style={{ display: 'flex', gap: 10 }}>
          <input
            type="text"
            placeholder="Título — Autor ou ISBN"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            style={{
              flex: 1,
              padding: '10px 14px',
              borderRadius: 8,
              background: 'var(--paper)',
              color: 'var(--ink)',
              border: '1px solid var(--line)',
            }}
          />
          <button
            type="submit"
            disabled={quickLoading}
            style={{
              padding: '10px 18px',
              borderRadius: 8,
              background: 'var(--accent)',
              color: '#17100f',
              fontWeight: 700,
              border: 'none',
              cursor: 'pointer',
            }}
          >
            {quickLoading ? 'Buscando…' : 'Buscar'}
          </button>
        </form>
        <p style={{ margin: '8px 0 12px', fontSize: 12, color: 'var(--ink2)' }}>
          Cola um ISBN ou escreve "Título — Autor": preenche o formulário pra você revisar e salvar.
        </p>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <label
            className="pill"
            style={{
              cursor: photoScanning ? 'default' : 'pointer',
              opacity: photoScanning ? 0.6 : 1,
            }}
          >
            {photoScanning ? '📷 Lendo a imagem…' : '📷 Foto da capa'}
            <input
              type="file"
              accept="image/*"
              disabled={photoScanning}
              onChange={handlePhotoScan}
              style={{ display: 'none' }}
            />
          </label>
          <button
            type="button"
            className={`pill ${manualOpen ? 'on' : ''}`}
            onClick={() => setManualOpen((v) => !v)}
          >
            ✍️ Entrada manual
          </button>
          <button
            type="button"
            className={`pill ${importOpen ? 'on' : ''}`}
            onClick={() => setImportOpen((v) => !v)}
          >
            📂 Importar / Exportar
          </button>
        </div>

        {photoCandidates.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
            {photoCandidates.map((c, i) => (
              <button
                key={`${c.title}-${i}`}
                type="button"
                className="pill"
                onClick={() => applyPhotoCandidate(c)}
                style={{ fontSize: 13 }}
              >
                {c.title}
                {c.author ? ` — ${c.author}` : ''}
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Entrada manual — abre pelo chip ou pela busca unificada/foto */}
      {manualOpen && (
        <form
          onSubmit={handleManualSubmit}
          style={{
            marginTop: 16,
            background: 'var(--paper2)',
            padding: 20,
            borderRadius: 12,
            border: '1px solid var(--line)',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          <div className="field">
            <label htmlFor="mTitle" style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
              Título do livro *:
            </label>
            <input
              id="mTitle"
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 8,
                background: 'var(--paper)',
                color: 'var(--ink)',
                border: '1px solid var(--line)',
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="mAuthor" style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
              Autor(a):
            </label>
            <input
              id="mAuthor"
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 8,
                background: 'var(--paper)',
                color: 'var(--ink)',
                border: '1px solid var(--line)',
              }}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="field">
              <label htmlFor="mStatus" style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                Status:
              </label>
              <select
                id="mStatus"
                value={status}
                onChange={(e) => setStatus(e.target.value as BookStatus)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  border: '1px solid var(--line)',
                }}
              >
                <option value="Quero ler">Quero ler</option>
                <option value="Lendo">Lendo</option>
                <option value="Lido">Lido</option>
                <option value="Abandonado">Abandonado</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="mGenero" style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                Gênero:
              </label>
              <input
                id="mGenero"
                type="text"
                placeholder="Ex: Ficção Científica"
                value={genero}
                onChange={(e) => setGenero(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  border: '1px solid var(--line)',
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <div className="field">
              <label htmlFor="mPaginas" style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                Total de páginas:
              </label>
              <input
                id="mPaginas"
                type="number"
                min={0}
                value={paginas}
                onChange={(e) =>
                  setPaginas(e.target.value === '' ? '' : parseInt(e.target.value, 10))
                }
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  border: '1px solid var(--line)',
                }}
              />
            </div>

            <div className="field">
              <label htmlFor="mIsbn" style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                ISBN:
              </label>
              <input
                id="mIsbn"
                type="text"
                placeholder="Ex: 9788535902778"
                value={codigoIsbn}
                onChange={(e) => setCodigoIsbn(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  border: '1px solid var(--line)',
                }}
              />
            </div>

            <div className="field">
              <label htmlFor="mCover" style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                URL da Capa:
              </label>
              <input
                id="mCover"
                type="url"
                placeholder="https://..."
                value={cover}
                onChange={(e) => setCover(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  background: 'var(--paper)',
                  color: 'var(--ink)',
                  border: '1px solid var(--line)',
                }}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="mComent" style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
              Comentários / Observações:
            </label>
            <textarea
              id="mComent"
              rows={3}
              value={comentarios}
              onChange={(e) => setComentarios(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 8,
                background: 'var(--paper)',
                color: 'var(--ink)',
                border: '1px solid var(--line)',
                resize: 'vertical',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            style={{
              padding: '12px 20px',
              borderRadius: 8,
              background: 'var(--green)',
              color: '#0f1a12',
              fontWeight: 800,
              fontSize: 16,
              border: 'none',
              cursor: 'pointer',
              marginTop: 10,
            }}
          >
            {saving ? 'Salvando...' : 'Adicionar à Estante'}
          </button>
        </form>
      )}

      {/* Importação / exportação em lote */}
      {importOpen && (
        <div
          style={{
            marginTop: 16,
            background: 'var(--paper2)',
            padding: 20,
            borderRadius: 12,
            border: '1px solid var(--line)',
          }}
        >
          <p style={{ margin: '0 0 12px', color: 'var(--ink2)', fontSize: 14 }}>
            Faça upload de um arquivo CSV ou JSON de livros, ou cole o conteúdo de texto abaixo:
          </p>

          <input
            type="file"
            accept=".csv, .txt, .json"
            onChange={handleFileUpload}
            style={{ marginBottom: 14, display: 'block' }}
          />

          <textarea
            rows={8}
            placeholder="Cole aqui o conteúdo CSV (com cabeçalhos) ou JSON..."
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--paper)',
              color: 'var(--ink)',
              border: '1px solid var(--line)',
              fontFamily: 'monospace',
              fontSize: 13,
              marginBottom: 14,
            }}
          />

          {importReport && (
            <div
              style={{
                background: 'oklch(0.25 0.05 40 / 0.8)',
                padding: '10px 14px',
                borderRadius: 8,
                marginBottom: 14,
                fontSize: 14,
                color: 'var(--ink)',
              }}
            >
              {importReport}
            </div>
          )}

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              onClick={handleImportBatch}
              style={{
                padding: '10px 20px',
                borderRadius: 8,
                background: 'var(--accent)',
                color: '#17100f',
                fontWeight: 800,
                border: 'none',
                cursor: 'pointer',
              }}
            >
              Processar e Importar Livros
            </button>
            <button
              type="button"
              className="pill"
              onClick={handleExportCSV}
              title="Baixa todos os livros da biblioteca em CSV (Excel/Sheets/Notion)"
            >
              ⬇️ Exportar CSV ({books.length})
            </button>
          </div>
          <p style={{ margin: '12px 0 0', fontSize: 11, color: 'var(--ink2)' }}>
            O CSV traz todos os campos do livro; citações saem como texto legível. Para
            restauração completa (IDs, diário, timestamps), use o backup JSON no header.
          </p>
        </div>
      )}
    </div>
  );
};
