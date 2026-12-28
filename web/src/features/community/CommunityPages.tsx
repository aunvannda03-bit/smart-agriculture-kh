// Farmer community (Phase 5): questions and experience from farmers, with replies marked when they come
import { useSeenSection } from '../../lib/activity';
// from an officer or staff. Not verified advice — the page says so. Three reports hide a post until a
// moderator decides.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Flag, LogIn, MessageCircle, Plus, Search, SendHorizonal, ShieldCheck, Trash2, UsersRound, X, Filter } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Skeleton } from '../../components/ui/primitives';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { SelectInput, Sheet, inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type CommunityComment, type CommunityPost, type PostTopic } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { DOC_CATS } from '../../data/knowledge';

/** Topics: the library's categories, plus market. */
export const TOPICS: PostTopic[] = [...DOC_CATS.filter((c) => c !== 'other'), 'market', 'other'];
const OLD_TOPICS = ['crops', 'livestock', 'fish', 'water_soil', 'market', 'other'];
export const topicKey = (k: string) => (OLD_TOPICS.includes(k) ? `com.topic.${k}` : `dc.${k}`) as MessageKey;
const REASONS = ['wrong_info', 'dangerous', 'spam', 'abuse', 'other'] as const;

function SignInFirst() {
  const { t } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader back title={t('com.title')} />
      <Page className="pt-5"><Card><EmptyState icon={<UsersRound size={28} />} title={t('com.title')} body={t('common.signInToUse')}
        action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
    </>
  );
}

function Author({ name, role, at }: { name: string | null; role: CommunityPost['authorRole']; at: string }) {
  const { t, lang } = useI18n();
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
      <span className="font-semibold text-ink-soft">{name ?? t('com.someone')}</span>
      {role !== 'farmer' && <Badge tone="green"><ShieldCheck size={12} aria-hidden />{t(role === 'officer' ? 'com.officer' : 'com.staff')}</Badge>}
      <span>· {formatLongDate(new Date(at), lang)}</span>
    </p>
  );
}

function PostCard({ p, onDelete }: { p: CommunityPost; onDelete?: () => void }) {
  const { t, n, lang } = useI18n();
  const prov = PROVINCES.find((x) => x.code === p.provinceCode);
  return (
    <Link to={`/community/${p.id}`} className="block">
      <Card className="space-y-2 p-4 transition-shadow hover:shadow-lift">
        <div className="flex flex-wrap items-center gap-2">
          {onDelete && (
            // Admins and moderators (and the author) can take a post down straight from the list.
            <button type="button" aria-label={t('com.deletePost')} onClick={(e) => { e.preventDefault(); e.stopPropagation(); onDelete(); }}
              className="order-last ml-auto flex h-10 w-10 items-center justify-center rounded-xl text-alert-700 hover:bg-alert-50"><Trash2 size={18} aria-hidden /></button>
          )}
          <Badge tone="blue">{t(topicKey(p.topic))}</Badge>
          {p.match && <Badge tone={p.match === 'exact' ? 'green' : 'gray'}>{t(p.match === 'exact' ? 'com.matchExact' : 'com.matchSimilar')}</Badge>}
          {prov && <span className="text-xs text-ink-muted">{lang === 'km' ? prov.km : prov.en}</span>}
        </div>
        <p className="line-clamp-4 whitespace-pre-line">{p.text}</p>
        <div className="flex items-center justify-between gap-2">
          <Author name={p.authorName} role={p.authorRole} at={p.createdAt} />
          <span className="flex shrink-0 items-center gap-1 text-sm text-ink-muted"><MessageCircle size={16} aria-hidden />{n(p.commentCount)}</span>
        </div>
      </Card>
    </Link>
  );
}

export function CommunityPage() {
  useSeenSection('community');
  const { t, lang } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const mod = auth.can('content:moderate');
  const [deleting, setDeleting] = useState<CommunityPost | null>(null);
  const [topic, setTopic] = useState<PostTopic | ''>('');
  const [searching, setSearching] = useState(false);
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  // Search a moment after typing stops, so each letter does not start a new request.
  useEffect(() => { const id = setTimeout(() => setQ(typed.trim()), 350); return () => clearTimeout(id); }, [typed]);
  useEffect(() => { if (searching) searchRef.current?.focus(); }, [searching]);
  const list = useApi(() => api.community.posts({ topic, q }).then((r) => r.posts), [topic, q], live);
  const [writing, setWriting] = useState(false);
  const [f, setF] = useState<{ topic: PostTopic; text: string }>({ topic: 'crops', text: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!live) return <SignInFirst />;
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    try {
      await api.community.create(f);
      setWriting(false); setF({ topic: f.topic, text: '' }); setTopic(''); list.reload();
    } catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHeader back title={t('com.title')} subtitle={t('com.subtitle')}
        actions={<>
          <Button size="icon" variant="ghost" aria-label={t('com.search')} aria-expanded={searching} onClick={() => { setSearching((v) => !v); if (searching) setTyped(''); }}>
            {searching ? <X size={22} aria-hidden /> : <Search size={22} aria-hidden />}
          </Button>
          <Button size="icon" aria-label={t('com.new')} onClick={() => setWriting(true)}><Plus size={22} aria-hidden /></Button>
        </>} />
      <Page className="space-y-4 pt-5">
        {searching && (
          <form role="search" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
            <label className="relative block">
              <span className="sr-only">{t('com.search')}</span>
              <Search size={20} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden />
              <input ref={searchRef} type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t('com.searchPlaceholder')} className={clsx(inputCls, 'pl-10')} />
            </label>
            {q && list.data && <p className="mt-2 text-sm text-ink-muted" aria-live="polite">{t('com.searchResults', { count: list.data.length })}</p>}
          </form>
        )}
        {!q && <Notice tone="info">{t('com.notice')}</Notice>}
        <label className="flex h-12 w-full items-center gap-2 rounded-2xl border border-line bg-white px-3 text-sm font-semibold text-leaf-800">
          <Filter size={16} aria-hidden /><span className="text-ink-muted">{t('com.topic')}</span>
          <select value={topic} onChange={(e) => setTopic(e.target.value as PostTopic | '')} className="min-w-0 flex-1 truncate bg-transparent focus:outline-none focus-visible:ring-0">
            <option value="">{t('com.all')}</option>
            {TOPICS.map((k) => <option key={k} value={k}>{t(topicKey(k))}</option>)}
          </select>
        </label>
        {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
        {!list.data && !list.failed && <Skeleton className="h-40" />}
        {list.data?.length === 0 && q && <Card><EmptyState icon={<Search size={28} />} title={t('com.searchNone')} body={t('com.searchNoneSub')} /></Card>}
        {list.data?.length === 0 && !q && <Card><EmptyState icon={<UsersRound size={28} />} title={t('com.empty')} body={t('com.emptySub')}
          action={<Button onClick={() => setWriting(true)}><Plus size={18} aria-hidden />{t('com.new')}</Button>} /></Card>}
        <div className="space-y-3">{list.data?.map((p) => <PostCard key={p.id} p={p} onDelete={mod || p.mine ? () => setDeleting(p) : undefined} />)}</div>
        <ConfirmDialog open={!!deleting} danger title={t('com.deletePost')} body={t('com.deletePostBody')} confirmLabel={t('form.delete')}
          onCancel={() => setDeleting(null)}
          onConfirm={async () => { const id = deleting!.id; setDeleting(null); await api.community.remove(id).catch(() => undefined); list.reload(); }} />
      </Page>
      <Sheet open={writing} title={t('com.new')} onClose={() => setWriting(false)}>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <SelectInput label={t('com.topic')} value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value as PostTopic })} options={TOPICS.map((k) => ({ value: k, label: t(topicKey(k)) }))} />
          <div>
            <label htmlFor="post-text" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('com.text')}</label>
            <textarea id="post-text" rows={6} maxLength={2000} className={clsx(inputCls, 'h-auto py-3')} placeholder={t('com.placeholder')} value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} />
          </div>
          <p className="text-xs text-ink-muted">{t('com.rules')}</p>
          {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
          <Button type="submit" size="lg" block disabled={busy || f.text.trim().length < 5}>{t('com.post')}</Button>
        </form>
      </Sheet>
    </>
  );
}

export function PostPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  const live = auth.status === 'signedIn';
  const data = useApi(() => api.community.post(id), [id], live);
  const [reply, setReply] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<(typeof REASONS)[number]>('wrong_info');
  const [removing, setRemoving] = useState<{ kind: 'post' } | { kind: 'comment'; c: CommunityComment } | null>(null);
  if (!live) return <SignInFirst />;
  const mod = auth.can('content:moderate');
  const p = data.data?.post;
  const send = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    try { await api.community.comment(id, reply); setReply(''); data.reload(); }
    catch (er) { setMsg({ ok: false, text: errorMessage(lang, er) }); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHeader back title={t('com.title')} />
      <Page className="space-y-4 pb-10 pt-5">
        {data.failed && <Card><ErrorState onRetry={data.reload} /></Card>}
        {!data.data && !data.failed && <Skeleton className="h-48" />}
        {p && (
          <>
            {p.status !== 'active' && <Notice tone="warning">{t(p.status === 'hidden' ? 'com.hiddenNote' : 'com.removedNote')}</Notice>}
            <Card className="space-y-3 p-5">
              <Badge tone="blue">{t(topicKey(p.topic))}</Badge>
              <p className="whitespace-pre-line text-lg">{p.text}</p>
              <Author name={p.authorName} role={p.authorRole} at={p.createdAt} />
              <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                {!p.mine && p.status === 'active' && <Button variant="ghost" className="h-11 text-sm" onClick={() => setReporting(true)}><Flag size={16} aria-hidden />{t('com.report')}</Button>}
                {(p.mine || mod) && p.status !== 'removed' && <Button variant="ghost" className="h-11 text-sm text-alert-700" onClick={() => setRemoving({ kind: 'post' })}><Trash2 size={16} aria-hidden />{t('form.delete')}</Button>}
              </div>
            </Card>
            <h2 className="text-lg font-bold">{t('com.replies', { n: data.data!.comments.filter((c) => c.status === 'active').length })}</h2>
            <div className="space-y-3">
              {data.data!.comments.map((c) => (
                <Card key={c.id} className={clsx('space-y-2 p-4', c.authorRole !== 'farmer' && 'border-leaf-300 bg-leaf-50', c.status !== 'active' && 'opacity-60')}>
                  <p className="whitespace-pre-line">{c.text}</p>
                  <div className="flex items-center justify-between gap-2">
                    <Author name={c.authorName} role={c.authorRole} at={c.createdAt} />
                    {(c.mine || mod) && c.status === 'active' && (
                      <button type="button" aria-label={t('form.delete')} onClick={() => setRemoving({ kind: 'comment', c })} className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-muted hover:bg-cream-100"><Trash2 size={16} aria-hidden /></button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
            {p.status === 'active' && (
              <form onSubmit={send} className="space-y-2">
                <label htmlFor="reply" className="block text-sm font-semibold text-ink-soft">{t('com.reply')}</label>
                <div className="flex items-end gap-2">
                  <textarea id="reply" rows={2} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} className={clsx(inputCls, 'h-auto flex-1 py-3')} placeholder={t('com.replyPlaceholder')} />
                  <Button type="submit" size="icon" aria-label={t('com.send')} disabled={busy || !reply.trim()}><SendHorizonal size={20} aria-hidden /></Button>
                </div>
              </form>
            )}
            {msg && <p role={msg.ok ? 'status' : 'alert'} className={clsx('rounded-xl px-3 py-2 text-sm font-semibold', msg.ok ? 'bg-leaf-50 text-leaf-700' : 'bg-alert-50 text-alert-700')}>{msg.text}</p>}
          </>
        )}
      </Page>
      <Sheet open={reporting} title={t('com.report')} onClose={() => setReporting(false)}>
        <div className="space-y-4">
          <SelectInput label={t('com.reportReason')} value={reason} onChange={(e) => setReason(e.target.value as typeof reason)} options={REASONS.map((r) => ({ value: r, label: t(`com.rr.${r}` as MessageKey) }))} />
          <Button size="lg" block onClick={async () => {
            setReporting(false); setMsg(null);
            try { await api.community.report(id, reason); setMsg({ ok: true, text: t('com.reported') }); }
            catch (er) { setMsg({ ok: false, text: errorMessage(lang, er) }); }
          }}><Flag size={18} aria-hidden />{t('com.report')}</Button>
        </div>
      </Sheet>
      <ConfirmDialog open={!!removing} danger title={t('adm.deleteTitle')} body={t('com.removeBody')} confirmLabel={t('form.delete')}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const r = removing!; setRemoving(null);
          try {
            if (r.kind === 'post') { await api.community.remove(id); navigate('/community', { replace: true }); }
            else { await api.community.removeComment(id, r.c.id); data.reload(); }
          } catch (er) { setMsg({ ok: false, text: errorMessage(lang, er) }); }
        }} />
    </>
  );
}
