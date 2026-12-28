// "Something new" badges for the market and the community: how many things were added since the
// farmer last opened that section. Checked when the app opens, every 2 minutes and when it comes back
// to the screen; new community questions also make a phone notification (while the app is running).
import { useEffect, useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { api } from './api';
import { readStore, writeStore } from './storage';

type Section = 'market' | 'community';
let seq: Record<Section, number> = { market: 0, community: 0 };
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const seen = (s: Section) => readStore<number | null>(`seen.${s}`, null);
let onSection: Section | null = null;

async function refresh() {
  try {
    const r = await api.activity();
    const next = { market: r.market.seq, community: r.community.seq };
    // First time on this phone: nothing counts as new yet.
    for (const s of ['market', 'community'] as Section[]) if (seen(s) == null) writeStore(`seen.${s}`, next[s]);
    if (onSection) writeStore(`seen.${onSection}`, next[onSection]);
    const fresh = next.community - Math.max(seen('community') ?? 0, readStore<number>('notified.community', 0));
    seq = next; loaded = true; emit();
    if (fresh > 0 && onSection !== 'community') { writeStore('notified.community', next.community); void notifyCommunity(fresh); }
  } catch { /* offline: keep the last numbers */ }
}

async function notifyCommunity(n: number) {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
    const km = readStore<string>('lang', 'km') !== 'en';
    await LocalNotifications.schedule({ notifications: [{ id: 7200, title: km ? 'ជជែកកសិកម្ម' : 'Farmer community', body: km ? `មានសំណួរ/ការចែករំលែកថ្មី ${n} ក្នុងជជែកកសិកម្ម` : `${n} new post(s) in the farmer community`, smallIcon: 'ic_stat_rain', iconColor: '#1A6A45', extra: { route: '/community' } }] });
  } catch { /* notifications are optional */ }
}

/** Starts checking (once, from the signed-in app frame). */
export function useActivityWatch(active: boolean) {
  useEffect(() => {
    if (!active) return;
    void refresh();
    const id = window.setInterval(() => void refresh(), 120_000);
    const vis = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, [active]);
}

/** How many are new in a section (0 when nothing, or not checked yet). */
export function useNewCount(s: Section): number {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => (loaded ? Math.max(0, seq[s] - (seen(s) ?? seq[s])) : 0));
}

/** The section's page is open: everything there counts as seen. */
export function useSeenSection(s: Section) {
  useEffect(() => {
    onSection = s;
    writeStore(`seen.${s}`, seq[s]); emit();
    void refresh();
    return () => { if (onSection === s) onSection = null; };
  }, [s]);
}
