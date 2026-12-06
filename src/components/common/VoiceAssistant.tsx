import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDictation } from '../../hooks/useDictation';
import {
  committedText,
  createGrammarSession,
  type GrammarChecker,
  type GrammarSnapshot,
  type GrammarSuggestion,
} from '../../core/business/dictation';
import { resolveGrammarChecker } from '../../core/business/language-tool';
import { getMetaValue } from '../../core/storage/idb';

interface Props {
  text: string;
  onText(text: string): void;
}

/**
 * Bloco compartilhado de ditado + sugestões gramaticais — o mesmo para
 * o caderno de resenhas e o editor de citações. Microfone só liga por
 * gesto; parciais nunca entram no texto; sugestões exigem aceite
 * individual. Sem LanguageTool configurado, a gramática avisa
 * "indisponível" e a escrita segue normal.
 */
export const VoiceAssistant: React.FC<Props> = ({ text, onText }) => {
  const dictation = useDictation();
  const [checker, setChecker] = useState<GrammarChecker | null | undefined>(undefined);
  const [snap, setSnap] = useState<GrammarSnapshot>({ status: 'idle', suggestions: [] });
  const [ignored, setIgnored] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    void resolveGrammarChecker(getMetaValue).then((c) => {
      if (alive) setChecker(c);
    });
    return () => {
      alive = false;
    };
  }, []);

  const session = useMemo(
    () => createGrammarSession({ checker: checker ?? null }),
    [checker]
  );
  useEffect(() => session.subscribe(setSnap), [session]);
  useEffect(() => () => session.dispose(), [session]);
  useEffect(() => session.update(text), [session, text]);

  // Finais do ditado entram no texto (parciais são só exibição)
  const lastCommitted = useRef('');
  useEffect(() => {
    if (!dictation.state) return;
    const committed = committedText(dictation.state);
    if (committed !== lastCommitted.current) {
      lastCommitted.current = committed;
      onText(committed);
    }
  }, [dictation.state, onText]);

  const toggleMic = () => {
    if (dictation.listening) dictation.stop();
    else {
      lastCommitted.current = text;
      dictation.start(text);
    }
  };

  const key = (s: GrammarSuggestion) => `${s.offset}:${s.original}->${s.replacement}`;
  const visible = snap.suggestions.filter((s) => !ignored.has(key(s)));

  return (
    <div className="voice-assist">
      <div className="voice-row">
        <button
          type="button"
          className={`pill ${dictation.listening ? 'on' : ''}`}
          disabled={!dictation.supported}
          title={
            dictation.supported
              ? 'Ditar em português — o navegador pode processar o áudio remotamente'
              : 'Este navegador não tem reconhecimento de voz'
          }
          onClick={toggleMic}
        >
          {dictation.listening ? '⏹ Parar de ditar' : '🎙️ Ditar'}
        </button>
        {dictation.listening && dictation.state?.interim && (
          <span className="voice-interim">“{dictation.state.interim}”</span>
        )}
        {snap.status === 'unavailable' && (
          <span className="voice-note">Sugestões gramaticais indisponíveis</span>
        )}
      </div>

      {visible.length > 0 && (
        <div className="voice-sugs">
          {visible.map((s) => (
            <span key={key(s)} className="voice-sug">
              <span className="voice-sug-text" title={s.reason}>
                “{s.original}” → “{s.replacement}”
              </span>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  const next = session.apply(s, text);
                  if (next !== null) onText(next);
                }}
              >
                Aceitar
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => setIgnored((prev) => new Set(prev).add(key(s)))}
              >
                Ignorar
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
