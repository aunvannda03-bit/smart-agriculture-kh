import { describe, expect, it } from 'vitest';
import { rainOutlook } from '../shared/weather';

const hour = (h: number, rainProb: number | null, precipMm: number | null = 0) => ({ time: `2026-12-16T${String(h).padStart(2, '0')}:00`, tempC: 28, rainProb, precipMm });
const day = (date: string, rainProb: number | null, rainMm: number | null = 0) => ({ date, code: 0, maxC: 32, minC: 24, rainMm, rainProb, windMaxKmh: 5 });

describe('rainOutlook', () => {
  it('finds rain in the next hours, tomorrow and over the next 3 days', () => {
    const o = rainOutlook({
      hourly: [hour(10, 10), hour(11, 20), hour(12, 70, 2), hour(13, 80)],
      daily: [day('2026-12-16', 80, 6), day('2026-12-17', 65, 4), day('2026-12-18', 10), day('2026-12-19', 30, 8), day('2026-12-20', 90, 20)],
    });
    expect(o.soon).toEqual({ time: '2026-12-16T12:00', prob: 70, mm: 2 });
    expect(o.today).toBeNull();
    expect(o.tomorrow).toMatchObject({ date: '2026-12-17', prob: 65 });
    expect(o.next3.map((d) => d.date)).toEqual(['2026-12-17', '2026-12-19']);
  });
  it('says nothing when the forecast is dry', () => {
    const o = rainOutlook({ hourly: [hour(10, 10), hour(11, 0)], daily: [day('2026-12-16', 20), day('2026-12-17', 10), day('2026-12-18', 0), day('2026-12-19', 5)] });
    expect(o).toEqual({ soon: null, today: null, tomorrow: null, next3: [] });
  });
});
