// Admin: cooperatives (with news and membership requests) and alerts (news, tips and warnings).
import { useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Headphones, Loader2, Megaphone, Mic, Plus, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Chip, Segmented, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { NumberInput, SelectInput, Sheet, TextInput, inputCls, num, todayIso } from '../../components/ui/form';
import { PhotoPicker } from '../../components/ui/PhotoPicker';
import { PdfField } from '../../components/ui/PdfField';
import { audioDuration, smallThumb } from '../../lib/audio';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, type AlertKind, type Coop, type CoopApplication, type CoopType, type FarmAlert } from '../../lib/api';
import { errorMessage } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { APP_TONE, COOP_TYPES, provinceName } from '../coops/CoopPages';
import { EditDelete, Guard, err } from './AdminPages';

const area = (label: string, id: string, value: string, onChange: (v: string) => void, rows = 4) => (
  <div>
    <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink-soft">{label}</label>
    <textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} className={clsx(inputCls, 'h-auto py-3')} />
  </div>
);

/* ---------------- Cooperatives ---------------- */
const emptyCoop = { name: '', provinceCode: 'PP', district: '', commune: '', village: '', type: 'vegetables' as CoopType, typeOther: '', memberCount: '', products: '', contactName: '', contactPhone: '', description: '', joinInfo: '', photo: null as string | null, establishedYear: '' };

export function AdminCoopsPage() {
  const { t, n, lang } = useI18n();
  const [tab, setTab] = useState<'list' | 'requests'>('list');
  const list = useApi(() => api.coops.adminList().then((r) => r.coops), [], tab === 'list');
  const requests = useApi(() => api.coops.applications('pending').then((r) => r.applications), [], tab === 'requests');
  const [f, setF] = useState(emptyCoop);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<Coop | null>(null);
  const [newsFor, setNewsFor] = useState<Coop | null>(null);
  const [news, setNews] = useState({ title: '', body: '' });
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const startEdit = async (k: Coop) => {
    setMsg(null);
    try {
      const full = (await api.coops.get(k.id)).coop; // the list leaves photos out to stay light
      setF({ name: full.name, provinceCode: full.provinceCode, district: full.district ?? '', commune: full.commune ?? '', village: full.village ?? '', type: full.type, typeOther: full.typeOther ?? '', memberCount: String(full.memberCount), products: full.products.join(', '), contactName: full.contactName ?? '', contactPhone: full.contactPhone ?? '', description: full.description ?? '', joinInfo: full.joinInfo ?? '', photo: full.photo, establishedYear: full.establishedYear ? String(full.establishedYear) : '' });
      setEditing(k.id); setOpen(true);
    } catch (e) { setMsg(errorMessage(lang, e)); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    const body = {
      ...f, typeOther: f.type === 'other' && f.typeOther.trim() ? f.typeOther.trim() : null, memberCount: Math.round(num(f.memberCount || '0')), establishedYear: f.establishedYear ? Math.round(num(f.establishedYear)) : null,
      products: f.products.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean),
      district: f.district || null, commune: f.commune || null, village: f.village || null, contactName: f.contactName || null, contactPhone: f.contactPhone || null,
      description: f.description || null, joinInfo: f.joinInfo || null,
    };
    try {
      if (editing) await api.coops.edit(editing, body); else await api.coops.create(body);
      setOpen(false); setEditing(null); setF(emptyCoop); list.reload();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('adm.coops')} actions={tab === 'list' && <Button size="icon" aria-label={t('adm.newCoop')} onClick={() => { setEditing(null); setF(emptyCoop); setOpen(true); }}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-4 pt-5">
        <Segmented label={t('adm.coops')} value={tab} onChange={setTab} options={[{ value: 'list', label: t('adm.coopList') }, { value: 'requests', label: t('adm.coopRequests') }]} />
        {msg && !open && <Notice tone="danger">{msg}</Notice>}
        {tab === 'list' ? (
          <>
            {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
            {!list.data && !list.failed && <Skeleton className="h-40" />}
            {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
            {list.data?.map((k) => (
              <Card key={k.id} className="space-y-2 p-4">
                <Link to={`/coops/${k.id}`} className="block font-bold hover:underline">{k.name}</Link>
                <p className="text-sm text-ink-muted">{k.type === 'other' && k.typeOther ? k.typeOther : t(`coop.type.${k.type}` as MessageKey)} · {[k.district, provinceName(k.provinceCode, lang)].filter(Boolean).join(', ')} · {t('coop.members', { n: n(k.memberCount) })}</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" className="h-11 text-sm" onClick={() => { setNewsFor(k); setNews({ title: '', body: '' }); }}><Megaphone size={16} aria-hidden />{t('adm.coopPostNews')}</Button>
                  <EditDelete onEdit={() => void startEdit(k)} onDelete={() => setDeleting(k)} />
                </div>
              </Card>
            ))}
          </>
        ) : (
          <>
            {requests.failed && <Card><ErrorState onRetry={requests.reload} /></Card>}
            {!requests.data && !requests.failed && <Skeleton className="h-40" />}
            {requests.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
            {requests.data?.map((a: CoopApplication) => (
              <Card key={a.id} className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-2"><p className="font-bold">{a.name}</p><Badge tone={APP_TONE[a.status]}>{t(`coop.st.${a.status}` as MessageKey)}</Badge></div>
                <p className="text-sm text-ink-muted">{a.coopName} · <a className="font-semibold text-leaf-700" href={`tel:${a.phone.replace(/\s/g, '')}`}>{a.phone}</a>{a.village ? ` · ${a.village}` : ''} · {formatLongDate(new Date(a.createdAt), lang)}</p>
                {a.message && <p className="rounded-xl bg-cream px-3 py-2 text-sm">{a.message}</p>}
                <TextInput label={t('adm.note')} optional value={notes[a.id] ?? ''} onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })} />
                <div className="flex gap-2">
                  <Button className="h-11 text-sm" onClick={async () => { try { await api.coops.decide(a.id, 'approve', notes[a.id]); requests.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }}><CheckCircle2 size={16} aria-hidden />{t('adm.approve')}</Button>
                  <Button variant="danger" className="h-11 text-sm" onClick={async () => { try { await api.coops.decide(a.id, 'reject', notes[a.id]); requests.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }}><XCircle size={16} aria-hidden />{t('adm.reject')}</Button>
                </div>
              </Card>
            ))}
          </>
        )}
      </Page>

      <Sheet open={open} title={editing ? t('adm.editCoop') : t('adm.newCoop')} onClose={() => { setOpen(false); setEditing(null); }}>
        <form onSubmit={save} className="space-y-4" noValidate>
          <TextInput label={t('coop.name')} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <SelectInput label={t('coop.typeLabel')} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as CoopType })} options={(COOP_TYPES.includes(f.type) ? COOP_TYPES : [f.type, ...COOP_TYPES]).map((k) => ({ value: k, label: t(`coop.type.${k}` as MessageKey) }))} />
          {f.type === 'other' && <TextInput label={t('common.otherSpecify')} value={f.typeOther} maxLength={80} onChange={(e) => setF({ ...f, typeOther: e.target.value })} />}
          <SelectInput label={t('onb.province')} value={f.provinceCode} onChange={(e) => setF({ ...f, provinceCode: e.target.value })} options={PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))} />
          <div className="grid grid-cols-2 gap-3">
            <TextInput label={t('onb.district')} optional value={f.district} onChange={(e) => setF({ ...f, district: e.target.value })} />
            <TextInput label={t('onb.commune')} optional value={f.commune} onChange={(e) => setF({ ...f, commune: e.target.value })} />
          </div>
          <TextInput label={t('coop.village')} optional value={f.village} onChange={(e) => setF({ ...f, village: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <NumberInput label={t('coop.memberCount')} value={f.memberCount} onChange={(v) => setF({ ...f, memberCount: v })} />
            <NumberInput label={t('coop.established')} optional value={f.establishedYear} onChange={(v) => setF({ ...f, establishedYear: v })} />
          </div>
          <TextInput label={t('coop.products')} help={t('coop.productsHelp')} value={f.products} onChange={(e) => setF({ ...f, products: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <TextInput label={t('coop.contactName')} optional value={f.contactName} onChange={(e) => setF({ ...f, contactName: e.target.value })} />
            <TextInput label={t('adm.phone')} optional type="tel" value={f.contactPhone} onChange={(e) => setF({ ...f, contactPhone: e.target.value })} />
          </div>
          <PhotoPicker label={t('coop.photo')} value={f.photo} onChange={(v) => setF({ ...f, photo: v })} max={900} />
          {area(t('coop.description'), 'coop-desc', f.description, (v) => setF({ ...f, description: v }))}
          {area(t('coop.joinInfo'), 'coop-join', f.joinInfo, (v) => setF({ ...f, joinInfo: v }), 3)}
          {err(msg)}
          <Button type="submit" size="lg" block disabled={busy || f.name.trim().length < 2}>{t('form.save')}</Button>
        </form>
      </Sheet>

      <Sheet open={!!newsFor} title={t('adm.coopPostNews')} onClose={() => setNewsFor(null)}>
        <form className="space-y-4" noValidate onSubmit={async (e) => {
          e.preventDefault(); setMsg(null);
          try { await api.coops.addNews(newsFor!.id, news); setNewsFor(null); } catch (er) { setMsg(errorMessage(lang, er)); }
        }}>
          <p className="text-sm text-ink-muted">{newsFor?.name} · {t('adm.coopNewsHelp')}</p>
          <TextInput label={t('adm.alertTitle')} value={news.title} onChange={(e) => setNews({ ...news, title: e.target.value })} />
          {area(t('adm.alertBody'), 'coop-news', news.body, (v) => setNews({ ...news, body: v }))}
          {err(msg)}
          <Button type="submit" size="lg" block disabled={news.title.trim().length < 2}>{t('com.post')}</Button>
        </form>
      </Sheet>

      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={deleting ? `${deleting.name}. ${t('adm.deleteBody')}` : ''} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); try { await api.coops.remove(id); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }} />
    </Guard>
  );
}

/* ---------------- Alerts: news, tips and warnings ---------------- */
export const ALERT_KINDS: AlertKind[] = ['announcement', 'weather', 'heavy_rain', 'flood', 'landslide', 'storm', 'drought', 'pest', 'disease', 'livestock', 'market', 'tip', 'other'];
const emptyAlert = { title: '', body: '', kind: 'announcement' as AlertKind, severity: 'info' as FarmAlert['severity'], provinces: [] as string[], validUntil: '', source: '', sourceUrl: '',
  images: [] as string[], pdfUrl: '', audioUrl: '', durationSec: null as number | null };

export function AdminAlertsPage() {
  const { t, n, lang } = useI18n();
  const list = useApi(() => api.alerts.adminList().then((r) => r.alerts), []);
  const [f, setF] = useState(emptyAlert);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState<FarmAlert | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [audioBusy, setAudioBusy] = useState<number | null>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const uploadAudio = async (file: File | undefined) => {
    if (!file) return;
    setMsg(null); setAudioBusy(0);
    try {
      const dur = await audioDuration(file);
      const { uploadAudioToDrive } = await import('../../lib/drive');
      const link = await uploadAudioToDrive(file, (s, tot) => setAudioBusy(tot ? Math.round((s / tot) * 100) : 0));
      setF((x) => ({ ...x, audioUrl: link, durationSec: dur ?? null }));
    } catch (er) { if ((er as { code?: string }).code !== 'firebase_cancelled') setMsg(errorMessage(lang, er)); } finally { setAudioBusy(null); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    // The first photo becomes the small cover shown in lists and on Home.
    // Sharp enough to read text on a poster (720 px), small enough for the lists.
    const cover = f.images[0] ? await smallThumb(f.images[0], 960, 0.85).then((c) => (c.length <= 165_000 ? c : smallThumb(f.images[0], 900, 0.72))).then((c) => (c.length <= 165_000 ? c : smallThumb(f.images[0], 720, 0.7))).catch(() => null) : null;
    // Photos are kept together in one record (Firestore allows 1 MB): shrink any big one.
    // Each photo is kept as its own record, so they can stay sharp (up to ~1600 px).
    const images = await Promise.all(f.images.map((img) => (img.length <= 850_000 ? img : smallThumb(img, 1400, 0.8).then((x) => (x.length <= 850_000 ? x : smallThumb(img, 1100, 0.75))))));
    const body = { ...f, images, cover, pdfUrl: f.pdfUrl.trim() || null, audioUrl: f.audioUrl.trim() || null, validUntil: f.validUntil || null, source: f.source || null, sourceUrl: f.sourceUrl || null };
    try {
      if (editing) await api.alerts.edit(editing, body); else await api.alerts.create(body);
      setOpen(false); setEditing(null); setF(emptyAlert); list.reload();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  const toggleProvince = (code: string) => setF({ ...f, provinces: f.provinces.includes(code) ? f.provinces.filter((x) => x !== code) : [...f.provinces, code] });
  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('adm.alerts')} actions={<Button size="icon" aria-label={t('adm.newAlert')} onClick={() => { setEditing(null); setF(emptyAlert); setOpen(true); }}><Plus size={22} aria-hidden /></Button>} />
      <Page wide className="space-y-4 pt-5">
        <p className="text-sm text-ink-muted">{t('adm.alertsHelp')}</p>
        {msg && !open && <Notice tone="danger">{msg}</Notice>}
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && <Card><EmptyState title={t('adm.queueEmpty')} /></Card>}
        {list.data?.map((a) => (
          <Card key={a.id} className={clsx('space-y-2 p-4', a.status !== 'active' && 'opacity-60')}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={a.severity === 'danger' ? 'red' : a.severity === 'warning' ? 'amber' : 'blue'}>{t(`alert.kind.${a.kind}` as MessageKey)}</Badge>
              <span className="text-xs text-ink-muted">{a.provinces.length ? a.provinces.map((c) => provinceName(c, lang)).join(', ') : t('alert.allProvinces')}{a.validUntil ? ` · ${t('alert.until', { d: formatLongDate(new Date(`${a.validUntil}T00:00:00`), lang) })}` : ''}</span>
            </div>
            <p className="font-bold">{a.title}</p>
            <p className="line-clamp-3 whitespace-pre-line text-sm text-ink-soft">{a.body}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" className="h-11 text-sm" onClick={async () => { await api.alerts.edit(a.id, { status: a.status === 'active' ? 'archived' : 'active' }); list.reload(); }}>{a.status === 'active' ? t('adm.archive') : t('adm.restore')}</Button>
              <EditDelete onEdit={() => {
                setF({ title: a.title, body: a.body, kind: a.kind, severity: a.severity, provinces: a.provinces, validUntil: a.validUntil ?? '', source: a.source ?? '', sourceUrl: a.sourceUrl ?? '', images: [], pdfUrl: a.pdfUrl ?? '', audioUrl: a.audioUrl ?? '', durationSec: a.durationSec ?? null });
                setEditing(a.id); setOpen(true);
                if (a.imageCount) void api.alerts.get(a.id).then((r) => setF((x) => ({ ...x, images: r.images }))).catch(() => undefined);
              }} onDelete={() => setDeleting(a)} />
            </div>
          </Card>
        ))}
      </Page>
      <Sheet open={open} title={editing ? t('adm.editAlert') : t('adm.newAlert')} onClose={() => { setOpen(false); setEditing(null); }}>
        <form onSubmit={save} className="space-y-4" noValidate>
          <div className="grid grid-cols-2 gap-3">
            <SelectInput label={t('alert.kind')} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as AlertKind })} options={ALERT_KINDS.map((k) => ({ value: k, label: t(`alert.kind.${k}` as MessageKey) }))} />
            <SelectInput label={t('alert.severity')} value={f.severity} onChange={(e) => setF({ ...f, severity: e.target.value as FarmAlert['severity'] })} options={(['info', 'warning', 'danger'] as const).map((k) => ({ value: k, label: t(`alert.sev.${k}` as MessageKey) }))} />
          </div>
          <TextInput label={t('adm.alertTitle')} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          {area(t('adm.alertBody'), 'alert-body', f.body, (v) => setF({ ...f, body: v }), 5)}
          <fieldset className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <legend className="px-1 text-sm font-semibold text-ink-soft">{t('adm.alertPhotos')}</legend>
            {Array.from({ length: 6 }, (_, i) => i).map((i) => (i <= f.images.length) && (
              <PhotoPicker key={`${i}-${f.images.length}`} label={`${t('coop.photo')} ${n(i + 1)}`} value={f.images[i] ?? null} max={1600} quality={0.85}
                onChange={(v) => setF((x) => { const next = [...x.images]; if (v) next[i] = v; else next.splice(i, 1); return { ...x, images: next.filter(Boolean).slice(0, 6) }; })} />
            ))}
          </fieldset>
          <PdfField value={f.pdfUrl} onChange={(v) => setF((x) => ({ ...x, pdfUrl: v }))} />
          <div className="space-y-2 rounded-2xl border border-line bg-white p-3">
            <p className="flex items-center gap-2 text-sm font-semibold text-ink-soft"><Mic size={16} aria-hidden />{t('adm.alertAudio')} <span className="font-normal text-ink-faint">({t('onb.optional')})</span></p>
            <input ref={audioInput} type="file" accept="audio/*" className="hidden" onChange={(e) => { void uploadAudio(e.target.files?.[0]); e.target.value = ''; }} />
            <button type="button" disabled={audioBusy !== null} onClick={() => audioInput.current?.click()} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-leaf-700 px-4 font-semibold text-white disabled:opacity-60">
              {audioBusy !== null ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Headphones size={18} aria-hidden />}
              {audioBusy !== null ? `${t('pdf.uploading')} ${n(audioBusy)}%` : t('kl.uploadAudio')}
            </button>
            <TextInput label={t('pdf.orLink')} type="url" inputMode="url" placeholder="https://drive.google.com/…" value={f.audioUrl} onChange={(e) => setF({ ...f, audioUrl: e.target.value, durationSec: null })} />
          </div>
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink-soft">{t('alert.provinces')}</legend>
            <div className="flex flex-wrap gap-2">
              <Chip selected={f.provinces.length === 0} onClick={() => setF({ ...f, provinces: [] })}>{t('alert.allProvinces')}</Chip>
              {PROVINCES.map((p) => <Chip key={p.code} selected={f.provinces.includes(p.code)} onClick={() => toggleProvince(p.code)}>{lang === 'km' ? p.km : p.en}</Chip>)}
            </div>
          </fieldset>
          <TextInput label={t('alert.validUntil')} optional type="date" min={todayIso()} value={f.validUntil} onChange={(e) => setF({ ...f, validUntil: e.target.value })} />
          <TextInput label={t('adm.source')} optional value={f.source} placeholder="MOWRAM, PDAFF, NCDM…" onChange={(e) => setF({ ...f, source: e.target.value })} />
          <TextInput label={t('adm.sourceUrl')} optional type="url" value={f.sourceUrl} onChange={(e) => setF({ ...f, sourceUrl: e.target.value })} />
          {err(msg)}
          <Button type="submit" size="lg" block disabled={busy || audioBusy !== null || f.title.trim().length < 3}>{busy && <Loader2 size={18} className="animate-spin" aria-hidden />}{t('adm.publish')}</Button>
        </form>
      </Sheet>
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={deleting ? `${deleting.title}. ${t('adm.deleteBody')}` : ''} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); try { await api.alerts.remove(id); list.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }} />
    </Guard>
  );
}
