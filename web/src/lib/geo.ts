/** The phone's location. In the app, Android asks the farmer for permission the first time. */
export function currentPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition((p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }), reject, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 })
    : reject(new Error('no geolocation')));
}
export const inCambodia = (lat: number, lng: number) => lat >= 9 && lat <= 15.5 && lng >= 102 && lng <= 108.5;
