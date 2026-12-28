// Agricultural statistics shown on the Statistics dashboard.
// The starting figures are the ones the owner supplied (Ministry of Planning, 2025, preliminary data).
// Admins can replace them in the app; the dashboard always shows whatever is saved.

export interface ShareRow { year: number; current: number; constant: number }
export interface ValueRow { year: number; value: number }
export interface SubsectorRow { year: number; crops: number; livestock: number; fisheries: number; forestry: number }

export interface AgriStats {
  /** Share of agriculture in GDP, % (current and constant prices). */
  share: ShareRow[];
  /** Agriculture value added, billion riel. */
  valueAdded: ValueRow[];
  /** Agriculture growth at constant prices, %. */
  growth: ValueRow[];
  /** Sub-sector shares within agriculture, % at current prices. */
  subsectors: SubsectorRow[];
  /** Optional short note under the dashboard (empty = nothing shown). */
  note?: string;
  updatedAt?: string;
}

export const SUBSECTORS = ['crops', 'livestock', 'fisheries', 'forestry'] as const;
export type Subsector = (typeof SUBSECTORS)[number];

export const DEFAULT_AGRI_STATS: AgriStats = {
  share: [
    { year: 2021, current: 16.9, constant: 16.2 },
    { year: 2022, current: 16.5, constant: 15.5 },
    { year: 2023, current: 17.1, constant: 14.9 },
    { year: 2024, current: 16.6, constant: 14.2 },
    { year: 2025, current: 16.1, constant: 13.6 },
  ],
  valueAdded: [
    { year: 2016, value: 20380 }, { year: 2017, value: 21247 }, { year: 2018, value: 22153 }, { year: 2019, value: 23001 },
    { year: 2020, value: 24282 }, { year: 2021, value: 25491 }, { year: 2022, value: 27142 }, { year: 2023, value: 29721 },
    { year: 2024, value: 31292 }, { year: 2025, value: 33149 },
  ],
  growth: [
    { year: 2016, value: 1.3 }, { year: 2017, value: 1.7 }, { year: 2018, value: 1.1 }, { year: 2019, value: -0.4 },
    { year: 2020, value: 0.6 }, { year: 2021, value: 1.5 }, { year: 2022, value: 0.6 }, { year: 2023, value: 1.1 },
    { year: 2024, value: 1.0 }, { year: 2025, value: 1.2 },
  ],
  subsectors: [
    { year: 2021, crops: 60.4, livestock: 15.6, fisheries: 19.9, forestry: 4.1 },
    { year: 2022, crops: 60.1, livestock: 15.6, fisheries: 20.2, forestry: 4.1 },
    { year: 2023, crops: 61.1, livestock: 15.5, fisheries: 19.8, forestry: 3.6 },
    { year: 2024, crops: 61.3, livestock: 15.4, fisheries: 20.0, forestry: 3.3 },
    { year: 2025, crops: 61.2, livestock: 15.5, fisheries: 20.3, forestry: 3.0 },
  ],
  note: '',
};
