// The position of the device, asked for only after a tap on the button.

import { inPoland } from './address';
import type { Spot } from './shelters';

export type PositionProblem = 'denied' | 'unavailable' | 'abroad';
export type Position = (Spot & { accuracy: number }) | PositionProblem;

const DENIED = 1;
const once = (options: PositionOptions) => new Promise<GeolocationPosition>((done, fail) => navigator.geolocation.getCurrentPosition(done, fail, options));

/** Exact first, since the nearest points may be 100 m apart; indoors a rough one is still of use. */
export async function devicePosition(): Promise<Position> {
  let found: GeolocationPosition;
  try {
    found = await once({ enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 }).catch((err: GeolocationPositionError) => {
      if (err.code === DENIED) throw err;
      return once({ enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 });
    });
  } catch (err) {
    return (err as GeolocationPositionError).code === DENIED ? 'denied' : 'unavailable';
  }
  const { latitude: lat, longitude: lon, accuracy } = found.coords;
  return inPoland({ lat, lon }) ? { lat, lon, accuracy } : 'abroad';
}
