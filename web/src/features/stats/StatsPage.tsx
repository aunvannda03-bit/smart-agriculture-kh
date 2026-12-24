// Agricultural statistics dashboard: key figures and four charts (share of GDP, value added,
// growth, sub-sector shares). Figures come from the saved statistics document; admins edit them
// in AdminStatsPage. Charts are plain SVG: tap a year to read its values, or open the table.
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Button, Card, Skeleton } from '../../components/ui/primitives';
import { ErrorState, Notice } from '../../components/ui/states';
import { inputCls } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { api, cloudMode } from '../../lib/api';
import { errorMessage, useAuth } from '../../lib/auth';
import { useApi } from '../../lib/useApi';
import { DEFAULT_AGRI_STATS, SUBSECTORS, type AgriStats, type Subsector } from '../../data/agriStats';
import { Guard, err } from '../admin/AdminPages';

/** Series colours: checked for colour-blind separation; every value is also labelled or in the table. */
const C = { current: '#1F8352', constant: '#D08A12', value: '#1F8352', growth: '#2B84C6', neg: '#C8402F' };
const SUB_COLOR: Record<Subsector, string> = { crops: '#1F8352', livestock: '#D08A12', fisheries: '#2B84C6', forestry: '#9B59B6' };
const SUB_KEY: Record<Subsector, MessageKey> = { crops: 'stats.crops', livestock: 'stats.livestock', fisheries: 'stats.fisheries', forestry: 'stats.forestry' };

const last = <T,>(a: T[]): T | undefined => a[a.length - 1];
/** Charts show the five most recent years; the detailed data lists every year, newest first. */
const CHART_YEARS = 5;
const lastYears = <T extends { year: number }>(a: T[]) => [...a].sort((x, y) => x.year - y.year).slice(-CHART_YEARS);
const desc = <T extends { year: number }>(a: T[]) => [...a].sort((x, y) => y.year - x.year);

function useStats() {
  const auth = useAuth();
  const live = cloudMode && auth.status === 'signedIn';
  const q = useApi(() => api.stats.get(), [], live);
  if (!live) return { stats: DEFAULT_AGRI_STATS as AgriStats, failed: false, loading: false, reload: q.reload, setStats: () => undefined };
  return { stats: q.data?.stats ?? null, failed: q.failed, loading: !q.data && !q.failed, reload: q.reload, setStats: (s: AgriStats) => q.setData({ stats: s, saved: true }) };
}

/* ------------------------------------------------------------------ charts */

interface Series { key: string; label: string; color: string; values: number[] }

const W = 340, H = 190, PADL = 40, PADR = 6, PADT = 22, PADB = 22;

/** A round step near v (1, 2, 2.5 or 5 times a power of ten). */
function niceStep(v: number) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1.5 ? 1 : m <= 2.25 ? 2 : m <= 3.5 ? 2.5 : m <= 7.5 ? 5 : 10) * p;
}

/** Grouped bars with a zero baseline (negative values go below it). Tap a year to select it. */
function BarChart({ years, series, fmt, axisFmt, label }: { years: number[]; series: Series[]; fmt: (v: number) => string; axisFmt: (v: number) => string; label: string }) {
  const { n } = useI18n();
  const [sel, setSel] = useState(years.length - 1);
  const all = series.flatMap((s) => s.values);
  const hi = Math.max(0, ...all), lo = Math.min(0, ...all);
  const step = niceStep((hi - lo) / 4);
  const top = Math.ceil((hi * 1.1) / step) * step || step;
  const bottom = lo < 0 ? Math.floor((lo * 1.25) / step) * step : 0;
  const plotH = H - PADT - PADB;
  const y = (v: number) => PADT + ((top - v) / (top - bottom)) * plotH;
  const slot = (W - PADL - PADR) / Math.max(1, years.length);
  const gap = 2;
  const barW = Math.min(26, (slot * 0.72 - gap * (series.length - 1)) / series.length);
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, k) => +(bottom + k * step).toFixed(6));
  const s = Math.min(sel, years.length - 1);
  // Label every bar only when there is room; otherwise the selected year and the last one.
  const longest = Math.max(...all.map((v) => fmt(v).length));
  // Khmer digits run about 5 px each at this size; label every bar only when they fit side by side.
  const roomy = longest * (series.length > 1 ? 4.6 : 5.2) <= slot / series.length - 2;

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
        {ticks.map((tv) => (
          <g key={tv}>
            <line x1={PADL} x2={W - PADR} y1={y(tv)} y2={y(tv)} stroke="#E5E1D8" strokeWidth={tv === 0 ? 1.2 : 0.8} />
            <text x={PADL - 4} y={y(tv) + 3} textAnchor="end" fontSize="9" fill="#6B6B6B">{axisFmt(tv)}</text>
          </g>
        ))}
        {years.map((yr, i) => {
          const x0 = PADL + slot * i + (slot - (barW * series.length + gap * (series.length - 1))) / 2;
          return (
            <g key={yr} onClick={() => setSel(i)} className="cursor-pointer">
              <rect x={PADL + slot * i} y={PADT - 18} width={slot} height={plotH + 18 + PADB} fill={i === s ? '#F4F1EA' : 'transparent'} rx={6} />
              {series.map((se, j) => {
                const v = se.values[i];
                const yTop = Math.min(y(v), y(0));
                const h = Math.max(1, Math.abs(y(v) - y(0)));
                const showLabel = roomy || i === s || i === years.length - 1;
                const fill = se.key === 'growth' && v < 0 ? C.neg : se.color;
                return (
                  <g key={se.key}>
                    <rect x={x0 + j * (barW + gap)} y={yTop} width={barW} height={h} rx={3} fill={fill} opacity={i === s ? 1 : 0.85} />
                    {showLabel && (
                      <text x={x0 + j * (barW + gap) + barW / 2} y={v < 0 ? y(v) + 10 : y(v) - 3} textAnchor="middle" fontSize={series.length > 1 ? 7 : 8} fontWeight={i === s ? 700 : 500} fill="#2B2B2B">{fmt(v)}</text>
                    )}
                  </g>
                );
              })}
              <text x={PADL + slot * i + slot / 2} y={H - 6} textAnchor="middle" fontSize="9" fontWeight={i === s ? 700 : 400} fill="#4A4A4A">{n(yr, 0).replace(/[,  ]/g, '')}</text>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-cream-100 px-3 py-2 text-sm" aria-live="polite">
        <span className="font-bold">{n(years[s], 0).replace(/[,  ]/g, '')}</span>
        {series.map((se) => (
          <span key={se.key} className="flex items-center gap-1.5">
            {series.length > 1 && <span className="h-2.5 w-2.5 rounded-sm" style={{ background: se.color }} aria-hidden />}
            {series.length > 1 && <span className="text-ink-muted">{se.label}</span>}
            <span className="font-semibold">{fmt(se.values[s])}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** 100% stacked bars for the sub-sector shares, one bar per year. */
function StackedChart({ rows, label }: { rows: AgriStats['subsectors']; label: string }) {
  const { n } = useI18n();
  const [sel, setSel] = useState(rows.length - 1);
  const s = Math.min(sel, rows.length - 1);
  const plotH = H - PADT - PADB;
  const slot = (W - PADL - PADR) / Math.max(1, rows.length);
  const barW = Math.min(44, slot * 0.66);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
        {[0, 25, 50, 75, 100].map((tv) => (
          <g key={tv}>
            <line x1={PADL} x2={W - PADR} y1={PADT + plotH * (1 - tv / 100)} y2={PADT + plotH * (1 - tv / 100)} stroke="#E5E1D8" strokeWidth={0.8} />
            <text x={PADL - 4} y={PADT + plotH * (1 - tv / 100) + 3} textAnchor="end" fontSize="9" fill="#6B6B6B">{n(tv, 0)}%</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const total = SUBSECTORS.reduce((t, k) => t + Math.max(0, r[k]), 0) || 1;
          let acc = 0;
          const x = PADL + slot * i + (slot - barW) / 2;
          return (
            <g key={r.year} onClick={() => setSel(i)} className="cursor-pointer">
              <rect x={PADL + slot * i} y={PADT - 14} width={slot} height={plotH + 14 + PADB} fill={i === s ? '#F4F1EA' : 'transparent'} rx={6} />
              {SUBSECTORS.map((k) => {
                const h = (Math.max(0, r[k]) / total) * plotH;
                const yTop = PADT + plotH - acc - h;
                acc += h;
                return (
                  <g key={k}>
                    <rect x={x} y={yTop + 1} width={barW} height={Math.max(0, h - 2)} rx={2} fill={SUB_COLOR[k]} opacity={i === s ? 1 : 0.85} />
                    {h >= 13 && <text x={x + barW / 2} y={yTop + h / 2 + 3} textAnchor="middle" fontSize="8.5" fontWeight={600} fill="#fff">{n(r[k], 1)}</text>}
                  </g>
                );
              })}
              <text x={PADL + slot * i + slot / 2} y={H - 6} textAnchor="middle" fontSize="9" fontWeight={i === s ? 700 : 400} fill="#4A4A4A">{n(r.year, 0).replace(/[,  ]/g, '')}</text>
            </g>
          );
        })}
      </svg>
      <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl bg-cream-100 px-3 py-2 text-sm" aria-live="polite">
        <span className="col-span-2 font-bold">{n(rows[s].year, 0).replace(/[,  ]/g, '')}</span>
        {SUBSECTORS.map((k) => <SubLegend key={k} k={k} value={rows[s][k]} />)}
      </div>
    </div>
  );
}

function SubLegend({ k, value }: { k: Subsector; value: number }) {
  const { t, n } = useI18n();
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: SUB_COLOR[k] }} aria-hidden />
      <span className="truncate text-ink-muted">{t(SUB_KEY[k])}</span>
      <span className="ml-auto font-semibold">{n(value, 1)}%</span>
    </span>
  );
}

function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm" style={{ background: i.color }} aria-hidden />{i.label}</span>
      ))}
    </div>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-xl border border-line">
      <table className="w-full text-sm">
        <thead className="bg-cream-100"><tr>{head.map((h) => <th key={h} className="px-3 py-2 text-left font-semibold">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className={clsx('px-3 py-2', j > 0 && 'tabular-nums')}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function ChartCard({ title, unit, children, table }: { title: string; unit: string; children: React.ReactNode; table: React.ReactNode }) {
  const { t } = useI18n();
  const [showTable, setShowTable] = useState(false);
  return (
    <Card className="p-4">
      <h2 className="text-base font-bold leading-snug">{title}</h2>
      <p className="mb-3 text-xs text-ink-muted">{unit}</p>
      {children}
      <button type="button" onClick={() => setShowTable((v) => !v)} className="mt-2 text-sm font-semibold text-leaf-700" aria-expanded={showTable}>
        {showTable ? t('stats.hideTable') : t('stats.showTable')}
      </button>
      {showTable && table}
    </Card>
  );
}

/* ------------------------------------------------------------------ page */

export function StatsPage() {
  const { t, n } = useI18n();
  const auth = useAuth();
  const { stats, failed, loading, reload } = useStats();
  const yr = (v: number) => n(v, 0).replace(/[,  ]/g, '');
  const pct1 = (v: number) => `${n(v, 1, 1)}%`;
  const canEdit = cloudMode && auth.can('knowledge:manage');
  const recent = useMemo(() => stats && ({ share: lastYears(stats.share), valueAdded: lastYears(stats.valueAdded), growth: lastYears(stats.growth), subsectors: lastYears(stats.subsectors) }), [stats]);

  const kpis = useMemo(() => {
    if (!stats) return [];
    const share = last(lastYears(stats.share)), va = last(lastYears(stats.valueAdded)), g = last(lastYears(stats.growth)), sub = last(lastYears(stats.subsectors));
    return [
      share && { label: t('stats.kpiShare'), value: pct1(share.current), sub: `${yr(share.year)} · ${t('stats.currentPrice')}` },
      va && { label: t('stats.kpiValue'), value: n(va.value, 0), sub: `${yr(va.year)} · ${t('stats.unitBillion')}` },
      g && { label: t('stats.kpiGrowth'), value: pct1(g.value), sub: `${yr(g.year)} · ${t('stats.constantPrice')}` },
      sub && { label: t('stats.kpiCrops'), value: pct1(sub.crops), sub: `${yr(sub.year)} · ${t('stats.ofAgriculture')}` },
    ].filter(Boolean) as { label: string; value: string; sub: string }[];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, t]);

  return (
    <>
      <PageHeader back title={t('stats.title')} actions={canEdit ? <Link to="/admin/stats" aria-label={t('stats.edit')} className="flex h-12 w-12 items-center justify-center rounded-2xl hover:bg-cream-100"><Pencil size={20} aria-hidden /></Link> : undefined} />
      <Page className="space-y-4 pb-10 pt-5">
        {failed && <ErrorState onRetry={reload} />}
        {loading && <><Skeleton className="h-28" /><Skeleton className="h-64" /></>}
        {stats && recent && (
          <>
            <div className="grid grid-cols-2 gap-3">
              {kpis.map((k) => (
                <Card key={k.label} className="p-4">
                  <p className="text-xs font-semibold text-ink-muted">{k.label}</p>
                  <p className="mt-1 text-2xl font-bold text-leaf-800 tabular-nums">{k.value}</p>
                  <p className="text-xs text-ink-muted">{k.sub}</p>
                </Card>
              ))}
            </div>

            {stats.share.length > 0 && (
              <ChartCard title={t('stats.shareTitle')} unit={t('stats.unitPercent')}
                table={<DataTable head={[t('stats.year'), t('stats.currentPrice'), t('stats.constantPrice')]} rows={desc(stats.share).map((r) => [yr(r.year), pct1(r.current), pct1(r.constant)])} />}>
                <Legend items={[{ label: t('stats.currentPrice'), color: C.current }, { label: t('stats.constantPrice'), color: C.constant }]} />
                <BarChart label={t('stats.shareTitle')} years={recent.share.map((r) => r.year)} fmt={pct1} axisFmt={(v) => `${n(v, 0)}%`}
                  series={[{ key: 'current', label: t('stats.currentPrice'), color: C.current, values: recent.share.map((r) => r.current) },
                    { key: 'constant', label: t('stats.constantPrice'), color: C.constant, values: recent.share.map((r) => r.constant) }]} />
              </ChartCard>
            )}

            {stats.valueAdded.length > 0 && (
              <ChartCard title={t('stats.valueTitle')} unit={t('stats.unitBillion')}
                table={<DataTable head={[t('stats.year'), t('stats.unitBillion')]} rows={desc(stats.valueAdded).map((r) => [yr(r.year), n(r.value, 0)])} />}>
                <BarChart label={t('stats.valueTitle')} years={recent.valueAdded.map((r) => r.year)} fmt={(v) => n(v, 0)}
                  axisFmt={(v) => n(v, 0)}
                  series={[{ key: 'value', label: t('stats.unitBillion'), color: C.value, values: recent.valueAdded.map((r) => r.value) }]} />
              </ChartCard>
            )}

            {stats.growth.length > 0 && (
              <ChartCard title={t('stats.growthTitle')} unit={t('stats.unitPercent')}
                table={<DataTable head={[t('stats.year'), t('stats.growthCol')]} rows={desc(stats.growth).map((r) => [yr(r.year), pct1(r.value)])} />}>
                <BarChart label={t('stats.growthTitle')} years={recent.growth.map((r) => r.year)} fmt={pct1} axisFmt={(v) => `${n(v, 1)}%`}
                  series={[{ key: 'growth', label: t('stats.growthCol'), color: C.growth, values: recent.growth.map((r) => r.value) }]} />
              </ChartCard>
            )}

            {stats.subsectors.length > 0 && (
              <ChartCard title={t('stats.subTitle')} unit={t('stats.unitSub')}
                table={<DataTable head={[t('stats.year'), ...SUBSECTORS.map((k) => t(SUB_KEY[k]))]} rows={desc(stats.subsectors).map((r) => [yr(r.year), ...SUBSECTORS.map((k) => pct1(r[k]))])} />}>
                <StackedChart label={t('stats.subTitle')} rows={stats.subsectors} />
              </ChartCard>
            )}

            {stats.note && <p className="whitespace-pre-line px-1 text-xs text-ink-muted">{stats.note}</p>}
          </>
        )}
      </Page>
    </>
  );
}

/* ------------------------------------------------------------------ admin editor */

type Kind = 'share' | 'valueAdded' | 'growth' | 'subsectors';
const COLS: Record<Kind, { key: string; label: MessageKey }[]> = {
  share: [{ key: 'current', label: 'stats.currentPrice' }, { key: 'constant', label: 'stats.constantPrice' }],
  valueAdded: [{ key: 'value', label: 'stats.unitBillion' }],
  growth: [{ key: 'value', label: 'stats.growthCol' }],
  subsectors: SUBSECTORS.map((k) => ({ key: k, label: SUB_KEY[k] })),
};
const KIND_TITLE: Record<Kind, MessageKey> = { share: 'stats.shareTitle', valueAdded: 'stats.valueTitle', growth: 'stats.growthTitle', subsectors: 'stats.subTitle' };

type Draft = Record<Kind, Record<string, string>[]> & { note: string };

const toDraft = (s: AgriStats): Draft => ({
  share: s.share.map((r) => ({ year: String(r.year), current: String(r.current), constant: String(r.constant) })),
  valueAdded: s.valueAdded.map((r) => ({ year: String(r.year), value: String(r.value) })),
  growth: s.growth.map((r) => ({ year: String(r.year), value: String(r.value) })),
  subsectors: s.subsectors.map((r) => ({ year: String(r.year), crops: String(r.crops), livestock: String(r.livestock), fisheries: String(r.fisheries), forestry: String(r.forestry) })),
  note: s.note ?? '',
});

function fromDraft(d: Draft): AgriStats | null {
  const num = (v: string) => { const x = Number(v.replace(',', '.').trim()); return v.trim() !== '' && Number.isFinite(x) ? x : NaN; };
  const conv = (rows: Record<string, string>[], keys: string[]) => rows.map((r) => Object.fromEntries([['year', Math.round(num(r.year))], ...keys.map((k) => [k, num(r[k] ?? '')])]));
  const out = {
    share: conv(d.share, ['current', 'constant']), valueAdded: conv(d.valueAdded, ['value']), growth: conv(d.growth, ['value']),
    subsectors: conv(d.subsectors, [...SUBSECTORS]), note: d.note.trim(),
  };
  const bad = [out.share, out.valueAdded, out.growth, out.subsectors].some((rows) => rows.some((r) => Object.values(r).some((v) => Number.isNaN(v))));
  return bad ? null : (out as unknown as AgriStats);
}

export function AdminStatsPage() {
  const { t, lang } = useI18n();
  const { stats, failed, reload, setStats } = useStats();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const d = draft ?? (stats ? toDraft(stats) : null);

  const edit = (fn: (x: Draft) => void) => { if (!d) return; const copy = structuredClone(d); fn(copy); setDraft(copy); setSaved(false); };

  const save = async () => {
    if (!d) return;
    const body = fromDraft(d);
    if (!body) { setMsg(t('stats.badNumber')); return; }
    setBusy(true); setMsg(null);
    try { const r = await api.stats.save(body); setStats(r.stats); setDraft(null); setSaved(true); }
    catch (e) { setMsg(errorMessage(lang, e)); } finally { setBusy(false); }
  };

  return (
    <Guard perm="knowledge:manage">
      <PageHeader back title={t('stats.edit')} />
      <Page className="space-y-4 pb-10 pt-5">
        {failed && <ErrorState onRetry={reload} />}
        {!d && !failed && <Skeleton className="h-64" />}
        {d && (
          <>
            <Notice>{t('stats.editHelp')}</Notice>
            {(Object.keys(COLS) as Kind[]).map((kind) => (
              <Card key={kind} className="p-4">
                <h2 className="mb-2 font-bold">{t(KIND_TITLE[kind])}</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr>
                      <th className="px-1 pb-1 text-left text-xs font-semibold text-ink-muted">{t('stats.year')}</th>
                      {COLS[kind].map((c) => <th key={c.key} className="px-1 pb-1 text-left text-xs font-semibold text-ink-muted">{t(c.label)}</th>)}
                      <th />
                    </tr></thead>
                    <tbody>
                      {d[kind].map((row, i) => (
                        <tr key={i}>
                          {['year', ...COLS[kind].map((c) => c.key)].map((k) => (
                            <td key={k} className="px-1 py-1">
                              <input inputMode="decimal" aria-label={k === 'year' ? t('stats.year') : t(COLS[kind].find((c) => c.key === k)!.label)}
                                value={row[k] ?? ''} onChange={(e) => edit((x) => { x[kind][i][k] = e.target.value; })}
                                className={clsx(inputCls, 'min-w-[64px] px-2 py-2 text-sm')} />
                            </td>
                          ))}
                          <td className="py-1 pl-1">
                            <button type="button" aria-label={t('form.delete')} onClick={() => edit((x) => { x[kind].splice(i, 1); })} className="flex h-10 w-10 items-center justify-center rounded-xl text-alert-700 hover:bg-alert-50"><Trash2 size={18} aria-hidden /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Button variant="secondary" className="mt-2" onClick={() => edit((x) => {
                  const prev = last(x[kind]);
                  x[kind].push({ year: prev ? String(Number(prev.year) + 1) : String(new Date().getFullYear()) });
                })}><Plus size={18} aria-hidden />{t('stats.addYear')}</Button>
              </Card>
            ))}
            <Card className="p-4">
              <label htmlFor="stats-note" className="font-bold">{t('stats.note')}</label>
              <textarea id="stats-note" rows={2} maxLength={300} value={d.note} onChange={(e) => edit((x) => { x.note = e.target.value; })} className={clsx(inputCls, 'mt-2')} />
            </Card>
            {err(msg)}
            {saved && <Notice tone="info">{t('stats.saved')}</Notice>}
            <Button className="w-full" onClick={save} disabled={busy}>{t('form.save')}</Button>
          </>
        )}
      </Page>
    </Guard>
  );
}
