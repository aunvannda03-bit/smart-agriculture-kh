// Agricultural knowledge: sectors → items → topics, written by admins (text, photos, PDF).
// Every topic can be taken to the AI assistant, which also reads these articles as references.
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { readerLink } from '../library/PdfReaderPage';
import { BookOpenText, ChevronDown, ChevronRight, FileText, Fish, Library, LogIn, Pencil, Sparkles, Sprout, Trash2, Trees } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, IconTile, Skeleton, type Tone } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { Sheet, TextInput, inputCls } from '../../components/ui/form';
import { PhotoPicker } from '../../components/ui/PhotoPicker';
import { PdfField } from '../../components/ui/PdfField';
import { CowIcon } from '../../components/ui/icons';
import { useI18n } from '../../i18n/I18nProvider';
import { api, apiEnabled, type KnowledgeArticle } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { SECTORS, allItems, findItem, label, sectorById, topicsFor, type KItem, type SectorId } from '../../data/knowledge';

const SECTOR_LOOK: Record<SectorId, { icon: JSX.Element; tone: Tone }> = {
  cultivation: { icon: <Sprout size={28} />, tone: 'green' },
  livestock: { icon: <CowIcon size={28} />, tone: 'brown' },
  aquaculture: { icon: <Fish size={28} />, tone: 'blue' },
  rubber: { icon: <Trees size={28} />, tone: 'amber' },
};

function SignInFirst() {
  const { t } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader back title={t('know.title')} />
      <Page className="pt-5"><Card><EmptyState icon={<BookOpenText size={28} />} title={t('know.title')} body={t('common.signInToUse')}
        action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
    </>
  );
}

/** Link that opens the AI assistant with a question about this item/topic (and its articles as references). */
function askLink(question: string, sector: string, item: string, topic?: string) {
  const p = new URLSearchParams({ q: question, k: [sector, item, topic].filter(Boolean).join(':') });
  return `/assistant?${p.toString()}`;
}

export function KnowledgeHome() {
  const { t, lang } = useI18n();
  const live = useAuth().status === 'signedIn';
  if (!live) return <SignInFirst />;
  return (
    <>
      <PageHeader back title={t('know.title')} subtitle={t('know.subtitle')} />
      <Page className="grid gap-3 pt-5 sm:grid-cols-2">
        {SECTORS.map((s) => (
          <Link key={s.id} to={`/knowledge/${s.id}`}>
            <Card className="flex items-center gap-4 p-5 transition-shadow hover:shadow-lift">
              <IconTile tone={SECTOR_LOOK[s.id].tone} size="lg">{SECTOR_LOOK[s.id].icon}</IconTile>
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold">{label(s, lang)}</p>
                <p className="text-sm text-ink-muted">{t('know.items', { n: allItems(s).length })}</p>
              </div>
              <ChevronRight className="text-ink-faint" aria-hidden />
            </Card>
          </Link>
        ))}
      </Page>
    </>
  );
}

export function KnowledgeSector() {
  const { sector = '' } = useParams();
  const { t, n, lang } = useI18n();
  const live = useAuth().status === 'signedIn';
  const s = sectorById(sector);
  const counts = useApi(() => api.knowledge.list(sector).then((r) => {
    const m: Record<string, number> = {};
    for (const a of r.articles) m[a.item] = (m[a.item] ?? 0) + 1;
    return m;
  }), [sector], live && !!s);
  if (!live) return <SignInFirst />;
  if (!s) return <Page className="pt-5"><Card><EmptyState title={t('know.title')} /></Card></Page>;
  return (
    <>
      <PageHeader back title={label(s, lang)} subtitle={t('know.pick')} />
      <Page className="space-y-5 pt-5">
        {s.groups.map((g) => (
          <section key={g.id} aria-label={label(g, lang)}>
            {s.groups.length > 1 && <h2 className="mb-2 text-lg font-bold">{label(g, lang)}</h2>}
            <Card className="divide-y divide-line overflow-hidden">
              {g.items.map((it) => (
                <Link key={it.id} to={`/knowledge/${s.id}/${it.id}`} className="flex min-h-[56px] items-center gap-3 px-4 py-3 hover:bg-cream">
                  <span className="min-w-0 flex-1 font-semibold">{label(it, lang)}</span>
                  {(counts.data?.[it.id] ?? 0) > 0 && <Badge tone="green">{s.flat ? '✓' : t('know.written', { n: n(counts.data![it.id]) })}</Badge>}
                  <ChevronRight size={18} className="text-ink-faint" aria-hidden />
                </Link>
              ))}
            </Card>
          </section>
        ))}
      </Page>
    </>
  );
}

const emptyArticle = { bodyKm: '', bodyEn: '', images: [] as string[], pdfUrl: '', source: '' };

export function KnowledgeItem() {
  const { sector = '', item = '' } = useParams();
  const { t, n, lang } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const found = findItem(sector, item);
  const data = useApi(() => api.knowledge.list(sector, item).then((r) => r.articles), [sector, item], live && !!found);
  const extra = useApi(() => api.knowledgeEntries.list(sector, item).then((r) => r.entries), [sector, item], live && !!found);
  const [params] = useSearchParams();
  const [open, setOpen] = useState<string | null>(params.get('topic'));
  const [editing, setEditing] = useState<KItem | null>(null);
  const [f, setF] = useState(emptyArticle);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<KnowledgeArticle | null>(null);
  if (!live) return <SignInFirst />;
  if (!found) return <Page className="pt-5"><Card><EmptyState title={t('know.title')} /></Card></Page>;
  const { sector: s, item: it } = found;
  const admin = auth.can('knowledge:manage');
  const topics = topicsFor(s);
  const byTopic = new Map((data.data ?? []).map((a) => [a.topic, a]));
  const itemName = label(it, lang);
  const topicName = (tp: KItem) => (s.flat ? itemName : label(tp, lang));

  const startEdit = (tp: KItem) => {
    const a = byTopic.get(tp.id);
    setF(a ? { bodyKm: a.bodyKm, bodyEn: a.bodyEn ?? '', images: a.images ?? [], pdfUrl: a.pdfUrl ?? '', source: a.source ?? '' } : emptyArticle);
    setMsg(null); setEditing(tp);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    try {
      await api.knowledge.save({ sector: s.id, item: it.id, topic: editing!.id, bodyKm: f.bodyKm, bodyEn: f.bodyEn || null, images: f.images, pdfUrl: f.pdfUrl.trim() || null, source: f.source || null });
      setEditing(null); data.reload();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHeader back title={itemName} subtitle={label(s, lang)} />
      <Page className="space-y-4 pb-10 pt-5">
        <Link to={askLink(t('know.askItem', { x: itemName }), s.id, it.id)} className="flex min-h-[56px] items-center gap-3 rounded-2xl bg-leaf-700 px-4 font-semibold text-white">
          <Sparkles size={22} aria-hidden /><span className="flex-1">{t('know.askAiAbout', { x: itemName })}</span><ChevronRight size={18} aria-hidden />
        </Link>
        <Link to={`/knowledge/${s.id}/${it.id}/library`} className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-line bg-white px-4 font-semibold text-leaf-800 shadow-card">
          <Library size={22} aria-hidden /><span className="flex-1">{t('kl.openLibrary')}</span>
          {(extra.data?.length ?? 0) > 0 && <Badge tone="green">{n(extra.data!.length + (data.data?.length ?? 0))}</Badge>}
          <ChevronRight size={18} aria-hidden />
        </Link>
        {data.failed && <Card><ErrorState onRetry={data.reload} /></Card>}
        {!data.data && !data.failed && <Skeleton className="h-60" />}
        {data.data && (
          <Card className="divide-y divide-line overflow-hidden">
            {topics.map((tp) => {
              const a = byTopic.get(tp.id);
              const isOpen = s.flat || open === tp.id;
              return (
                <div key={tp.id}>
                  {!s.flat && (
                    <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : tp.id)} className="flex min-h-[60px] w-full items-center gap-3 px-4 py-3 text-left hover:bg-cream">
                      <span className="min-w-0 flex-1 font-semibold">{topicName(tp)}</span>
                      {a ? <Badge tone="green">✓</Badge> : <Badge tone="gray">{t('know.soon')}</Badge>}
                      <ChevronDown size={20} className={clsx('shrink-0 text-ink-faint transition-transform', isOpen && 'rotate-180')} aria-hidden />
                    </button>
                  )}
                  {isOpen && (
                    <div className="space-y-3 bg-cream/60 px-4 pb-4 pt-3">
                      {a ? (
                        <>
                          {a.images?.length > 0 && (
                            <div className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1">
                              {a.images.map((src, i) => <img key={i} src={src} alt="" className="h-40 w-auto shrink-0 rounded-2xl object-cover" />)}
                            </div>
                          )}
                          <div className="space-y-3 text-[1.02rem] leading-8 text-ink-soft">
                            {((lang === 'en' && a.bodyEn) || a.bodyKm).split(/\n{2,}/).map((p, i) => <p key={i} className="whitespace-pre-line">{p}</p>)}
                          </div>
                          {a.pdfUrl && (
                            <Link to={readerLink(a.pdfUrl, `${itemName} · ${topicName(tp)}`)} className="flex min-h-[48px] items-center gap-3 rounded-2xl bg-white px-4 font-semibold text-leaf-800 shadow-card">
                              <FileText size={20} aria-hidden /><span className="flex-1">{t('lib.openPdf')}</span><ChevronRight size={16} aria-hidden />
                            </Link>
                          )}
                          <p className="text-xs text-ink-muted">{a.source ? `${t('adm.source')}: ${a.source} · ` : ''}{t('know.updated', { d: formatLongDate(new Date(a.updatedAt), lang) })}</p>
                        </>
                      ) : <p className="text-sm text-ink-muted">{t('know.notYet')}</p>}
                      {(() => {
                        // From the second document on, the topic's files are listed in the files page (tabs, search, audio player).
                        const more = (extra.data ?? []).filter((x) => x.topic === tp.id).length;
                        return more > 0 && (
                          <Link to={`/knowledge/${s.id}/${it.id}/library?topic=${tp.id}`} className="flex min-h-[52px] items-center gap-3 rounded-2xl bg-white px-4 font-semibold text-leaf-800 shadow-card">
                            <Library size={20} aria-hidden /><span className="flex-1">{t('kl.moreDocs', { n: n(more) })}</span><ChevronRight size={16} aria-hidden />
                          </Link>
                        );
                      })()}
                      <div className="flex flex-wrap gap-2">
                        <Link to={askLink(t('know.askTopic', { x: itemName, y: topicName(tp) }), s.id, it.id, tp.id)} className="inline-flex h-11 items-center gap-2 rounded-2xl bg-leaf-50 px-4 text-sm font-semibold text-leaf-800">
                          <Sparkles size={16} aria-hidden />{t('know.askAi')}
                        </Link>
                        {admin && <Button variant="secondary" className="h-11 text-sm" onClick={() => startEdit(tp)}><Pencil size={16} aria-hidden />{a ? t('adm.edit') : t('know.write')}</Button>}
                        {admin && a && <Button variant="ghost" className="h-11 text-sm text-alert-700" onClick={() => setDeleting(a)}><Trash2 size={16} aria-hidden />{t('form.delete')}</Button>}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        )}
        <Notice tone="info">{t('know.note')}</Notice>
      </Page>

      <Sheet open={!!editing} title={editing ? `${itemName} · ${topicName(editing)}` : ''} onClose={() => setEditing(null)}>
        <form onSubmit={save} className="space-y-4" noValidate>
          <div>
            <label htmlFor="k-body" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('know.bodyKm')}</label>
            <textarea id="k-body" rows={10} value={f.bodyKm} onChange={(e) => setF({ ...f, bodyKm: e.target.value })} className={clsx(inputCls, 'h-auto py-3')} />
            <p className="mt-1 text-xs text-ink-muted">{t('know.bodyHelp')}</p>
          </div>
          <div>
            <label htmlFor="k-body-en" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('know.bodyEn')} <span className="font-normal text-ink-faint">({t('onb.optional')})</span></label>
            <textarea id="k-body-en" rows={4} value={f.bodyEn} onChange={(e) => setF({ ...f, bodyEn: e.target.value })} className={clsx(inputCls, 'h-auto py-3')} />
          </div>
          {[0, 1, 2].map((i) => (i <= f.images.length) && (
            <PhotoPicker key={i} label={`${t('coop.photo')} ${i + 1}`} value={f.images[i] ?? null} max={1000}
              onChange={(v) => { const next = [...f.images]; if (v) next[i] = v; else next.splice(i, 1); setF({ ...f, images: next.filter(Boolean).slice(0, 3) }); }} />
          ))}
          <PdfField value={f.pdfUrl} onChange={(v) => setF({ ...f, pdfUrl: v })} />
          <TextInput label={t('adm.source')} optional placeholder="MAFF, CARDI, GDA…" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} />
          {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
          <Button type="submit" size="lg" block disabled={busy || f.bodyKm.trim().length < 5}>{t('form.save')}</Button>
        </form>
      </Sheet>
      <ConfirmDialog open={!!deleting} danger title={t('adm.deleteTitle')} body={t('adm.deleteBody')} confirmLabel={t('form.delete')}
        onCancel={() => setDeleting(null)}
        onConfirm={async () => { const id = deleting!.id; setDeleting(null); try { await api.knowledge.remove(id); data.reload(); } catch (e) { setMsg(errorMessage(lang, e)); } }} />
    </>
  );
}
