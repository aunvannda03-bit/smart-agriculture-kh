// Modern agricultural cooperatives: farmers find cooperatives near them, read their news and apply to
// join; admins keep the list (AdminCoopsPage).
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Building2, CalendarDays, CheckCircle2, Clock3, LogIn, MapPin, Package, Phone, Search, UserRound, UsersRound, XCircle } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, Chip, Segmented, Skeleton, type Tone } from '../../components/ui/primitives';
import { EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { SelectInput, TextInput, inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, apiEnabled, type Coop, type CoopApplication, type CoopType } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi, useDebounced } from '../../lib/useApi';
import { formatLongDate } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';

/** Types offered in filters and forms (older records may still say cash_crops or mixed). */
export const COOP_TYPES: CoopType[] = ['vegetables', 'rice', 'mango', 'banana', 'pepper', 'pineapple', 'fruit', 'livestock', 'fishery', 'other'];
export const coopTypeLabel = (k: Pick<Coop, 'type' | 'typeOther'>, t: (key: MessageKey) => string) => (k.type === 'other' && k.typeOther ? k.typeOther : t(`coop.type.${k.type}` as MessageKey));
export const APP_TONE: Record<CoopApplication['status'], Tone> = { pending: 'amber', approved: 'green', rejected: 'red', withdrawn: 'gray' };

function SignInFirst() {
  const { t } = useI18n();
  const auth = useAuth();
  const navigate = useNavigate();
  return (
    <>
      <PageHeader back title={t('coop.title')} />
      <Page className="pt-5"><Card><EmptyState icon={<Building2 size={28} />} title={t('coop.title')} body={t('common.signInToUse')}
        action={apiEnabled ? <Button onClick={() => { auth.exitDemo(); navigate('/welcome'); }}><LogIn size={18} aria-hidden />{t('privacy.signIn')}</Button> : undefined} /></Card></Page>
    </>
  );
}

export function provinceName(code: string | null | undefined, lang: string) {
  const p = PROVINCES.find((x) => x.code === code);
  return p ? (lang === 'km' ? p.km : p.en) : '';
}

function CoopCard({ k }: { k: Coop }) {
  const { t, n, lang } = useI18n();
  return (
    <Link to={`/coops/${k.id}`} className="block">
      <Card className="flex gap-4 p-4 transition-shadow hover:shadow-lift">
        {k.photo ? <img src={k.photo} alt="" className="h-20 w-20 shrink-0 rounded-2xl object-cover" /> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-leaf-50 text-leaf-700"><Building2 size={30} aria-hidden /></div>}
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-bold leading-snug">{k.name}</p>
          <p className="flex items-center gap-1 text-sm text-ink-muted"><MapPin size={14} aria-hidden />{[k.district, provinceName(k.provinceCode, lang)].filter(Boolean).join(', ')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">{coopTypeLabel(k, t)}</Badge>
            <span className="flex items-center gap-1 text-xs text-ink-muted"><UsersRound size={14} aria-hidden />{t('coop.members', { n: n(k.memberCount) })}</span>
          </div>
        </div>
      </Card>
    </Link>
  );
}

export function CoopsPage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const [tab, setTab] = useState<'find' | 'mine'>('find');
  const [province, setProvince] = useState(auth.me?.profile?.provinceCode ?? '');
  const [district, setDistrict] = useState('');
  const [type, setType] = useState<CoopType | ''>('');
  const [otherText, setOtherText] = useState('');
  const otherQ = useDebounced(type === 'other' ? otherText.trim() : '');
  // "Other" lets the farmer type their own word: it then searches names, products and the typed type.
  const list = useApi(() => api.coops.list({ province, district: district.trim(), ...(type === 'other' ? (otherQ ? { q: otherQ } : { type }) : { type }) }).then((r) => r.coops), [province, district, type, otherQ], live && tab === 'find');
  const mine = useApi(() => api.coops.mine().then((r) => r.applications), [], live && tab === 'mine');
  if (!live) return <SignInFirst />;
  return (
    <>
      <PageHeader back title={t('coop.title')} subtitle={t('coop.subtitle')} />
      <Page className="space-y-4 pt-5">
        <Segmented label={t('coop.title')} value={tab} onChange={setTab} options={[{ value: 'find', label: t('coop.find') }, { value: 'mine', label: t('coop.myRequests') }]} />
        {tab === 'find' ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <SelectInput label={t('onb.province')} value={province} onChange={(e) => setProvince(e.target.value)} options={[{ value: '', label: t('coop.allProvinces') }, ...PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))]} />
              <TextInput label={t('onb.district')} value={district} onChange={(e) => setDistrict(e.target.value)} placeholder={t('coop.districtPh')} />
            </div>
            <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4" role="group" aria-label={t('coop.typeLabel')}>
              <Chip selected={type === ''} onClick={() => setType('')}>{t('com.all')}</Chip>
              {COOP_TYPES.map((k) => <Chip key={k} selected={type === k} onClick={() => setType(k)}>{t(`coop.type.${k}` as MessageKey)}</Chip>)}
            </div>
            {type === 'other' && <TextInput label={t('common.otherSpecify')} value={otherText} autoFocus onChange={(e) => setOtherText(e.target.value)} placeholder={t('common.otherPlaceholder')} />}
            {list.failed && <Card><ErrorState onRetry={list.reload} /></Card>}
            {!list.data && !list.failed && <Skeleton className="h-40" />}
            {list.data?.length === 0 && <Card><EmptyState icon={<Search size={28} />} title={t('coop.none')} body={t('coop.noneSub')} /></Card>}
            <div className="space-y-3">{list.data?.map((k) => <CoopCard key={k.id} k={k} />)}</div>
          </>
        ) : (
          <>
            {mine.failed && <Card><ErrorState onRetry={mine.reload} /></Card>}
            {!mine.data && !mine.failed && <Skeleton className="h-32" />}
            {mine.data?.length === 0 && <Card><EmptyState icon={<UsersRound size={28} />} title={t('coop.noRequests')} /></Card>}
            {mine.data && mine.data.length > 0 && (
              <Card className="divide-y divide-line overflow-hidden">
                {mine.data.map((a) => (
                  <Link key={a.id} to={`/coops/${a.coopId}`} className="flex items-center gap-3 px-4 py-3 hover:bg-cream">
                    <div className="min-w-0 flex-1"><p className="font-semibold">{a.coopName}</p><p className="text-xs text-ink-muted">{formatLongDate(new Date(a.createdAt), lang)}</p></div>
                    <Badge tone={APP_TONE[a.status]}>{t(`coop.st.${a.status}` as MessageKey)}</Badge>
                  </Link>
                ))}
              </Card>
            )}
          </>
        )}
      </Page>
    </>
  );
}

export function CoopPage() {
  const { id = '' } = useParams();
  const { t, n, lang } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  const data = useApi(() => api.coops.get(id), [id], live);
  const [form, setForm] = useState({ name: auth.me?.user.displayName ?? '', phone: auth.me?.user.phone ?? '', village: auth.me?.profile?.village ?? '', message: '' });
  const [applying, setApplying] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!live) return <SignInFirst />;
  const k = data.data?.coop;
  const app = data.data?.application;
  const apply = async (e: FormEvent) => {
    e.preventDefault(); setMsg(null); setBusy(true);
    try { await api.coops.apply(id, { ...form, village: form.village || null, message: form.message || null }); setApplying(false); data.reload(); }
    catch (er) { setMsg(errorMessage(lang, er)); } finally { setBusy(false); }
  };
  const row = (icon: JSX.Element, label: string, value: React.ReactNode) => (
    <div className="flex gap-3 px-4 py-3"><span className="mt-0.5 text-leaf-700">{icon}</span><div className="min-w-0 flex-1"><p className="text-xs text-ink-muted">{label}</p><div className="font-semibold">{value}</div></div></div>
  );
  return (
    <>
      <PageHeader back title={t('coop.title')} />
      <Page className="space-y-4 pb-10 pt-5">
        {data.failed && <Card><ErrorState onRetry={data.reload} /></Card>}
        {!data.data && !data.failed && <Skeleton className="h-64" />}
        {k && (
          <>
            {k.photo && <img src={k.photo} alt="" className="max-h-64 w-full rounded-3xl object-cover" />}
            <div className="space-y-2">
              <h2 className="text-2xl font-bold leading-snug">{k.name}</h2>
              <div className="flex flex-wrap gap-2"><Badge tone="green">{coopTypeLabel(k, t)}</Badge>{k.status !== 'active' && <Badge tone="gray">{t('coop.archived')}</Badge>}</div>
            </div>
            <Card className="divide-y divide-line">
              {row(<MapPin size={18} />, t('coop.location'), [k.village, k.commune, k.district, provinceName(k.provinceCode, lang)].filter(Boolean).join(', '))}
              {row(<UsersRound size={18} />, t('coop.memberCount'), n(k.memberCount))}
              {k.products.length > 0 && row(<Package size={18} />, t('coop.products'), k.products.join(', '))}
              {k.establishedYear && row(<CalendarDays size={18} />, t('coop.established'), n(k.establishedYear))}
              {(k.contactName || k.contactPhone) && row(<UserRound size={18} />, t('coop.contact'), (
                <div className="flex flex-wrap items-center gap-2">
                  <span>{k.contactName}</span>
                  {k.contactPhone && <a href={`tel:${k.contactPhone.replace(/\s/g, '')}`} className="inline-flex h-10 items-center gap-2 rounded-xl bg-leaf-700 px-3 text-sm text-white"><Phone size={16} aria-hidden />{k.contactPhone}</a>}
                </div>
              ))}
            </Card>
            {k.description && <Card className="p-4"><p className="whitespace-pre-line">{k.description}</p></Card>}

            <section aria-labelledby="join-title" className="space-y-3">
              <h3 id="join-title" className="text-lg font-bold">{t('coop.join')}</h3>
              {k.joinInfo && <Notice tone="info"><p className="whitespace-pre-line">{k.joinInfo}</p></Notice>}
              {app ? (
                <Card className="space-y-2 p-4">
                  <div className="flex items-center gap-2">
                    {app.status === 'approved' ? <CheckCircle2 className="text-leaf-600" aria-hidden /> : app.status === 'rejected' ? <XCircle className="text-alert-500" aria-hidden /> : <Clock3 className="text-harvest-500" aria-hidden />}
                    <p className="font-bold">{t(`coop.st.${app.status}` as MessageKey)}</p>
                  </div>
                  <p className="text-sm text-ink-muted">{t('coop.sentOn', { d: formatLongDate(new Date(app.createdAt), lang) })}</p>
                  {app.note && <p className="rounded-xl bg-cream px-3 py-2 text-sm">{app.note}</p>}
                  {app.status === 'pending' && <Button variant="ghost" className="h-11 text-sm" onClick={async () => { await api.coops.withdraw(app.id); data.reload(); }}>{t('coop.withdraw')}</Button>}
                </Card>
              ) : k.status === 'active' && (
                applying ? (
                  <Card className="p-4">
                    <form onSubmit={apply} className="space-y-3" noValidate>
                      <TextInput label={t('coop.yourName')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                      <TextInput label={t('auth.phoneLabel')} type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                      <TextInput label={t('coop.village')} optional value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} />
                      <div>
                        <label htmlFor="coop-msg" className="mb-1.5 block text-sm font-semibold text-ink-soft">{t('coop.message')}</label>
                        <textarea id="coop-msg" rows={3} maxLength={1000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className={clsx(inputCls, 'h-auto py-3')} placeholder={t('coop.messagePh')} />
                      </div>
                      {msg && <p role="alert" className="rounded-xl bg-alert-50 px-3 py-2 text-sm font-semibold text-alert-700">{msg}</p>}
                      <Button type="submit" size="lg" block disabled={busy || form.name.trim().length < 2 || form.phone.replace(/\D/g, '').length < 6}>{t('coop.sendRequest')}</Button>
                    </form>
                  </Card>
                ) : <Button size="lg" block onClick={() => setApplying(true)}><UsersRound size={20} aria-hidden />{t('coop.apply')}</Button>
              )}
            </section>

            <section aria-labelledby="news-title" className="space-y-3">
              <h3 id="news-title" className="text-lg font-bold">{t('coop.news')}</h3>
              {data.data!.news.length === 0 ? <p className="text-sm text-ink-muted">{t('coop.noNews')}</p> : data.data!.news.map((x) => (
                <Card key={x.id} className="space-y-1 p-4">
                  <p className="font-bold">{x.title}</p>
                  <p className="text-xs text-ink-muted">{formatLongDate(new Date(x.createdAt), lang)}</p>
                  <p className="whitespace-pre-line text-sm text-ink-soft">{x.body}</p>
                </Card>
              ))}
            </section>
          </>
        )}
      </Page>
    </>
  );
}
