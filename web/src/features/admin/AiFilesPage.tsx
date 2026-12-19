// Files for the AI: an admin reads every PDF in the app once (knowledge, library), so the assistant can
// answer from what they say. Khmer and scanned PDFs are read by the AI; PDF.js is the fallback.
// Many files: search, a ready / not ready filter and 10/20/30/50 a page; reading goes one file at a
// time with pauses and retries, because the free AI allows only a few requests a minute.
import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { CheckCircle2, CircleDashed, FileText, Filter, Loader2, RefreshCw, Search, Sparkles, XCircle } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Skeleton } from '../../components/ui/primitives';
import { ErrorState } from '../../components/ui/states';
import { inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type AiSource } from '../../lib/api';
import { useApi, useDebounced } from '../../lib/useApi';
import { readStore, writeStore } from '../../lib/storage';
import { searchItems } from '../../shared/search';
import { Pager } from '../library/LibraryPages';
import { Guard } from './AdminPages';

type Status = { s: 'waiting' | 'working' | 'done' | 'partial' | 'failed'; why?: string };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isBusy = (e: unknown) => (e as { code?: string })?.code === 'ai_busy';

/** AI call with patience: when the free AI says "busy", wait and try again (up to 3 times). */
async function patient<T>(f: () => Promise<T>, onWait: (s: number) => void): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await f(); } catch (e) {
      if (!isBusy(e) || i >= 3) throw e;
      const wait = 20 + i * 20;
      onWait(wait);
      await sleep(wait * 1000);
    }
  }
}

/** Reads one PDF: with the AI first (whole PDF, or photos of its pages when it is big), then PDF.js. */
async function readPdf(src: AiSource, models: string[], onWait: (s: number) => void): Promise<{ text: string; by: 'ai' | 'pdf'; why?: string }> {
  const { fetchPdfBytes, pdfPageImages, pdfTextContent } = await import('../../lib/pdf');
  let bytes: Uint8Array;
  try { bytes = await fetchPdfBytes(src.pdfUrl); } catch { throw new Error('download'); }
  let why: string | undefined;
  if (models.length) {
    try {
      const { readDocumentText, MAX_AI_PDF_BYTES } = await import('../../lib/ai/gemini');
      let parts;
      if (bytes.length <= MAX_AI_PDF_BYTES) {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        parts = [{ mimeType: 'application/pdf' as const, base64: btoa(bin) }];
      } else parts = await pdfPageImages(bytes, 30);
      const text = (await patient(() => readDocumentText(models, parts), onWait)).slice(0, 60_000);
      if (text.length >= 20) return { text, by: 'ai' };
    } catch (e) { why = (e as { code?: string })?.code ?? 'ai_failed'; }
  } else why = 'ai_not_enabled';
  const text = await pdfTextContent(bytes);
  if (!text) throw new Error(why ?? 'no_text');
  return { text, by: 'pdf', why };
}

const PER_PAGE = [10, 20, 30, 50];
export function AiFilesPage() {
  const { t, n } = useI18n();
  // Older versions kept each file's text inside the document; move it out first (once).
  const list = useApi(() => api.migrateAiText().catch(() => null).then(() => api.aiSources()).then((r) => r.sources), []);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [running, setRunning] = useState(false);
  const [waitMsg, setWaitMsg] = useState<string | null>(null);
  const stop = useRef(false);
  const [typed, setTyped] = useState('');
  const q = useDebounced(typed.trim());
  const [show, setShow] = useState<'all' | 'todo' | 'done'>('all');
  const [perPage, setPerPage] = useState<number>(() => readStore('aifPerPage', 10));
  const [page, setPage] = useState(1);
  const key = (s: AiSource) => `${s.col}/${s.id}`;
  const done = (s: AiSource) => (status[key(s)]?.s === 'done') || (s.by === 'ai' && s.indexed);

  const run = async (items: AiSource[]) => {
    setRunning(true); stop.current = false;
    setStatus((m) => ({ ...m, ...Object.fromEntries(items.map((s) => [key(s), { s: 'waiting' } as Status])) }));
    const models = await api.aiStatus().then((r) => r.models ?? []).catch(() => [] as string[]);
    for (const [i, s] of items.entries()) {
      if (stop.current) break;
      setStatus((m) => ({ ...m, [key(s)]: { s: 'working' } }));
      const onWait = (sec: number) => setWaitMsg(t('aif.waiting', { s: n(sec) }));
      try {
        const r = await readPdf(s, models, onWait);
        // A summary and keywords go into the catalog the assistant searches first.
        const index = models.length ? await patient(() => import('../../lib/ai/gemini').then((g) => g.summarizeForIndex(models, s.title, r.text)), onWait).catch(() => null) : null;
        await api.setAiSourceText(s.col, s.id, r.text, r.by, index);
        setStatus((m) => ({ ...m, [key(s)]: r.by === 'ai' && index ? { s: 'done' } : { s: 'partial', why: r.why ?? (index ? undefined : 'no_index') } }));
      } catch (e) {
        setStatus((m) => ({ ...m, [key(s)]: { s: 'failed', why: (e as Error).message } }));
      }
      setWaitMsg(null);
      // A short pause between files keeps under the free AI's per-minute limit.
      if (i < items.length - 1 && !stop.current) await sleep(6000);
    }
    setStatus((m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v.s !== 'waiting')));
    setRunning(false);
    list.reload();
  };

  const rows = list.data ?? [];
  const todo = rows.filter((s) => !done(s));
  const shown = useMemo(() => {
    const base = rows.filter((s) => (show === 'all' ? true : show === 'done' ? done(s) : !done(s)));
    // Not ready first, so the work left is at the top.
    const sorted = [...base].sort((a, b) => Number(done(a)) - Number(done(b)) || a.title.localeCompare(b.title, 'km'));
    return searchItems(sorted, q, (s) => s.title).map((x) => x.item);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, show, q, status]);
  useEffect(() => setPage(1), [show, q, perPage]);
  const pages = Math.max(1, Math.ceil(shown.length / perPage));
  const current = Math.min(page, pages);
  const whyText = (why?: string) => (why ? t((`aif.why.${why}` in WHY ? `aif.why.${why}` : 'aif.why.ai_failed') as MessageKey) : '');

  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('aif.title')} subtitle={t('aif.subtitle')} />
      <Page className="space-y-4 pb-10 pt-4">
        <Card className="space-y-3 p-4">
          <p className="text-sm text-ink-soft">{t('aif.body')}</p>
          {list.data && <p className="font-bold text-leaf-800">{t('aif.count', { r: n(rows.length - todo.length), t: n(rows.length) })}</p>}
          {running
            ? <Button variant="secondary" onClick={() => { stop.current = true; }}><Loader2 size={18} className="animate-spin" aria-hidden />{t('aif.stop')}</Button>
            : <Button disabled={!todo.length} onClick={() => void run(todo)}><Sparkles size={18} aria-hidden />{t('aif.readAll', { n: n(todo.length) })}</Button>}
          {waitMsg && <p role="status" className="rounded-xl bg-harvest-50 px-3 py-2 text-sm font-semibold text-harvest-800">{waitMsg}</p>}
          <p className="text-xs text-ink-muted">{t('aif.note')}</p>
        </Card>
        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t('aif.search')}</span>
            <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('aif.search')} className={clsx(inputCls, 'pl-11')} />
          </label>
          <label className="flex h-12 shrink-0 items-center gap-1 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm font-semibold text-leaf-800">
            <Filter size={16} aria-hidden /><span className="sr-only">{t('aif.show')}</span>
            <select value={show} onChange={(e) => setShow(e.target.value as 'all' | 'todo' | 'done')} className="bg-transparent focus:outline-none focus-visible:ring-0">
              <option value="all">{t('aif.showAll', { n: n(rows.length) })}</option>
              <option value="todo">{t('aif.showTodo', { n: n(todo.length) })}</option>
              <option value="done">{t('aif.showDone', { n: n(rows.length - todo.length) })}</option>
            </select>
          </label>
        </div>
        {list.failed && <Card><ErrorState error={list.error} onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        <Card className="divide-y divide-line overflow-hidden">
          {shown.slice((current - 1) * perPage, current * perPage).map((s) => {
            const st = status[key(s)];
            const ok = done(s);
            return (
              <div key={key(s)} className="flex items-center gap-3 px-4 py-3">
                <FileText size={20} className="shrink-0 text-alert-700" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold">{s.title}</p>
                  <p className="text-xs text-ink-muted">
                    {t(`aif.col.${s.col}` as 'aif.col.library')} · {st?.s === 'waiting' ? t('aif.queued') : st?.s === 'working' ? t('aif.working')
                      : ok ? t('aif.byAi', { n: n(s.chars) }) : s.chars ? t('aif.byPdf', { n: n(s.chars) }) : t('aif.notRead')}
                  </p>
                  {(st?.s === 'partial' || st?.s === 'failed') && st.why && <p className="text-xs font-semibold text-alert-700">{whyText(st.why)}</p>}
                </div>
                {st?.s === 'working' ? <Loader2 size={20} className="animate-spin text-leaf-700" aria-label={t('aif.working')} />
                  : st?.s === 'failed' ? <XCircle size={20} className="text-alert-700" aria-label={t('aif.failed')} />
                  : ok ? <CheckCircle2 size={20} className="text-leaf-700" aria-hidden />
                  : <CircleDashed size={20} className="text-ink-faint" aria-hidden />}
                <button type="button" disabled={running} aria-label={t('aif.readOne')} onClick={() => void run([s])} className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100 disabled:opacity-40"><RefreshCw size={18} aria-hidden /></button>
              </div>
            );
          })}
          {list.data && shown.length === 0 && <p className="p-4 text-sm text-ink-muted">{rows.length ? t('com.searchNone') : t('aif.none')}</p>}
        </Card>
        {shown.length > 0 && (
          <>
            <label className="flex h-11 w-fit items-center gap-2 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
              <Filter size={16} className="text-leaf-700" aria-hidden /><span className="text-ink-muted">{t('kl.perPage')}</span>
              <select value={perPage} onChange={(e) => { const v = Number(e.target.value); setPerPage(v); writeStore('aifPerPage', v); }} className="bg-transparent font-bold text-leaf-800 focus:outline-none focus-visible:ring-0">
                {PER_PAGE.map((v) => <option key={v} value={v}>{n(v)}</option>)}
              </select>
            </label>
            <Pager page={current} pages={pages} total={shown.length} onPage={setPage} />
          </>
        )}
      </Page>
    </Guard>
  );
}
const WHY: Record<string, true> = { 'aif.why.ai_busy': true, 'aif.why.ai_failed': true, 'aif.why.ai_not_enabled': true, 'aif.why.download': true, 'aif.why.no_text': true, 'aif.why.no_index': true, 'aif.why.ai_blocked': true, 'aif.why.network_error': true };
