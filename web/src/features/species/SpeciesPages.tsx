// Plants and animals: names (Khmer, the names farmers use locally, English, scientific), photos to
// swipe through, and formatted text. Admins add and edit; the AI and the scanner use the local names.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { Bird, ChevronRight, Filter, Leaf, Loader2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Segmented, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState } from '../../components/ui/states';
import { Sheet, TextInput, inputCls } from '../../components/ui/form';
import { PhotoPicker } from '../../components/ui/PhotoPicker';
import { RichText, RichTextEditor } from '../../components/ui/RichTextEditor';
import { useI18n } from '../../i18n/I18nProvider';
import { api, type SpeciesInfo } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi, useDebounced } from '../../lib/useApi';
import { readStore, writeStore } from '../../lib/storage';
import { smallThumb } from '../../lib/audio';
import { searchItems } from '../../shared/search';
import { Pager } from '../library/LibraryPages';

type Kind = 'all' | 'plant' | 'animal';
const PER_PAGE = [10, 20, 30, 50];

/** All the names of a plant or animal, for search and for matching the scanner's answer. */
export const speciesNames = (s: SpeciesInfo) => [s.nameKm, ...(s.aliases ?? []), s.nameEn, s.scientific].filter((x): x is string => !!x);

function Cover({ s, className }: { s: SpeciesInfo; className?: string }) {
  return s.cover
    ? <img src={s.cover} alt="" loading="lazy" className={clsx('h-full w-full object-cover', className)} />
    : <span className={clsx('flex h-full w-full items-center justify-center text-white/90', s.kind === 'animal' ? 'bg-gradient-to-br from-harvest-500 to-harvest-700' : 'bg-gradient-to-br from-leaf-500 to-leaf-800', className)}>
      {s.kind === 'animal' ? <Bird size={36} aria-hidden /> : <Leaf size={36} aria-hidden />}</span>;
}

export function SpeciesListPage() {
  const { t, n } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const admin = live && auth.can('knowledge:manage');
  const list = useApi(() => api.species.list().then((r) => r.species), [], live);
  const [kind, setKind] = useState<Kind>('all');
  const [cat, setCat] = useState('');
  const [typed, setTyped] = useState('');
  const q = useDebounced(typed.trim());
  const [perPage, setPerPage] = useState<number>(() => readStore('speciesPerPage', 10));
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<SpeciesInfo | 'new' | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const cats = useMemo(() => [...new Set((list.data ?? []).filter((s) => kind === 'all' || s.kind === kind).map((s) => s.category).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'km')), [list.data, kind]);
  const shown = useMemo(() => {
    const rows = (list.data ?? []).filter((s) => (kind === 'all' || s.kind === kind) && (!cat || s.category === cat));
    return searchItems(rows, q, (s) => `${speciesNames(s).join(' ')} ${s.category ?? ''} ${s.text}`).map((x) => x.item);
  }, [list.data, kind, cat, q]);
  useEffect(() => setPage(1), [kind, cat, q, perPage]);
  useEffect(() => setCat(''), [kind]);
  const pages = Math.max(1, Math.ceil(shown.length / perPage));
  const current = Math.min(page, pages);
  if (!live) return <><PageHeader back title={t('sp.title')} /><Page className="pt-5"><Card><EmptyState icon={<Leaf size={28} />} title={t('sp.title')} body={t('common.signInToUse')} /></Card></Page></>;
  return (
    <>
      <PageHeader back title={t('sp.title')} subtitle={t('sp.subtitle')}
        actions={admin ? <Button size="icon" aria-label={t('sp.add')} onClick={() => setEditing('new')}><Plus size={22} aria-hidden /></Button> : undefined} />
      <Page className="space-y-4 pb-10 pt-4">
        <div ref={top} className="scroll-mt-24">
          <Segmented label={t('sp.kind')} value={kind} onChange={(v) => setKind(v as Kind)}
            options={[{ value: 'all', label: t('sp.all') }, { value: 'plant', label: t('sp.plants') }, { value: 'animal', label: t('sp.animals') }]} />
        </div>
        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t('sp.search')}</span>
            <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" aria-hidden />
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('sp.search')} className={clsx(inputCls, 'pl-11')} />
          </label>
          {cats.length > 0 && (
            <label className="flex h-12 shrink-0 items-center gap-1 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm font-semibold text-leaf-800">
              <Filter size={16} aria-hidden /><span className="sr-only">{t('sp.category')}</span>
              <select value={cat} onChange={(e) => setCat(e.target.value)} className="max-w-[8rem] truncate bg-transparent focus:outline-none focus-visible:ring-0">
                <option value="">{t('sp.allCats')}</option>
                {cats.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
          )}
        </div>
        {list.failed && <Card><ErrorState error={list.error} onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data && shown.length === 0 && (
          <Card><EmptyState icon={<Leaf size={28} />} title={q || cat ? t('com.searchNone') : t('sp.empty')}
            action={admin && !q ? <Button onClick={() => setEditing('new')}><Plus size={18} aria-hidden />{t('sp.add')}</Button> : undefined} /></Card>
        )}
        <div className="space-y-3">
          {shown.slice((current - 1) * perPage, current * perPage).map((s) => (
            <Link key={s.id} to={`/species/${s.id}`} className="flex gap-3 rounded-3xl bg-white p-2.5 shadow-card transition-shadow hover:shadow-lift">
              <div className="aspect-[4/3] w-[36%] max-w-[170px] shrink-0 overflow-hidden rounded-2xl"><Cover s={s} /></div>
              <div className="flex min-w-0 flex-1 flex-col gap-1 py-0.5">
                <div className="flex flex-wrap gap-1">
                  <Badge tone={s.kind === 'animal' ? 'amber' : 'green'}>{t(s.kind === 'animal' ? 'sp.animal' : 'sp.plant')}</Badge>
                  {s.category && <Badge tone="blue">{s.category}</Badge>}
                </div>
                <p className="text-base font-bold leading-snug">{s.nameKm}</p>
                {s.aliases.length > 0 && <p className="line-clamp-1 text-xs text-ink-muted">{t('sp.aka')}: {s.aliases.join(', ')}</p>}
                {(s.nameEn || s.scientific) && <p className="line-clamp-1 text-xs text-ink-muted">{s.nameEn}{s.scientific && <i>{s.nameEn ? ' · ' : ''}{s.scientific}</i>}</p>}
                <ChevronRight size={16} className="ml-auto mt-auto text-leaf-700" aria-hidden />
              </div>
            </Link>
          ))}
        </div>
        {shown.length > 0 && (
          <>
            <label className="flex h-11 w-fit items-center gap-2 rounded-2xl border border-line bg-white pl-3 pr-2 text-sm">
              <Filter size={16} className="text-leaf-700" aria-hidden /><span className="text-ink-muted">{t('kl.perPage')}</span>
              <select value={perPage} onChange={(e) => { const v = Number(e.target.value); setPerPage(v); writeStore('speciesPerPage', v); }} className="bg-transparent font-bold text-leaf-800 focus:outline-none focus-visible:ring-0">
                {PER_PAGE.map((v) => <option key={v} value={v}>{n(v)}</option>)}
              </select>
            </label>
            <Pager page={current} pages={pages} total={shown.length} onPage={(p) => { setPage(p); top.current?.scrollIntoView({ behavior: 'smooth' }); }} />
          </>
        )}
      </Page>
      {admin && editing && <SpeciesSheet species={editing === 'new' ? null : editing} defaultKind={kind === 'animal' ? 'animal' : 'plant'} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />}
    </>
  );
}

/** Photos to swipe through, with dots. */
function Gallery({ images, alt }: { images: string[]; alt: string }) {
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  return (
    <div className="overflow-hidden rounded-3xl bg-white shadow-card">
      <div ref={track} onScroll={(e) => { const el = e.currentTarget; setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}
        className="flex snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {images.map((src, i) => (
          <div key={i} className="relative aspect-[4/3] w-full shrink-0 snap-center overflow-hidden bg-cream-100">
            <img src={src} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-xl" />
            <img src={src} alt={`${alt} ${i + 1}`} className="relative h-full w-full object-contain" />
          </div>
        ))}
      </div>
      {images.length > 1 && (
        <div className="flex justify-center gap-2 py-2.5">
          {images.map((_, i) => (
            <button key={i} type="button" aria-label={`${i + 1}`} aria-current={i === at}
              onClick={() => track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: 'smooth' })}
              className={clsx('h-2.5 rounded-full transition-all', i === at ? 'w-6 bg-leaf-700' : 'w-2.5 bg-ink-faint/40')} />
          ))}
        </div>
      )}
    </div>
  );
}

export function SpeciesDetailPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const admin = live && auth.can('knowledge:manage');
  const navigate = useNavigate();
  const r = useApi(() => api.species.get(id), [id], live);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const s = r.data?.species;
  const images = r.data?.images.length ? r.data.images : s?.cover ? [s.cover] : [];
  return (
    <>
      <PageHeader back title={s?.nameKm ?? t('sp.title')}
        actions={admin && s ? <div className="flex gap-1">
          <Button variant="ghost" size="icon" aria-label={t('adm.edit')} onClick={() => setEditing(true)}><Pencil size={20} aria-hidden /></Button>
          <Button variant="ghost" size="icon" aria-label={t('form.delete')} onClick={() => setDeleting(true)}><Trash2 size={20} className="text-alert-700" aria-hidden /></Button>
        </div> : undefined} />
      <Page className="space-y-4 pb-10 pt-4">
        {r.failed && <Card><ErrorState error={r.error} onRetry={r.reload} /></Card>}
        {!r.data && !r.failed && <Skeleton className="h-72" />}
        {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
        {s && (
          <>
            {images.length > 0 && <Gallery images={images} alt={s.nameKm} />}
            <Card className="space-y-2 p-4">
              <div className="flex flex-wrap gap-1">
                <Badge tone={s.kind === 'animal' ? 'amber' : 'green'}>{t(s.kind === 'animal' ? 'sp.animal' : 'sp.plant')}</Badge>
                {s.category && <Badge tone="blue">{s.category}</Badge>}
              </div>
              <h1 className="text-2xl font-bold leading-snug">{s.nameKm}</h1>
              {s.aliases.length > 0 && <p className="text-sm"><span className="font-semibold text-ink-soft">{t('sp.aka')}: </span>{s.aliases.join(', ')}</p>}
              {s.nameEn && <p className="text-sm"><span className="font-semibold text-ink-soft">{t('sp.nameEn')}: </span>{s.nameEn}</p>}
              {s.scientific && <p className="text-sm"><span className="font-semibold text-ink-soft">{t('sp.scientific')}: </span><i>{s.scientific}</i></p>}
            </Card>
            {s.html ? <Card className="p-4"><RichText html={s.html} className="text-ink-soft" /></Card> : null}
            <Link to={`/assistant?q=${encodeURIComponent(lang === 'km' ? `សូមប្រាប់បន្ថែមអំពី ${s.nameKm}` : `Tell me more about ${s.nameEn ?? s.nameKm}`)}`} className="flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border border-leaf-200 bg-leaf-50 font-bold text-leaf-800">
              {t('sp.askAi')}
            </Link>
          </>
        )}
      </Page>
      {admin && editing && s && <SpeciesSheet species={{ ...s, html: s.html }} images={r.data?.images} defaultKind={s.kind} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); r.reload(); }} />}
      <ConfirmDialog open={deleting} danger title={t('adm.deleteTitle')} body={t('adm.deleteBody')} confirmLabel={t('form.delete')} onCancel={() => setDeleting(false)}
        onConfirm={async () => { setDeleting(false); try { await api.species.remove(id); navigate('/species', { replace: true }); } catch (e) { setMsg(errorMessage(lang, e)); } }} />
    </>
  );
}

function SpeciesSheet({ species, images: loaded, defaultKind, onClose, onSaved }: { species: SpeciesInfo | null; images?: string[]; defaultKind: 'plant' | 'animal'; onClose: () => void; onSaved: () => void }) {
  const { t, n, lang } = useI18n();
  const [f, setF] = useState({
    kind: species?.kind ?? defaultKind, nameKm: species?.nameKm ?? '', aliases: species?.aliases.join(', ') ?? '', nameEn: species?.nameEn ?? '', scientific: species?.scientific ?? '',
    category: species?.category ?? '', html: species?.html ?? '', images: loaded ?? [] as string[],
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // Editing one that has photos: they come with the page (or are fetched here).
  useEffect(() => {
    if (species && !loaded && species.imageCount) void api.species.get(species.id).then((r) => setF((x) => ({ ...x, images: r.images, html: r.species.html ?? x.html }))).catch(() => undefined);
  }, [species, loaded]);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (!f.nameKm.trim()) { setMsg(t('sp.needName')); return; }
    setBusy(true);
    try {
      const images = await Promise.all(f.images.map((img) => (img.length <= 160_000 ? img : smallThumb(img, 800).then((x) => (x.length <= 160_000 ? x : smallThumb(img, 640))))));
      const cover = images[0] ? await smallThumb(images[0], 720, 0.8).then((c) => (c.length <= 120_000 ? c : smallThumb(images[0], 560, 0.6))) : null;
      const body = {
        kind: f.kind, nameKm: f.nameKm.trim(), aliases: f.aliases.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 20),
        nameEn: f.nameEn.trim() || null, scientific: f.scientific.trim() || null, category: f.category.trim() || null, html: f.html, images, cover,
      };
      if (species) await api.species.update(species.id, body); else await api.species.create(body);
      onSaved();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Sheet open title={species ? t('sp.edit') : t('sp.add')} onClose={onClose}>
      <form onSubmit={save} className="space-y-4" noValidate>
        <Segmented label={t('sp.kind')} value={f.kind} onChange={(v) => setF({ ...f, kind: v as 'plant' | 'animal' })}
          options={[{ value: 'plant', label: t('sp.plant') }, { value: 'animal', label: t('sp.animal') }]} />
        <TextInput label={t('sp.nameKm')} value={f.nameKm} maxLength={120} onChange={(e) => setF({ ...f, nameKm: e.target.value })} />
        <TextInput label={t('sp.aliases')} optional value={f.aliases} placeholder={t('sp.aliasesPh')} onChange={(e) => setF({ ...f, aliases: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <TextInput label={t('sp.nameEn')} optional value={f.nameEn} maxLength={120} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
          <TextInput label={t('sp.scientific')} optional value={f.scientific} maxLength={160} onChange={(e) => setF({ ...f, scientific: e.target.value })} />
        </div>
        <TextInput label={t('sp.category')} optional value={f.category} maxLength={80} placeholder={t('sp.categoryPh')} onChange={(e) => setF({ ...f, category: e.target.value })} />
        <fieldset className="space-y-2 rounded-2xl border border-line bg-white p-3">
          <legend className="px-1 text-sm font-semibold text-ink-soft">{t('adm.alertPhotos')}</legend>
          {Array.from({ length: 6 }, (_, i) => i).map((i) => (i <= f.images.length) && (
            <PhotoPicker key={`${i}-${f.images.length}`} label={`${t('coop.photo')} ${n(i + 1)}`} value={f.images[i] ?? null} max={960}
              onChange={(v) => setF((x) => { const next = [...x.images]; if (v) next[i] = v; else next.splice(i, 1); return { ...x, images: next.filter(Boolean).slice(0, 6) }; })} />
          ))}
        </fieldset>
        <RichTextEditor label={t('sp.about')} value={f.html} onChange={(html) => setF((x) => ({ ...x, html }))} />
        {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
        <Button type="submit" size="lg" block disabled={busy}>{busy && <Loader2 size={18} className="animate-spin" aria-hidden />}{t('form.save')}</Button>
      </form>
    </Sheet>
  );
}
