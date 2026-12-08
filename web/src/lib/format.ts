export type Lang = 'km' | 'en';

const KHMER_DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];

/** Convert ASCII digits in a string to Khmer numerals. */
export function toKhmerDigits(input: string): string {
  return input.replace(/[0-9]/g, (d) => KHMER_DIGITS[Number(d)]);
}

/** Format a number with grouping; Khmer UI shows Khmer numerals. */
export function formatNumber(value: number, lang: Lang, maxFractionDigits = 1, minFractionDigits = 0): string {
  const s = new Intl.NumberFormat('en-US', { maximumFractionDigits: maxFractionDigits, minimumFractionDigits: minFractionDigits }).format(value);
  return lang === 'km' ? toKhmerDigits(s) : s;
}

const KM_DAYS = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];
const KM_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];

/** e.g. "ថ្ងៃច័ន្ទ ទី៧ ខែធ្នូ ឆ្នាំ២០២៦" / "Monday, 7 December 2026" */
export function formatLongDate(date: Date, lang: Lang): string {
  if (lang === 'en') {
    return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  }
  const d = toKhmerDigits(String(date.getDate()));
  const y = toKhmerDigits(String(date.getFullYear()));
  return `ថ្ងៃ${KM_DAYS[date.getDay()]} ទី${d} ខែ${KM_MONTHS[date.getMonth()]} ឆ្នាំ${y}`;
}

/** "05 ឧសភា ២០២៦" / "05 May 2026": for cards and lists. */
export function formatShortDate(date: Date, lang: Lang): string {
  if (lang === 'en') return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  return `${toKhmerDigits(String(date.getDate()).padStart(2, '0'))} ${KM_MONTHS[date.getMonth()]} ${toKhmerDigits(String(date.getFullYear()))}`;
}

/** "05/12/2026" in the right numerals: for narrow cards. */
export function formatNumericDate(date: Date, lang: Lang): string {
  const s = `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`;
  return lang === 'km' ? toKhmerDigits(s) : s;
}

/** "07:30" in the right numerals. */
export function formatTime(hhmm: string, lang: Lang): string {
  return lang === 'km' ? toKhmerDigits(hhmm) : hhmm;
}

export type DayPart = 'morning' | 'afternoon' | 'evening';
export function dayPart(date: Date): DayPart {
  const h = date.getHours();
  if (h < 12) return 'morning';
  if (h < 17) return 'afternoon';
  return 'evening';
}
