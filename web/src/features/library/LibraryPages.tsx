import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DOC_CATS, subcategoriesFor, subcategoryLabel } from '../../data/knowledge';
import { TextInput, inputCls } from '../../components/ui/form';
import { ArrowUpDown, BarChart3, BookMarked, BookOpen, Bookmark, BookmarkCheck, Bug, CalendarDays, ChevronLeft, ChevronRight, CloudOff, Download, Droplets, ExternalLink, FileBarChart, FileText, Filter, Fish, FlaskConical, Info, Leaf, LogIn, Mountain, PawPrint, Search, ShieldCheck, Stethoscope, Trash2, Trees, Warehouse, Wheat, Gavel, Landmark, Scale } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Segmented, Skeleton } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, cloudMode, type Doc, type DocCategory, type DocSummary } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { readStore, writeStore } from '../../lib/storage';
import { useApi, useDebounced } from '../../lib/useApi';
import { formatLongDate, formatNumericDate } from '../../lib/format';
import { readerLink } from './PdfReaderPage';
import { useDocThumb } from './docThumbs';

const CATS = DOC_CATS as readonly DocCategory[];

/* ---------- Offline copies: documents the farmer saved stay readable without a connection ---------- */
export const offlineDocs = {
  all: (): Record<string, Doc & { savedAt: string }> => readStore('offlineDocs', {}),
  get: (id: string) => offlineDocs.all()[id] ?? null,
  save: (d: Doc) => writeStore('offlineDocs', { ...offlineDocs.all(), [d.id]: { ...d, savedAt: new Date().toISOString() } }),
  remove: (id: string) => { const all = offlineDocs.all(); delete all[id]; writeStore('offlineDocs', all); },
};

const title = (d: DocSummary, lang: 'km' | 'en') => (lang === 'en' && d.titleEn) || d.titleKm;

/** Icon and colour per category, for cards without a cover image. */
const CAT_LOOK: Record<DocCategory, { Icon: typeof Wheat; tint: string }> = {
  legal: { Icon: Gavel, tint: 'bg-alert-50 text-alert-700' }, policy: { Icon: Scale, tint: 'bg-sky-50 text-sky-800' }, officers: { Icon: Landmark, tint: 'bg-leaf-50 text-leaf-800' },
  crops: { Icon: Wheat, tint: 'bg-leaf-50 text-leaf-700' }, livestock: { Icon: PawPrint, tint: 'bg-harvest-50 text-harvest-700' },
  aquaculture: { Icon: Fish, tint: 'bg-sky-50 text-sky-700' }, rubber: { Icon: Trees, tint: 'bg-leaf-50 text-leaf-800' },
  diseases: { Icon: Stethoscope, tint: 'bg-alert-50 text-alert-700' }, pests: { Icon: Bug, tint: 'bg-alert-50 text-alert-700' },
  soil: { Icon: Mountain, tint: 'bg-soil-50 text-soil-700' }, fertilizer: { Icon: FlaskConical, tint: 'bg-soil-50 text-soil-700' },
  pesticide_safety: { Icon: ShieldCheck, tint: 'bg-harvest-50 text-harvest-700' }, organic: { Icon: Leaf, tint: 'bg-leaf-50 text-leaf-700' },
  post_harvest: { Icon: Warehouse, tint: 'bg-harvest-50 text-harvest-700' }, water: { Icon: Droplets, tint: 'bg-sky-50 text-sky-700' }, statistics: { Icon: BarChart3, tint: 'bg-sky-50 text-sky-800' },
  report: { Icon: FileBarChart, tint: 'bg-sky-50 text-sky-800' }, other: { Icon: FileText, tint: 'bg-cream-100 text-ink-soft' },
};

export function docCategoryLabel(d: Pick<DocSummary, 'category' | 'subcategory' | 'categoryOther'>, t: (k: MessageKey) => string, lang: string) {
  return subcategoryLabel(d.category, d.subcategory, lang) ?? (d.category === 'other' && d.categoryOther ? d.categoryOther : t(`dc.${d.category}` as MessageKey));
}

/** Where a card goes: straight to the PDF reader when there is a PDF, otherwise the document page. */
export const docLink = (d: DocSummary, lang: 'km' | 'en') => (d.pdfUrl ? readerLink(d.pdfUrl, title(d, lang), d.id) : `/library/${d.id}`);

function DocCard({ d, offline }: { d: DocSummary; offline?: boolean }) {
  const { t, lang } = useI18n();
  const look = CAT_LOOK[d.category] ?? CAT_LOOK.other;
  const date = d.publishedOn ? new Date(`${d.publishedOn}T00:00:00`) : new Date(d.updatedAt);
  const auth = useAuth();
  const ref = useRef<HTMLAnchorElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !d.pdfUrl || d.thumbnail) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setVisible(true); io.disconnect(); } });
    io.observe(el);
    return () => io.disconnect();
  }, [d.pdfUrl, d.thumbnail]);
  const thumb = useDocThumb(d, visible, cloudMode && auth.can('knowledge:manage'));
  return (
    <Link ref={ref} to={docLink(d, lang)} className="block min-w-0">
      <Card className="flex h-full gap-3 p-2.5 transition-shadow hover:shadow-lift">
        <div className="relative aspect-[12/17] w-[30%] max-w-[150px] shrink-0 overflow-hidden rounded-xl border border-line/60 bg-white">
          {thumb
            ? <img src={thumb} alt="" loading="lazy" className="h-full w-full object-contain" />
            : <span className={clsx('flex h-full w-full items-center justify-center', look.tint)}><look.Icon size={30} aria-hidden /></span>}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-1 py-0.5">
          <span className={clsx('inline-flex max-w-full items-center gap-1 self-start rounded-full px-2.5 py-1 text-xs font-semibold', look.tint)}>
            <look.Icon size={13} className="shrink-0" aria-hidden /><span>{docCategoryLabel(d, t, lang)}</span>
          </span>
          <p className="line-clamp-4 text-base font-bold leading-snug">{title(d, lang)}</p>
          <div className="mt-auto flex items-center gap-1 text-ink-muted">
            <CalendarDays size={13} className="shrink-0" aria-hidden />
            <span className="whitespace-nowrap text-xs tabular-nums">{formatNumericDate(date, lang)}</span>
            {offline && <CloudOff size={12} className="shrink-0 text-sky-700" aria-label={t('lib.savedOffline')} />}
            {d.isDemo && <span className="shrink-0 font-semibold text-harvest-700">{t('common.demo')}</span>}
            <span className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-leaf-50 text-leaf-700"><ChevronRight size={14} aria-hidden /></span>
          </div>
        </div>
      </Card>
    </Link>
  );
}

const PER_PAGE = [10, 15, 20] as const;
type Sort = 'new' | 'old' | 'az';

/** Page numbers to show: always 1 and the last, the current one and its neighbours, with … between. */
export function pageItems(current: number, total: number): (number | '…')[] {
  const set = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total));
  if (current <= 3) [2, 3].forEach((p) => p <= total && set.add(p));
  const sorted = [...set].sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  sorted.forEach((p, i) => { if (i && p - sorted[i - 1] > 1) out.push('…'); out.push(p); });
  return out;
}

export function Pager({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (p: number) => void }) {
  const { t, n } = useI18n();
  return (
    <nav aria-label={t('lib.pages')} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)} className="px-3"><ChevronLeft size={18} aria-hidden />{t('lib.prev')}</Button>
        <div className="flex items-center gap-1.5">
          {pageItems(page, pages).map((p, i) => p === '…'
            ? <span key={`e${i}`} className="px-1 text-ink-muted" aria-hidden>…</span>
            : <button key={p} type="button" onClick={() => onPage(p)} aria-current={p === page ? 'page' : undefined} aria-label={t('lib.pageN', { n: p })}
                className={clsx('h-10 min-w-[40px] rounded-full px-2 font-semibold tabular-nums', p === page ? 'bg-leaf-700 text-white' : 'border border-line bg-white')}>{n(p)}</button>)}
        </div>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)} className="px-3">{t('lib.next')}<ChevronRight size={18} aria-hidden /></Button>
      </div>
      <p className="flex items-center justify-center gap-2 rounded-2xl bg-leaf-50 px-3 py-2 text-sm text-ink-soft"><Info size={16} aria-hidden />{t('lib.totalLine', { total, page, pages })}</p>
    </nav>
  );
}

/** Cards two per row, with page size, sort and page numbers. */
export function DocGrid({ docs, offlineIds }: { docs: DocSummary[]; offlineIds?: Set<string> }) {
  const { t, lang } = useI18n();
  const [perPage, setPerPage] = useState<number>(() => readStore('libPerPage', 10));
  const [sort, setSort] = useState<Sort>('new');
  const [page, setPage] = useState(1);
  const top = useRef<HTMLDivElement>(null);
  const sorted = useMemo(() => {
    const at = (d: DocSummary) => d.publishedOn ?? d.updatedAt.slice(0, 10);
    const copy = [...docs];
    if (sort === 'az') copy.sort((a, b) => title(a, lang).localeCompare(title(b, lang), lang));
    else copy.sort((a, b) => (sort === 'new' ? at(b).localeCompare(at(a)) : at(a).localeCompare(at(b))));
    return copy;
  }, [docs, sort, lang]);
  const pages = Math.max(1, Math.ceil(sorted.length / perPage));
  const current = Math.min(page, pages);
  useEffect(() => setPage(1), [docs, perPage, sort]);
  const go = (p: number) => { setPage(p); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  return (
    <div ref={top} className="scroll-mt-24 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <label className="flex h-11 items-center gap-2 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
          <Filter size={16} className="text-leaf-700" aria-hidden /><span className="text-ink-muted">{t('lib.perPage')}</span>
          <select value={perPage} onChange={(e) => { const v = Number(e.target.value); setPerPage(v); writeStore('libPerPage', v); }} className="bg-transparent font-bold text-leaf-800 focus:outline-none">
            {PER_PAGE.map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        </label>
        <label className="flex h-11 items-center gap-1.5 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
          <ArrowUpDown size={16} aria-hidden /><span className="sr-only">{t('lib.sort')}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="bg-transparent font-semibold focus:outline-none">
            <option value="new">{t('lib.sortNew')}</option><option value="old">{t('lib.sortOld')}</option><option value="az">{t('lib.sortAz')}</option>
          </select>
        </label>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {sorted.slice((current - 1) * perPage, current * perPage).map((d) => <DocCard key={d.id} d={d} offline={offlineIds?.has(d.id)} />)}
      </div>
      <Pager page={current} pages={pages} total={sorted.length} onPage={go} />
    </div>
  );
}

export function LibraryPage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const live = auth.status === 'signedIn';
  const [tab, setTab] = useState<'all' | 'bookmarks' | 'offline'>(live ? 'all' : 'offline');
  const [cat, setCat] = useState<DocCategory | ''>('');
  const [sub, setSub] = useState('');
  const [typed, setTyped] = useState('');
  const [otherTyped, setOtherTyped] = useState('');
  const q = useDebounced([typed, cat === 'other' ? otherTyped : ''].map((x) => x.trim()).filter(Boolean).join(' '));
  const query = useMemo(() => { const p = new URLSearchParams(); if (cat) p.set('category', cat); if (sub) p.set('subcategory', sub); if (q) p.set('q', q); const s = p.toString(); return s ? `?${s}` : ''; }, [cat, sub, q]);
  const subs = cat ? subcategoriesFor(cat) : [];
  const list = useApi(() => (tab === 'bookmarks' ? api.bookmarks() : api.library(query)).then((r) => r.documents), [tab, query], live && tab !== 'offline');
  const saved = Object.values(offlineDocs.all());
  const offlineIds = new Set(saved.map((d) => d.id));

  return (
    <>
      <PageHeader back title={t('lib.title')} />
      <Page wide className="space-y-4 pt-5">
        <Segmented label={t('lib.title')} value={tab} onChange={setTab}
          options={[{ value: 'all', label: t('lib.all') }, { value: 'bookmarks', label: t('lib.bookmarks') }, { value: 'offline', label: t('lib.saved') }]} />
        {tab === 'all' && live && (
          <>
            <div className="relative">
              <Search size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
              <label htmlFor="lib-q" className="sr-only">{t('lib.search')}</label>
              <input id="lib-q" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('lib.search')} className="h-12 w-full rounded-2xl border border-line bg-white pl-12 pr-4 text-base focus:border-leaf-500 focus:outline-none" />
            </div>
            {/* Filters under the search: category, then the item within it (e.g. Crops → Rice). */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="lib-cat" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('lib.category')}</label>
                <select id="lib-cat" value={cat} onChange={(e) => { setCat(e.target.value as DocCategory | ''); setSub(''); }} className={inputCls}>
                  <option value="">{t('lib.all')}</option>
                  {CATS.map((c) => <option key={c} value={c}>{t(`dc.${c}` as MessageKey)}</option>)}
                </select>
              </div>
              {subs.length > 0 && (
                <div>
                  <label htmlFor="lib-sub" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('lib.subcategory')}</label>
                  <select id="lib-sub" value={sub} onChange={(e) => setSub(e.target.value)} className={inputCls}>
                    <option value="">{t('lib.all')}</option>
                    {subs.map((g) => (
                      <optgroup key={g.group.km} label={lang === 'km' ? g.group.km : g.group.en}>
                        {g.items.map((it) => <option key={it.id} value={it.id}>{lang === 'km' ? it.km : it.en}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </div>
              )}
              {cat === 'other' && (
                <TextInput label={t('common.otherSpecify')} value={otherTyped} autoFocus onChange={(e) => setOtherTyped(e.target.value)} placeholder={t('common.otherPlaceholder')} />
              )}
            </div>
          </>
        )}
        {tab !== 'offline' && !live && (
          <Card><EmptyState icon={<BookOpen size={28} />} title={t('lib.title')} body={t('common.signInToUse')}
            action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card>
        )}
        {tab !== 'offline' && live && (
          <>
            {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
            {!list.data && !list.failed && <div className="grid grid-cols-1 gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-40" />)}</div>}
            {list.data?.length === 0 && <Card><EmptyState icon={<BookMarked size={28} />} title={t('lib.empty')} body={t('lib.emptySub')} /></Card>}
            {list.data && list.data.length > 0 && <DocGrid docs={list.data} offlineIds={offlineIds} />}
          </>
        )}
        {tab === 'offline' && (
          saved.length === 0
            ? <Card><EmptyState icon={<CloudOff size={28} />} title={t('lib.offlineEmpty')} /></Card>
            : <DocGrid docs={saved} offlineIds={offlineIds} />
        )}
      </Page>
    </>
  );
}

export function DocumentPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const live = useAuth().status === 'signedIn';
  const local = offlineDocs.get(id);
  const remote = useApi(() => api.doc(id), [id], live);
  const [isSaved, setSaved] = useState(!!local);
  const [bookmarked, setBookmarked] = useState<boolean | null>(null);
  const doc: Doc | null = remote.data?.document ?? local;
  const fromOffline = !remote.data && !!local;
  const isBookmarked = bookmarked ?? remote.data?.bookmarked ?? false;

  if (!doc) {
    return (
      <>
        <PageHeader back title={t('lib.title')} />
        <Page className="pt-5">{remote.failed ? <Card><ErrorState onRetry={remote.reload} /></Card> : <Skeleton className="h-96" />}</Page>
      </>
    );
  }
  const body = (lang === 'en' && doc.bodyEn) || doc.bodyKm;
  return (
    <>
      <PageHeader back title={t(`dc.${doc.category}` as MessageKey)} />
      <Page className="space-y-5 pt-5 pb-8">
        {fromOffline && <Notice tone="info">{t('lib.offlineNote')}</Notice>}
        {doc.isDemo && <Notice tone="warning">{t('lib.demoDoc')}</Notice>}
        <article className="space-y-4">
          <h2 className="text-2xl font-bold leading-snug sm:text-3xl">{title(doc, lang)}</h2>
          <Card className="divide-y divide-line text-sm">
            {doc.publisher && <div className="flex justify-between gap-3 px-4 py-2.5"><span className="text-ink-muted">{t('lib.publisher')}</span><span className="text-right font-semibold">{doc.publisher}</span></div>}
            {doc.publishedOn && <div className="flex justify-between gap-3 px-4 py-2.5"><span className="text-ink-muted">{t('lib.published')}</span><span className="font-semibold">{formatLongDate(new Date(`${doc.publishedOn}T00:00:00`), lang)}</span></div>}
            {doc.reviewedAt && <div className="flex items-center justify-between gap-3 px-4 py-2.5"><span className="flex items-center gap-1 text-ink-muted"><ShieldCheck size={16} className="text-leaf-600" aria-hidden />{t('lib.reviewed')}</span><span className="font-semibold">{formatLongDate(new Date(doc.reviewedAt), lang)}</span></div>}
          </Card>
          <div className="flex flex-wrap gap-2">
            {live && (
              <Button variant="secondary" aria-pressed={isBookmarked} onClick={async () => { const r = await api.setBookmark(doc.id, !isBookmarked); setBookmarked(r.bookmarked); }}>
                {isBookmarked ? <BookmarkCheck size={18} aria-hidden /> : <Bookmark size={18} aria-hidden />}{isBookmarked ? t('lib.bookmarked') : t('lib.bookmark')}
              </Button>
            )}
            {isSaved
              ? <Button variant="ghost" onClick={() => { offlineDocs.remove(doc.id); setSaved(false); }}><Trash2 size={18} aria-hidden />{t('lib.removeOffline')}</Button>
              : <Button variant="secondary" onClick={() => { offlineDocs.save(doc); setSaved(true); }}><Download size={18} aria-hidden />{t('lib.saveOffline')}</Button>}
          </div>
          {doc.pdfUrl && (
            <Link to={readerLink(doc.pdfUrl, title(doc, lang), doc.id)} className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-leaf-700 px-4 font-semibold text-white">
              <FileText size={22} aria-hidden /><span className="flex-1">{t('lib.openPdf')}</span><ChevronRight size={18} aria-hidden />
            </Link>
          )}
          <div className={clsx('space-y-4 text-[1.05rem] leading-8 text-ink-soft')}>
            {body.split(/\n{2,}/).map((para, i) => <p key={i} className="whitespace-pre-line">{para}</p>)}
          </div>
          {doc.sourceUrl && <a href={doc.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-[44px] items-center gap-2 font-semibold text-leaf-700"><ExternalLink size={18} aria-hidden />{t('lib.openSource')}</a>}
        </article>
      </Page>
    </>
  );
}
