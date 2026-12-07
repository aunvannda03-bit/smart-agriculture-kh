// Registry of every module in the product. `status` is honest: only `available` modules have working screens.
// Planned modules open an explanatory screen (never a dead button).
import type { LucideIcon } from 'lucide-react';
import { BookOpen, Calculator, CalendarDays, CloudSun, Droplets, Landmark, Bell, Settings, ShieldCheck, UserCog, Siren, Store, UsersRound, Wallet, Layers } from 'lucide-react';
import type { MessageKey } from '../i18n/km';
import type { Tone } from '../components/ui/primitives';

export type ModuleStatus = 'available' | 'demo' | 'sample' | 'planned';

export interface AppModule {
  id: string; titleKey: MessageKey; descKey: MessageKey; icon: LucideIcon; tone: Tone;
  route: string; status: ModuleStatus; phase?: number; group: 'farming' | 'knowledge' | 'account';
  /** Shown only to signed-in users holding this permission. */
  permission?: string;
}

export const MODULES: AppModule[] = [
  { id: 'weather', titleKey: 'mod.weather', descKey: 'mod.weather.desc', icon: CloudSun, tone: 'blue', route: '/weather', status: 'demo', group: 'farming' },
  { id: 'water', titleKey: 'mod.water', descKey: 'mod.water.desc', icon: Droplets, tone: 'blue', route: '/planned/water', status: 'planned', phase: 3, group: 'farming' },
  { id: 'calendar', titleKey: 'mod.calendar', descKey: 'mod.calendar.desc', icon: CalendarDays, tone: 'green', route: '/planned/calendar', status: 'planned', phase: 3, group: 'farming' },
  { id: 'soil', titleKey: 'mod.soil', descKey: 'mod.soil.desc', icon: Layers, tone: 'brown', route: '/planned/soil', status: 'planned', phase: 3, group: 'farming' },
  { id: 'calc', titleKey: 'mod.calc', descKey: 'mod.calc.desc', icon: Calculator, tone: 'amber', route: '/planned/calc', status: 'planned', phase: 3, group: 'farming' },
  { id: 'herd', titleKey: 'mod.herd', descKey: 'mod.herd.desc', icon: UsersRound, tone: 'green', route: '/planned/herd', status: 'planned', phase: 3, group: 'farming' },
  { id: 'finance', titleKey: 'mod.finance', descKey: 'mod.finance.desc', icon: Wallet, tone: 'amber', route: '/planned/finance', status: 'planned', phase: 3, group: 'farming' },
  { id: 'market', titleKey: 'mod.market', descKey: 'mod.market.desc', icon: Store, tone: 'amber', route: '/market', status: 'sample', group: 'knowledge' },
  { id: 'officers', titleKey: 'mod.officers', descKey: 'mod.officers.desc', icon: Landmark, tone: 'green', route: '/officers', status: 'available', group: 'knowledge' },
  { id: 'report', titleKey: 'mod.report', descKey: 'mod.report.desc', icon: Siren, tone: 'red', route: '/report', status: 'available', group: 'knowledge' },
  { id: 'library', titleKey: 'mod.library', descKey: 'mod.library.desc', icon: BookOpen, tone: 'green', route: '/planned/library', status: 'planned', phase: 3, group: 'knowledge' },
  { id: 'community', titleKey: 'mod.community', descKey: 'mod.community.desc', icon: UsersRound, tone: 'blue', route: '/planned/community', status: 'planned', phase: 5, group: 'knowledge' },
  { id: 'notifications', titleKey: 'mod.notifications', descKey: 'mod.notifications.desc', icon: Bell, tone: 'amber', route: '/planned/notifications', status: 'planned', phase: 3, group: 'account' },
  { id: 'privacy', titleKey: 'mod.privacy', descKey: 'mod.privacy.desc', icon: ShieldCheck, tone: 'green', route: '/privacy', status: 'available', group: 'account' },
  { id: 'admin', titleKey: 'mod.admin', descKey: 'mod.admin.desc', icon: UserCog, tone: 'gray', route: '/admin/users', status: 'available', group: 'account', permission: 'users:read' },
  { id: 'settings', titleKey: 'mod.settings', descKey: 'mod.settings.desc', icon: Settings, tone: 'gray', route: '/settings', status: 'available', group: 'account' },
];

export const moduleById = (id: string) => MODULES.find((m) => m.id === id);
