// ⚠️ DEMO DATA — every record here is illustrative and is labeled "Demo data" in the UI.
// Nothing here is a real farmer, a real forecast, a real price or an expert-reviewed recommendation.
// Phase 2 replaces the farm profile with the signed-in farmer's consented data from the API.
import type { MessageKey } from '../i18n/km';

export const DEMO = true as const;

export const demoFarmer = {
  isDemo: DEMO,
  name: { km: 'សុខ ដារ៉ា', en: 'Sok Dara' },
  initials: { km: 'ដ', en: 'SD' },
  province: { km: 'ខេត្តតាកែវ', en: 'Takeo' },
  district: { km: 'ស្រុកបាទី', en: 'Bati district' },
  landHa: 2.6,
  plots: 3,
};

export type CropStatus = 'good' | 'watch' | 'alert';

export interface DemoCrop {
  id: string; nameKey: MessageKey; stageKey: MessageKey; areaHa: number;
  daysSincePlanting: number; cycleDays: number; status: CropStatus; tone: 'green' | 'amber';
}
export const demoCrops: DemoCrop[] = [
  { id: 'c1', nameKey: 'crop.rice', stageKey: 'stage.tillering', areaHa: 2, daysSincePlanting: 35, cycleDays: 105, status: 'watch', tone: 'green' },
  { id: 'c2', nameKey: 'crop.cucumber', stageKey: 'stage.flowering', areaHa: 0.3, daysSincePlanting: 28, cycleDays: 50, status: 'good', tone: 'green' },
  { id: 'c3', nameKey: 'crop.mango', stageKey: 'stage.fruiting', areaHa: 0.3, daysSincePlanting: 0, cycleDays: 0, status: 'good', tone: 'amber' },
];

export interface DemoAnimal { id: string; nameKey: MessageKey; count: number; unit: 'heads' | 'ponds'; status: CropStatus; kind: 'chicken' | 'cattle' | 'fish'; lastCheckDays: number }
export const demoAnimals: DemoAnimal[] = [
  { id: 'a1', nameKey: 'animal.chicken', count: 45, unit: 'heads', status: 'good', kind: 'chicken', lastCheckDays: 1 },
  { id: 'a2', nameKey: 'animal.cattle', count: 3, unit: 'heads', status: 'good', kind: 'cattle', lastCheckDays: 3 },
  { id: 'a3', nameKey: 'animal.tilapia', count: 1, unit: 'ponds', status: 'watch', kind: 'fish', lastCheckDays: 6 },
];

export interface FarmTask { id: string; labelKey?: MessageKey; label?: string; time?: string; date?: string; recurrence?: 'none' | 'daily' | 'weekly'; done: boolean; category: 'crop' | 'livestock' | 'water' | 'fish' | 'custom' }
export const demoTasks: FarmTask[] = [
  { id: 't1', labelKey: 'task.water', time: '07:00', done: true, category: 'water' },
  { id: 't2', labelKey: 'task.feed', time: '07:30', done: true, category: 'livestock' },
  { id: 't3', labelKey: 'task.scout', time: '16:00', done: false, category: 'crop' },
  { id: 't4', labelKey: 'task.pond', time: '17:00', done: false, category: 'fish' },
];

/** Example weather values to demonstrate layout only. Real data requires a configured provider (Phase 3). */
export const demoWeather = {
  isDemo: DEMO,
  tempC: 31, feelsC: 34, humidity: 62, rainChance: 10, windKmh: 12, uv: 8,
  hourly: [
    { time: '09:00', t: 28, rain: 0 }, { time: '12:00', t: 31, rain: 5 }, { time: '15:00', t: 32, rain: 10 },
    { time: '18:00', t: 29, rain: 10 }, { time: '21:00', t: 26, rain: 5 },
  ],
  adviceKey: 'weather.sunny' as MessageKey,
  advice: {
    km: 'ធ្វើការងារស្រែនៅពេលព្រឹក ឬល្ងាច ហើយផឹកទឹកឱ្យបានច្រើន។',
    en: 'Do field work in the morning or late afternoon, and drink plenty of water.',
  },
};

export interface DemoTip { id: string; titleKey: MessageKey; bodyKey: MessageKey; catKey: MessageKey; tone: 'green' | 'red' | 'amber' }
export const demoTips: DemoTip[] = [
  { id: 'bph', titleKey: 'tip.bph.title', bodyKey: 'tip.bph.body', catKey: 'tipcat.crops', tone: 'green' },
  { id: 'safety', titleKey: 'tip.safety.title', bodyKey: 'tip.safety.body', catKey: 'tipcat.safety', tone: 'red' },
  { id: 'bio', titleKey: 'tip.bio.title', bodyKey: 'tip.bio.body', catKey: 'tipcat.livestock', tone: 'amber' },
];

/** SAMPLE prices: illustrative only, labeled "Sample data" in the UI. Never use for trading. */
export interface SamplePrice { id: string; nameKey: MessageKey; group: 'grains' | 'veg' | 'animals'; riel: number; unit: 'kg' | 'head'; change: number }
export const samplePrices: SamplePrice[] = [
  { id: 'p1', nameKey: 'prod.paddy', group: 'grains', riel: 1150, unit: 'kg', change: 2.1 },
  { id: 'p2', nameKey: 'prod.maize', group: 'grains', riel: 900, unit: 'kg', change: -1.4 },
  { id: 'p3', nameKey: 'prod.cassava', group: 'grains', riel: 300, unit: 'kg', change: 0 },
  { id: 'p4', nameKey: 'prod.cucumber', group: 'veg', riel: 2500, unit: 'kg', change: 4.2 },
  { id: 'p5', nameKey: 'prod.mango', group: 'veg', riel: 3000, unit: 'kg', change: -2.5 },
  { id: 'p6', nameKey: 'prod.chicken', group: 'animals', riel: 18000, unit: 'kg', change: 1.0 },
  { id: 'p7', nameKey: 'prod.tilapia', group: 'animals', riel: 8000, unit: 'kg', change: 0.5 },
  { id: 'p8', nameKey: 'prod.pig', group: 'animals', riel: 9500, unit: 'kg', change: -0.8 },
];
