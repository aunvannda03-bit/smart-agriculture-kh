// Cambodia's 25 capital/provincial administrative areas (Phnom Penh capital + 24 provinces).
// This is reference geography only. Officer entries come from a verified, admin-approved source (Phase 3).
export interface Province { code: string; km: string; en: string; capital?: boolean }

export const PROVINCES: Province[] = [
  { code: 'PP', km: 'ភ្នំពេញ', en: 'Phnom Penh', capital: true },
  { code: 'BMC', km: 'បន្ទាយមានជ័យ', en: 'Banteay Meanchey' },
  { code: 'BTB', km: 'បាត់ដំបង', en: 'Battambang' },
  { code: 'KCM', km: 'កំពង់ចាម', en: 'Kampong Cham' },
  { code: 'KCH', km: 'កំពង់ឆ្នាំង', en: 'Kampong Chhnang' },
  { code: 'KSP', km: 'កំពង់ស្ពឺ', en: 'Kampong Speu' },
  { code: 'KTM', km: 'កំពង់ធំ', en: 'Kampong Thom' },
  { code: 'KPT', km: 'កំពត', en: 'Kampot' },
  { code: 'KDL', km: 'កណ្ដាល', en: 'Kandal' },
  { code: 'KEP', km: 'កែប', en: 'Kep' },
  { code: 'KKG', km: 'កោះកុង', en: 'Koh Kong' },
  { code: 'KRT', km: 'ក្រចេះ', en: 'Kratie' },
  { code: 'MDK', km: 'មណ្ឌលគិរី', en: 'Mondulkiri' },
  { code: 'OMC', km: 'ឧត្ដរមានជ័យ', en: 'Oddar Meanchey' },
  { code: 'PLN', km: 'ប៉ៃលិន', en: 'Pailin' },
  { code: 'PSH', km: 'ព្រះសីហនុ', en: 'Preah Sihanouk' },
  { code: 'PVH', km: 'ព្រះវិហារ', en: 'Preah Vihear' },
  { code: 'PVG', km: 'ព្រៃវែង', en: 'Prey Veng' },
  { code: 'PST', km: 'ពោធិ៍សាត់', en: 'Pursat' },
  { code: 'RTK', km: 'រតនគិរី', en: 'Ratanakiri' },
  { code: 'SRP', km: 'សៀមរាប', en: 'Siem Reap' },
  { code: 'STG', km: 'ស្ទឹងត្រែង', en: 'Stung Treng' },
  { code: 'SVR', km: 'ស្វាយរៀង', en: 'Svay Rieng' },
  { code: 'TKO', km: 'តាកែវ', en: 'Takeo' },
  { code: 'TBK', km: 'ត្បូងឃ្មុំ', en: 'Tbong Khmum' },
];
