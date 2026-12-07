import clsx from 'clsx';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ImagePlus, Mic, PlugZap, RotateCcw, SendHorizonal, ShieldAlert, Sparkles, X } from 'lucide-react';
import { PageHeader } from '../../components/layout/AppShell';
import { Button } from '../../components/ui/primitives';
import { ConfirmDialog } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { readStore, writeStore } from '../../lib/storage';
import { useSpeechInput } from '../../lib/speech';

interface ChatMessage { id: string; role: 'user' | 'system'; text?: string; hadPhoto?: boolean; photoUrl?: string }

const SUGGESTED: MessageKey[] = ['ai.q1', 'ai.q2', 'ai.q3', 'ai.q4'];

export function AssistantPage() {
  const { t, lang } = useI18n();
  const [params, setParams] = useSearchParams();
  const [messages, setMessages] = useState<ChatMessage[]>(() => readStore<ChatMessage[]>('chat', []));
  const [input, setInput] = useState('');
  const [photo, setPhoto] = useState<{ url: string; name: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const voice = useSpeechInput(lang, (text) => setInput((v) => (v ? `${v} ${text}` : text)));

  // Persist text only; object URLs for photos are session-scoped.
  useEffect(() => { writeStore('chat', messages.map(({ photoUrl: _p, ...m }) => m)); }, [messages]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages]);

  const send = useCallback((text: string, withPhoto?: { url: string } | null) => {
    const clean = text.trim();
    if (!clean && !withPhoto) return;
    const now = Date.now();
    setMessages((m) => [
      ...m,
      { id: `u${now}`, role: 'user', text: clean || undefined, hadPhoto: Boolean(withPhoto), photoUrl: withPhoto?.url },
      // Honest status reply — no fabricated AI answer until the backend provider is configured (Phase 4).
      { id: `s${now}`, role: 'system' },
    ]);
    setInput('');
    setPhoto(null);
  }, []);

  // Deep links: /assistant?q=... sends the question from the Home ask bar; ?topic=cultivation pre-fills.
  useEffect(() => {
    const q = params.get('q');
    const topic = params.get('topic');
    if (q) send(q);
    else if (topic === 'cultivation') setInput(t('ai.q2'));
    if (q || topic) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSubmit = (e: FormEvent) => { e.preventDefault(); send(input, photo); };

  return (
    <div className="flex min-h-[calc(100vh-7rem)] flex-col md:min-h-screen">
      <PageHeader
        title={t('ai.title')}
        subtitle={t('ai.subtitle')}
        actions={messages.length > 0 && (
          <Button variant="ghost" size="icon" aria-label={t('ai.clear')} onClick={() => setConfirmClear(true)}><RotateCcw size={20} aria-hidden /></Button>
        )}
      />
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pb-40 pt-4 sm:px-6 md:pb-32">
        <div className="mb-4 flex gap-2 rounded-2xl bg-leaf-50 p-3 text-xs text-leaf-800">
          <ShieldAlert size={16} className="mt-0.5 shrink-0" aria-hidden />
          <p>{t('ai.safety')}</p>
        </div>

        {/* Assistant welcome */}
        <div className="flex gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-leaf-700 text-white"><Sparkles size={20} aria-hidden /></span>
          <div className="max-w-[85%] rounded-3xl rounded-tl-md border border-line bg-white px-4 py-3 shadow-card">
            <p>{t('ai.welcome')}</p>
          </div>
        </div>

        {messages.length === 0 && (
          <div className="mt-6">
            <p className="mb-3 text-sm font-semibold text-ink-muted">{t('ai.suggested')}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {SUGGESTED.map((k) => (
                <button key={k} type="button" onClick={() => send(t(k))} className="min-h-[56px] rounded-2xl border border-line bg-white px-4 py-3 text-left text-sm font-medium text-ink-soft shadow-card transition-colors hover:border-leaf-300 hover:bg-leaf-50">
                  {t(k)}
                </button>
              ))}
            </div>
          </div>
        )}

        <ol className="mt-4 space-y-4" aria-live="polite">
          {messages.map((m) =>
            m.role === 'user' ? (
              <li key={m.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-3xl rounded-tr-md bg-leaf-700 px-4 py-3 text-white">
                  <span className="sr-only">{t('ai.you')}: </span>
                  {m.photoUrl && <img src={m.photoUrl} alt={t('ai.photoAttached')} className="mb-2 max-h-48 rounded-2xl object-cover" />}
                  {!m.photoUrl && m.hadPhoto && <p className="mb-1 text-xs text-leaf-100">📷 {t('ai.photoAttached')}</p>}
                  {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                </div>
              </li>
            ) : (
              <li key={m.id} className="flex gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cream-100 text-ink-muted"><PlugZap size={20} aria-hidden /></span>
                <div className="max-w-[85%] rounded-3xl rounded-tl-md border border-dashed border-ink-faint/60 bg-cream-100 px-4 py-3">
                  <p className="font-bold text-ink-soft">{t('ai.notConnectedTitle')}</p>
                  <p className="mt-1 text-sm text-ink-muted">{t('ai.notConnectedBody')}</p>
                </div>
              </li>
            ),
          )}
        </ol>
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form onSubmit={onSubmit} className="fixed inset-x-0 bottom-16 z-30 border-t border-line bg-cream/95 px-3 pb-8 pt-3 backdrop-blur md:bottom-0 md:pb-3 md:left-24 lg:left-72">
        <div className="mx-auto max-w-3xl">
          {photo && (
            <div className="mb-2 flex items-center gap-2">
              <img src={photo.url} alt="" className="h-14 w-14 rounded-xl object-cover" />
              <span className="flex-1 truncate text-sm text-ink-muted">{photo.name}</span>
              <Button variant="ghost" size="icon" aria-label={t('scan.remove')} onClick={() => setPhoto(null)}><X size={18} aria-hidden /></Button>
            </div>
          )}
          <div className="flex items-end gap-2 rounded-3xl border border-line bg-white p-1.5 shadow-card">
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setPhoto({ url: URL.createObjectURL(f), name: f.name });
              e.target.value = '';
            }} />
            <button type="button" onClick={() => fileRef.current?.click()} aria-label={t('ai.attach')} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-ink-muted hover:bg-cream-100">
              <ImagePlus size={22} aria-hidden />
            </button>
            <label htmlFor="ai-input" className="sr-only">{t('ai.placeholder')}</label>
            <textarea
              id="ai-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input, photo); } }}
              placeholder={voice.listening ? t('ai.listening') : t('ai.placeholder')}
              className="max-h-32 min-h-[48px] flex-1 resize-none bg-transparent px-1 py-3 text-base placeholder:text-ink-faint focus:outline-none"
            />
            {voice.supported && (
              <button type="button" onClick={voice.listening ? voice.stop : voice.start} aria-label={t('ai.voice')} aria-pressed={voice.listening} className={clsx('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', voice.listening ? 'bg-alert-500 text-white' : 'text-leaf-700 hover:bg-leaf-50')}>
                <Mic size={22} aria-hidden />
              </button>
            )}
            <button type="submit" disabled={!input.trim() && !photo} aria-label={t('ai.send')} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-leaf-700 text-white transition-colors hover:bg-leaf-800 disabled:bg-ink-faint/40">
              <SendHorizonal size={20} aria-hidden />
            </button>
          </div>
        </div>
      </form>

      <ConfirmDialog
        open={confirmClear}
        danger
        title={t('ai.clearConfirmTitle')}
        body={t('ai.clearConfirmBody')}
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => { setMessages([]); setConfirmClear(false); }}
      />
    </div>
  );
}
