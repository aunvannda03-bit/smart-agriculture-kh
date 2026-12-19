// Registry of every module in the product. `status` is honest: only `available` modules have working screens.
// Planned modules open an explanatory screen (never a dead button).
import type { LucideIcon } from 'lucide-react';
import { BarChart3, Building2, BellRing, BookOpenText, Handshake, Info, BookOpen, Calculator, CalendarDays, CloudSun, Droplets, Landmark, Bell, Settings, ShieldCheck, UserCog, MessagesSquare, Inbox, Siren, Store, UsersRound, Wallet, Layers, Sprout } from 'lucide-react';
import type { MessageKey } from '../i18n/km';
import type { Tone } from '../components/ui/primitives';
import { cloudMode } from '../lib/api';

export type ModuleStatus = 'available' | 'demo' | 'sample' | 'planned';

export interface AppModule {
  id: string; titleKey: MessageKey; descKey: MessageKey; icon: LucideIcon; tone: Tone;
  route: string; status: ModuleStatus; phase?: number; group: 'farming' | 'knowledge' | 'account';
  /** Shown only to signed-in users holding this permission. */
  permission?: string;
}

export const MODULES: AppModule[] = [
  { id: 'weather', titleKey: 'mod.weather', descKey: 'mod.weather.desc', icon: CloudSun, tone: 'blue', route: '/weather', status: 'available', group: 'farming' },
  { id: 'water', titleKey: 'mod.water', descKey: 'mod.water.desc', icon: Droplets, tone: 'blue', route: '/water', status: 'available', group: 'farming' },
  { id: 'calendar', titleKey: 'mod.calendar', descKey: 'mod.calendar.desc', icon: CalendarDays, tone: 'green', route: '/calendar', status: 'available', group: 'farming' },
  { id: 'soil', titleKey: 'mod.soil', descKey: 'mod.soil.desc', icon: Layers, tone: 'brown', route: '/soil', status: 'available', group: 'farming' },
  { id: 'calc', titleKey: 'mod.calc', descKey: 'mod.calc.desc', icon: Calculator, tone: 'amber', route: '/calculators', status: 'available', group: 'farming' },
  { id: 'herd', titleKey: 'mod.herd', descKey: 'mod.herd.desc', icon: UsersRound, tone: 'green', route: '/farm?tab=livestock', status: 'available', group: 'farming' },
  { id: 'finance', titleKey: 'mod.finance', descKey: 'mod.finance.desc', icon: Wallet, tone: 'amber', route: '/finance', status: 'available', group: 'farming' },
  ...(cloudMode ? [{ id: 'species', titleKey: 'sp.title', descKey: 'mod.species.desc', icon: Sprout, tone: 'green', route: '/species', status: 'available', group: 'knowledge' }] as AppModule[] : []),
  { id: 'market', titleKey: 'mod.market', descKey: 'mod.market.desc', icon: Store, tone: 'amber', route: '/market', status: 'available', group: 'knowledge' },
  { id: 'officers', titleKey: 'mod.officers', descKey: 'mod.officers.desc', icon: Landmark, tone: 'green', route: '/officers', status: 'available', group: 'knowledge' },
  { id: 'report', titleKey: 'mod.report', descKey: 'mod.report.desc', icon: Siren, tone: 'red', route: '/report', status: 'available', group: 'knowledge' },
  { id: 'cases', titleKey: 'mod.cases', descKey: 'mod.cases.desc', icon: MessagesSquare, tone: 'green', route: '/cases', status: 'available', group: 'knowledge' },
  { id: 'officerInbox', titleKey: 'mod.officerInbox', descKey: 'mod.officerInbox.desc', icon: Inbox, tone: 'blue', route: '/officer/cases', status: 'available', group: 'knowledge', permission: 'cases:respond' },
  { id: 'stats', titleKey: 'stats.title', descKey: 'stats.subtitle', icon: BarChart3, tone: 'green', route: '/stats', status: 'available', group: 'knowledge' },
  { id: 'library', titleKey: 'mod.library', descKey: 'mod.library.desc', icon: BookOpen, tone: 'green', route: '/library', status: 'available', group: 'knowledge' },
  { id: 'community', titleKey: 'mod.community', descKey: 'mod.community.desc', icon: UsersRound, tone: 'blue', route: cloudMode ? '/community' : '/planned/community', status: cloudMode ? 'available' : 'planned', phase: 5, group: 'knowledge' },
  ...(cloudMode ? [
    { id: 'knowledge', titleKey: 'know.title', descKey: 'know.subtitle', icon: BookOpenText, tone: 'green', route: '/knowledge', status: 'available', group: 'knowledge' },
    { id: 'opportunities', titleKey: 'opp.title', descKey: 'opp.subtitle', icon: Handshake, tone: 'blue', route: '/opportunities', status: 'available', group: 'knowledge' },
    { id: 'coops', titleKey: 'coop.title', descKey: 'coop.subtitle', icon: Building2, tone: 'brown', route: '/coops', status: 'available', group: 'knowledge' },
    { id: 'alerts', titleKey: 'home.tips', descKey: 'alert.subtitle', icon: BellRing, tone: 'amber', route: '/alerts', status: 'available', group: 'knowledge' },
  ] as AppModule[] : []),
  { id: 'notifications', titleKey: 'mod.notifications', descKey: 'mod.notifications.desc', icon: Bell, tone: 'amber', route: '/notifications', status: 'available', group: 'account' },
  { id: 'privacy', titleKey: 'mod.privacy', descKey: 'mod.privacy.desc', icon: ShieldCheck, tone: 'green', route: '/privacy', status: 'available', group: 'account' },
  { id: 'admin', titleKey: 'mod.admin', descKey: 'mod.admin.desc', icon: UserCog, tone: 'gray', route: '/admin', status: 'available', group: 'account', permission: 'content:moderate' },
  { id: 'about', titleKey: 'about.title', descKey: 'about.tagline', icon: Info, tone: 'gray', route: '/about', status: 'available', group: 'account' },
  { id: 'settings', titleKey: 'mod.settings', descKey: 'mod.settings.desc', icon: Settings, tone: 'gray', route: '/settings', status: 'available', group: 'account' },
];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id);

/** Routes already on the Home page (main features and the report cards): not repeated under More. */
export const HOME_ROUTES = ['/stats', '/knowledge', '/library', '/community', '/coops', '/market', '/opportunities', '/officers', '/farm', '/finance', '/public-services', '/report', '/disasters/report'];
