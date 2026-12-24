// Rain alerts: a Home card when the forecast shows rain soon, later today, tomorrow or in the next 3 days,
// and (in the Android app) phone notifications for the same, scheduled from the latest forecast.
// The forecast is only read when the app is open, so the scheduled notices are refreshed on every open.
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CloudRain, ChevronRight } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import type { Weather } from '../../lib/api';
import { readStore, writeStore } from '../../lib/storage';
import { formatTime } from '../../lib/format';
import { farmAdvice, rainOutlook, type RainOutlook } from '../../shared/weather';
import { useLiveWeather, weekday } from './weather';

type T = (k: MessageKey, v?: Record<string, string | number>) => string;
const hhmm = (iso: string) => iso.slice(11, 16);
const pct = (p: number | null, n: (x: number) => string) => (p != null ? ` (${n(p)}%)` : '');

function lines(o: RainOutlook, t: T, n: (x: number) => string, lang: 'km' | 'en') {
  const out: string[] = [];
  if (o.soon) out.push(t('rain.soon', { t: formatTime(hhmm(o.soon.time), lang) }) + pct(o.soon.prob, n));
  else if (o.today) out.push(t('rain.today') + pct(o.today.prob, n));
  if (o.tomorrow) out.push(t('rain.tomorrow') + pct(o.tomorrow.prob, n));
  const later = o.next3.filter((d) => d.date !== o.tomorrow?.date);
  if (later.length) out.push(t('rain.days', { d: later.map((d) => weekday(d.date, lang)).join(', ') }));
  return out;
}

export function RainAlertCard() {
  const { t, n, lang } = useI18n();
  const { state } = useLiveWeather();
  const o = state.status === 'ok' ? rainOutlook(state.data) : null;
  useEffect(() => {
    if (state.status === 'ok') void scheduleRainNotices(state.data, t, n, lang).catch(() => undefined);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  if (!o) return null;
  const ls = lines(o, t, n, lang);
  if (!ls.length) return null;
  return (
    <Link to="/weather" role="status" className="flex items-start gap-3 rounded-3xl border border-sky-100 bg-sky-50 p-4 transition-shadow hover:shadow-lift">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-sky-600 text-white"><CloudRain size={22} aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="font-bold text-sky-900">{t('rain.title')}</p>
        <ul className="mt-1 space-y-0.5 text-sm text-sky-900/90">{ls.map((l) => <li key={l}>• {l}</li>)}</ul>
        <p className="mt-1.5 text-xs text-sky-800/80">{t('rain.tip')}</p>
      </div>
      <ChevronRight size={18} className="mt-1 shrink-0 text-sky-700" aria-hidden />
    </Link>
  );
}

/* ---------------- Phone notifications (Android app only) ---------------- */
const ID_SOON = 7100, ID_TOMORROW = 7101, ID_DAY = 7110, ID_ADVICE = 7120; // ID_DAY + 0..2
const atLocal = (date: string, h: number) => new Date(`${date}T${String(h).padStart(2, '0')}:00:00`);

async function scheduleRainNotices(w: Weather, t: T, n: (x: number) => string, lang: 'km' | 'en') {
  if (!Capacitor.isNativePlatform() || !readStore('homePrefs', { tasks: true, weather: true }).weather) return;
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  let perm = await LocalNotifications.checkPermissions();
  if (perm.display === 'prompt' || perm.display === 'prompt-with-rationale') {
    if (readStore('rainAsked', false)) return;
    writeStore('rainAsked', true);
    perm = await LocalNotifications.requestPermissions();
  }
  if (perm.display !== 'granted') return;
  const o = rainOutlook(w);
  const now = Date.now();
  // Replace what was scheduled from the previous forecast.
  await LocalNotifications.cancel({ notifications: [ID_TOMORROW, ID_DAY, ID_DAY + 1, ID_DAY + 2, ID_ADVICE].map((id) => ({ id }) ) }).catch(() => undefined);
  const list: { id: number; title: string; body: string; schedule?: { at: Date; allowWhileIdle: boolean } }[] = [];
  const sent = readStore<Record<string, number>>('rainSent', {});
  const once = (key: string) => { if (sent[key]) return false; sent[key] = now; return true; };

  // Rain within ~6 hours: tell now (once per rainy spell: not again within 3 hours).
  if (o.soon && now - (sent.lastSoon ?? 0) > 3 * 3600_000 && once(`soon:${o.soon.time}`)) {
    sent.lastSoon = now;
    list.push({ id: ID_SOON, title: t('rain.title'), body: t('rain.soon', { t: formatTime(hhmm(o.soon.time), lang) }) + pct(o.soon.prob, n) + ' · ' + t('rain.tip') });
  }
  // Rain tomorrow: the evening before at 18:00 (or now if it is later than that).
  if (o.tomorrow) {
    const today = w.daily[0]?.date;
    const at = today ? atLocal(today, 18) : null;
    const body = t('rain.tomorrow') + pct(o.tomorrow.prob, n) + ' · ' + t('rain.tip');
    if (at && at.getTime() > now + 60_000) list.push({ id: ID_TOMORROW, title: t('rain.title'), body, schedule: { at, allowWhileIdle: true } });
    else if (once(`tomorrow:${o.tomorrow.date}`)) list.push({ id: ID_TOMORROW, title: t('rain.title'), body });
  }
  // Each rainy day of the next 3: that morning at 6:00.
  o.next3.forEach((d, i) => {
    const at = atLocal(d.date, 6);
    if (at.getTime() > now) list.push({ id: ID_DAY + i, title: t('rain.title'), body: t('rain.morning', { d: weekday(d.date, lang) }) + pct(d.prob, n), schedule: { at, allowWhileIdle: true } });
  });
  // Tomorrow without rain: the app's advice for the day, at 6:00 that morning.
  const adv = farmAdvice(w).tomorrow;
  if (adv && adv.kind !== 'rain') {
    const at = atLocal(adv.date, 6);
    if (at.getTime() > now) list.push({ id: ID_ADVICE, title: t('adv.title'), body: `${t('adv.today')}៖ ${t(`adv.${adv.kind}` as MessageKey)}`, schedule: { at, allowWhileIdle: true } });
  }
  // Forget old keys (older than 4 days).
  for (const k of Object.keys(sent)) if (now - sent[k] > 4 * 86400_000) delete sent[k];
  writeStore('rainSent', sent);
  if (list.length) await LocalNotifications.schedule({ notifications: list.map((x) => ({ ...x, smallIcon: 'ic_stat_rain', iconColor: '#1A6A45' })) });
}
