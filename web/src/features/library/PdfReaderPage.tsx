// In-app PDF reader: real pages rendered with PDF.js, scroll up and down, zoom, previous/next page,
// download, share, bookmark and the document's contents. Opens Library, Knowledge and Opportunity PDFs.
// URL: /reader?u=<pdf link>&t=<title>[&doc=<library id>][&img=1]
import type { PdfProgress } from '../../lib/pdf';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Download, FileText, Info, List, Loader2, Maximize, Minimize, Minus, Plus, Share2 } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Skeleton } from '../../components/ui/primitives';
import { Sheet } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { readStore, writeStore } from '../../lib/storage';
import { formatLongDate } from '../../lib/format';
import { KEEP_COPY_BYTES, PdfError, downloadPdf, fetchPdfBytes, openPdf, sharePdf } from '../../lib/pdf';

const ZOOMS = [0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4];
const MIN_ZOOM = 0.75, MAX_ZOOM = 4;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));

/** Last page read, per document, so the reader opens where the farmer stopped. */
const lastPage = {
  get: (key: string) => readStore<Record<string, number>>('pdfLastPage', {})[key] ?? 1,
  set: (key: string, page: number) => { const all = readStore<Record<string, number>>('pdfLastPage', {}); all[key] = page; writeStore('pdfLastPage', Object.fromEntries(Object.entries(all).slice(-100))); },
};
/** Bookmarks for PDFs that are not library documents (or when not signed in). */
export const pdfBookmarks = {
  all: () => readStore<{ url: string; title: string; at: string }[]>('pdfBookmarks', []),
  has: (url: string) => pdfBookmarks.all().some((b) => b.url === url),
  toggle: (url: string, title: string) => {
    const all = pdfBookmarks.all();
    const next = all.some((b) => b.url === url) ? all.filter((b) => b.url !== url) : [{ url, title, at: new Date().toISOString() }, ...all].slice(0, 200);
    writeStore('pdfBookmarks', next);
    return next.some((b) => b.url === url);
  },
};

interface OutlineItem { title: string; page: number | null; depth: number }

async function readOutline(doc: PDFDocumentProxy): Promise<OutlineItem[]> {
  const out: OutlineItem[] = [];
  const walk = async (items: Awaited<ReturnType<PDFDocumentProxy['getOutline']>> | null, depth: number) => {
    for (const it of items ?? []) {
      let page: number | null = null;
      try {
        const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
        if (dest && dest[0]) page = (await doc.getPageIndex(dest[0] as never)) + 1;
      } catch { /* an entry without a page: still listed */ }
      out.push({ title: it.title, page, depth });
      if (out.length < 300) await walk(it.items, depth + 1);
    }
  };
  await walk(await doc.getOutline().catch(() => null), 0);
  return out;
}

/** One page: a placeholder until it scrolls near the screen, then rendered sharp for the zoom level. */
function PdfPage({ doc, num, width, aspect, onVisible }: { doc: PDFDocumentProxy; num: number; width: number; aspect: number; onVisible: (n: number, ratio: number) => void }) {
  const { t } = useI18n();
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  const [ratio, setRatio] = useState(aspect);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    // One observer starts rendering a little before the page scrolls into view; another tracks how
    // much of it is on screen now, for the page number.
    const near = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: '600px 0px' });
    const seen = new IntersectionObserver((entries) => { for (const e of entries) onVisible(num, e.isIntersecting ? e.intersectionRatio : 0); },
      { threshold: [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1] });
    near.observe(el); seen.observe(el);
    return () => { near.disconnect(); seen.disconnect(); };
  }, [num, onVisible]);
  useEffect(() => {
    if (!near || !canvas.current) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    void (async () => {
      const page = await doc.getPage(num);
      if (cancelled || !canvas.current) return;
      const base = page.getViewport({ scale: 1 });
      setRatio(base.height / base.width);
      // Sharp on the screen, but no canvas wider than 4096 px (phones run out of memory beyond that).
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5, 4096 / width);
      const viewport = page.getViewport({ scale: (width / base.width) * dpr });
      const c = canvas.current;
      c.width = Math.floor(viewport.width); c.height = Math.floor(viewport.height);
      task = page.render({ canvasContext: c.getContext('2d')!, canvas: c, viewport });
      await task.promise.catch(() => undefined);
    })();
    return () => { cancelled = true; task?.cancel(); };
  }, [near, doc, num, width]);
  return (
    <div ref={wrap} data-page={num} className="relative mx-auto bg-white shadow-card" style={{ width, height: Math.round(width * ratio), scrollMarginTop: 'calc(var(--sat) + 150px)' }}>
      <canvas ref={canvas} className="block h-full w-full" aria-label={t('pdf.pageOf', { page: num, total: doc.numPages })} role="img" />
    </div>
  );
}

export function PdfReaderPage() {
  const { t, n, lang } = useI18n();
  const auth = useAuth();
  const [params] = useSearchParams();
  const url = params.get('u') ?? '';
  const docId = params.get('doc');
  const title = params.get('t') || t('pdf.reader');
  const libDoc = useMemo(() => (docId ? api.doc(docId).then((r) => r) : null), [docId]);
  const [meta, setMeta] = useState<{ thumbnail: string | null; date: string | null; bookmarked: boolean } | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [size, setSize] = useState(0);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<{ code: string; detail?: string } | null>(null);
  // Download progress on the phone (bytes so far, and the size when the server gives it).
  const [progress, setProgress] = useState<PdfProgress | null>(null);

  const [zoom, setZoom] = useState(1);
  const [full, setFull] = useState(false);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [aspect, setAspect] = useState(1.414);
  const [outline, setOutline] = useState<OutlineItem[] | null>(null);
  const [showContents, setShowContents] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [bookmarked, setBookmarked] = useState(() => pdfBookmarks.has(url));
  const [busy, setBusy] = useState<'download' | 'share' | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(360);
  const visible = useRef(new Map<number, number>());
  const key = docId ?? url;

  // Library documents bring their cover, date and bookmark state.
  useEffect(() => {
    if (!libDoc || auth.status !== 'signedIn') return;
    libDoc.then((r) => { setMeta({ thumbnail: r.document.thumbnail ?? null, date: r.document.publishedOn, bookmarked: r.bookmarked }); setBookmarked(r.bookmarked); }).catch(() => undefined);
  }, [libDoc, auth.status]);

  const load = useCallback(() => {
    setError(null); setDoc(null); setBytes(null); setProgress(null);
    let alive = true;
    fetchPdfBytes(url, (p) => { if (alive) setProgress(p); })
      .then(async (b) => {
        const keep = b.length <= KEEP_COPY_BYTES;
        setSize(b.length);
        setProgress({ stage: 'open', done: 0, total: 0 });
        const d = await openPdf(b, keep);
        if (!alive) { void d.destroy(); return; }
        const p1 = await d.getPage(1);
        const v = p1.getViewport({ scale: 1 });
        setAspect(v.height / v.width);
        setBytes(keep ? b : null); setDoc(d);
        readOutline(d).then(setOutline).catch(() => setOutline([]));
      })
      .catch((e) => alive && setError({ code: e instanceof PdfError ? e.code : 'pdf_download_failed', detail: e instanceof PdfError ? e.detail : String(e) }));
    return () => { alive = false; };
  }, [url]);
  useEffect(() => (url ? load() : undefined), [url, load]);
  useEffect(() => () => { void doc?.destroy(); }, [doc]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxWidth(Math.max(240, el.clientWidth - 16)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  const goTo = useCallback((p: number, smooth = true) => {
    if (!doc) return;
    const target = Math.min(Math.max(1, p), doc.numPages);
    const el = scroller.current?.querySelector<HTMLElement>(`[data-page="${target}"]`);
    el?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
    setPage(target); setPageInput(String(target));
  }, [doc]);

  // Open where the farmer stopped last time.
  useEffect(() => {
    if (!doc) return;
    const p = lastPage.get(key);
    if (p > 1) setTimeout(() => goTo(p, false), 80);
  }, [doc, key, goTo]);

  const onVisible = useCallback((num: number, ratio: number) => {
    visible.current.set(num, ratio);
    let best = 1, bestR = -1;
    for (const [k, r] of visible.current) if (r > bestR || (r === bestR && k < best)) { best = k; bestR = r; }
    if (bestR > 0) {
      setPage(best); setPageInput(String(best)); lastPage.set(key, best);
    }
  }, [key]);

  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(null), 3500); };
  usePinchZoom(scroller, pagesRef, zoom, setZoom);
  const pageWidth = Math.round(boxWidth * zoom);

  const toggleBookmark = async () => {
    if (docId && auth.status === 'signedIn') {
      const r = await api.setBookmark(docId, !bookmarked).catch(() => null);
      if (r) { setBookmarked(r.bookmarked); flash(t(r.bookmarked ? 'pdf.bookmarked' : 'pdf.unbookmarked')); }
      return;
    }
    const on = pdfBookmarks.toggle(url, title);
    setBookmarked(on); flash(t(on ? 'pdf.bookmarked' : 'pdf.unbookmarked'));
  };
  const download = async () => {
    if (!bytes) { window.open(url, '_blank', 'noopener'); return; }
    setBusy('download');
    try { const where = await downloadPdf(bytes, title); flash(t('pdf.savedTo', { where })); }
    catch { window.open(url, '_blank', 'noopener'); }
    finally { setBusy(null); }
  };
  const share = async () => {
    setBusy('share');
    try { await sharePdf(bytes, title, url); } catch { /* the farmer closed the share sheet */ } finally { setBusy(null); }
  };

  const sizeText = size ? (size >= 1024 * 1024 ? `${n(size / 1024 / 1024, 1)} MB` : `${n(Math.max(1, Math.round(size / 1024)))} KB`) : '';
  const dateText = meta?.date ? formatLongDate(new Date(`${meta.date}T00:00:00`), lang) : '';

  return (
    <>
      {!full && <PageHeader back title={t('pdf.reader')} />}
      <Page wide className={clsx('space-y-3 pb-48', full ? 'pt-3' : 'pt-4')}>
        {!full && (
          <Card className="flex items-center gap-3 p-3">
            {meta?.thumbnail
              ? <img src={meta.thumbnail} alt="" className="h-20 w-16 shrink-0 rounded-lg object-cover shadow-card" />
              : <span className="flex h-20 w-16 shrink-0 items-center justify-center rounded-lg bg-alert-50 text-alert-700"><FileText size={28} aria-hidden /></span>}
            <div className="min-w-0 flex-1">
              <h1 className="line-clamp-2 font-bold leading-snug">{title}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted">
                <span className="rounded bg-alert-600 px-1 text-[10px] font-bold text-white">PDF</span>
                {[sizeText, dateText, doc ? t('pdf.pages', { n: doc.numPages }) : ''].filter(Boolean).join(' • ')}
              </p>
            </div>
            {docId && <Link to={`/library/${docId}`} aria-label={t('pdf.details')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-muted hover:bg-cream-100"><Info size={20} aria-hidden /></Link>}
          </Card>
        )}

        {/* Toolbar: page number, zoom, full screen, download */}
        <Card className={clsx('sticky z-20 flex items-center gap-1 px-2 py-1.5', full ? 'top-[calc(var(--sat)+8px)]' : 'top-[calc(var(--sat)+80px)]')}>
          <form className="flex items-center gap-1" onSubmit={(e) => { e.preventDefault(); goTo(Number(pageInput) || 1); }}>
            <input aria-label={t('pdf.pageNumber')} inputMode="numeric" value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ''))}
              onBlur={() => goTo(Number(pageInput) || page)} className="h-10 w-12 rounded-xl border border-line text-center font-semibold" disabled={!doc} />
            <span className="text-sm text-ink-muted">/ {doc ? n(doc.numPages) : '–'}</span>
          </form>
          <span className="mx-1 h-6 w-px bg-line" aria-hidden />
          <button type="button" aria-label={t('pdf.zoomOut')} disabled={!doc || zoom <= MIN_ZOOM} onClick={() => setZoom([...ZOOMS].reverse().find((z) => z < zoom - 0.01) ?? MIN_ZOOM)} className="flex h-10 w-10 items-center justify-center rounded-full border border-line disabled:opacity-40"><Minus size={18} aria-hidden /></button>
          <span className="w-12 text-center text-sm font-semibold tabular-nums" aria-live="polite">{n(Math.round(zoom * 100))}%</span>
          <button type="button" aria-label={t('pdf.zoomIn')} disabled={!doc || zoom >= MAX_ZOOM} onClick={() => setZoom(ZOOMS.find((z) => z > zoom + 0.01) ?? MAX_ZOOM)} className="flex h-10 w-10 items-center justify-center rounded-full border border-line disabled:opacity-40"><Plus size={18} aria-hidden /></button>
          <span className="ml-auto" />
          <button type="button" aria-label={t(full ? 'pdf.exitFull' : 'pdf.full')} onClick={() => setFull((v) => !v)} className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-cream-100">{full ? <Minimize size={20} aria-hidden /> : <Maximize size={20} aria-hidden />}</button>
          <button type="button" aria-label={t('pdf.download')} disabled={!doc || busy !== null} onClick={download} className="flex h-10 w-10 items-center justify-center rounded-xl hover:bg-cream-100 disabled:opacity-40">{busy === 'download' ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Download size={20} aria-hidden />}</button>
        </Card>

        {/* Pages */}
        <div ref={scroller} className="touch-pan-x touch-pan-y overflow-x-auto rounded-2xl bg-cream-100 p-2">
          {!doc && !error && (
            <div className="space-y-3 p-2" aria-busy="true">
              <p className="flex items-center justify-center gap-2 py-2 text-sm text-ink-muted"><Loader2 size={16} className="animate-spin" aria-hidden />{!progress ? t('pdf.loading') : progress.stage === 'open' ? t('pdf.stageOpen')
                  : `${t(progress.stage === 'read' ? 'pdf.stageRead' : 'pdf.stageDownload')} ${progress.total > 0 ? `${Math.min(99, Math.round((progress.done / progress.total) * 100))}%` : `${(progress.done / 1048576).toFixed(1)} MB`}`}</p>
              {progress && progress.total > 0 && (
                <div className="mx-auto h-2 w-full max-w-xs overflow-hidden rounded-full bg-cream-200" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress.done / progress.total) * 100)}>
                  <div className="h-full rounded-full bg-leaf-600 transition-all" style={{ width: `${Math.min(100, (progress.done / progress.total) * 100)}%` }} />
                </div>
              )}
              <Skeleton className="mx-auto h-[420px] w-full max-w-md" />
            </div>
          )}
          {error && (
            <div role="alert" className="space-y-3 p-4 text-center">
              <p className="font-semibold text-alert-700">{t(`pdf.err.${error.code}` as 'pdf.err.pdf_download_failed')}</p>
              {error.detail && <p className="break-words text-xs text-ink-muted">{error.detail.slice(0, 200)}</p>}
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={load}>{t('common.retry')}</Button>
              </div>
            </div>
          )}
          {doc && (
            <div ref={pagesRef} className="flex flex-col gap-3 will-change-transform" style={{ width: Math.max(pageWidth, boxWidth) }}>
              {Array.from({ length: doc.numPages }, (_, i) => (
                <PdfPage key={i + 1} doc={doc} num={i + 1} width={pageWidth} aspect={aspect} onVisible={onVisible} />
              ))}
            </div>
          )}
        </div>

        {/* Previous / next, bookmark / share / contents: always at the bottom of the screen */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line/70 bg-cream/95 px-4 pt-2 backdrop-blur" style={{ paddingBottom: 'calc(var(--sab, 0px) + 8px)' }}>
        <div className="mx-auto max-w-3xl space-y-2">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <Button variant="secondary" disabled={!doc || page <= 1} onClick={() => goTo(page - 1)}><ChevronLeft size={18} aria-hidden />{t('pdf.prev')}</Button>
          <span className="rounded-full bg-leaf-50 px-4 py-2 text-sm font-semibold text-leaf-800 tabular-nums">{n(page)} / {doc ? n(doc.numPages) : '–'}</span>
          <Button variant="secondary" disabled={!doc || page >= (doc?.numPages ?? 1)} onClick={() => goTo(page + 1)}>{t('pdf.next')}<ChevronRight size={18} aria-hidden /></Button>
        </div>

        {/* Bookmark / share / contents */}
        <Card className="grid grid-cols-3 divide-x divide-line p-0">
          <button type="button" onClick={toggleBookmark} aria-pressed={bookmarked} className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-sm hover:bg-cream">
            {bookmarked ? <BookmarkCheck size={22} className="text-leaf-700" aria-hidden /> : <Bookmark size={22} aria-hidden />}{t(bookmarked ? 'pdf.saved' : 'pdf.save')}
          </button>
          <button type="button" onClick={share} disabled={busy !== null} className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-sm hover:bg-cream disabled:opacity-50">
            {busy === 'share' ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <Share2 size={22} aria-hidden />}{t('pdf.share')}
          </button>
          <button type="button" onClick={() => setShowContents(true)} disabled={!doc} className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-sm hover:bg-cream disabled:opacity-50">
            <List size={22} aria-hidden />{t('pdf.contents')}
          </button>
        </Card>
        </div>
        </div>
        {toast && <p role="status" className="fixed inset-x-4 bottom-40 z-50 mx-auto max-w-md rounded-2xl bg-ink px-4 py-3 text-center text-sm font-semibold text-white shadow-lift">{toast}</p>}
      </Page>

      <Sheet open={showContents} title={t('pdf.contents')} onClose={() => setShowContents(false)}>
        {outline && outline.length > 0 ? (
          <ul className="divide-y divide-line">
            {outline.map((o, i) => (
              <li key={i}>
                <button type="button" disabled={o.page == null} onClick={() => { setShowContents(false); if (o.page) goTo(o.page); }}
                  className="flex min-h-[48px] w-full items-center gap-2 py-2 text-left disabled:opacity-60" style={{ paddingLeft: o.depth * 16 }}>
                  <span className="flex-1">{o.title}</span>{o.page != null && <span className="text-sm text-ink-muted tabular-nums">{n(o.page)}</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          // No table of contents in the file: jump to any page instead.
          <div className="grid grid-cols-5 gap-2">
            {doc && Array.from({ length: doc.numPages }, (_, i) => (
              <button key={i} type="button" onClick={() => { setShowContents(false); goTo(i + 1); }}
                className={clsx('h-11 rounded-xl border font-semibold', page === i + 1 ? 'border-leaf-600 bg-leaf-50 text-leaf-800' : 'border-line')}>{n(i + 1)}</button>
            ))}
          </div>
        )}
        {outline && outline.length === 0 && <p className="mt-3 text-xs text-ink-muted">{t('pdf.noContents')}</p>}
      </Sheet>
    </>
  );
}

/**
 * Pinch with two fingers to zoom, double-tap to switch between 100% and 200%. While the fingers move,
 * the pages are scaled with a CSS transform (smooth); when they lift, the pages are drawn again sharp
 * at the new size and the spot under the fingers stays in place.
 */
function usePinchZoom(scrollerRef: React.RefObject<HTMLDivElement | null>, pagesRef: React.RefObject<HTMLDivElement | null>, zoom: number, setZoom: (z: number) => void) {
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const pending = useRef<{ ox: number; oy: number; cx: number; cy: number; k: number } | null>(null);

  useEffect(() => {
    const box = scrollerRef.current;
    if (!box) return;
    let start: { dist: number; zoom: number; ox: number; oy: number; cx: number; cy: number } | null = null;
    let ratio = 1;
    let lastTap = 0;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const commit = (newZoom: number, ox: number, oy: number, cx: number, cy: number) => {
      const old = zoomRef.current;
      const z = clampZoom(newZoom);
      if (Math.abs(z - old) < 0.01) return;
      pending.current = { ox, oy, cx, cy, k: z / old };
      setZoom(z);
    };
    const onStart = (e: TouchEvent) => {
      const pages = pagesRef.current;
      if (!pages) return;
      if (e.touches.length === 2) {
        const r = pages.getBoundingClientRect();
        const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        start = { dist: dist(e.touches), zoom: zoomRef.current, ox: cx - r.left, oy: cy - r.top, cx, cy };
        ratio = 1;
        pages.style.transformOrigin = `${start.ox}px ${start.oy}px`;
      } else if (e.touches.length === 1) {
        const now = Date.now();
        if (now - lastTap < 300) {
          const r = pages.getBoundingClientRect();
          const t0 = e.touches[0];
          commit(zoomRef.current > 1.05 ? 1 : 2, t0.clientX - r.left, t0.clientY - r.top, t0.clientX, t0.clientY);
          lastTap = 0;
        } else lastTap = now;
      }
    };
    const onMove = (e: TouchEvent) => {
      if (!start || e.touches.length !== 2 || !pagesRef.current) return;
      e.preventDefault(); // keep the page itself from scrolling while pinching
      ratio = dist(e.touches) / start.dist;
      const live = clampZoom(start.zoom * ratio) / start.zoom;
      pagesRef.current.style.transform = `scale(${live})`;
    };
    const onEnd = (e: TouchEvent) => {
      if (!start || e.touches.length > 1) return;
      const s = start;
      start = null;
      if (pagesRef.current) pagesRef.current.style.transform = '';
      commit(s.zoom * ratio, s.ox, s.oy, s.cx, s.cy);
    };
    box.addEventListener('touchstart', onStart, { passive: true });
    box.addEventListener('touchmove', onMove, { passive: false });
    box.addEventListener('touchend', onEnd);
    box.addEventListener('touchcancel', onEnd);
    return () => {
      box.removeEventListener('touchstart', onStart);
      box.removeEventListener('touchmove', onMove);
      box.removeEventListener('touchend', onEnd);
      box.removeEventListener('touchcancel', onEnd);
    };
  }, [scrollerRef, pagesRef, setZoom]);

  // After the new size is laid out, scroll so the pinched spot is back under the fingers.
  useLayoutEffect(() => {
    const p = pending.current, box = scrollerRef.current, pages = pagesRef.current;
    if (!p || !box || !pages) return;
    pending.current = null;
    const boxRect = box.getBoundingClientRect();
    box.scrollLeft = Math.max(0, p.ox * p.k - (p.cx - boxRect.left) + 8);
    const pagesTop = pages.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: Math.max(0, pagesTop + p.oy * p.k - p.cy), behavior: 'auto' });
  }, [zoom, scrollerRef, pagesRef]);
}

/** Link to the in-app reader for a PDF. */
export const readerLink = (url: string, title: string, docId?: string) =>
  `/reader?${new URLSearchParams({ u: url, t: title, ...(docId ? { doc: docId } : {}) }).toString()}`;
