import { describe, expect, it } from 'vitest';
import { feedNeeded, fertilizerNeeded, haToM2, irrigationVolume, m2ToHa, profitEstimate, rectangleArea, seedNeeded, triangleArea } from '../lib/calculators';

describe('land area', () => {
  it('converts dimensions to square metres and hectares', () => {
    expect(rectangleArea(100, 50)).toEqual({ m2: 5000, ha: 0.5 });
    expect(triangleArea(80, 50)).toEqual({ m2: 2000, ha: 0.2 });
    expect(m2ToHa(25_000)).toBe(2.5);
    expect(haToM2(1.2)).toBe(12_000);
  });
  it('rejects negative or missing values', () => {
    expect(rectangleArea(-1, 10)).toBeNull();
    expect(rectangleArea(Number.NaN, 10)).toBeNull();
  });
});

describe('seed', () => {
  it('multiplies the entered rate by the area and rounds bags up', () => {
    expect(seedNeeded(2, 80, 25)).toEqual({ kg: 160, bags: 7 });
    expect(seedNeeded(0.5, 100)).toEqual({ kg: 50, bags: null });
  });
});

describe('fertilizer', () => {
  it('computes product from nutrient target and grade (urea 46% N example)', () => {
    const r = fertilizerNeeded(1, 60, 46)!;
    expect(r.productKg).toBe(130.4);
    expect(r.bags).toBe(2.6);
  });
  it('scales with area and rejects impossible grades', () => {
    expect(fertilizerNeeded(2.5, 30, 18)!.productKg).toBe(416.7); // DAP-type 18% N
    expect(fertilizerNeeded(1, 60, 0)).toBeNull();
    expect(fertilizerNeeded(1, 60, 120)).toBeNull();
  });
});

describe('irrigation water', () => {
  it('uses 1 mm over 1 ha = 10 m³ and computes pump time', () => {
    expect(irrigationVolume(1, 1)).toEqual({ m3: 10, litres: 10_000, pumpHours: null });
    expect(irrigationVolume(0.5, 50, 25)).toEqual({ m3: 250, litres: 250_000, pumpHours: 10 });
  });
});

describe('feed', () => {
  it('multiplies animals × daily amount × days', () => {
    expect(feedNeeded(45, 0.12, 30, 25)).toEqual({ kg: 162, bags: 7 });
  });
});

describe('profit', () => {
  it('computes revenue, profit, per-hectare figures and break-even price', () => {
    const r = profitEstimate({ yieldKg: 4200, pricePerKg: 1150, totalCosts: 2_750_000, areaHa: 1.2 })!;
    expect(r.revenue).toBe(4_830_000);
    expect(r.profit).toBe(2_080_000);
    expect(r.profitPerHa).toBe(1_733_333.33);
    expect(r.yieldPerHa).toBe(3500);
    expect(r.breakEvenPricePerKg).toBe(654.76);
    expect(r.margin).toBe(43.1);
  });
  it('reports a loss as a negative profit', () => {
    expect(profitEstimate({ yieldKg: 1000, pricePerKg: 500, totalCosts: 800_000 })!.profit).toBe(-300_000);
  });
});
