import clsx from 'clsx';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, FileText, FolderOpen, ImagePlus, Images, Loader2, LogIn, Mic, PlugZap, RotateCcw, SendHorizonal, ShieldAlert, Sparkles, X } from 'lucide-react';
import { PageHeader } from '../../components/layout/AppShell';
import { Button } from '../../components/ui/primitives';
import { ConfirmDialog } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { readStore, writeStore } from '../../lib/storage';
import { useMic } from '../../lib/speech';
import { mmss } from '../../lib/audio';
import { api, cloudMode } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { AiError, MAX_AI_PDF_BYTES, askGemini, fileForAi, type AiTurn } from '../../lib/ai/gemini';
import { systemPrompt } from '../../lib/ai/prompt';

// user: the farmer · assistant: Gemini's answer · error: why there is no answer · system: AI not available here
interface ChatMessage { id: string; role: 'user' | 'system' | 'assistant' | 'error'; text?: string; hadPhoto?: boolean; photoUrl?: string; fileName?: string; retry?: string }
/** Earlier turns sent with each question, so follow-ups make sense (kept short for slow connections). */
const HISTORY_TURNS = 10;

const SUGGESTED: MessageKey[] = ['ai.q1', 'ai.q2', 'ai.q3', 'ai.q4'];

export function AssistantPage() {
  const { t, lang } = useI18n();
  const [params, setParams] = useSearchParams();
  const authEarly = useAuth();
  const signedInAi = cloudMode && authEarly.status === 'signedIn';
  // Signed in: the conversation is kept with the account (Firestore) and comes back on every login/device.
  // Demo: on this device only.
  const [messages, setMessages] = useState<ChatMessage[]>(() => (signedInAi ? [] : readStore<ChatMessage[]>('chat', [])));
  const [historyReady, setHistoryReady] = useState(!signedInAi);
  const [input, setInput] = useState('');
  const [photo, setPhoto] = useState<{ url: string; name: string; file: Blob; pdf: boolean } | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [attachErr, setAttachErr] = useState<string | null>(null);
  const auth = authEarly;
  // Gemini through Firebase, as in Digital Care: only in Firebase mode with someone signed in.
  const aiReady = cloudMode && auth.status === 'signedIn';
  // Firebase is set up but the person is looking at the sample farm: the AI needs their account.
  const needsSignIn = cloudMode && auth.status === 'demo';
  const navigate = useNavigate();
  const [thinking, setThinking] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [usesFarm, setUsesFarm] = useState(false);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  useEffect(() => {
    if (!aiReady) return;
    api.aiStatus().then((s) => setRemaining(s.remaining)).catch(() => undefined);
    let cancelled = false;
    api.aiHistory.get()
      .then((r) => { if (!cancelled) setMessages((now) => [...r.messages.map((m) => ({ id: m.id, role: m.role, text: m.text, hadPhoto: m.hadPhoto })), ...now]); })
      .catch(() => undefined)
      .finally(() => { if (!cancelled) setHistoryReady(true); });
    return () => { cancelled = true; };
  }, [aiReady]);
  /** Topic the farmer came from (knowledge page): its articles go to the AI as references. */
  const topicRef = useRef<{ sector?: string; item?: string; topic?: string }>({});
  const [confirmClear, setConfirmClear] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const voice = useMic(lang, (text) => setInput((v) => (v ? `${v} ${text}` : text)));

  // Persist text only; object URLs for photos are session-scoped.
  useEffect(() => { if (!aiReady) writeStore('chat', messages.map(({ photoUrl: _p, ...m }) => m)); }, [messages, aiReady]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages]);

  const ask = useCallback(async (question: string, image: Blob | null, earlier: ChatMessage[]) => {
    setThinking(true);
    try {
      const start = await api.aiStart({ question, ...topicRef.current });
      setRemaining(start.remaining);
      setUsesFarm(!!start.context);
      const history: AiTurn[] = earlier
        .filter((m) => (m.role === 'user' || m.role === 'assistant') && m.text)
        .slice(-HISTORY_TURNS)
        .map((m) => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text! }));
      const today = new Date().toISOString().slice(0, 10);
      const text = await askGemini(start.models, systemPrompt(lang, 'chat', start.context, today, start.references),
        [...history, { role: 'user', text: question || (image?.type === 'application/pdf' ? t('ai.fileAttached') : t('ai.photoAttached')) }], image ? await fileForAi(image) : null);
      setMessages((m) => [...m, { id: `a${Date.now()}`, role: 'assistant', text }]);
      // Saved with the account so the conversation is still there next time (best effort).
      void api.aiHistory.add([{ role: 'user', text: question, hadPhoto: !!image }, { role: 'assistant', text }]).catch(() => undefined);
    } catch (err) {
      const code = err instanceof AiError ? err.code : (err as { code?: string })?.code;
      const detail = (err as { detail?: string })?.detail;
      setMessages((m) => [...m, { id: `e${Date.now()}`, role: 'error', text: errorMessage(lang, { code: code ?? 'ai_failed' }) + (detail ? `\n(${detail})` : ''), retry: image ? undefined : question }]);
    } finally {
      setThinking(false);
    }
  }, [lang, t]);

  const send = useCallback((text: string, withPhoto?: { url: string; file: Blob; pdf?: boolean; name?: string } | null) => {
    const clean = text.trim();
    if ((!clean && !withPhoto) || thinking) return;
    const now = Date.now();
    const earlier = messagesRef.current;
    setMessages((m) => [
      ...m,
      { id: `u${now}`, role: 'user', text: clean || undefined, hadPhoto: Boolean(withPhoto), photoUrl: withPhoto && !withPhoto.pdf ? withPhoto.url : undefined, fileName: withPhoto?.pdf ? withPhoto.name : undefined },
      // Without AI here (demo or server mode), say so honestly — never a made-up answer.
      ...(aiReady ? [] : [{ id: `s${now}`, role: 'system' as const }]),
    ]);
    setInput('');
    setPhoto(null);
    if (aiReady) void ask(clean, withPhoto?.file ?? null, earlier);
  }, [aiReady, ask, thinking]);

  // Deep links: /assistant?q=... sends a question (Home ask bar, knowledge pages with k=sector:item:topic);
  // ?topic=cultivation pre-fills. Waits for the saved conversation, so the new question comes last.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (!historyReady || deepLinked.current) return;
    deepLinked.current = true;
    const q = params.get('q');
    const topic = params.get('topic');
    const [sector, item, tp] = (params.get('k') ?? '').split(':');
    if (sector && item) topicRef.current = { sector, item, topic: tp || undefined };
    if (q) send(q);
    else if (topic === 'cultivation') setInput(t('ai.q2'));
    if (q || topic) setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historyReady]);

  const onSubmit = (e: FormEvent) => { e.preventDefault(); send(input, photo); };

  const pick = (f: File | undefined) => {
    setAttachErr(null);
    if (!f) return;
    const pdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!pdf && f.type && !f.type.startsWith('image/')) return;
    if (pdf && f.size > MAX_AI_PDF_BYTES) { setAttachErr(t('ai.fileTooLarge')); return; }
    setPhoto({ url: URL.createObjectURL(f), name: f.name, file: f, pdf });
  };

  return (
    <div className="flex min-h-[calc(100vh-var(--sat))] flex-col">
      <PageHeader
        back
        title={t('ai.title')}
        subtitle={t('ai.subtitle')}
        actions={messages.length > 0 && (
          <Button variant="ghost" size="icon" aria-label={t('ai.clear')} onClick={() => setConfirmClear(true)}><RotateCcw size={20} aria-hidden /></Button>
        )}
      />
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 pb-[calc(8rem+var(--sab))] pt-4 sm:px-6">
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

        {!historyReady && <p role="status" className="mt-4 flex items-center gap-2 text-sm text-ink-muted"><Loader2 size={16} className="animate-spin" aria-hidden />{t('ai.loadingHistory')}</p>}
        {historyReady && messages.length === 0 && (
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
                  {m.fileName && <p className="mb-2 flex items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-sm"><FileText size={16} aria-hidden /><span className="truncate">{m.fileName}</span></p>}
                  {!m.photoUrl && !m.fileName && m.hadPhoto && <p className="mb-1 text-xs text-leaf-100">📷 {t('ai.photoAttached')}</p>}
                  {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                </div>
              </li>
            ) : m.role === 'assistant' ? (
              <li key={m.id} className="flex gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-leaf-700 text-white"><Sparkles size={20} aria-hidden /></span>
                <div className="max-w-[85%] rounded-3xl rounded-tl-md border border-line bg-white px-4 py-3 shadow-card">
                  <p className="whitespace-pre-wrap">{m.text}</p>
                  <p className="mt-2 border-t border-line pt-2 text-xs text-ink-muted">{t('ai.answerNote')}</p>
                </div>
              </li>
            ) : m.role === 'error' ? (
              <li key={m.id} className="flex gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-alert-50 text-alert-700"><AlertTriangle size={20} aria-hidden /></span>
                <div role="alert" className="max-w-[85%] rounded-3xl rounded-tl-md border border-alert-100 bg-alert-50 px-4 py-3 text-alert-700">
                  <p className="whitespace-pre-line break-words">{m.text}</p>
                  {m.retry && !thinking && (
                    <button type="button" className="mt-2 text-sm font-bold underline" onClick={() => { setMessages((all) => all.filter((x) => x.id !== m.id)); void ask(m.retry!, null, messagesRef.current.filter((x) => x.id !== m.id).slice(0, -1)); }}>
                      {t('ai.retry')}
                    </button>
                  )}
                </div>
              </li>
            ) : (
              <li key={m.id} className="flex gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cream-100 text-ink-muted"><PlugZap size={20} aria-hidden /></span>
                <div className="max-w-[85%] rounded-3xl rounded-tl-md border border-dashed border-ink-faint/60 bg-cream-100 px-4 py-3">
                  <p className="font-bold text-ink-soft">{t(needsSignIn ? 'ai.signInTitle' : 'ai.notConnectedTitle')}</p>
                  <p className="mt-1 text-sm text-ink-muted">{t(needsSignIn ? 'ai.signInBody' : 'ai.notConnectedBody')}</p>
                  {needsSignIn && (
                    <Button className="mt-3" onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button>
                  )}
                </div>
              </li>
            ),
          )}
          {thinking && (
            <li className="flex items-center gap-3 text-ink-muted">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-leaf-50 text-leaf-700"><Loader2 size={20} className="animate-spin" aria-hidden /></span>
              <span role="status">{t('ai.thinking')}</span>
            </li>
          )}
        </ol>
        {aiReady && (remaining !== null || usesFarm) && (
          <p className="mt-4 text-center text-xs text-ink-faint">
            {remaining !== null && t('ai.remaining', { n: remaining })}
            {usesFarm && <><br />{t('ai.contextOn')}</>}
          </p>
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form onSubmit={onSubmit} className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-cream/95 px-3 pb-[max(0.75rem,var(--sab))] pt-3 backdrop-blur md:left-24 lg:left-72">
        <div className="mx-auto max-w-3xl">
          {photo && (
            <div className="mb-2 flex items-center gap-2">
              {photo.pdf
                ? <span className="flex h-14 w-14 items-center justify-center rounded-xl bg-alert-50 text-alert-700"><FileText size={24} aria-hidden /></span>
                : <img src={photo.url} alt="" className="h-14 w-14 rounded-xl object-cover" />}
              <span className="flex-1 truncate text-sm text-ink-muted">{photo.name}</span>
              <Button variant="ghost" size="icon" aria-label={t('scan.remove')} onClick={() => setPhoto(null)}><X size={18} aria-hidden /></Button>
            </div>
          )}
          {!!voice.error && <p role="alert" className="mb-2 rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{/NotAllowed|Permission|denied/i.test(String((voice.error as Error)?.name ?? '') + String((voice.error as Error)?.message ?? '')) ? t('ai.micDenied') : t('ai.voiceFailed')}</p>}
          {attachErr && <p role="alert" className="mb-2 rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{attachErr}</p>}
          {attachOpen && (
            <div role="menu" className="mb-2 grid grid-cols-2 gap-2">
              <button type="button" role="menuitem" onClick={() => { setAttachOpen(false); galleryRef.current?.click(); }} className="flex min-h-[64px] items-center gap-3 rounded-2xl border border-line bg-white px-3 py-2 text-left shadow-card hover:bg-cream-100">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-leaf-50 text-leaf-700"><Images size={22} aria-hidden /></span>
                <span className="min-w-0"><span className="block font-semibold">{t('ai.attachGallery')}</span><span className="block text-xs text-ink-muted">{t('ai.attachGalleryHint')}</span></span>
              </button>
              <button type="button" role="menuitem" onClick={() => { setAttachOpen(false); fileRef.current?.click(); }} className="flex min-h-[64px] items-center gap-3 rounded-2xl border border-line bg-white px-3 py-2 text-left shadow-card hover:bg-cream-100">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><FolderOpen size={22} aria-hidden /></span>
                <span className="min-w-0"><span className="block font-semibold">{t('ai.attachFile')}</span><span className="block text-xs text-ink-muted">{t('ai.attachFileHint')}</span></span>
              </button>
            </div>
          )}
          <div className="flex items-end gap-2 rounded-3xl border border-line bg-white p-1.5 shadow-card">
            {/* Two pickers: the phone's gallery (photos), and the file manager (images or a PDF). */}
            <input ref={galleryRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            <input ref={fileRef} type="file" accept="image/*,application/pdf,.pdf" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" onClick={() => setAttachOpen((v) => !v)} aria-label={t('ai.attach')} aria-expanded={attachOpen} aria-haspopup="menu" className={clsx('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl hover:bg-cream-100', attachOpen ? 'bg-leaf-50 text-leaf-700' : 'text-ink-muted')}>
              <ImagePlus size={22} aria-hidden />
            </button>
            <label htmlFor="ai-input" className="sr-only">{t('ai.placeholder')}</label>
            <textarea
              id="ai-input"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input, photo); } }}
              placeholder={voice.listening ? `${t('ai.listening')} ${mmss(voice.seconds)} · ${t('ai.tapToStop')}` : voice.working ? t('ai.transcribing') : t('ai.placeholder')}
              className="max-h-32 min-h-[48px] flex-1 resize-none border-0 bg-transparent px-1 py-3 text-base shadow-none outline-none ring-0 placeholder:text-ink-faint focus:border-0 focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            {voice.supported && (
              <button type="button" disabled={voice.working} onClick={voice.listening ? voice.stop : voice.start} aria-label={t('ai.voice')} aria-pressed={voice.listening} className={clsx('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl', voice.listening ? 'animate-pulse bg-alert-500 text-white' : 'text-leaf-700 hover:bg-leaf-50')}>
                {voice.working ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <Mic size={22} aria-hidden />}
              </button>
            )}
            <button type="submit" disabled={(!input.trim() && !photo) || thinking} aria-label={t('ai.send')} className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-leaf-700 text-white transition-colors hover:bg-leaf-800 disabled:bg-ink-faint/40">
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
        onConfirm={() => { setMessages([]); setConfirmClear(false); topicRef.current = {}; if (aiReady) void api.aiHistory.clear().catch(() => undefined); }}
      />
    </div>
  );
}
