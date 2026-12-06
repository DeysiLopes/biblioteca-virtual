import { useCallback, useEffect, useRef, useState } from 'react';
import {
  startDictation,
  pushResult,
  stopDictation,
  type DictationState,
} from '../core/business/dictation';

type SpeechRecognitionCtor = new () => {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: any) => void) | null;
  start(): void;
  stop(): void;
};

const getCtor = (): SpeechRecognitionCtor | null =>
  typeof window !== 'undefined'
    ? ((window as any).SpeechRecognition ??
      (window as any).webkitSpeechRecognition ??
      null)
    : null;

export interface Dictation {
  supported: boolean;
  listening: boolean;
  state: DictationState | null;
  /** Liga o microfone por gesto da pessoa; devolve false se sem suporte */
  start(base: string): boolean;
  stop(): void;
}

/**
 * Adaptador web do microfone — SpeechRecognition do navegador. O aviso
 * sobre processamento remoto do áudio fica na UI. O mic sempre morre
 * quando o componente desmonta.
 */
export function useDictation(): Dictation {
  const [state, setState] = useState<DictationState | null>(null);
  const recRef = useRef<ReturnType<SpeechRecognitionCtor['prototype']['constructor']> | any>(null);
  const supported = !!getCtor();

  const stop = useCallback(() => {
    try {
      recRef.current?.stop();
    } catch {
      /* já parado */
    }
  }, []);

  const start = useCallback((base: string) => {
    const Ctor = getCtor();
    if (!Ctor) return false;
    try {
      const rec = new Ctor();
      rec.lang = 'pt-BR';
      rec.continuous = true;
      rec.interimResults = true;
      setState(startDictation(base));
      rec.onresult = (e: any) => {
        setState((prev) => {
          if (!prev) return prev;
          let s = prev;
          for (let i = e.resultIndex; i < e.results.length; i++) {
            s = pushResult(s, {
              index: i,
              text: e.results[i][0].transcript,
              final: e.results[i].isFinal,
            });
          }
          return { ...s };
        });
      };
      const finish = () =>
        setState((prev) => (prev ? stopDictation(prev) : prev));
      rec.onend = finish;
      rec.onerror = finish;
      recRef.current = rec;
      rec.start();
      return true;
    } catch {
      setState(null);
      return false;
    }
  }, []);

  // Mic nunca sobrevive à tela
  useEffect(
    () => () => {
      try {
        recRef.current?.stop();
      } catch {
        /* noop */
      }
    },
    []
  );

  return {
    supported,
    listening: !!state?.listening,
    state,
    start,
    stop,
  };
}
