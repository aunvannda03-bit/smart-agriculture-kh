// Approximate location of each provincial capital (latitude, longitude). Used to place a report on the
// map when the farmer did not share GPS, and to centre the map on a province. Reference geography only.
export const PROVINCE_CENTRES: Record<string, [number, number]> = {
  PP: [11.5564, 104.9282], BMC: [13.5859, 102.9737], BTB: [13.0957, 103.2022], KCM: [11.9934, 105.4635],
  KCH: [12.2505, 104.6666], KSP: [11.4533, 104.5209], KTM: [12.7111, 104.8887], KPT: [10.6104, 104.1815],
  KDL: [11.4833, 104.95], KEP: [10.4829, 104.3167], KKG: [11.6153, 102.9838], KRT: [12.4881, 106.0188],
  MDK: [12.4558, 107.1881], OMC: [14.1818, 103.5176], PLN: [12.8489, 102.6093], PSH: [10.6253, 103.5234],
  PVH: [13.8077, 104.9806], PVG: [11.4868, 105.3253], PST: [12.5388, 103.9192], RTK: [13.7394, 106.9873],
  SRP: [13.3633, 103.8564], STG: [13.5259, 105.9683], SVR: [11.0878, 105.7993], TKO: [10.9908, 104.785],
  TBK: [11.9124, 105.6539],
};

/** The nearest provincial capital to a point: a sensible default province after "use my location". */
export function nearestProvince(lat: number, lng: number): string {
  let best = 'PP', bestD = Infinity;
  for (const [code, [a, b]] of Object.entries(PROVINCE_CENTRES)) {
    const d = (a - lat) ** 2 + ((b - lng) * Math.cos((lat * Math.PI) / 180)) ** 2;
    if (d < bestD) { bestD = d; best = code; }
  }
  return best;
}
