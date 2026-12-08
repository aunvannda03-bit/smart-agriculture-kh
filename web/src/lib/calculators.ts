// Farm calculators. Pure functions with standard unit conversions only.
// Agronomic RATES (seed, fertilizer, feed) are always entered by the farmer from a label, soil test or officer:
// the app never invents a recommended rate.

export const M2_PER_HA = 10_000;
/** 1 mm of water over 1 hectare = 10 m³ (10,000 m² × 0.001 m). */
export const M3_PER_MM_HA = 10;

const ok = (...v: (number | undefined | null)[]) => v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0);
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/* ---------- Land area ---------- */
export function rectangleArea(lengthM: number, widthM: number) {
  if (!ok(lengthM, widthM)) return null;
  const m2 = lengthM * widthM;
  return { m2: round(m2, 1), ha: round(m2 / M2_PER_HA, 4) };
}
export function triangleArea(baseM: number, heightM: number) {
  if (!ok(baseM, heightM)) return null;
  const m2 = (baseM * heightM) / 2;
  return { m2: round(m2, 1), ha: round(m2 / M2_PER_HA, 4) };
}
export const m2ToHa = (m2: number) => (ok(m2) ? round(m2 / M2_PER_HA, 4) : null);
export const haToM2 = (ha: number) => (ok(ha) ? round(ha * M2_PER_HA, 1) : null);

/* ---------- Seed ---------- */
export function seedNeeded(areaHa: number, rateKgPerHa: number, bagKg?: number) {
  if (!ok(areaHa, rateKgPerHa)) return null;
  const kg = areaHa * rateKgPerHa;
  return { kg: round(kg, 1), bags: bagKg && bagKg > 0 ? Math.ceil(kg / bagKg) : null };
}

/* ---------- Fertilizer ---------- */
/**
 * Product needed to supply a nutrient target.
 * product kg = target nutrient kg/ha × area ha ÷ (nutrient % in product ÷ 100)
 * e.g. 60 kg N/ha on 1 ha with urea (46% N) → 130.4 kg urea.
 */
export function fertilizerNeeded(areaHa: number, targetNutrientKgPerHa: number, nutrientPercent: number, bagKg = 50) {
  if (!ok(areaHa, targetNutrientKgPerHa, nutrientPercent) || nutrientPercent <= 0 || nutrientPercent > 100) return null;
  const productKg = (targetNutrientKgPerHa * areaHa) / (nutrientPercent / 100);
  return { productKg: round(productKg, 1), productKgPerHa: round(productKg / (areaHa || 1), 1), bags: bagKg > 0 ? round(productKg / bagKg, 1) : null };
}

/* ---------- Irrigation water ---------- */
/** Volume for a water depth over an area, and pump time at a given flow. */
export function irrigationVolume(areaHa: number, depthMm: number, pumpM3PerHour?: number) {
  if (!ok(areaHa, depthMm)) return null;
  const m3 = areaHa * depthMm * M3_PER_MM_HA;
  return { m3: round(m3, 1), litres: Math.round(m3 * 1000), pumpHours: pumpM3PerHour && pumpM3PerHour > 0 ? round(m3 / pumpM3PerHour, 1) : null };
}

/* ---------- Feed ---------- */
export function feedNeeded(animals: number, kgPerAnimalPerDay: number, days: number, bagKg?: number) {
  if (!ok(animals, kgPerAnimalPerDay, days)) return null;
  const kg = animals * kgPerAnimalPerDay * days;
  return { kg: round(kg, 1), bags: bagKg && bagKg > 0 ? Math.ceil(kg / bagKg) : null };
}

/* ---------- Yield, revenue, profit ---------- */
export function profitEstimate(input: { yieldKg: number; pricePerKg: number; totalCosts: number; areaHa?: number }) {
  const { yieldKg, pricePerKg, totalCosts, areaHa } = input;
  if (!ok(yieldKg, pricePerKg, totalCosts)) return null;
  const revenue = yieldKg * pricePerKg;
  const profit = revenue - totalCosts;
  return {
    revenue: round(revenue),
    profit: round(profit),
    profitPerHa: areaHa && areaHa > 0 ? round(profit / areaHa) : null,
    yieldPerHa: areaHa && areaHa > 0 ? round(yieldKg / areaHa, 1) : null,
    breakEvenPricePerKg: yieldKg > 0 ? round(totalCosts / yieldKg) : null,
    margin: revenue > 0 ? round((profit / revenue) * 100, 1) : null,
  };
}
