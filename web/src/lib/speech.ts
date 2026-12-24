import { useCallback, useEffect, useRef, useState } from 'react';
import { cloudMode } from './api';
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

/* ---------- Voice input in the app: record, then the AI writes down what was said ---------- */
// Android's in-app browser has no working speech recognition, so the app records a short clip
// (up to 60 s) and asks the AI (Gemini) to write it down, in Khmer or English.
export type VoiceState = 'idle' | 'recording' | 'transcribing';

export function useVoiceInput(lang: Lang, onResult: (text: string) => void, onError?: (e: unknown) => void) {
  const [state, setState] = useState<VoiceState>('idle');
  const [seconds, setSeconds] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const supported = typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

  const cleanup = () => {
    if (timer.current) clearInterval(timer.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
  };
  useEffect(() => () => { rec.current?.state === 'recording' && rec.current.stop(); cleanup(); }, []);

  const start = useCallback(async () => {
    if (state !== 'idle') return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      stream.current = s;
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported?.(t));
      const r = new MediaRecorder(s, type ? { mimeType: type, audioBitsPerSecond: 32_000 } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onstop = async () => {
        cleanup();
        const blob = new Blob(chunks, { type: r.mimeType || type || 'audio/webm' });
        if (blob.size < 2000) { setState('idle'); return; }
        setState('transcribing');
        try {
          const [{ transcribeAudio }, { api }] = await Promise.all([import('./ai/gemini'), import('./api')]);
          const models = (await api.aiStatus().catch(() => null))?.models ?? ['gemini-2.5-flash', 'gemini-2.5-flash-lite'];
          const text = await transcribeAudio(models, blob, lang);
          if (text) onResult(text);
        } catch (e) { onError?.(e); } finally { setState('idle'); }
      };
      rec.current = r;
      r.start();
      setSeconds(0); setState('recording');
      timer.current = setInterval(() => setSeconds((x) => { if (x + 1 >= 60) r.state === 'recording' && r.stop(); return x + 1; }), 1000);
    } catch (e) { cleanup(); setState('idle'); onError?.(e); }
  }, [state, lang, onResult, onError]);

  const stop = useCallback(() => { if (rec.current?.state === 'recording') rec.current.stop(); }, []);
  return { supported, state, seconds, start, stop };
}

/** The microphone button: recording + AI in Firebase mode (works in the Android app), browser speech otherwise. */
export function useMic(lang: Lang, onText: (text: string) => void) {
  const [error, setError] = useState<unknown>(null);
  const rec = useVoiceInput(lang, (t) => { setError(null); onText(t); }, setError);
  const web = useSpeechInput(lang, onText);
  if (cloudMode && rec.supported) {
    return { supported: true, listening: rec.state === 'recording', working: rec.state === 'transcribing', seconds: rec.seconds, error,
      start: () => { setError(null); void rec.start(); }, stop: rec.stop };
  }
  return { supported: web.supported, listening: web.listening, working: false, seconds: 0, error: null as unknown, start: web.start, stop: web.stop };
}
