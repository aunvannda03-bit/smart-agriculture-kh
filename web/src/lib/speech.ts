import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lang } from './format';

const LOCALE: Record<Lang, string> = { km: 'km-KH', en: 'en-US' };

/* ---------- Text-to-speech: only offered when the device has a voice for the language ---------- */
export function useTextToSpeech(lang: Lang) {
  const [available, setAvailable] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const check = () => {
      const voices = window.speechSynthesis.getVoices();
      setAvailable(voices.some((v) => v.lang.toLowerCase().startsWith(lang)));
    };
    check();
    window.speechSynthesis.addEventListener?.('voiceschanged', check);
    return () => window.speechSynthesis.removeEventListener?.('voiceschanged', check);
  }, [lang]);

  const speak = useCallback((id: string, text: string) => {
    const synth = window.speechSynthesis;
    if (speakingId === id) { synth.cancel(); setSpeakingId(null); return; }
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LOCALE[lang];
    u.rate = 0.95;
    u.onend = () => setSpeakingId(null);
    u.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    synth.speak(u);
  }, [lang, speakingId]);

  return { available, speak, speakingId };
}

/* ---------- Speech recognition (voice input): Chrome on Android supports km-KH ---------- */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecognition = any;

export function useSpeechInput(lang: Lang, onResult: (text: string) => void) {
  const recRef = useRef<AnyRecognition>(null);
  const [listening, setListening] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const Ctor: AnyRecognition = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined;
  const supported = Boolean(Ctor);

  const start = useCallback(() => {
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = LOCALE[lang];
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e: AnyRecognition) => onResult(e.results[0][0].transcript as string);
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  }, [Ctor, lang, onResult]);

  const stop = useCallback(() => { recRef.current?.stop(); setListening(false); }, []);
  return { supported, listening, start, stop };
}
