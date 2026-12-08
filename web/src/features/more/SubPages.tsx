import clsx from 'clsx';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Biohazard, Bug, MoreHorizontal, Clock3, MapPin, MessagesSquare, UserRound, ShieldCheck, CircleCheck, Construction, FlaskConical, House, Landmark, Phone, Siren, Skull, TrendingDown, TrendingUp, Minus, Type } from 'lucide-react';
import { LanguageSwitch, Page, PageHeader } from '../../components/layout/AppShell';
import { Badge, Button, Card, DemoBadge, IconTile, ListRow, Segmented, Skeleton, type Tone } from '../../components/ui/primitives';
import { SelectInput, TextInput } from '../../components/ui/form';
import { ConfirmDialog, EmptyState, ErrorState, Notice } from '../../components/ui/states';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { useAppState } from '../../lib/AppState';
import { useAuth } from '../../lib/auth';
import { api, type Officer } from '../../lib/api';
import { formatLongDate, formatTime } from '../../lib/format';
import { PROVINCES } from '../../data/provinces';
import { demoWeather, samplePrices, type SamplePrice } from '../../data/demo';
import { moduleById } from '../../data/modules';
import { WeatherCard } from '../farm/widgets';
import { expertiseLabel } from '../../data/officers';
import { DisasterReportSection } from '../disasters/DisasterPages';

/* ---------------- Settings ---------------- */
export function SettingsPage() {
  const { t } = useI18n();
  const { status } = useAuth();
  const { largeText, setLargeText, resetDemo } = useAppState();
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);
  return (
    <>
      <PageHeader back title={t('settings.title')} />
      <Page className="space-y-5 pt-5">
        <Card className="divide-y divide-line">
          <div className="flex items-center justify-between gap-3 p-4">
            <p className="font-semibold">{t('settings.language')}</p>
            <LanguageSwitch />
          </div>
          <div className="flex items-center justify-between gap-3 p-4">
            <p className="flex items-center gap-2 font-semibold"><Type size={18} aria-hidden />{t('settings.textSize')}</p>
            <div className="w-48">
              <Segmented<'normal' | 'large'> label={t('settings.textSize')} value={largeText ? 'large' : 'normal'} onChange={(v) => setLargeText(v === 'large')}
                options={[{ value: 'normal', label: t('settings.textNormal') }, { value: 'large', label: t('settings.textLarge') }]} />
            </div>
          </div>
        </Card>
        <Card className="overflow-hidden">
          <ListRow to="/privacy" icon={<IconTile tone="green" size="sm"><ShieldCheck size={20} /></IconTile>} title={t('settings.account')} subtitle={t('mod.privacy.desc')} />
        </Card>
        {status === 'demo' && (
          <>
            <Notice tone="warning" title={t('settings.demoMode')}>{t('settings.demoModeBody')}</Notice>
            <Button variant="secondary" block onClick={() => setConfirm(true)}><FlaskConical size={20} aria-hidden />{t('settings.resetDemo')}</Button>
          </>
        )}
        {done && <p role="status" className="flex items-center justify-center gap-2 text-sm font-semibold text-leaf-700"><CircleCheck size={18} aria-hidden />{t('settings.resetDone')}</p>}
        <Card className="p-4">
          <p className="font-semibold">{t('settings.about')}</p>
          <p className="text-sm text-ink-muted">{t('app.name')} – {t('app.tagline')}</p>
          <p className="mt-1 text-xs text-ink-faint">{t('settings.version', { v: '0.1.0' })}</p>
        </Card>
      </Page>
      <ConfirmDialog open={confirm} title={t('settings.resetDemo')} body={t('settings.resetConfirm')} onCancel={() => setConfirm(false)} onConfirm={() => { resetDemo(); setConfirm(false); setDone(true); }} />
    </>
  );
}

/* ---------------- Officers directory ---------------- */
export function OfficersPage() {
  const { t, lang } = useI18n();
  const auth = useAuth();
  const live = auth.status === 'signedIn';
  // Farmers see the officers of the province chosen in their profile first (the same place the
  // weather uses); with no province chosen yet, all provinces. They can pick any other, or All.
  const homeProvince = auth.me?.profile?.provinceCode ?? '';
  const [province, setProvince] = useState(homeProvince);
  const [picked, setPicked] = useState(false);
  useEffect(() => { if (!picked) setProvince(homeProvince); }, [homeProvince, picked]);
  const [district, setDistrict] = useState('');
  const [all, setAll] = useState<Officer[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!live) return;
    setAll(null); setFailed(false);
    api.officers(province || undefined).then((r) => setAll(r.officers)).catch(() => setFailed(true));
  }, [live, province]);
  const list = useMemo(() => {
    const d = district.trim().toLowerCase();
    return (all ?? []).filter((o) => !d || [o.district, o.commune, ...(o.communes ?? [])].some((v) => String(v ?? '').toLowerCase().includes(d)));
  }, [all, district]);
  const prov = PROVINCES.find((p) => p.code === province);
  return (
    <>
      <PageHeader back title={t('officers.title')} subtitle={t('officers.subtitle')} />
      <Page className="space-y-4 pt-5">
        <Notice tone="info">{t('officers.verifyNote')}</Notice>
        {!live ? (
          <Card><EmptyState icon={<Landmark size={28} />} title={t('officers.title')} body={t('common.signInToUse')} /></Card>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3">
              <SelectInput label={t('onb.province')} value={province} onChange={(e) => { setPicked(true); setProvince(e.target.value); }} options={[{ value: '', label: t('coop.allProvinces') }, ...PROVINCES.map((p) => ({ value: p.code, label: lang === 'km' ? p.km : p.en }))]} />
              <TextInput label={t('off.where')} value={district} onChange={(e) => setDistrict(e.target.value)} placeholder={t('coop.districtPh')} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/cases" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-white px-4 text-sm font-semibold text-leaf-800 shadow-card"><MessagesSquare size={16} aria-hidden />{t('off.myRequests')}</Link>
            </div>
            {failed && <Card><ErrorState onRetry={() => setProvince(province)} /></Card>}
            {!all && !failed && <Skeleton className="h-40" />}
            {all && list.length === 0 && (
              <Card><EmptyState icon={<Landmark size={28} />} title={t('officers.noEntries')} body={t('officers.noEntriesSub', { p: prov ? (lang === 'km' ? prov.km : prov.en) : '' })}
                action={<Link to="/cases/new" className="inline-flex h-12 items-center gap-2 rounded-2xl bg-leaf-700 px-5 font-semibold text-white"><MessagesSquare size={18} aria-hidden />{t('off.sendCase')}</Link>} /></Card>
            )}
            <div className="space-y-3">
              {list.map((o) => (
                <Card key={o.id} className="space-y-3 p-4">
                  <div className="flex gap-4">
                    {o.photo ? <img src={o.photo} alt="" className="h-20 w-20 shrink-0 rounded-2xl object-cover" /> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-leaf-50 text-leaf-700"><UserRound size={32} aria-hidden /></div>}
                    <div className="min-w-0 flex-1">
                      <p className="font-bold leading-snug">{o.name}</p>
                      <p className="text-sm text-ink-muted">{o.title}</p>
                      <p className="text-sm text-ink-muted">{o.organization}</p>
                      {o.verifiedAt && <p className="mt-1 text-xs text-leaf-700">✓ {t('off.verifiedOn')} {formatLongDate(new Date(o.verifiedAt), lang)}</p>}
                    </div>
                  </div>
                  <div className="space-y-1 text-sm">
                    {(o.district || (o.communes ?? []).length > 0) && <p className="flex gap-2"><MapPin size={16} className="mt-0.5 shrink-0 text-leaf-700" aria-hidden /><span>{[o.district, (o.communes ?? []).join(', ')].filter(Boolean).join(' · ')}</span></p>}
                    {o.officeAddress && <p className="flex gap-2"><Landmark size={16} className="mt-0.5 shrink-0 text-leaf-700" aria-hidden /><span>{o.officeAddress}</span></p>}
                    {o.workingHours && <p className="flex gap-2"><Clock3 size={16} className="mt-0.5 shrink-0 text-leaf-700" aria-hidden /><span>{o.workingHours}</span></p>}
                  </div>
                  {o.expertise.length > 0 && <div className="flex flex-wrap gap-1.5">{o.expertise.map((x) => <Badge key={x} tone="green">{expertiseLabel(x, t)}</Badge>)}</div>}
                  <div className="flex flex-wrap gap-2">
                    {o.phone && <a href={`tel:${o.phone.replace(/\s/g, '')}`} className="inline-flex h-11 items-center gap-2 rounded-2xl bg-leaf-700 px-4 text-sm font-semibold text-white"><Phone size={16} aria-hidden />{o.phone}</a>}
                    <Link to={`/cases/new?officer=${o.id}`} className="inline-flex h-11 items-center gap-2 rounded-2xl bg-leaf-50 px-4 text-sm font-semibold text-leaf-800"><MessagesSquare size={16} aria-hidden />{t('off.ask')}</Link>
                    {o.email && <a href={`mailto:${o.email}`} className="inline-flex h-11 items-center rounded-2xl bg-white px-4 text-sm font-semibold text-leaf-800 shadow-card">{t('off.email')}</a>}
                  </div>
                </Card>
              ))}
            </div>
          </>
        )}
      </Page>
    </>
  );
}

export function MarketPage() {
  const { t, n } = useI18n();
  const [group, setGroup] = useState<'all' | SamplePrice['group']>('all');
  const rows = samplePrices.filter((p) => group === 'all' || p.group === group);
  return (
    <>
      <PageHeader back title={t('market.title')} subtitle={t('market.subtitle')} />
      <Page className="space-y-4 pt-5">
        <Notice tone="warning" title={t('common.sample')}>{t('market.sampleWarn')}</Notice>
        <Segmented label={t('market.title')} value={group} onChange={setGroup}
          options={[{ value: 'all', label: t('market.all') }, { value: 'grains', label: t('market.grains') }, { value: 'veg', label: t('market.veg') }, { value: 'animals', label: t('market.animals') }]} />
        <Card className="divide-y divide-line">
          {rows.map((p) => {
            const tone: Tone = p.change > 0 ? 'green' : p.change < 0 ? 'red' : 'gray';
            const Icon = p.change > 0 ? TrendingUp : p.change < 0 ? TrendingDown : Minus;
            return (
              <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{t(p.nameKey)}</p>
                  <p className="text-xs text-ink-muted">{t('market.unit')}: {t(p.unit === 'kg' ? 'market.perKg' : 'market.perHead')}</p>
                </div>
                <div className="text-right">
                  <p className="text-lg font-bold">{n(p.riel, 0)} ៛</p>
                  <Badge tone={tone}><Icon size={12} aria-hidden />{n(Math.abs(p.change))}%</Badge>
                </div>
              </div>
            );
          })}
        </Card>
        <p className="flex items-center gap-2 text-xs text-ink-faint"><DemoBadge kind="sample" /> {t('common.source')}: —</p>
        <Notice tone="integration">{t('market.listSoon')}</Notice>
      </Page>
    </>
  );
}

/* ---------------- Weather detail ---------------- */
export function WeatherPage() {
  const { t, n, lang } = useI18n();
  return (
    <>
      <PageHeader back title={t('weather.detailTitle')} />
      <Page className="space-y-5 pt-5">
        <WeatherCard />
        <section>
          <div className="mb-3 flex items-center gap-2"><h2 className="text-lg font-bold">{t('weather.forecast')}</h2><DemoBadge /></div>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 scrollbar-none">
            {demoWeather.hourly.map((h) => (
              <Card key={h.time} className="flex min-w-[88px] flex-col items-center gap-1 p-3">
                <span className="text-xs text-ink-muted">{formatTime(h.time, lang)}</span>
                <span className="text-xl font-bold">{n(h.t)}°</span>
                <span className="text-xs text-sky-500">{n(h.rain)}%</span>
              </Card>
            ))}
          </div>
        </section>
        <Notice tone="info" title={t('weather.alerts')}>{t('weather.alertsNone')}</Notice>
        <Notice tone="integration" title={t('weather.setupTitle')}>{t('weather.setupBody')}</Notice>
      </Page>
    </>
  );
}

/* ---------------- Urgent report ---------------- */
type Issue = 'deaths' | 'contagious' | 'outbreak' | 'poison' | 'other';
const ISSUES: { id: Issue; key: MessageKey; icon: JSX.Element }[] = [
  { id: 'deaths', key: 'report.deaths', icon: <Skull size={24} /> },
  { id: 'contagious', key: 'report.contagious', icon: <Biohazard size={24} /> },
  { id: 'outbreak', key: 'report.outbreak', icon: <Bug size={24} /> },
  { id: 'poison', key: 'report.poison', icon: <FlaskConical size={24} /> },
  { id: 'other', key: 'report.other', icon: <MoreHorizontal size={24} /> },
];
const STEPS: Record<Issue, MessageKey[]> = {
  deaths: ['report.now1', 'report.now2', 'report.now3', 'report.now4'],
  contagious: ['report.now1', 'report.now2', 'report.now3', 'report.now4'],
  outbreak: ['report.cropNow1', 'report.cropNow2', 'report.now4'],
  poison: ['report.poisonNow1', 'report.poisonNow2', 'report.now2', 'report.now4'],
  other: ['report.otherNow1', 'report.now4'],
};

export function ReportPage() {
  const { t, n } = useI18n();
  const [issue, setIssue] = useState<Issue | null>(null);
  const [otherText, setOtherText] = useState('');
  const caseType = issue === 'deaths' ? 'mass_deaths' : issue === 'contagious' ? 'animal_health' : issue === 'poison' ? 'poisoning' : issue;
  return (
    <>
      <PageHeader back title={t('report.title')} subtitle={t('report.subtitle')} />
      <Page className="space-y-5 pt-5">
        <a href="tel:119" className="flex min-h-[64px] items-center gap-3 rounded-3xl bg-alert-500 px-5 py-3 font-bold text-white shadow-lift">
          <Phone size={24} aria-hidden />
          <span className="flex-1">{t('report.humanEmergency')}</span>
          <span className="rounded-full bg-white/20 px-3 py-1 text-sm">{t('report.call119')}</span>
        </a>
        <section>
          <h2 className="mb-3 text-lg font-bold">{t('report.choose')}</h2>
          <div role="radiogroup" className="grid grid-cols-2 gap-3">
            {ISSUES.map((i) => (
              <button key={i.id} type="button" role="radio" aria-checked={issue === i.id} onClick={() => setIssue(i.id)}
                className={clsx('flex min-h-[120px] flex-col items-start gap-3 rounded-3xl border-2 bg-white p-4 text-left transition-all', issue === i.id ? 'border-alert-500 shadow-lift' : 'border-line hover:border-alert-100')}>
                <IconTile tone="red">{i.icon}</IconTile>
                <span className="font-bold leading-snug">{t(i.key)}</span>
              </button>
            ))}
          </div>
        </section>
        {issue && (
          <Card className="animate-rise p-5">
            {issue === 'other' && (
              <div className="mb-4"><TextInput label={t('report.otherWhat')} value={otherText} autoFocus maxLength={160} onChange={(e) => setOtherText(e.target.value)} placeholder={t('report.otherPh')} /></div>
            )}
            <h2 className="mb-3 flex items-center gap-2 font-bold"><Siren size={20} className="text-alert-500" aria-hidden />{t('report.nowTitle')}</h2>
            <ol className="space-y-3">
              {STEPS[issue].map((k, idx) => (
                <li key={k} className="flex gap-3 text-ink-soft">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-alert-100 text-sm font-bold text-alert-700">{n(idx + 1)}</span>{t(k)}
                </li>
              ))}
            </ol>
            <Link to={`/cases/new?${new URLSearchParams({ type: caseType ?? 'other', ...(issue === 'other' && otherText.trim() ? { title: otherText.trim() } : {}) }).toString()}`} className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-leaf-700 font-semibold text-white hover:bg-leaf-800"><Siren size={20} aria-hidden />{t('report.sendCase')}</Link>
            <Link to="/officers" className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-leaf-50 font-semibold text-leaf-800"><Landmark size={20} aria-hidden />{t('report.findOfficer')}</Link>
          </Card>
        )}
        <Notice tone="info">{t('report.submitSoon')}</Notice>
        <DisasterReportSection />
      </Page>
    </>
  );
}

/* ---------------- Planned module ---------------- */
export function PlannedPage() {
  const { id = '' } = useParams();
  const { t } = useI18n();
  const m = moduleById(id);
  if (!m) return <NotFoundPage />;
  const Icon = m.icon;
  return (
    <>
      <PageHeader back title={t(m.titleKey)} />
      <Page className="pt-5">
        <Card className="overflow-hidden">
          <div className="flex flex-col items-center bg-gradient-to-b from-leaf-50 to-white px-6 pb-6 pt-10 text-center">
            <IconTile tone={m.tone} size="lg" className="h-20 w-20 rounded-3xl"><Icon size={36} /></IconTile>
            <Badge tone="gray" className="mt-4"><Construction size={12} aria-hidden />{t('common.comingPhase', { n: m.phase ?? 0 })}</Badge>
            <h2 className="mt-3 text-xl font-bold">{t('planned.title')}</h2>
            <p className="mt-1 max-w-md text-ink-muted">{t('planned.body', { n: m.phase ?? 0 })}</p>
          </div>
          <div className="border-t border-line p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-faint">{t('planned.what')}</p>
            <p className="mt-1 text-ink-soft">{t(m.descKey)}</p>
          </div>
        </Card>
        <div className="mt-5"><ListRow to="/" icon={<IconTile tone="green" size="sm"><House size={20} /></IconTile>} title={t('planned.backHome')} /></div>
      </Page>
    </>
  );
}

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <Page className="pt-16">
      <EmptyState title={t('notfound.title')} action={<Link to="/" className="inline-flex h-12 items-center rounded-2xl bg-leaf-700 px-5 font-semibold text-white">{t('planned.backHome')}</Link>} />
    </Page>
  );
}
