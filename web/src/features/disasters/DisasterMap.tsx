// Map of disaster reports (Leaflet). Loaded only when a map is shown. Pins are coloured by status
// (red = verified and ongoing, orange = being checked, green = resolved) and show the type's symbol.
// Reports without GPS sit at their province's capital, spread a little so they do not overlap.
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Info, Layers, LocateFixed } from 'lucide-react';
import type { DisasterReport, DisasterStatus, DisasterType } from '../../lib/api';
import { PROVINCE_CENTRES } from '../../data/provinceCentres';
import { useI18n } from '../../i18n/I18nProvider';

export const TYPE_SYMBOL: Record<DisasterType, string> = { heavy_rain: '🌧️', flood: '🌊', landslide: '⛰️', storm: '🌪️', drought: '☀️' };
export const STATUS_COLOR: Record<DisasterStatus, string> = { verified: '#C8402F', reviewing: '#E0A526', pending: '#E0A526', resolved: '#1F8352', unconfirmed: '#94A09A' };

const CAMBODIA: L.LatLngBoundsExpression = [[10.3, 102.3], [14.7, 107.7]];

/** Where to put a report: its GPS point, or near its province's capital. */
export function reportPoint(r: DisasterReport): [number, number] | null {
  if (r.lat != null && r.lng != null) return [r.lat, r.lng];
  const c = PROVINCE_CENTRES[r.provinceCode];
  if (!c) return null;
  // A small, stable offset from the id so several reports in one province stay apart.
  let h = 0;
  for (const ch of r.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const angle = (h % 360) * (Math.PI / 180), dist = 0.04 + ((h >> 9) % 8) * 0.01;
  return [c[0] + Math.sin(angle) * dist, c[1] + Math.cos(angle) * dist];
}

function pin(r: DisasterReport, selected: boolean) {
  const color = STATUS_COLOR[r.status];
  const size = selected ? 46 : 38;
  return L.divIcon({
    className: '',
    iconSize: [size, size + 8], iconAnchor: [size / 2, size + 6], popupAnchor: [0, -size],
    html: `<div style="position:relative;width:${size}px;height:${size + 8}px">
      <div style="width:${size}px;height:${size}px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:${color};border:3px solid #fff;box-shadow:0 4px 10px rgba(0,0,0,.3)"></div>
      <div style="position:absolute;top:0;left:0;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;font-size:${size * 0.45}px">${TYPE_SYMBOL[r.type]}</div>
    </div>`,
  });
}

// Map tiles that need no API key. If the street map fails to load, the map switches to OpenStreetMap.
const BASES = {
  map: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', credit: 'Esri, HERE, Garmin, OpenStreetMap contributors' },
  satellite: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', credit: 'Esri, Maxar, Earthstar Geographics' },
  osm: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', credit: 'OpenStreetMap contributors' },
};

export default function DisasterMap({ reports, selectedId, onSelect, height = 380, me }: {
  reports: DisasterReport[]; selectedId?: string | null; onSelect?: (id: string) => void; height?: number; me?: [number, number] | null;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const base = useRef<L.TileLayer | null>(null);
  const [kind, setKind] = useState<keyof typeof BASES>('map');
  const [credits, setCredits] = useState(false);

  useEffect(() => {
    if (!box.current || map.current) return;
    // The map credits sit behind the ⓘ button instead of a line of text over the map.
    const m = L.map(box.current, { zoomControl: false, attributionControl: false, maxBounds: [[8.5, 100.5], [16.5, 109.5]], minZoom: 6 });
    L.control.zoom({ position: 'topright' }).addTo(m);
    m.fitBounds(CAMBODIA);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    base.current?.remove();
    const b = BASES[kind];
    let errors = 0;
    base.current = L.tileLayer(b.url, { maxZoom: 18 })
      .on('tileerror', () => { errors += 1; if (errors === 4 && kind === 'map') setKind('osm'); })
      .addTo(m);
  }, [kind]);

  useEffect(() => {
    const g = layer.current, m = map.current;
    if (!g || !m) return;
    g.clearLayers();
    const pts: L.LatLngExpression[] = [];
    for (const r of reports) {
      const p = reportPoint(r);
      if (!p) continue;
      pts.push(p);
      L.marker(p, { icon: pin(r, r.id === selectedId), zIndexOffset: r.id === selectedId ? 1000 : 0, keyboard: true, title: r.type })
        .on('click', () => onSelect?.(r.id)).addTo(g);
    }
    if (me) L.circleMarker(me, { radius: 8, color: '#fff', weight: 3, fillColor: '#2B84C6', fillOpacity: 1 }).addTo(g);
    const sel = reports.find((r) => r.id === selectedId);
    const sp = sel && reportPoint(sel);
    if (sp) m.setView(sp, Math.max(m.getZoom(), 9), { animate: true });
    else if (pts.length > 1) m.fitBounds(L.latLngBounds(pts).pad(0.2), { maxZoom: 9 });
    else if (pts.length === 1) m.setView(pts[0], 9);
  }, [reports, selectedId, onSelect, me]);

  // Sheets and tabs can resize the box after first paint.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => map.current?.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className="relative isolate overflow-hidden rounded-3xl border border-line shadow-card" style={{ height }}>
      <div ref={box} className="h-full w-full" role="region" aria-label={t('dis.mapTitle')} />
      <div className="absolute left-3 top-3 z-[500] flex flex-col gap-2">
        <button type="button" aria-label={t('dis.cambodia')} onClick={() => map.current?.fitBounds(CAMBODIA)} className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-leaf-800 shadow-card"><LocateFixed size={20} aria-hidden /></button>
        <button type="button" aria-label={t('dis.layer')} aria-pressed={kind === 'satellite'} onClick={() => setKind((k) => (k === 'satellite' ? 'map' : 'satellite'))} className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-leaf-800 shadow-card"><Layers size={20} aria-hidden /></button>
      </div>
      <button type="button" aria-label={t('dis.credits')} aria-expanded={credits} onClick={() => setCredits((v) => !v)}
        className="absolute bottom-3 right-3 z-[500] flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-ink-muted shadow-card"><Info size={16} aria-hidden /></button>
      {credits && <p className="absolute bottom-12 right-3 z-[500] max-w-[75%] rounded-xl bg-white/95 px-3 py-2 text-[11px] text-ink-muted shadow-card">{t('dis.mapData')}: {BASES[kind].credit}</p>}
      <div className="absolute bottom-3 left-3 z-[500] flex flex-wrap gap-x-3 gap-y-1 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold shadow-card">
        {(['verified', 'resolved', 'reviewing'] as const).map((s) => (
          <span key={s} className="flex items-center gap-1"><span className="h-3 w-3 rounded-full" style={{ background: STATUS_COLOR[s] }} aria-hidden />{t(`dis.legend.${s}`)}</span>
        ))}
      </div>
    </div>
  );
}
