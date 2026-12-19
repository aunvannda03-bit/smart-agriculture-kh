// Files for the AI: an admin reads every PDF in the app once (knowledge, library), so the assistant can
// answer from what they say. Khmer and scanned PDFs are read by the AI; PDF.js is the fallback.
import { useRef, useState } from 'react';
import { CheckCircle2, CircleDashed, FileText, Loader2, RefreshCw, Sparkles, XCircle } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Skeleton } from '../../components/ui/primitives';
import { ErrorState } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import { api, type AiSource } from '../../lib/api';
import { useApi } from '../../lib/useApi';
import { Guard } from './AdminPages';

type Status = 'working' | 'done' | 'failed';

/** Reads one PDF: with the AI first (whole PDF, or photos of its pages when it is big), then PDF.js. */
async function readPdf(src: AiSource, models: string[]): Promise<{ text: string; by: 'ai' | 'pdf' }> {
  const { fetchPdfBytes, pdfPageImages, pdfTextContent } = await import('../../lib/pdf');
  const bytes = await fetchPdfBytes(src.pdfUrl);
  if (models.length) {
    try {
      const { readDocumentText, MAX_AI_PDF_BYTES } = await import('../../lib/ai/gemini');
      let parts;
      if (bytes.length <= MAX_AI_PDF_BYTES) {
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        parts = [{ mimeType: 'application/pdf' as const, base64: btoa(bin) }];
      } else parts = await pdfPageImages(bytes, 30);
      const text = (await readDocumentText(models, parts)).slice(0, 60_000);
      if (text.length >= 20) return { text, by: 'ai' };
    } catch { /* fall back to PDF.js below */ }
  }
  const text = await pdfTextContent(bytes);
  if (!text) throw new Error('no_text');
  return { text, by: 'pdf' };
}

export function AiFilesPage() {
  const { t, n } = useI18n();
  // Older versions kept each file's text inside the document; move it out first (once).
  const list = useApi(() => api.migrateAiText().catch(() => null).then(() => api.aiSources()).then((r) => r.sources), []);
  const [status, setStatus] = useState<Record<string, Status>>({});
  const [running, setRunning] = useState(false);
  const stop = useRef(false);
  const key = (s: AiSource) => `${s.col}/${s.id}`;

  const run = async (items: AiSource[]) => {
    setRunning(true); stop.current = false;
    const models = await api.aiStatus().then((r) => r.models ?? []).catch(() => [] as string[]);
    for (const s of items) {
      if (stop.current) break;
      setStatus((m) => ({ ...m, [key(s)]: 'working' }));
      try {
        const { text, by } = await readPdf(s, models);
        // A summary and keywords go into the catalog the assistant searches first.
        const index = models.length ? await import('../../lib/ai/gemini').then((g) => g.summarizeForIndex(models, s.title, text)).catch(() => null) : null;
        await api.setAiSourceText(s.col, s.id, text, by, index);
        setStatus((m) => ({ ...m, [key(s)]: 'done' }));
      } catch { setStatus((m) => ({ ...m, [key(s)]: 'failed' })); }
    }
    setRunning(false);
    list.reload();
  };

  const rows = list.data ?? [];
  const ready = rows.filter((s) => s.by === 'ai' && s.indexed).length;
  const todo = rows.filter((s) => s.by !== 'ai' || !s.indexed);
  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('aif.title')} subtitle={t('aif.subtitle')} />
      <Page className="space-y-4 pb-10 pt-4">
        <Card className="space-y-3 p-4">
          <p className="text-sm text-ink-soft">{t('aif.body')}</p>
          {list.data && <p className="font-bold text-leaf-800">{t('aif.count', { r: n(ready), t: n(rows.length) })}</p>}
          <div className="flex flex-wrap gap-2">
            {running
              ? <Button variant="secondary" onClick={() => { stop.current = true; }}><Loader2 size={18} className="animate-spin" aria-hidden />{t('aif.stop')}</Button>
              : <Button disabled={!todo.length} onClick={() => void run(todo)}><Sparkles size={18} aria-hidden />{t('aif.readAll', { n: n(todo.length) })}</Button>}
          </div>
          <p className="text-xs text-ink-muted">{t('aif.note')}</p>
        </Card>
        {list.failed && <Card><ErrorState error={list.error} onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        <Card className="divide-y divide-line overflow-hidden">
          {rows.map((s) => {
            const st = status[key(s)];
            return (
              <div key={key(s)} className="flex items-center gap-3 px-4 py-3">
                <FileText size={20} className="shrink-0 text-alert-700" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm font-semibold">{s.title}</p>
                  <p className="text-xs text-ink-muted">{t(`aif.col.${s.col}` as 'aif.col.library')} · {s.chars ? t(s.by === 'ai' ? 'aif.byAi' : 'aif.byPdf', { n: n(s.chars) }) : t('aif.notRead')}</p>
                </div>
                {st === 'working' ? <Loader2 size={20} className="animate-spin text-leaf-700" aria-label={t('aif.working')} />
                  : st === 'failed' ? <XCircle size={20} className="text-alert-700" aria-label={t('aif.failed')} />
                  : st === 'done' || (s.by === 'ai' && s.indexed) ? <CheckCircle2 size={20} className="text-leaf-700" aria-hidden />
                  : <CircleDashed size={20} className="text-ink-faint" aria-hidden />}
                <button type="button" disabled={running} aria-label={t('aif.readOne')} onClick={() => void run([s])} className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100 disabled:opacity-40"><RefreshCw size={18} aria-hidden /></button>
              </div>
            );
          })}
          {list.data && rows.length === 0 && <p className="p-4 text-sm text-ink-muted">{t('aif.none')}</p>}
        </Card>
      </Page>
    </Guard>
  );
}
