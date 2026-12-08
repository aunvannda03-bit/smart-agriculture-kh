import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DOC_CATS, subcategoriesFor } from '../../data/knowledge';
import { inputCls } from '../../components/ui/form';
import { FileText, BookMarked, BookOpen, Bookmark, BookmarkCheck, CloudOff, Download, ExternalLink, LogIn, Search, ShieldCheck, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Segmented, Skeleton } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type Doc, type DocCategory, type DocSummary } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { readStore, writeStore } from '../../lib/storage';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';

const CATS = DOC_CATS as readonly DocCategory[];

/* ---------- Offline copies: documents the farmer saved stay readable without a connection ---------- */
export const offlineDocs = {
  all: (): Record<string, Doc & { savedAt: string }> => readStore('offlineDocs', {}),
  get: (id: string) => offlineDocs.all()[id] ?? null,
  save: (d: Doc) => writeStore('offlineDocs', { ...offlineDocs.all(), [d.id]: { ...d, savedAt: new Date().toISOString() } }),
  remove: (id: string) => { const all = offlineDocs.all(); delete all[id]; writeStore('offlineDocs', all); },
};

const title = (d: DocSummary, lang: 'km' | 'en') => (lang === 'en' && d.titleEn) || d.titleKm;
const summary = (d: DocSummary, lang: 'km' | 'en') => (lang === 'en' && d.summaryEn) || d.summaryKm;

function DocCard({ d, offline }: { d: DocSummary; offline?: boolean }) {
  const { t, lang } = useI18n();
  return (
    <Link to={`/library/${d.id}`}>
      <Card className="flex h-full flex-col gap-2 p-4 transition-shadow hover:shadow-lift">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="green">{t(`dc.${d.category}` as MessageKey)}</Badge>
          {d.isDemo && <Badge tone="amber">{t('common.demo')}</Badge>}
          {offline && <Badge tone="blue"><CloudOff size={12} aria-hidden />{t('lib.savedOffline')}</Badge>}
        </div>
        <p className="font-bold leading-snug">{title(d, lang)}</p>
        {summary(d, lang) && <p className="line-clamp-2 text-sm text-ink-muted">{summary(d, lang)}</p>}
        <p className="mt-auto text-xs text-ink-faint">{d.publisher}{d.publishedOn ? ` · ${formatLongDate(new Date(`${d.publishedOn}T00:00:00`), lang)}` : ''}</p>
      </Card>
    </Link>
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
  const [q, setQ] = useState('');
  const query = useMemo(() => { const p = new URLSearchParams(); if (cat) p.set('category', cat); if (sub) p.set('subcategory', sub); if (q.trim()) p.set('q', q.trim()); const s = p.toString(); return s ? `?${s}` : ''; }, [cat, sub, q]);
  const subs = cat ? subcategoriesFor(cat) : [];
  const list = useApi(() => (tab === 'bookmarks' ? api.bookmarks() : api.library(query)).then((r) => r.documents), [tab, query], live && tab !== 'offline');
  const saved = Object.values(offlineDocs.all());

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
              <input id="lib-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('lib.search')} className="h-12 w-full rounded-2xl border border-line bg-white pl-12 pr-4 text-base focus:border-leaf-500 focus:outline-none" />
            </div>
            {/* Filters under the search: category, then the item within it (e.g. Crops → Rice). */}
            <div className="grid gap-3 sm:grid-cols-2">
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
            {!list.data && !list.failed && <div className="grid gap-3 sm:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div>}
            {list.data?.length === 0 && <Card><EmptyState icon={<BookMarked size={28} />} title={t('lib.empty')} body={t('lib.emptySub')} /></Card>}
            {list.data && list.data.length > 0 && <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.data.map((d) => <DocCard key={d.id} d={d} offline={!!offlineDocs.get(d.id)} />)}</div>}
          </>
        )}
        {tab === 'offline' && (
          saved.length === 0
            ? <Card><EmptyState icon={<CloudOff size={28} />} title={t('lib.offlineEmpty')} /></Card>
            : <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{saved.map((d) => <DocCard key={d.id} d={d} offline />)}</div>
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
            <div className="flex justify-between gap-3 px-4 py-2.5"><span className="text-ink-muted">{t('lib.publisher')}</span><span className="text-right font-semibold">{doc.publisher}</span></div>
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
            <a href={doc.pdfUrl} target="_blank" rel="noreferrer noopener" className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-leaf-700 px-4 font-semibold text-white">
              <FileText size={22} aria-hidden /><span className="flex-1">{t('lib.openPdf')}</span><ExternalLink size={18} aria-hidden />
            </a>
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
