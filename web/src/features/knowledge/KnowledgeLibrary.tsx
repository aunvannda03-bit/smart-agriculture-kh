// Everything admins added under one crop or animal: guide articles, PDF documents, audio articles and
// pictures, in four tabs with search, a topic filter, page numbers and an in-app audio player.
// Each topic's main article (written on the item page) is listed under "Articles" too.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowUpDown, Bookmark, BookmarkCheck, BookOpenText, CalendarDays, ChevronRight, Clock3, FileText, Filter, Headphones, Image as ImageIcon,
  Library, Loader2, Mic, Pause, Pencil, Play, Plus, Search, Sparkles, Trash2, X,
} from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Segmented, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState } from '../../components/ui/states';
import { SelectInput, Sheet, TextInput, inputCls, todayIso } from '../../components/ui/form';
import { PhotoPicker } from '../../components/ui/PhotoPicker';
import { CoverField, PdfField } from '../../components/ui/PdfField';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type KnowledgeEntry, type KnowledgeEntryKind } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi, useDebounced } from '../../lib/useApi';
import { readStore, writeStore } from '../../lib/storage';
import { formatNumericDate } from '../../lib/format';
import { searchItems } from '../../shared/search';
import { audioDuration, cachedAudioSrc, mmss, smallThumb, streamUrl } from '../../lib/audio';
import { findItem, label, topicsFor } from '../../data/knowledge';
import { Pager } from '../library/LibraryPages';
import { useDocThumb } from '../library/docThumbs';
import { readerLink } from '../library/PdfReaderPage';

const KINDS: KnowledgeEntryKind[] = ['article', 'pdf', 'audio', 'image'];
const KIND_ICON: Record<Tab, typeof FileText> = { all: Library, article: BookOpenText, pdf: FileText, audio: Headphones, image: ImageIcon };
type Tab = KnowledgeEntryKind | 'all';
const TABS: Tab[] = ['all', 'article', 'pdf', 'audio', 'image'];
const PER_PAGE_OPTIONS = [10, 15, 20];

/** Saved entries (on this phone). */
const marks = {
  all: () => new Set(readStore<string[]>('kBookmarks', [])),
  toggle: (id: string) => { const s = marks.all(); if (s.has(id)) s.delete(id); else s.add(id); writeStore('kBookmarks', [...s].slice(-500)); return s.has(id); },
};

/** One shared player: starting a recording stops the one that was playing. */
function usePlayer() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    const a = new Audio();
    a.preload = 'none';
    a.ontimeupdate = () => setTime(a.currentTime);
    a.ondurationchange = () => Number.isFinite(a.duration) && setDuration(a.duration);
    a.onplaying = () => { setPlaying(true); setLoading(false); };
    a.onpause = () => setPlaying(false);
    a.onended = () => { setPlaying(false); setTime(0); };
    audio.current = a;
    return () => { a.pause(); a.src = ''; };
  }, []);
  const toggle = async (e: KnowledgeEntry) => {
    const a = audio.current;
    if (!a || !e.audioUrl) return;
    if (current === e.id) { if (a.paused) void a.play().catch(() => undefined); else a.pause(); return; }
    a.pause(); setCurrent(e.id); setTime(0); setDuration(e.durationSec ?? 0); setFailed(null); setLoading(true);
    a.src = streamUrl(e.audioUrl);
    try { await a.play(); } catch {
      // Streaming refused: download once on the phone and play the copy.
      const src = await cachedAudioSrc(e.audioUrl).catch(() => null);
      if (src) { a.src = src; try { await a.play(); return; } catch { /* fall through */ } }
      setLoading(false); setFailed(e.id);
    }
  };
  const seek = (frac: number) => { const a = audio.current; if (a && duration) a.currentTime = frac * duration; };
  return { current, playing, time, duration, loading, failed, toggle, seek };
}
type Player = ReturnType<typeof usePlayer>;

/** Cover like the library cards: the saved picture, page 1 of the PDF (made on the phone), or an icon. */
function Cover({ e, canSave }: { e: KnowledgeEntry; canSave: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const main = e.id.startsWith('main:');
  useEffect(() => {
    const el = ref.current;
    if (!el || e.thumb || !e.pdfUrl) return;
    const io = new IntersectionObserver((x) => { if (x.some((y) => y.isIntersecting)) { setVisible(true); io.disconnect(); } });
    io.observe(el);
    return () => io.disconnect();
  }, [e.thumb, e.pdfUrl]);
  const img = useDocThumb({ id: `k:${e.id}`, pdfUrl: e.pdfUrl, thumbnail: e.thumb }, visible, canSave && !main,
    async (url, text) => api.knowledgeEntries.setCover(e.id, url.length <= 45_000 ? url : await smallThumb(url, 200), text));
  const Icon = KIND_ICON[e.kind];
  return (
    <div ref={ref} className="relative aspect-[12/17] w-[30%] max-w-[150px] shrink-0 overflow-hidden rounded-xl border border-line/60 bg-white">
      {img
        ? <img src={img} alt="" loading="lazy" className={clsx('h-full w-full', e.kind === 'pdf' ? 'object-contain' : 'object-cover')} />
        : <span className={clsx('flex h-full w-full items-center justify-center', e.kind === 'pdf' ? 'bg-alert-50 text-alert-700' : e.kind === 'audio' ? 'bg-leaf-50 text-leaf-700' : e.kind === 'image' ? 'bg-sky-50 text-sky-700' : 'bg-harvest-50 text-harvest-700')}><Icon size={30} aria-hidden /></span>}
    </div>
  );
}

function EntryCard({ e, player, topicName, admin, onEdit, onDelete }: {
  e: KnowledgeEntry; player: Player; topicName: string; admin: boolean; onEdit?: () => void; onDelete?: () => void;
}) {
  const { t, lang } = useI18n();
  const [saved, setSaved] = useState(() => marks.all().has(e.id));
  const date = formatNumericDate(new Date(`${e.publishedOn}T00:00:00`), lang);
  const isCurrent = player.current === e.id;
  const total = (isCurrent && player.duration) || e.durationSec || 0;
  const pos = isCurrent ? player.time : 0;
  const to = e.kind === 'pdf' && e.pdfUrl ? readerLink(e.pdfUrl, e.title) : e.id.startsWith('main:') ? `/knowledge/entry/${e.id}?s=${e.sector}&i=${e.item}` : `/knowledge/entry/${e.id}`;
  const Icon = KIND_ICON[e.kind];
  return (
    <Card className="p-2.5 transition-shadow hover:shadow-lift">
      <div className="flex gap-3">
        <Link to={to} className="contents"><Cover e={e} canSave={admin} /></Link>
        <div className="flex min-w-0 flex-1 flex-col gap-1 py-0.5">
          <div className="flex items-start gap-1">
            <span className="inline-flex max-w-full items-center gap-1 self-start rounded-full bg-leaf-50 px-2.5 py-1 text-xs font-semibold text-leaf-800">
              <Icon size={13} className="shrink-0" aria-hidden /><span>{topicName || t(`kl.kind.${e.kind}` as MessageKey)}</span>
            </span>
            <button type="button" aria-label={t(saved ? 'pdf.saved' : 'pdf.save')} aria-pressed={saved} onClick={() => setSaved(marks.toggle(e.id))} className="-mr-1 -mt-1 ml-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100">
              {saved ? <BookmarkCheck size={20} className="text-leaf-700" aria-hidden /> : <Bookmark size={20} aria-hidden />}
            </button>
          </div>
          <Link to={to} className="line-clamp-4 text-base font-bold leading-snug">{e.title}</Link>
          <div className="mt-auto flex items-center gap-2 text-xs text-ink-muted">
            <CalendarDays size={13} className="shrink-0" aria-hidden /><span className="tabular-nums">{date}</span>
            {e.kind === 'audio' && total > 0 && <span className="flex items-center gap-1"><Clock3 size={13} aria-hidden />{mmss(total)}</span>}
            {admin && onEdit && <button type="button" aria-label={t('adm.edit')} onClick={onEdit} className="ml-auto flex h-9 w-9 items-center justify-center rounded-xl text-ink-soft hover:bg-cream-100"><Pencil size={17} aria-hidden /></button>}
            {admin && onDelete && <button type="button" aria-label={t('form.delete')} onClick={onDelete} className={clsx('flex h-9 w-9 items-center justify-center rounded-xl text-alert-700 hover:bg-alert-50', !onEdit && 'ml-auto')}><Trash2 size={17} aria-hidden /></button>}
            {!(admin && (onEdit || onDelete)) && <Link to={to} aria-hidden tabIndex={-1} className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-leaf-50 text-leaf-700"><ChevronRight size={14} /></Link>}
          </div>
        </div>
      </div>
      {e.kind === 'audio' && e.audioUrl && (
        <div className="mt-3 flex items-center gap-3">
          <button type="button" aria-label={t(isCurrent && player.playing ? 'kl.pause' : 'kl.play')} onClick={() => void player.toggle(e)}
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-leaf-700 text-white shadow-card">
            {isCurrent && player.loading ? <Loader2 size={22} className="animate-spin" aria-hidden /> : isCurrent && player.playing ? <Pause size={22} aria-hidden /> : <Play size={22} className="ml-0.5" aria-hidden />}
          </button>
          <div className="min-w-0 flex-1">
            <button type="button" aria-label={t('kl.seek')} className="block h-6 w-full" onClick={(ev) => { if (!isCurrent) return; const r = ev.currentTarget.getBoundingClientRect(); player.seek((ev.clientX - r.left) / r.width); }}>
              <span className="relative block h-1.5 w-full rounded-full bg-cream-200">
                <span className="absolute inset-y-0 left-0 rounded-full bg-leaf-600" style={{ width: `${total ? Math.min(100, (pos / total) * 100) : 0}%` }} />
                <span className="absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-leaf-700" style={{ left: `calc(${total ? Math.min(100, (pos / total) * 100) : 0}% - 7px)` }} />
              </span>
            </button>
            <p className="text-xs tabular-nums text-ink-muted">{mmss(pos)} / {total ? mmss(total) : '–:––'}</p>
          </div>
        </div>
      )}
      {player.failed === e.id && <p role="alert" className="mt-2 text-sm font-semibold text-alert-700">{t('kl.audioFailed')}</p>}
    </Card>
  );
}

export function KnowledgeLibraryPage() {
  const { sector = '', item = '' } = useParams();
  const { t, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const live = auth.status === 'signedIn';
  const found = findItem(sector, item);
  const entries = useApi(() => api.knowledgeEntries.list(sector, item).then((r) => r.entries), [sector, item], live && !!found);
  const main = useApi(() => api.knowledge.list(sector, item).then((r) => r.articles), [sector, item], live && !!found);
  const player = usePlayer();
  const [typed, setTyped] = useState('');
  const q = useDebounced(typed.trim());
  const topic = params.get('topic') ?? '';
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'all');
  const [perPage, setPerPage] = useState<number>(() => readStore('klPerPage', 10));
  const [sort, setSort] = useState<'new' | 'old' | 'az'>('new');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<KnowledgeEntry | 'new' | null>(null);
  const [deleting, setDeleting] = useState<KnowledgeEntry | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const topics = found ? topicsFor(found.sector) : [];
  const topicName = (id: string) => { const tp = topics.find((x) => x.id === id); return found?.sector.flat ? '' : tp ? label(tp, lang) : ''; };
  const all = useMemo<KnowledgeEntry[]>(() => {
    // Each topic's main text shows as what it holds: its PDF (opened in the reader) or an article.
    const mains = (main.data ?? []).map((a) => {
      const first = a.bodyKm.split('\n').map((x) => x.trim()).find(Boolean) ?? '';
      return {
      id: `main:${a.id}`, sector: a.sector, item: a.item, topic: a.topic, kind: (a.pdfUrl ? 'pdf' : 'article') as KnowledgeEntryKind,
      title: first && first.length <= 140 ? first : found?.sector.flat ? label(found.item, lang) : topicName(a.topic),
      publishedOn: a.updatedAt.slice(0, 10), thumb: a.images?.[0] ?? null, pdfUrl: a.pdfUrl ?? null, audioUrl: null, durationSec: null, source: a.source, excerpt: a.bodyKm.slice(0, 160), createdAt: a.updatedAt, updatedAt: a.updatedAt,
      };
    });
    return [...mains, ...(entries.data ?? [])];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [main.data, entries.data, lang]);
  const counts = useMemo(() => Object.fromEntries(TABS.map((k) => [k, all.filter((e) => (k === 'all' || e.kind === k) && (!topic || e.topic === topic)).length])), [all, topic]);
  const shown = useMemo(() => {
    const list = all.filter((e) => (tab === 'all' || e.kind === tab) && (!topic || e.topic === topic))
      .sort((a, b) => (sort === 'az' ? a.title.localeCompare(b.title, 'km') : sort === 'old' ? a.publishedOn.localeCompare(b.publishedOn) : b.publishedOn.localeCompare(a.publishedOn)));
    return searchItems(list, q, (e) => [e.title, e.excerpt ?? '', topicName(e.topic)].join(' ')).map((x) => x.item);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, tab, topic, q, sort]);
  useEffect(() => setPage(1), [tab, topic, q, perPage]);

  if (!live || !found) return <><PageHeader back title={t('kl.title')} /><Page className="pt-5"><Card><EmptyState title={t('kl.title')} body={t('common.signInToUse')} /></Card></Page></>;
  const admin = auth.can('knowledge:manage');
  const itemName = label(found.item, lang);
  const pages = Math.max(1, Math.ceil(shown.length / perPage));
  const current = Math.min(page, pages);
  const setTopic = (v: string) => { const p = new URLSearchParams(params); if (v) p.set('topic', v); else p.delete('topic'); setParams(p, { replace: true }); };

  return (
    <>
      <PageHeader back title={t('kl.titleFor', { x: itemName })} subtitle={topic ? topicName(topic) : label(found.sector, lang)}
        actions={admin ? <Button size="icon" aria-label={t('kl.add')} onClick={() => setEditing('new')}><Plus size={22} aria-hidden /></Button> : undefined} />
      <Page className="space-y-4 pb-10 pt-4">
        <div ref={top} className="scrollbar-none -mx-4 flex scroll-mt-24 gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label={t('kl.title')}>
          {TABS.map((k) => {
            const Icon = KIND_ICON[k];
            return (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                ref={(el) => { if (el && tab === k) el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}
                className={clsx('flex h-12 shrink-0 items-center gap-2 rounded-full px-4 font-semibold transition-colors', tab === k ? 'bg-leaf-700 text-white shadow-card' : 'bg-cream-100 text-ink-soft')}>
                <Icon size={18} aria-hidden />{t(`kl.tab.${k}` as MessageKey)}{counts[k] > 0 && <span className={clsx('rounded-full px-1.5 text-xs', tab === k ? 'bg-white/20' : 'bg-white')}>{counts[k]}</span>}
              </button>
            );
          })}
        </div>
        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t('kl.search')}</span>
            <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t(`kl.searchIn.${tab}` as MessageKey)} className={clsx(inputCls, 'pl-11')} />
          </label>
          {!found.sector.flat && (
            <label className="relative flex h-12 shrink-0 items-center gap-1 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm font-semibold text-leaf-800">
              <Filter size={16} aria-hidden /><span className="sr-only">{t('kl.filterTopic')}</span>
              <select value={topic} onChange={(e) => setTopic(e.target.value)} className="max-w-[7.5rem] truncate bg-transparent focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0">
                <option value="">{t('kl.filterTopic')}</option>
                {topics.map((tp) => <option key={tp.id} value={tp.id}>{label(tp, lang)}</option>)}
              </select>
            </label>
          )}
        </div>
        {/* Per page and sort, as in the library */}
        <div className="flex items-center justify-between gap-2">
          <label className="flex h-11 items-center gap-2 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
            <Filter size={16} className="text-leaf-700" aria-hidden /><span className="text-ink-muted">{t('kl.perPage')}</span>
            <select value={perPage} onChange={(e) => { const v = Number(e.target.value); setPerPage(v); writeStore('klPerPage', v); }} className="bg-transparent font-bold text-leaf-800 focus:outline-none focus-visible:ring-0">
              {PER_PAGE_OPTIONS.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label className="flex h-11 items-center gap-1.5 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
            <ArrowUpDown size={16} aria-hidden /><span className="sr-only">{t('lib.sort')}</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as 'new' | 'old' | 'az')} className="bg-transparent font-semibold focus:outline-none focus-visible:ring-0">
              <option value="new">{t('lib.sortNew')}</option><option value="old">{t('lib.sortOld')}</option><option value="az">{t('lib.sortAz')}</option>
            </select>
          </label>
        </div>
        {entries.failed && main.failed && <Card><ErrorState error={entries.error} onRetry={() => { entries.reload(); main.reload(); }} /></Card>}
        {entries.failed !== main.failed && (
          <div role="alert" className="flex items-center gap-3 rounded-2xl bg-harvest-50 px-4 py-3 text-sm text-harvest-700">
            <span className="flex-1">{t('kl.partial')} {errorMessage(lang, entries.failed ? entries.error : main.error)}</span>
            <Button variant="secondary" onClick={() => { entries.reload(); main.reload(); }}>{t('common.retry')}</Button>
          </div>
        )}
        {!(entries.data || entries.failed) || !(main.data || main.failed) ? <div className="space-y-3"><Skeleton className="h-28" /><Skeleton className="h-28" /></div> : null}
        {(entries.data || main.data) && shown.length === 0 && (
          <Card><EmptyState icon={(() => { const I = KIND_ICON[tab]; return <I size={28} />; })()} title={q ? t('com.searchNone') : t('kl.empty')}
            action={admin && !q ? <Button onClick={() => setEditing('new')}><Plus size={18} aria-hidden />{t('kl.add')}</Button> : undefined} /></Card>
        )}
        <div className="space-y-3">
          {shown.slice((current - 1) * perPage, current * perPage).map((e) => (
            <EntryCard key={e.id} e={e} player={player} topicName={topic ? '' : topicName(e.topic)} admin={admin && !e.id.startsWith('main:')}
              onEdit={() => setEditing(e)} onDelete={() => setDeleting(e)} />
          ))}
        </div>
        {shown.length > 0 && <Pager page={current} pages={pages} total={shown.length} onPage={(p) => { setPage(p); top.current?.scrollIntoView({ behavior: 'smooth' }); }} />}
        <Link to={`/assistant?q=${encodeURIComponent(t('know.askItem', { x: itemName }))}&k=${found.sector.id}:${found.item.id}${topic ? `:${topic}` : ''}`}
          className="flex min-h-[52px] items-center gap-3 rounded-2xl bg-leaf-50 px-4 font-semibold text-leaf-800">
          <Sparkles size={20} aria-hidden /><span className="flex-1">{t('know.askAiAbout', { x: itemName })}</span><ChevronRight size={18} aria-hidden />
        </Link>
      </Page>
      {admin && editing && (
        <EntrySheet sector={found.sector.id} item={found.item.id} topics={topics.map((tp) => ({ id: tp.id, name: found.sector.flat ? itemName : label(tp, lang) }))}
          entry={editing === 'new' ? null : editing} defaultKind={tab === 'all' ? 'article' : tab} defaultTopic={topic || topics[0]?.id || 'general'}
          onClose={() => setEditing(null)} onSaved={() => { setEditing(null); entries.reload(); }} />
      )}
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={t('adm.deleteBody')} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); await api.knowledgeEntries.remove(id).catch(() => undefined); entries.reload(); navigate('.', { replace: true }); }} />
    </>
  );
}

/* ---------------------------------------------------------------- admin: add / edit an entry */

function EntrySheet({ sector, item, topics, entry, defaultKind, defaultTopic, onClose, onSaved }: {
  sector: string; item: string; topics: { id: string; name: string }[]; entry: KnowledgeEntry | null; defaultKind: KnowledgeEntryKind; defaultTopic: string;
  onClose: () => void; onSaved: () => void;
}) {
  const { t, n, lang } = useI18n();
  const [full, setFull] = useState<(KnowledgeEntry & { images: string[]; body: string | null }) | null>(null);
  const [f, setF] = useState({ kind: entry?.kind ?? defaultKind, title: entry?.title ?? '', topic: entry?.topic ?? defaultTopic, publishedOn: entry?.publishedOn ?? todayIso(),
    body: '', images: [] as string[], pdfUrl: entry?.pdfUrl ?? '', audioUrl: entry?.audioUrl ?? '', durationSec: entry?.durationSec ?? null as number | null, thumb: entry?.thumb ?? null as string | null, source: entry?.source ?? '', pdfText: null as string | null });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [audioBusy, setAudioBusy] = useState<number | null>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!entry) return;
    api.knowledgeEntries.get(entry.id).then((r) => { setFull(r.entry); setF((x) => ({ ...x, body: r.entry.body ?? '', images: r.entry.images ?? [] })); }).catch(() => undefined);
  }, [entry]);

  const uploadAudio = async (file: File | undefined) => {
    if (!file) return;
    setMsg(null); setAudioBusy(0);
    try {
      const dur = await audioDuration(file);
      const { uploadAudioToDrive } = await import('../../lib/drive');
      const link = await uploadAudioToDrive(file, (s, tot) => setAudioBusy(tot ? Math.round((s / tot) * 100) : 0));
      setF((x) => ({ ...x, audioUrl: link, durationSec: dur ?? x.durationSec, title: x.title || file.name.replace(/\.[^.]+$/, '') }));
    } catch (e) { if ((e as { code?: string }).code !== 'firebase_cancelled') setMsg(errorMessage(lang, e)); } finally { setAudioBusy(null); }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (f.title.trim().length < 2 || !f.publishedOn) { setMsg(t('kl.required')); return; }
    const missing = f.kind === 'article' ? f.body.trim().length < 5 : f.kind === 'pdf' ? !/^https:\/\//.test(f.pdfUrl.trim()) : f.kind === 'audio' ? !/^https:\/\//.test(f.audioUrl.trim()) : f.images.length === 0;
    if (missing) { setMsg(t(`kl.need.${f.kind}` as MessageKey)); return; }
    setBusy(true);
    try {
      let thumb = f.thumb;
      if ((f.kind === 'article' || f.kind === 'image') && f.images[0] && (!thumb || !entry)) thumb = await smallThumb(f.images[0]);
      if (f.kind === 'audio' && f.durationSec == null && f.audioUrl) f.durationSec = await audioDuration(f.audioUrl.trim());
      const body = {
        sector, item, topic: f.topic, kind: f.kind, title: f.title.trim(), publishedOn: f.publishedOn,
        body: f.body.trim() || null, images: f.kind === 'article' || f.kind === 'image' ? f.images : [], thumb: thumb && thumb.length <= 45_000 ? thumb : thumb ? await smallThumb(thumb, 180) : null,
        pdfUrl: f.kind === 'pdf' ? f.pdfUrl.trim() : null, ...(f.kind === 'pdf' && f.pdfText ? { pdfText: f.pdfText } : {}), audioUrl: f.kind === 'audio' ? f.audioUrl.trim() : null, durationSec: f.kind === 'audio' ? f.durationSec : null, source: f.source.trim() || null,
      };
      if (entry) await api.knowledgeEntries.update(entry.id, body); else await api.knowledgeEntries.create(body);
      onSaved();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };

  const maxImages = f.kind === 'image' ? 4 : 3;
  return (
    <Sheet open title={entry ? t('kl.edit') : t('kl.add')} onClose={onClose}>
      <form onSubmit={save} className="space-y-4" noValidate>
        {!entry && (
          <Segmented label={t('kl.kind')} value={f.kind} onChange={(v) => setF({ ...f, kind: v })}
            options={KINDS.map((k) => ({ value: k, label: t(`kl.kind.${k}` as MessageKey) }))} />
        )}
        <TextInput label={t('kl.entryTitle')} value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} />
        {topics.length > 1 && <SelectInput label={t('kl.topic')} value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} options={topics.map((tp) => ({ value: tp.id, label: tp.name }))} />}
        <TextInput label={t('adm.publishedOn')} type="date" value={f.publishedOn} onChange={(e) => setF({ ...f, publishedOn: e.target.value })} />

        {f.kind === 'pdf' && (
          <>
            <PdfField value={f.pdfUrl} onChange={(v) => setF((x) => ({ ...x, pdfUrl: v }))}
              onFile={(file) => { if (file.size > 80 * 1024 * 1024) return; void import('../../lib/pdf').then(({ pdfCoverAndText }) => pdfCoverAndText(file, 240)).then(({ thumbnail, text }) => setF((x) => ({ ...x, thumb: thumbnail, pdfText: text }))).catch(() => undefined); }} />
            <CoverField value={f.thumb} onChange={(v) => setF((x) => ({ ...x, thumb: v }))} pdfUrl={f.pdfUrl} />
          </>
        )}
        {f.kind === 'audio' && (
          <div className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-soft"><Mic size={16} aria-hidden />{t('kl.audioFile')}</p>
            <input ref={audioInput} type="file" accept="audio/*" className="hidden" onChange={(e) => { void uploadAudio(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" disabled={audioBusy !== null} onClick={() => audioInput.current?.click()} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 font-semibold text-white disabled:opacity-60">
              {audioBusy !== null ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Headphones size={18} aria-hidden />}
              {audioBusy !== null ? `${t('pdf.uploading')} ${n(audioBusy)}%` : t('kl.uploadAudio')}
            </button>
            {audioBusy !== null && <div className="h-2 overflow-hidden rounded-full bg-cream-200"><div className="h-full rounded-full bg-leaf-600" style={{ width: `${audioBusy}%` }} /></div>}
            <TextInput label={t('pdf.orLink')} type="url" inputMode="url" placeholder="https://drive.google.com/…" value={f.audioUrl} onChange={(e) => setF({ ...f, audioUrl: e.target.value, durationSec: null })} />
            {f.durationSec != null && <p className="text-xs text-ink-muted">{t('kl.length')}: {mmss(f.durationSec)}</p>}
            <PhotoPicker label={t('pdf.cover')} value={f.thumb} max={480} onChange={async (v) => setF((x) => ({ ...x, thumb: v }))} />
          </div>
        )}
        {(f.kind === 'article' || f.kind === 'image') && (
          <>
            {Array.from({ length: maxImages }, (_, i) => i).map((i) => (i <= f.images.length) && (
              <PhotoPicker key={i} label={`${t('coop.photo')} ${n(i + 1)}`} value={f.images[i] ?? null} max={900}
                onChange={(v) => { const next = [...f.images]; if (v) next[i] = v; else next.splice(i, 1); setF({ ...f, images: next.filter(Boolean).slice(0, maxImages), thumb: null }); }} />
            ))}
          </>
        )}
        <div>
          <label htmlFor="ke-body" className="mb-1.5 block text-sm font-semibold text-ink-soft">{f.kind === 'article' ? t('know.bodyKm') : t('kl.description')}{f.kind !== 'article' && <span className="font-normal text-ink-faint"> ({t('onb.optional')})</span>}</label>
          <textarea id="ke-body" rows={f.kind === 'article' ? 10 : 3} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} className={clsx(inputCls, 'h-auto py-3')} />
        </div>
        <TextInput label={t('adm.source')} optional value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
        {entry && !full && <p className="text-xs text-ink-muted"><Loader2 size={12} className="mr-1 inline animate-spin" aria-hidden />{t('common.loading')}</p>}
        {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
        <Button type="submit" size="lg" block disabled={busy || audioBusy !== null}>{busy ? <Loader2 size={18} className="animate-spin" aria-hidden /> : null}{t('form.save')}</Button>
      </form>
    </Sheet>
  );
}

/* ---------------------------------------------------------------- one entry (article or pictures) */

export function KnowledgeEntryPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const [params] = useSearchParams();
  // A topic's main article ("main:<id>") comes from the topic list; other files have their own record.
  const isMain = id.startsWith('main:');
  const data = useApi(async (): Promise<KnowledgeEntry & { images?: string[]; body?: string | null }> => {
    if (!isMain) return (await api.knowledgeEntries.get(id)).entry;
    const s = params.get('s') ?? '', i = params.get('i') ?? '';
    const a = (await api.knowledge.list(s, i)).articles.find((x) => `main:${x.id}` === id);
    if (!a) throw new Error('not found');
    const f = findItem(s, i);
    const tp = f ? topicsFor(f.sector).find((x) => x.id === a.topic) : null;
    return { id, sector: a.sector, item: a.item, topic: a.topic, kind: 'article', title: f?.sector.flat ? label(f.item, lang) : tp ? label(tp, lang) : a.topic, publishedOn: a.updatedAt.slice(0, 10),
      thumb: null, pdfUrl: a.pdfUrl ?? null, audioUrl: null, durationSec: null, source: a.source, images: a.images ?? [], body: a.bodyKm, createdAt: a.updatedAt, updatedAt: a.updatedAt };
  }, [id, lang], live);
  const [big, setBig] = useState<string | null>(null);
  const player = usePlayer();
  const e = data.data;
  const found = e ? findItem(e.sector, e.item) : null;
  return (
    <>
      <PageHeader back title={e?.title ?? t('kl.title')} subtitle={found ? label(found.item, lang) : undefined} />
      <Page className="space-y-4 pb-10 pt-5">
        {data.failed && <Card><ErrorState onRetry={data.reload} /></Card>}
        {!e && !data.failed && <Skeleton className="h-72" />}
        {e && (
          <>
            {(e.images ?? []).length > 0 && (
              <div className={clsx('gap-2', e.kind === 'image' ? 'grid grid-cols-2' : 'scrollbar-none -mx-4 flex overflow-x-auto px-4')}>
                {(e.images ?? []).map((src, i) => (
                  <button key={i} type="button" onClick={() => setBig(src)} className="shrink-0">
                    <img src={src} alt={t('dis.photoN', { n: i + 1 })} className={clsx('rounded-2xl object-cover', e.kind === 'image' ? 'aspect-square w-full' : 'h-48 w-auto')} />
                  </button>
                ))}
              </div>
            )}
            {e.kind === 'audio' && <EntryCard e={e} player={player} topicName="" admin={false} />}
            {(e.kind === 'pdf' || isMain) && e.pdfUrl && (
              <Link to={readerLink(e.pdfUrl, e.title)} className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-leaf-700 px-4 font-semibold text-white">
                <FileText size={22} aria-hidden /><span className="flex-1">{t('lib.openPdf')}</span><ChevronRight size={18} aria-hidden />
              </Link>
            )}
            {e.body && (
              <Card className="space-y-3 p-5 text-[1.02rem] leading-8 text-ink-soft">
                {e.body.split(/\n{2,}/).map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}
              </Card>
            )}
            <p className="text-xs text-ink-muted">{e.source ? `${t('adm.source')}: ${e.source} · ` : ''}{formatNumericDate(new Date(`${e.publishedOn}T00:00:00`), lang)}</p>
            {isMain && auth.can('knowledge:manage') && (
              <Link to={`/knowledge/${e.sector}/${e.item}/topics?topic=${e.topic}`} className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-leaf-700"><Pencil size={16} aria-hidden />{t('adm.edit')}</Link>
            )}
            {found && (
              <Link to={`/assistant?q=${encodeURIComponent(t('know.askTopic', { x: label(found.item, lang), y: e.title }))}&k=${e.sector}:${e.item}:${e.topic}`}
                className="flex min-h-[52px] items-center gap-3 rounded-2xl bg-leaf-50 px-4 font-semibold text-leaf-800">
                <Sparkles size={20} aria-hidden /><span className="flex-1">{t('know.askAi')}</span><ChevronRight size={18} aria-hidden />
              </Link>
            )}
          </>
        )}
      </Page>
      {big && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4" onClick={() => setBig(null)}>
          <img src={big} alt="" className="max-h-full max-w-full rounded-xl" />
          <button type="button" aria-label={t('common.close')} className="absolute right-4 top-[calc(var(--sat)+16px)] flex h-12 w-12 items-center justify-center rounded-full bg-white/20 text-white"><X size={24} aria-hidden /></button>
        </div>
      )}
    </>
  );
}
