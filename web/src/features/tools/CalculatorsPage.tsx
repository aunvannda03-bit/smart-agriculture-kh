import { useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calculator, Droplets, Grid2x2, Info, Sprout, TrendingUp, Wheat } from 'lucide-react';
import clsx from 'clsx';
import { Page, PageHeader } from '../../components/layout/AppShell';
import { Card } from '../../components/ui/primitives';
import { Notice } from '../../components/ui/states';
import { NumberInput, num } from '../../components/ui/form';
import { useI18n } from '../../i18n/I18nProvider';
import type { MessageKey } from '../../i18n/km';
import { feedNeeded, fertilizerNeeded, haToM2, irrigationVolume, m2ToHa, profitEstimate, rectangleArea, seedNeeded, triangleArea } from '../../lib/calculators';
import { CowIcon } from '../../components/ui/icons';

type Tab = 'area' | 'seed' | 'fert' | 'water' | 'feed' | 'profit';
const TABS: { id: Tab; key: MessageKey; icon: ReactNode }[] = [
  { id: 'area', key: 'calc.area', icon: <Grid2x2 size={20} /> },
  { id: 'seed', key: 'calc.seed', icon: <Sprout size={20} /> },
  { id: 'fert', key: 'calc.fert', icon: <Wheat size={20} /> },
  { id: 'water', key: 'calc.water', icon: <Droplets size={20} /> },
  { id: 'feed', key: 'calc.feed', icon: <CowIcon size={20} /> },
  { id: 'profit', key: 'calc.profit', icon: <TrendingUp size={20} /> },
];

/** Result panel: shows the answer large, the formula, and the warning that goes with it. */
function Result({ lines, formula, warning }: { lines: ReactNode[] | null; formula: string; warning?: string }) {
  const { t } = useI18n();
  return (
    <div className="space-y-3">
      <Card className="overflow-hidden" aria-live="polite">
        <div className="bg-leaf-800 p-5 text-white">
          <p className="text-xs font-semibold uppercase tracking-wide text-leaf-200">{t('calc.result')}</p>
          {lines ? <div className="mt-1 space-y-1">{lines}</div> : <p className="mt-1 text-leaf-100">{t('calc.enterValues')}</p>}
        </div>
        <div className="flex items-start gap-2 p-4 text-sm text-ink-soft">
          <Calculator size={16} className="mt-0.5 shrink-0 text-leaf-600" aria-hidden />
          <p><span className="font-semibold">{t('calc.formula')}: </span><span className="font-mono text-[0.85em]">{formula}</span></p>
        </div>
      </Card>
      {warning && <Notice tone="warning">{warning}</Notice>}
    </div>
  );
}
const Big = ({ children }: { children: ReactNode }) => <p className="text-3xl font-bold leading-tight">{children}</p>;
const Small = ({ children }: { children: ReactNode }) => <p className="text-leaf-100">{children}</p>;

function AreaCalc() {
  const { t, n } = useI18n();
  const [shape, setShape] = useState<'rect' | 'tri' | 'convert'>('rect');
  const [a, setA] = useState(''); const [b, setB] = useState('');
  const [m2, setM2] = useState(''); const [ha, setHa] = useState('');
  const r = shape === 'rect' ? rectangleArea(num(a), num(b)) : shape === 'tri' ? triangleArea(num(a), num(b)) : null;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap gap-2" role="radiogroup">
          {(['rect', 'tri', 'convert'] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={shape === s} onClick={() => setShape(s)}
              className={clsx('min-h-[44px] rounded-full border px-4 text-sm font-semibold', shape === s ? 'border-leaf-600 bg-leaf-600 text-white' : 'border-line bg-white text-ink-soft')}>
              {t(`calc.${s}` as MessageKey)}
            </button>
          ))}
        </div>
        {shape !== 'convert' ? (
          <>
            <NumberInput label={t(shape === 'rect' ? 'calc.length' : 'calc.base')} value={a} onChange={setA} placeholder="100" />
            <NumberInput label={t(shape === 'rect' ? 'calc.width' : 'calc.height')} value={b} onChange={setB} placeholder="50" />
            <p className="text-xs text-ink-muted">{t('calc.areaNote')}</p>
          </>
        ) : (
          <>
            <NumberInput label={t('calc.areaM2')} value={m2} onChange={(v) => { setM2(v); const h = m2ToHa(num(v)); setHa(h == null ? '' : String(h)); }} placeholder="25000" />
            <NumberInput label={t('calc.areaHa')} value={ha} onChange={(v) => { setHa(v); const m = haToM2(num(v)); setM2(m == null ? '' : String(m)); }} placeholder="2.5" />
          </>
        )}
      </Card>
      <Result
        formula={shape === 'rect' ? 'm² = length × width;  ha = m² ÷ 10,000' : shape === 'tri' ? 'm² = base × height ÷ 2;  ha = m² ÷ 10,000' : '1 ha = 10,000 m²'}
        lines={shape === 'convert'
          ? (m2 && ha ? [<Big key="h">{n(num(ha), 4)} {t('calc.ha')}</Big>, <Small key="m">{n(num(m2), 1)} {t('calc.m2')}</Small>] : null)
          : r && [<Big key="h">{n(r.ha, 4)} {t('calc.ha')}</Big>, <Small key="m">{n(r.m2, 1)} {t('calc.m2')}</Small>]}
      />
    </div>
  );
}

function SeedCalc() {
  const { t } = useI18n();
  const [area, setArea] = useState(''); const [rate, setRate] = useState(''); const [bag, setBag] = useState('');
  const r = seedNeeded(num(area), num(rate), num(bag) || undefined);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="space-y-4 p-5">
        <NumberInput label={t('calc.areaHa')} value={area} onChange={setArea} placeholder="1.5" />
        <NumberInput label={t('calc.seedRate')} value={rate} onChange={setRate} help={t('calc.seedWarn')} />
        <NumberInput label={t('calc.bagKg')} optional value={bag} onChange={setBag} placeholder="25" />
      </Card>
      <Result formula="seed kg = area (ha) × rate (kg/ha)" warning={t('calc.seedWarn')}
        lines={r && [<Big key="k">{t('calc.kgNeeded', { n: r.kg })}</Big>, r.bags != null && <Small key="b">{t('calc.bags', { n: r.bags })}</Small>]} />
    </div>
  );
}

function FertCalc() {
  const { t, n } = useI18n();
  const [area, setArea] = useState(''); const [target, setTarget] = useState(''); const [pct, setPct] = useState('');
  const r = fertilizerNeeded(num(area), num(target), num(pct));
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="space-y-4 p-5">
        <NumberInput label={t('calc.areaHa')} value={area} onChange={setArea} placeholder="1" />
        <NumberInput label={t('calc.target')} value={target} onChange={setTarget} help={t('calc.targetHelp')} />
        <NumberInput label={t('calc.percent')} value={pct} onChange={setPct} help={t('calc.percentHelp')} placeholder="46" />
      </Card>
      <Result formula="product kg = target (kg/ha) × area (ha) ÷ (nutrient % ÷ 100)" warning={t('calc.fertWarn')}
        lines={r && [<Big key="k">{t('calc.productKg', { n: r.productKg })}</Big>, r.bags != null && <Small key="b">{t('calc.bags50', { n: r.bags })}</Small>, <Small key="h">{n(r.productKgPerHa)} kg/ha</Small>]} />
    </div>
  );
}

function WaterCalc() {
  const { t } = useI18n();
  const [area, setArea] = useState(''); const [depth, setDepth] = useState(''); const [pump, setPump] = useState('');
  const r = irrigationVolume(num(area), num(depth), num(pump) || undefined);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="space-y-4 p-5">
        <NumberInput label={t('calc.areaHa')} value={area} onChange={setArea} placeholder="0.5" />
        <NumberInput label={t('calc.depth')} value={depth} onChange={setDepth} placeholder="50" />
        <NumberInput label={t('calc.pump')} optional value={pump} onChange={setPump} placeholder="25" />
      </Card>
      <Result formula="m³ = area (ha) × depth (mm) × 10;  hours = m³ ÷ pump flow (m³/h)" warning={t('calc.waterWarn')}
        lines={r && [<Big key="m">{t('calc.m3', { n: r.m3 })}</Big>, <Small key="l">{t('calc.litres', { n: r.litres })}</Small>, r.pumpHours != null && <Small key="p">{t('calc.pumpHours', { n: r.pumpHours })}</Small>]} />
    </div>
  );
}

function FeedCalc() {
  const { t } = useI18n();
  const [animals, setAnimals] = useState(''); const [perDay, setPerDay] = useState(''); const [days, setDays] = useState('30'); const [bag, setBag] = useState('');
  const r = feedNeeded(num(animals), num(perDay), num(days), num(bag) || undefined);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="space-y-4 p-5">
        <NumberInput label={t('calc.animals')} value={animals} onChange={setAnimals} placeholder="45" />
        <NumberInput label={t('calc.perDay')} value={perDay} onChange={setPerDay} help={t('calc.feedWarn')} />
        <NumberInput label={t('calc.days')} value={days} onChange={setDays} />
        <NumberInput label={t('calc.bagKg')} optional value={bag} onChange={setBag} placeholder="25" />
      </Card>
      <Result formula="kg = animals × kg per animal per day × days" warning={t('calc.feedWarn')}
        lines={r && [<Big key="k">{t('calc.kgNeeded', { n: r.kg })}</Big>, r.bags != null && <Small key="b">{t('calc.bags', { n: r.bags })}</Small>]} />
    </div>
  );
}

function ProfitCalc() {
  const { t, n } = useI18n();
  const [yieldKg, setYield] = useState(''); const [price, setPrice] = useState(''); const [costs, setCosts] = useState(''); const [area, setArea] = useState('');
  const r = profitEstimate({ yieldKg: num(yieldKg), pricePerKg: num(price), totalCosts: num(costs), areaHa: num(area) || undefined });
  const riel = (v: number) => `${n(v, 0)} ៛`;
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card className="space-y-4 p-5">
        <NumberInput label={t('calc.yieldKg')} value={yieldKg} onChange={setYield} placeholder="4200" />
        <NumberInput label={t('calc.price')} value={price} onChange={setPrice} placeholder="1150" />
        <NumberInput label={t('calc.costs')} value={costs} onChange={setCosts} placeholder="2750000" />
        <NumberInput label={t('calc.areaHa')} optional value={area} onChange={setArea} placeholder="1.2" />
      </Card>
      <Result formula="profit = harvest × price − costs;  break-even = costs ÷ harvest" warning={t('calc.profitNote')}
        lines={r && [
          <p key="l" className="text-sm text-leaf-100">{r.profit >= 0 ? t('fin.profit') : t('fin.loss')}</p>,
          <Big key="p">{riel(r.profit)}</Big>,
          <Small key="r">{t('calc.revenue')}: {riel(r.revenue)}{r.margin != null ? ` · ${t('calc.margin')} ${n(r.margin)}%` : ''}</Small>,
          r.breakEvenPricePerKg != null && <Small key="b">{t('calc.breakEven')}: {n(r.breakEvenPricePerKg, 0)} ៛/kg</Small>,
          r.profitPerHa != null && <Small key="h">{t('calc.perHa')}: {riel(r.profitPerHa)} · {t('calc.yieldPerHa')}: {n(r.yieldPerHa!, 0)} kg</Small>,
        ]} />
    </div>
  );
}

export function CalculatorsPage() {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find((x) => x.id === params.get('c'))?.id ?? 'area') as Tab;
  return (
    <>
      <PageHeader back title={t('mod.calc')} subtitle={t('mod.calc.desc')} />
      <Page wide className="space-y-5 pt-5">
        <div role="tablist" aria-label={t('mod.calc')} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-none sm:mx-0 sm:px-0">
          {TABS.map((x) => (
            <button key={x.id} role="tab" type="button" aria-selected={tab === x.id} onClick={() => setParams({ c: x.id }, { replace: true })}
              className={clsx('flex min-h-[48px] shrink-0 items-center gap-2 rounded-2xl border px-4 font-semibold transition-colors',
                tab === x.id ? 'border-leaf-700 bg-leaf-700 text-white' : 'border-line bg-white text-ink-soft hover:border-leaf-300')}>
              <span aria-hidden>{x.icon}</span>{t(x.key)}
            </button>
          ))}
        </div>
        {tab === 'area' && <AreaCalc />}
        {tab === 'seed' && <SeedCalc />}
        {tab === 'fert' && <FertCalc />}
        {tab === 'water' && <WaterCalc />}
        {tab === 'feed' && <FeedCalc />}
        {tab === 'profit' && <ProfitCalc />}
        <p className="flex items-start gap-2 text-xs text-ink-faint"><Info size={14} className="mt-0.5 shrink-0" aria-hidden />{t('calc.areaNote')}</p>
      </Page>
    </>
  );
}
