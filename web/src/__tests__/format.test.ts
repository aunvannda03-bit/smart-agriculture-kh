import { describe, expect, it } from 'vitest';
import { dayPart, formatLongDate, formatNumber, toKhmerDigits } from '../lib/format';

describe('Khmer number & date formatting', () => {
  it('converts ASCII digits to Khmer numerals', () => {
    expect(toKhmerDigits('2026')).toBe('២០២៦');
    expect(toKhmerDigits('07:30')).toBe('០៧:៣០');
  });
  it('formats numbers with grouping per language', () => {
    expect(formatNumber(18000, 'en')).toBe('18,000');
    expect(formatNumber(18000, 'km')).toBe('១៨,០០០');
    expect(formatNumber(2.6, 'km')).toBe('២.៦');
  });
  it('formats long dates in Khmer and English', () => {
    const d = new Date(2026, 11, 7); // Monday 7 Dec 2026
    expect(formatLongDate(d, 'km')).toBe('ថ្ងៃច័ន្ទ ទី៧ ខែធ្នូ ឆ្នាំ២០២៦');
    expect(formatLongDate(d, 'en')).toContain('December 2026');
  });
  it('picks the right greeting period', () => {
    expect(dayPart(new Date(2026, 0, 1, 6))).toBe('morning');
    expect(dayPart(new Date(2026, 0, 1, 13))).toBe('afternoon');
    expect(dayPart(new Date(2026, 0, 1, 19))).toBe('evening');
  });
});
