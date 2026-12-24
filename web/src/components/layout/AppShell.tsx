import { Capacitor } from '@capacitor/core';
import { useChat } from '../../features/assistant/chatStore';
import { useActivityWatch } from '../../lib/activity';
import { useAuth } from '../../lib/auth';
import { cloudMode } from '../../lib/api';
import clsx from 'clsx';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useRef, type ReactNode } from 'react';
import { ErrorBoundary } from '../ErrorBoundary';
import { ArrowLeft, House, LayoutGrid, MessageCircleMore, ScanLine, Tractor } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import type { Lang } from '../../lib/format';

interface NavItem { to: string; key: MessageKey; shortKey?: MessageKey; icon: typeof House; center?: boolean }

export const NAV_ITEMS: NavItem[] = [
  { to: '/', key: 'nav.home', icon: House },
  { to: '/assistant', key: 'nav.ai', icon: MessageCircleMore },
  { to: '/scan', key: 'nav.scan', icon: ScanLine, center: true },
  { to: '/farm', key: 'nav.farm', shortKey: 'nav.farmShort', icon: Tractor },
  { to: '/more', key: 'nav.more', icon: LayoutGrid },
];

export function BrandMark({ compact }: { compact?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-3">
      <img src="/icon-192.png" alt="" className="h-11 w-11 shrink-0 rounded-2xl shadow-sm" />
      {!compact && (
        <span className="min-w-0">
          <span className="block text-lg font-bold leading-tight text-leaf-900">{t('app.name')}</span>
          <span className="block text-xs text-ink-muted">{t('app.country')}</span>
        </span>
      )}
    </div>
  );
}

export function LanguageSwitch({ tone = 'default' }: { tone?: 'default' | 'onDark' }) {
  const { lang, setLang, t } = useI18n();
  const opts: { v: Lang; label: string }[] = [{ v: 'km', label: 'ខ្មែរ' }, { v: 'en', label: 'EN' }];
  return (
    <div role="radiogroup" aria-label={t('common.language')} className={clsx('inline-flex rounded-full p-1', tone === 'onDark' ? 'bg-white/15' : 'bg-cream-100')}>
      {opts.map((o) => (
        <button
          key={o.v}
          type="button"
          role="radio"
          aria-checked={lang === o.v}
          onClick={() => setLang(o.v)}
          className={clsx(
            'min-h-[36px] min-w-[44px] rounded-full px-3 text-sm font-semibold transition-colors',
            lang === o.v
              ? tone === 'onDark' ? 'bg-white text-leaf-800' : 'bg-white text-leaf-800 shadow-sm'
              : tone === 'onDark' ? 'text-white/85' : 'text-ink-muted',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function isActive(pathname: string, to: string) {
  return to === '/' ? pathname === '/' : pathname.startsWith(to);
}

function BottomNav() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  // An AI answer (or a question still being answered) waits on the AI tab.
  const chat = useChat();
  return (
    <nav aria-label={t('nav.main')} className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-safe shadow-nav backdrop-blur md:hidden">
      <ul className="mx-auto grid max-w-lg grid-cols-5">
        {NAV_ITEMS.map((item) => {
          const active = isActive(pathname, item.to);
          const Icon = item.icon;
          const label = t(item.shortKey ?? item.key);
          if (item.center) {
            return (
              <li key={item.to} className="flex justify-center">
                <NavLink to={item.to} aria-label={label} className="-mt-6 flex flex-col items-center gap-1">
                  <span className={clsx('flex h-16 w-16 items-center justify-center rounded-full border-4 border-cream shadow-lift transition-colors', active ? 'bg-leaf-800' : 'bg-leaf-700')}>
                    <Icon size={28} className="text-white" aria-hidden />
                  </span>
                  <span className={clsx('text-xs font-semibold', active ? 'text-leaf-800' : 'text-ink-muted')}>{label}</span>
                </NavLink>
              </li>
            );
          }
          return (
            <li key={item.to}>
              <NavLink to={item.to} className="flex min-h-[64px] flex-col items-center justify-center gap-1 px-1">
                <span className={clsx('relative flex h-8 w-14 items-center justify-center rounded-full transition-colors', active && 'bg-leaf-100')}>
                  <Icon size={22} strokeWidth={active ? 2.4 : 2} className={active ? 'text-leaf-800' : 'text-ink-muted'} aria-hidden />
                  {item.to === '/assistant' && (chat.unread || chat.thinking) && (
                    <span className={clsx('absolute right-3 top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white', chat.unread ? 'bg-alert-500' : 'animate-pulse bg-leaf-500')}>
                      <span className="sr-only">{t(chat.unread ? 'ai.newAnswer' : 'ai.thinking')}</span>
                    </span>
                  )}
                </span>
                <span className={clsx('max-w-full truncate text-xs', active ? 'font-bold text-leaf-800' : 'font-medium text-ink-muted')}>{label}</span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function SideNav() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-24 flex-col border-r border-line bg-white md:flex lg:w-72">
      <div className="flex h-20 items-center justify-center px-4 lg:justify-start lg:px-6">
        <span className="lg:hidden"><BrandMark compact /></span>
        <span className="hidden lg:block"><BrandMark /></span>
      </div>
      <nav aria-label={t('nav.main')} className="flex-1 px-3 lg:px-4">
        <ul className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const active = isActive(pathname, item.to);
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  className={clsx(
                    'flex min-h-[56px] flex-col items-center justify-center gap-1 rounded-2xl px-2 text-center transition-colors lg:flex-row lg:justify-start lg:gap-3 lg:px-4 lg:text-left',
                    active ? 'bg-leaf-50 text-leaf-800' : 'text-ink-muted hover:bg-cream hover:text-ink',
                  )}
                >
                  <Icon size={22} strokeWidth={active ? 2.4 : 2} aria-hidden />
                  <span className={clsx('text-xs lg:text-base', active ? 'font-bold' : 'font-medium')}>
                    <span className="lg:hidden">{t(item.shortKey ?? item.key)}</span>
                    <span className="hidden lg:inline">{t(item.key)}</span>
                  </span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="hidden border-t border-line p-5 lg:block">
        <LanguageSwitch />
        <p className="mt-3 text-xs text-ink-faint">{t('app.tagline')}</p>
      </div>
    </aside>
  );
}

/** Full-height screens without the tab bar (the AI chat needs the room for its composer and the keyboard). */
const NO_TAB_BAR = ['/assistant', '/reader'];

/**
 * Android back button: go back one screen at a time, as on any app; on Home it closes the app.
 * (Without this, Capacitor's default can leave the app from deep screens.)
 */
function useAndroidBack() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const path = useRef(pathname);
  path.current = pathname;
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void import('@capacitor/app').then(({ App }) => App.addListener('backButton', () => {
      // An open sheet or dialog closes first.
      const dialog = document.querySelector('[role="dialog"]');
      if (dialog) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
      if (path.current === '/' || path.current === '/welcome') { void App.exitApp(); return; }
      if (window.history.state?.idx > 0) navigate(-1);
      else navigate('/', { replace: true });
    })).then((h) => { remove = () => void h.remove(); });
    return () => remove?.();
  }, [navigate]);
}

export function AppShell() {
  const { pathname } = useLocation();
  useAndroidBack();
  const auth = useAuth();
  useActivityWatch(cloudMode && auth.status === 'signedIn');
  useNotificationTaps();
  const tabBar = !NO_TAB_BAR.some((p) => pathname.startsWith(p));
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="min-h-screen">
      <SideNav />
      <main className={clsx('md:pb-10 md:pl-24 lg:pl-72', tabBar ? 'pb-[calc(7rem+var(--sab))]' : 'pb-0')}>
        {/* Reset on navigation, so moving to another tab recovers from a page error */}
        <ErrorBoundary inline resetKey={pathname}><Outlet /></ErrorBoundary>
      </main>
      {tabBar && <BottomNav />}
    </div>
  );
}

/** Standard page container: comfortable on phones, two-column-capable on desktop. */
export function Page({ children, className, wide }: { children: ReactNode; className?: string; wide?: boolean }) {
  return <div className={clsx('mx-auto w-full px-4 sm:px-6 lg:px-10', wide ? 'max-w-6xl' : 'max-w-3xl', className)}>{children}</div>;
}

/** Header used on tab roots (no back button) and sub-pages (with back button). */
export function PageHeader({ title, subtitle, back, backTo, actions }: { title: string; subtitle?: string; back?: boolean; backTo?: string; actions?: ReactNode }) {
  const navigate = useNavigate();
  const { t } = useI18n();
  return (
    <header className="sticky top-safe z-30 border-b border-line/70 bg-cream/90 backdrop-blur">
      <div className="mx-auto flex min-h-[72px] w-full max-w-6xl items-center gap-3 px-4 py-3 sm:px-6 lg:px-10">
        {back && (
          <button type="button" aria-label={t('common.back')} onClick={() => (backTo ? navigate(backTo) : window.history.length > 1 ? navigate(-1) : navigate('/'))} className="-ml-2 flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl hover:bg-cream-100">
            <ArrowLeft size={24} aria-hidden />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-bold text-ink sm:text-2xl">{title}</h1>
          {subtitle && <p className="truncate text-sm text-ink-muted">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          <span className="lg:hidden"><LanguageSwitch /></span>
        </div>
      </div>
    </header>
  );
}

/** Tapping one of the app's phone notifications opens the page it is about. */
function useNotificationTaps() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let remove: (() => void) | undefined;
    void import('@capacitor/local-notifications').then(({ LocalNotifications }) =>
      LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
        const route = (a.notification.extra as { route?: string } | undefined)?.route;
        navigate(route ?? (a.notification.id >= 7100 && a.notification.id < 7200 ? '/weather' : '/'));
      })).then((h) => { remove = () => void h.remove(); }).catch(() => undefined);
    return () => remove?.();
  }, [navigate]);
}
