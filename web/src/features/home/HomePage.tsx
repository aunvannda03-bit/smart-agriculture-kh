import { useState, type FormEvent } from 'react';
import { GuestSignInCard } from '../account/GuestSignIn';
import { Link, useNavigate } from 'react-router-dom';
import { BarChart3, ScrollText, Bell, CloudRain, Loader2, BookOpen, BookOpenText, Building2, ChevronRight, Handshake, MessagesSquare, Store, Tractor, Wallet, FlaskConical, Landmark, LayoutGrid, MapPin, Mic, SendHorizonal, Siren, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { Badge, Card, DemoBadge, IconTile, SectionHeader, type Tone } from '../../components/ui/primitives';
import { LanguageSwitch, Page } from '../../components/layout/AppShell';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { useAppState } from '../../lib/AppState';
import { dayPart, formatLongDate } from '../../lib/format';
import { useMic, useTextToSpeech } from '../../lib/speech';
import { demoAnimals, demoCrops, demoTips } from '../../data/demo';
import { useAuth } from '../../lib/auth';
import { apiEnabled, cloudMode } from '../../lib/api';
import { HomeNews } from '../alerts/News';
import { useNewCount } from '../../lib/activity';
import { useFarmer } from '../../lib/useFarmer';
import { AnimalCard, CropCard, TasksCard, WeatherCard } from '../farm/widgets';
import { LiveWeatherCard } from '../weather/weather';
import { RainAlertCard } from '../weather/RainAlert';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { localPrefs, useUnreadCount } from '../notifications/NotificationsPage';
import { AlarmClock } from 'lucide-react';

interface QuickAction { key: MessageKey; to: string; icon: JSX.Element; tone: Tone }
const QUICK_ACTIONS: QuickAction[] = [
  { key: 'quick.stats', to: '/stats', icon: <BarChart3 size={26} />, tone: 'green' },
  { key: 'quick.knowledge', to: '/knowledge', icon: <BookOpenText size={26} />, tone: 'green' },
  { key: 'quick.library', to: '/library', icon: <BookOpen size={26} />, tone: 'blue' },
  { key: 'quick.chat', to: '/community', icon: <MessagesSquare size={26} />, tone: 'blue' },
  { key: 'quick.coops', to: '/coops', icon: <Building2 size={26} />, tone: 'brown' },
  { key: 'quick.market', to: '/market', icon: <Store size={26} />, tone: 'amber' },
  { key: 'quick.opportunities', to: '/opportunities', icon: <Handshake size={26} />, tone: 'red' },
  { key: 'quick.officers', to: '/officers', icon: <Landmark size={26} />, tone: 'green' },
  { key: 'quick.myFarm', to: '/farm', icon: <Tractor size={26} />, tone: 'brown' },
  { key: 'quick.finance', to: '/finance', icon: <Wallet size={26} />, tone: 'amber' },
  { key: 'quick.publicServices', to: '/public-services', icon: <ScrollText size={26} />, tone: 'blue' },
  { key: 'quick.more', to: '/more', icon: <LayoutGrid size={26} />, tone: 'gray' },
];

/** In-app reminder for tasks left undone on earlier days. Push notifications come with the Notifications module. */
function OverdueReminder() {
  const { t } = useI18n();
  const { tasks } = useAppState();
  const today = new Date().toLocaleDateString('en-CA');
  const overdue = tasks.filter((x) => x.date && x.date < today && !x.done).length;
  if (!overdue) return null;
  return (
    <Link to="/calendar" className="flex min-h-[56px] items-center gap-3 rounded-2xl border border-harvest-100 bg-harvest-50 px-4 text-sm font-semibold text-harvest-700">
      <AlarmClock size={20} aria-hidden /><span className="flex-1">{t('rem.overdue', { n: overdue })}</span><span className="flex items-center">{t('rem.view')}<ChevronRight size={16} aria-hidden /></span>
    </Link>
  );
}

function DemoStrip() {
  const { t } = useI18n();
  const { demoStripHidden, hideDemoStrip } = useAppState();
  const { status, exitDemo } = useAuth();
  const navigate = useNavigate();
  // With accounts available, the strip stays until the person signs in, and offers the way to do it.
  if ((demoStripHidden && !apiEnabled) || status !== 'demo') return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-dashed border-harvest-500 bg-harvest-50 py-2 pl-4 pr-1 text-sm text-harvest-700">
      <FlaskConical size={18} className="shrink-0" aria-hidden />
      <p className="flex-1">{t('demoStrip.text')}</p>
      {apiEnabled && (
        <button type="button" onClick={() => { exitDemo(); navigate('/welcome'); }} className="shrink-0 rounded-xl bg-leaf-700 px-3 py-2 text-sm font-bold text-white hover:bg-leaf-800">
          {t('privacy.signIn')}
        </button>
      )}
      {!apiEnabled && <button type="button" onClick={hideDemoStrip} aria-label={t('demoStrip.dismiss')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-harvest-100">
        <X size={18} aria-hidden />
      </button>}
    </div>
  );
}

function Greeting() {
  const { t, lang } = useI18n();
  const farmer = useFarmer();
  const unread = useUnreadCount();
  const now = new Date();
  return (
    <div className="relative isolate -mx-4 flex items-center gap-3 overflow-hidden px-4 pb-4 pt-5 sm:-mx-6 sm:px-6">
      {/* Soft sky with leaves behind the greeting */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-[#e3f3ff] via-[#eef8ee] to-transparent" />
      <svg aria-hidden viewBox="0 0 120 80" className="pointer-events-none absolute -right-3 -top-2 -z-10 h-24 w-36 opacity-80">
        <path d="M120 0C88 4 70 22 66 44c22-2 42-14 54-36Z" fill="#7cc576" />
        <path d="M120 22c-20 6-30 18-32 34 16-2 28-10 32-24Z" fill="#a6db8f" />
        <path d="M96 0c-6 14-20 22-36 22C66 10 78 2 96 0Z" fill="#b9e4a4" />
      </svg>
      <Link to="/farm" className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#3bb54a] to-[#17692f] text-xl font-bold text-white shadow-card ring-4 ring-white" aria-label={t('nav.farm')}>
        {farmer.initials}
        <svg aria-hidden viewBox="0 0 24 24" className="absolute -bottom-1 -right-1 h-6 w-6"><path d="M22 2C11 2 4 8 4 17c0 2 .5 3.5 1 5 1-6 5-10 11-12-5 3-8 7-9 12 9 0 15-8 15-20Z" fill="#8bd16b" stroke="#fff" strokeWidth="1.5" /></svg>
      </Link>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-leaf-700">{t(`greeting.${dayPart(now)}`)} 👋</p>
        <p className="truncate text-xl font-bold">{farmer.name}</p>
        <p className="flex items-center gap-1 truncate text-xs text-ink-muted">
          <MapPin size={13} aria-hidden /> {[farmer.district, farmer.province].filter(Boolean).join(', ')} · {formatLongDate(now, lang)}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span className="hidden sm:block lg:hidden"><LanguageSwitch /></span>
        <Link to="/notifications" aria-label={unread ? `${t('mod.notifications')} (${unread})` : t('mod.notifications')} className="relative flex h-12 w-12 items-center justify-center rounded-full bg-white text-ink-soft shadow-card">
          <Bell size={22} aria-hidden />
          {unread > 0 && <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-alert-500 px-1 text-xs font-bold text-white" aria-hidden>{unread > 9 ? '9+' : unread}</span>}
        </Link>
      </div>
    </div>
  );
}

function AskHero() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const voice = useMic(lang, (text) => setQ(text));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(q.trim() ? `/assistant?q=${encodeURIComponent(q.trim())}` : '/assistant');
  };
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden rounded-4xl bg-gradient-to-br from-[#2f9a3c] via-[#22843a] to-[#17692f] text-white shadow-lift">
      {/* Rice field with smart-farming symbols (picture), fading into the green at the top. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 aspect-[734/360]">
        <img src="/home-hero.webp" alt="" className="h-full w-full object-cover object-bottom" />
        <div className="absolute inset-x-0 top-0 h-2/5 bg-gradient-to-b from-[#22843a] to-transparent" />
      </div>
      <div className="relative p-5 pb-[46%] sm:p-7 sm:pb-[44%]">
        <div className="flex items-center justify-between gap-2">
          <Badge className="bg-white/15 text-white"><Sparkles size={12} aria-hidden />{t('ai.title')}</Badge>
          <span className="sm:hidden"><LanguageSwitch tone="onDark" /></span>
        </div>
        <h2 id="hero-title" className="mt-3 max-w-md text-2xl font-bold sm:text-3xl">{t('home.heroTitle')}</h2>
        <form onSubmit={submit} className="mt-5 flex items-center gap-2 rounded-full bg-white p-1.5 pl-2 shadow-lift">
          <label htmlFor="home-ask" className="sr-only">{t('home.heroTitle')}</label>
          <input
            id="home-ask"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={voice.listening ? `${t('ai.listening')} · ${t('ai.tapToStop')}` : voice.working ? t('ai.transcribing') : t('home.askPlaceholder')}
            className="h-12 min-w-0 flex-1 appearance-none border-0 bg-transparent px-3 text-base text-ink shadow-none outline-none ring-0 placeholder:text-ink-faint focus:outline-none focus:ring-0 focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          {voice.supported && (
            <button type="button" disabled={voice.working} onClick={voice.listening ? voice.stop : voice.start} aria-label={t('ai.voice')} aria-pressed={voice.listening} className={`flex h-12 w-12 items-center justify-center rounded-xl ${voice.listening ? 'animate-pulse bg-alert-500 text-white' : 'text-leaf-700 hover:bg-leaf-50'}`}>
              {voice.working ? <Loader2 size={22} className="animate-spin" aria-hidden /> : <Mic size={22} aria-hidden />}
            </button>
          )}
          <button type="submit" aria-label={t('ai.send')} className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#2f9a3c] to-[#17692f] text-white shadow-card hover:brightness-110">
            <SendHorizonal size={20} aria-hidden />
          </button>
        </form>
      </div>
    </section>
  );
}

function QuickActions() {
  const { t, n } = useI18n();
  // How many things are new in the market and the community since the farmer last looked.
  const fresh: Record<string, number> = { '/market': useNewCount('market'), '/community': useNewCount('community') };
  return (
    <section aria-labelledby="quick-title">
      <SectionHeader id="quick-title" title={t('home.quick')} />
      <div className="grid grid-cols-4 gap-x-2 gap-y-4 sm:gap-4">
        {QUICK_ACTIONS.map((a) => (
          <Link key={a.key} to={a.to} className="group flex flex-col items-center gap-2 rounded-2xl p-1 text-center">
            <span className="relative">
              <IconTile tone={a.tone} size="lg" className="transition-transform group-hover:-translate-y-0.5 group-active:scale-95 sm:h-16 sm:w-16">{a.icon}</IconTile>
              {(fresh[a.to] ?? 0) > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full bg-alert-600 px-1.5 text-xs font-bold text-white ring-2 ring-cream" aria-label={t('home.newItems', { n: fresh[a.to] })}>
                  {fresh[a.to] > 99 ? '99+' : n(fresh[a.to])}
                </span>
              )}
            </span>
            <span className="text-xs font-semibold leading-snug text-ink-soft sm:text-sm">{t(a.key)}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}

function FarmStatus() {
  const { t } = useI18n();
  const farmer = useFarmer();
  if (farmer.live) {
    return (
      <section aria-labelledby="status-title">
        <SectionHeader id="status-title" title={t('home.farmStatus')} action={t('common.seeAll')} to="/farm" />
        <Card className="p-4">
          {farmer.farmingTypes.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">{farmer.farmingTypes.map((ft) => <Badge key={ft} tone="green">{t(`ft.${ft}` as MessageKey)}</Badge>)}</div>
          )}
          <div className="flex flex-wrap gap-2">
            <Link to="/farm?tab=crops" className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-leaf-50 px-3 text-sm font-semibold text-leaf-800">{t('farm.crops')} <ChevronRight size={16} aria-hidden /></Link>
            <Link to="/farm?tab=livestock" className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-leaf-50 px-3 text-sm font-semibold text-leaf-800">{t('farm.livestock')} <ChevronRight size={16} aria-hidden /></Link>
            <Link to="/finance" className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-harvest-50 px-3 text-sm font-semibold text-harvest-700">{t('mod.finance')} <ChevronRight size={16} aria-hidden /></Link>
          </div>
        </Card>
      </section>
    );
  }
  return (
    <section aria-labelledby="status-title">
      <SectionHeader id="status-title" title={t('home.farmStatus')} extra={<DemoBadge />} action={t('common.seeAll')} to="/farm" />
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-2 scrollbar-none sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 xl:grid-cols-3">
        {demoCrops.slice(0, 2).map((c) => <CropCard key={c.id} crop={c} />)}
        {demoAnimals.map((a) => <AnimalCard key={a.id} animal={a} />)}
      </div>
    </section>
  );
}

function HelpCards() {
  const { t } = useI18n();
  return (
    <section aria-labelledby="help-title">
      <SectionHeader id="help-title" title={t('home.help')} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
        <Link to="/officers">
          <Card className="flex items-center gap-4 p-4 transition-shadow hover:shadow-lift">
            <IconTile tone="green" size="lg"><Landmark size={26} /></IconTile>
            <div className="min-w-0 flex-1"><p className="font-bold">{t('home.officersTitle')}</p><p className="text-sm text-ink-muted">{t('home.officersSub')}</p></div>
            <ChevronRight className="text-ink-faint" aria-hidden />
          </Card>
        </Link>
        <Link to="/report">
          <Card className="flex items-center gap-4 border-alert-100 bg-alert-50 p-4 transition-shadow hover:shadow-lift">
            <IconTile tone="red" size="lg" className="bg-alert-500 text-white"><Siren size={26} /></IconTile>
            <div className="min-w-0 flex-1"><p className="font-bold text-alert-700">{t('home.reportTitle')}</p><p className="text-sm text-alert-700/80">{t('home.reportSub')}</p></div>
            <ChevronRight className="text-alert-500" aria-hidden />
          </Card>
        </Link>
        {cloudMode && (
          <Link to="/disasters/report">
            <Card className="flex items-center gap-4 border-sky-100 bg-sky-50 p-4 transition-shadow hover:shadow-lift">
              <IconTile tone="blue" size="lg" className="bg-sky-700 text-white"><CloudRain size={26} /></IconTile>
              <div className="min-w-0 flex-1"><p className="font-bold text-sky-800">{t('dis.title')}</p><p className="text-sm text-sky-800/80">{t('dis.homeSub')}</p></div>
              <ChevronRight className="text-sky-700" aria-hidden />
            </Card>
          </Link>
        )}
      </div>
    </section>
  );
}

function Tips() {
  const { t, lang } = useI18n();
  const tts = useTextToSpeech(lang);
  const { status } = useAuth();
  // Real news and warnings from staff for the farmer's province; sample tips only in demo mode.
  if (cloudMode && status === 'signedIn') return <HomeNews />;
  return (
    <section aria-labelledby="tips-title">
      <SectionHeader id="tips-title" title={t('home.tips')} extra={<DemoBadge />} />
      <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
        {demoTips.map((tip) => (
          <Card key={tip.id} className="flex flex-col p-4">
            <div className="flex items-center justify-between gap-2">
              <Badge tone={tip.tone}>{t(tip.catKey)}</Badge>
              {tts.available && (
                <button type="button" onClick={() => tts.speak(tip.id, `${t(tip.titleKey)}. ${t(tip.bodyKey)}`)} className="flex h-11 items-center gap-1 rounded-xl px-2 text-sm font-semibold text-leaf-700 hover:bg-leaf-50">
                  {tts.speakingId === tip.id ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
                  {tts.speakingId === tip.id ? t('common.stop') : t('common.listen')}
                </button>
              )}
            </div>
            <p className="mt-3 font-bold leading-snug">{t(tip.titleKey)}</p>
            <p className="mt-1 text-sm text-ink-muted">{t(tip.bodyKey)}</p>
          </Card>
        ))}
      </div>
      <p className="mt-2 text-xs text-ink-faint">{t('home.tipsNote')}</p>
    </section>
  );
}

export function HomePage() {
  const { t } = useI18n();
  const { status } = useAuth();
  const prefs = localPrefs.get();
  return (
    <Page wide>
      <Greeting />
      <div className="space-y-6 lg:grid lg:grid-cols-12 lg:gap-8 lg:space-y-0">
        <div className="space-y-7 lg:col-span-8">
          <DemoStrip />
          <GuestSignInCard compact />
          <AskHero />
          {status === 'signedIn' && prefs.weather && <ErrorBoundary inline><RainAlertCard /></ErrorBoundary>}
          <QuickActions />
          {prefs.tasks && <OverdueReminder />}
          <section aria-labelledby="tasks-title">
            <SectionHeader id="tasks-title" title={t('home.tasksToday')} extra={status === 'demo' ? <DemoBadge /> : undefined} action={t('common.seeAll')} to="/farm?tab=tasks" />
            <TasksCard limit={4} />
          </section>
          <FarmStatus />
        </div>
        <aside className="space-y-7 lg:col-span-4">
          {prefs.weather && <section aria-label={t('home.weather')}><ErrorBoundary inline>{status === 'signedIn' ? <LiveWeatherCard /> : <WeatherCard />}</ErrorBoundary></section>}
          <HelpCards />
        </aside>
        <div className="lg:col-span-12"><Tips /></div>
      </div>
    </Page>
  );
}
