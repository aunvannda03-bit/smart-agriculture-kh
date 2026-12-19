// News and tips: warnings first, the latest 5 notices as a slideshow (15 s each, swipe, dots), the app's
// own weather advice, a "see all" list (search, kind filter, 10/20/30/50 a page) and a notice's page
// (photos, text, PDF, sound).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, CalendarDays, ChevronRight, CloudRain, CloudSun, ExternalLink, FileText, Filter, Megaphone, Search, Sun, ThermometerSun, Wind } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Card, Skeleton } from '../../components/ui/primitives';
import { EmptyState, ErrorState } from '../../components/ui/states';
import { inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type FarmAlert } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useApi, useDebounced } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { readStore, writeStore } from '../../lib/storage';
import { streamUrl } from '../../lib/audio';
import { useTextToSpeech } from '../../lib/speech';
import { searchItems } from '../../shared/search';
import { farmAdvice, type DayAdvice } from '../../shared/weather';
import { Pager } from '../library/LibraryPages';
import { readerLink } from '../library/PdfReaderPage';
import { useLiveWeather, weekday } from '../weather/weather';
import { AlertCard, useAlerts } from './AlertsPage';

const isNotice = (a: FarmAlert) => a.kind === 'announcement';
const newest = (a: FarmAlert, b: FarmAlert) => b.createdAt.localeCompare(a.createdAt);

/** Cover of a notice: its picture, or a coloured panel with an icon. */
function Cover({ a, className }: { a: FarmAlert; className?: string }) {
  // The whole picture is shown (posters carry text), on a blurred copy of itself.
  return a.cover
    ? <span className={clsx('relative block h-full w-full overflow-hidden bg-cream-100', className)}>
      <img src={a.cover} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-xl" />
      <img src={a.cover} alt="" loading="lazy" className="relative h-full w-full object-contain" />
    </span>
    : <span className={clsx('flex h-full w-full items-center justify-center bg-gradient-to-br text-white/90', a.severity === 'danger' ? 'from-alert-500 to-alert-700' : a.severity === 'warning' ? 'from-harvest-500 to-harvest-700' : 'from-leaf-600 to-leaf-800', className)}>
      {a.severity === 'info' ? <Megaphone size={40} aria-hidden /> : <AlertTriangle size={40} aria-hidden />}</span>;
}

/* ---------------- Home: warnings, slideshow of notices, weather advice ---------------- */
export function HomeNews() {
  const { t } = useI18n();
  const alerts = useAlerts();
  const all = alerts.data ?? [];
  const warnings = all.filter((a) => !isNotice(a) && a.severity !== 'info').slice(0, 3);
  const notices = all.filter(isNotice).sort(newest).slice(0, 5);
  const others = all.filter((a) => !isNotice(a) && a.severity === 'info').slice(0, 2);
  return (
    <section aria-labelledby="tips-title" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 id="tips-title" className="text-lg font-bold">{t('home.tips')}</h2>
        <Link to="/alerts" className="flex items-center gap-1 text-sm font-bold text-leaf-700">{t('common.seeAll')}<ChevronRight size={16} aria-hidden /></Link>
      </div>
      {warnings.map((a) => <Link key={a.id} to={`/alerts/${a.id}`} className="block"><AlertCard a={a} clamp /></Link>)}
      {!alerts.data && !alerts.failed && <Skeleton className="h-56" />}
      {notices.length > 0 && <Slideshow items={notices} />}
      <WeatherAdviceCard />
      {others.map((a) => <Link key={a.id} to={`/alerts/${a.id}`} className="block"><AlertCard a={a} clamp /></Link>)}
      {alerts.data && all.length === 0 && <Card className="p-4 text-sm text-ink-muted">{t('alert.noneSub')}</Card>}
    </section>
  );
}

function Slideshow({ items }: { items: FarmAlert[] }) {
  const { t, lang } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const paused = useRef(false);
  const go = (i: number) => { const el = track.current; if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' }); };
  // Every 15 seconds the next notice (stops while the farmer is touching it).
  useEffect(() => {
    if (items.length < 2) return;
    const id = window.setInterval(() => { if (!paused.current) go((at + 1) % items.length); }, 15_000);
    return () => window.clearInterval(id);
  }, [at, items.length]);
  return (
    <div className="overflow-hidden rounded-3xl bg-white shadow-card">
      <div ref={track} onScroll={(e) => { const el = e.currentTarget; setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}
        onTouchStart={() => { paused.current = true; }} onTouchEnd={() => { paused.current = false; }}
        className="flex snap-x snap-mandatory overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-roledescription="carousel" aria-label={t('alert.kind.announcement')}>
        {items.map((a, i) => (
          <Link key={a.id} to={`/alerts/${a.id}`} aria-roledescription="slide" aria-label={`${i + 1} / ${items.length}: ${a.title}`} className="w-full shrink-0 snap-start">
            <div className="relative aspect-[4/3] w-full overflow-hidden bg-cream-100"><Cover a={a} /></div>
            <div className="space-y-1 px-4 pb-2 pt-3">
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <Badge tone="green"><Megaphone size={13} aria-hidden />{t('alert.kind.announcement')}</Badge>
                <span className="ml-auto">{formatLongDate(new Date(a.createdAt), lang)}</span>
              </div>
              <p className="line-clamp-2 font-bold leading-snug">{a.title}</p>
            </div>
          </Link>
        ))}
      </div>
      {items.length > 1 && (
        <div className="flex justify-center gap-2 pb-3 pt-1">
          {items.map((a, i) => (
            <button key={a.id} type="button" aria-label={`${i + 1}`} aria-current={i === at} onClick={() => go(i)}
              className={clsx('h-2.5 rounded-full transition-all', i === at ? 'w-6 bg-leaf-700' : 'w-2.5 bg-ink-faint/40')} />
          ))}
        </div>
      )}
    </div>
  );
}

const ADVICE_ICON: Record<DayAdvice['kind'], JSX.Element> = {
  rain: <CloudRain size={18} aria-hidden />, wind: <Wind size={18} aria-hidden />, hot: <ThermometerSun size={18} aria-hidden />, good: <Sun size={18} aria-hidden />,
};
const ADVICE_TONE: Record<DayAdvice['kind'], string> = { rain: 'bg-sky-50 text-sky-800', wind: 'bg-harvest-50 text-harvest-800', hot: 'bg-alert-50 text-alert-700', good: 'bg-leaf-50 text-leaf-800' };

/** The app's own advice from the forecast: today, tomorrow and the days after. */
export function WeatherAdviceCard() {
  const { t, lang } = useI18n();
  const { state } = useLiveWeather();
  if (state.status !== 'ok') return null;
  const a = farmAdvice(state.data);
  const rows: { label: string; d: DayAdvice }[] = [];
  if (a.today) rows.push({ label: t('adv.today'), d: a.today });
  if (a.tomorrow) rows.push({ label: t('adv.tomorrow'), d: a.tomorrow });
  if (!rows.length) return null;
  const rainy = a.week.filter((d) => d.kind === 'rain');
  const dry = a.week.filter((d) => d.kind === 'good');
  const week = !a.week.length ? null : rainy.length >= 3 ? t('adv.weekRainy', { d: rainy.map((d) => weekday(d.date, lang)).join(', ') })
    : rainy.length === 0 ? t('adv.weekDry') : t('adv.weekMixed', { d: dry.map((d) => weekday(d.date, lang)).join(', ') || '—', r: rainy.map((d) => weekday(d.date, lang)).join(', ') });
  return (
    <Link to="/weather" className="block rounded-3xl bg-white p-4 shadow-card transition-shadow hover:shadow-lift">
      <p className="mb-3 flex items-center gap-2 font-bold"><CloudSun size={20} className="text-sky-600" aria-hidden />{t('adv.title')}</p>
      <ul className="space-y-2">
        {rows.map(({ label, d }) => (
          <li key={d.date} className="flex items-start gap-3">
            <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', ADVICE_TONE[d.kind])}>{ADVICE_ICON[d.kind]}</span>
            <p className="text-sm"><span className="font-bold">{label}៖ </span>{t(`adv.${d.kind}` as MessageKey)}</p>
          </li>
        ))}
        {week && (
          <li className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cream-100 text-ink-soft"><CalendarDays size={18} aria-hidden /></span>
            <p className="text-sm"><span className="font-bold">{t('adv.week')}៖ </span>{week}</p>
          </li>
        )}
      </ul>
      <p className="mt-2 text-xs text-ink-muted">{t('adv.note')}</p>
    </Link>
  );
}

/* ---------------- See all: search, kind filter, pages ---------------- */
const PER_PAGE = [10, 20, 30, 50];
export function NewsListPage() {
  const { t, n, lang } = useI18n();
  const list = useAlerts();
  const [typed, setTyped] = useState('');
  const q = useDebounced(typed.trim());
  const [kind, setKind] = useState('');
  const [perPage, setPerPage] = useState<number>(() => readStore('newsPerPage', 10));
  const [page, setPage] = useState(1);
  const top = useRef<HTMLDivElement>(null);
  const kinds = useMemo(() => [...new Set((list.data ?? []).map((a) => a.kind))], [list.data]);
  const shown = useMemo(() => {
    const rows = (list.data ?? []).filter((a) => !kind || (kind === 'warnings' ? a.severity !== 'info' && !isNotice(a) : a.kind === kind)).sort(newest);
    return searchItems(rows, q, (a) => `${a.title} ${a.body}`).map((x) => x.item);
  }, [list.data, kind, q]);
  useEffect(() => setPage(1), [kind, q, perPage]);
  const pages = Math.max(1, Math.ceil(shown.length / perPage));
  const current = Math.min(page, pages);
  return (
    <>
      <PageHeader back title={t('home.tips')} subtitle={t('alert.subtitle')} />
      <Page className="space-y-4 pb-10 pt-4">
        <div ref={top} className="flex scroll-mt-24 gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t('news.search')}</span>
            <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('news.search')} className={clsx(inputCls, 'pl-11')} />
          </label>
          <label className="flex h-12 shrink-0 items-center gap-1 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm font-semibold text-leaf-800">
            <Filter size={16} aria-hidden /><span className="sr-only">{t('alert.kind')}</span>
            <select value={kind} onChange={(e) => setKind(e.target.value)} className="max-w-[8.5rem] truncate bg-transparent focus:outline-none focus-visible:ring-0">
              <option value="">{t('news.all')}</option>
              <option value="warnings">{t('news.warnings')}</option>
              {kinds.map((k) => <option key={k} value={k}>{t(`alert.kind.${k}` as MessageKey)}</option>)}
            </select>
          </label>
        </div>
        {list.failed && <Card><ErrorState error={list.error} onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data && shown.length === 0 && <Card><EmptyState icon={<Megaphone size={28} />} title={q || kind ? t('com.searchNone') : t('alert.none')} /></Card>}
        <div className="space-y-3">
          {shown.slice((current - 1) * perPage, current * perPage).map((a) => (
            <Link key={a.id} to={`/alerts/${a.id}`} className="flex gap-3 rounded-3xl bg-white p-2.5 shadow-card transition-shadow hover:shadow-lift">
              <div className="aspect-[4/3] w-[34%] max-w-[160px] shrink-0 overflow-hidden rounded-2xl bg-cream-100"><Cover a={a} /></div>
              <div className="flex min-w-0 flex-1 flex-col gap-1 py-0.5">
                <Badge tone={a.severity === 'danger' ? 'red' : a.severity === 'warning' ? 'amber' : 'green'}>{t(`alert.kind.${a.kind}` as MessageKey)}</Badge>
                <p className="line-clamp-3 font-bold leading-snug">{a.title}</p>
                <p className="mt-auto flex items-center gap-1 text-xs text-ink-muted"><CalendarDays size={13} aria-hidden />{formatLongDate(new Date(a.createdAt), lang)}</p>
              </div>
            </Link>
          ))}
        </div>
        {shown.length > 0 && (
          <>
            <label className="flex h-11 w-fit items-center gap-2 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
              <Filter size={16} className="text-leaf-700" aria-hidden /><span className="text-ink-muted">{t('kl.perPage')}</span>
              <select value={perPage} onChange={(e) => { const v = Number(e.target.value); setPerPage(v); writeStore('newsPerPage', v); }} className="bg-transparent font-bold text-leaf-800 focus:outline-none focus-visible:ring-0">
                {PER_PAGE.map((v) => <option key={v} value={v}>{n(v)}</option>)}
              </select>
            </label>
            <Pager page={current} pages={pages} total={shown.length} onPage={(p) => { setPage(p); top.current?.scrollIntoView({ behavior: 'smooth' }); }} />
          </>
        )}
      </Page>
    </>
  );
}

/* ---------------- One notice ---------------- */
export function NewsDetailPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const live = useAuth().status === 'signedIn';
  const r = useApi(() => api.alerts.get(id), [id], live);
  const tts = useTextToSpeech(lang);
  const a = r.data?.alert;
  const images = r.data?.images ?? [];
  return (
    <>
      <PageHeader back title={a ? t(`alert.kind.${a.kind}` as MessageKey) : t('home.tips')} />
      <Page className="space-y-4 pb-10 pt-4">
        {r.failed && <Card><ErrorState error={r.error} onRetry={r.reload} /></Card>}
        {!r.data && !r.failed && <Skeleton className="h-72" />}
        {a && (
          <>
            {images.length > 0 ? (
              <div className="flex snap-x snap-mandatory gap-2 overflow-x-auto rounded-3xl [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {images.map((src, i) => <img key={i} src={src} alt={`${a.title} ${i + 1}`} className="max-h-[70vh] w-full shrink-0 snap-center rounded-3xl bg-cream-100 object-contain" />)}
              </div>
            ) : a.cover ? <img src={a.cover} alt="" className="w-full rounded-3xl object-cover" /> : null}
            {images.length > 1 && <p className="-mt-2 text-center text-xs text-ink-muted">{t('news.swipePhotos', { n: images.length })}</p>}
            <Card className="space-y-3 p-4">
              <div className="flex items-center gap-2 text-xs text-ink-muted">
                <Badge tone={a.severity === 'danger' ? 'red' : a.severity === 'warning' ? 'amber' : 'green'}>{t(`alert.kind.${a.kind}` as MessageKey)}</Badge>
                <span className="ml-auto">{formatLongDate(new Date(a.createdAt), lang)}</span>
              </div>
              <h1 className="text-xl font-bold leading-snug">{a.title}</h1>
              {a.body && <p className="whitespace-pre-line text-ink-soft">{a.body}</p>}
              {a.audioUrl && <audio controls preload="none" src={streamUrl(a.audioUrl)} className="w-full" />}
              {a.pdfUrl && (
                <Link to={readerLink(a.pdfUrl, a.title)} className="flex min-h-[52px] items-center gap-3 rounded-2xl border border-line px-4 font-semibold text-leaf-800 hover:bg-leaf-50">
                  <FileText size={20} className="text-alert-700" aria-hidden />{t('lib.openPdf')}<ChevronRight size={18} className="ml-auto" aria-hidden />
                </Link>
              )}
              <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
                {a.validUntil && <span>{t('alert.until', { d: formatLongDate(new Date(`${a.validUntil}T00:00:00`), lang) })}</span>}
                {a.source && <span>{t('adm.source')}: {a.source}</span>}
                {a.sourceUrl && <a href={a.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold text-leaf-700"><ExternalLink size={14} aria-hidden />{t('lib.openSource')}</a>}
                {tts.available && <button type="button" onClick={() => tts.speak(a.id, `${a.title}. ${a.body}`)} className="font-semibold text-leaf-700">{tts.speakingId === a.id ? t('common.stop') : t('common.listen')}</button>}
              </div>
            </Card>
          </>
        )}
      </Page>
    </>
  );
}
