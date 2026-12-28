// Soil-test interpretation limited to what has a standard, method-independent basis:
//  - pH reaction classes (USDA Soil Survey, 1:1 water method)
//  - salinity from EC of a saturated-paste extract (ECe): saline above 4 dS/m, preferably below 2
// N, P, K and organic matter depend on the lab's method and the crop, so they are shown as the lab wrote
// them and the farmer is pointed to the lab or an officer. Nothing crop-specific is invented here.

export type PhClass =
  | 'extremely_acid' | 'very_strongly_acid' | 'strongly_acid' | 'moderately_acid' | 'slightly_acid'
  | 'neutral' | 'slightly_alkaline' | 'moderately_alkaline' | 'strongly_alkaline' | 'very_strongly_alkaline';

export function phClass(ph: number | null | undefined): PhClass | null {
  if (ph == null || !Number.isFinite(ph) || ph < 0 || ph > 14) return null;
  if (ph < 4.5) return 'extremely_acid';
  if (ph < 5.05) return 'very_strongly_acid';
  if (ph < 5.55) return 'strongly_acid';
  if (ph < 6.05) return 'moderately_acid';
  if (ph < 6.55) return 'slightly_acid';
  if (ph < 7.35) return 'neutral';
  if (ph < 7.85) return 'slightly_alkaline';
  if (ph < 8.45) return 'moderately_alkaline';
  if (ph < 9.05) return 'strongly_alkaline';
  return 'very_strongly_alkaline';
}

export type EcClass = 'non_saline' | 'slightly_elevated' | 'saline';
/** Only for saturated-paste EC; other extraction ratios are not comparable and are not classified. */
export function ecClass(ec: number | null | undefined, method: string | null | undefined): EcClass | null {
  if (ec == null || !Number.isFinite(ec) || ec < 0 || method !== 'saturated_paste') return null;
  if (ec < 2) return 'non_saline';
  if (ec <= 4) return 'slightly_elevated';
  return 'saline';
}

export function interpretSoil(t: { ph: number | null; ecDsM: number | null; ecMethod: string | null }) {
  const pc = phClass(t.ph);
  return {
    phClass: pc,
    // Below pH 5.5, calcium, magnesium and phosphorus are generally less available.
    lowNutrientAvailability: pc === 'extremely_acid' || pc === 'very_strongly_acid' || pc === 'strongly_acid',
    ecClass: ecClass(t.ecDsM, t.ecMethod),
    ecNotClassified: t.ecDsM != null && t.ecMethod !== 'saturated_paste',
  };
}
