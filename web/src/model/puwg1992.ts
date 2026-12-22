// EPSG:2180 (PUWG 1992), the grid of Polish state maps: transverse Mercator
// on GRS 80 around 19° E, by Krüger's series. Accurate to well under a metre
// in Poland, checked against the coordinates GUGiK gives for the same address.

const RAD = Math.PI / 180;
const F = 1 / 298.257222101;
const N = F / (2 - F);
const A = (6_378_137 / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const E = Math.sqrt(F * (2 - F));
const K0 = 0.9993;
const X0 = 500_000;
const Y0 = -5_300_000;
const LON0 = 19;
const ALPHA = [N / 2 - (2 * N ** 2) / 3 + (5 * N ** 3) / 16, (13 * N ** 2) / 48 - (3 * N ** 3) / 5, (61 * N ** 3) / 240];
const BETA = [N / 2 - (2 * N ** 2) / 3 + (37 * N ** 3) / 96, N ** 2 / 48 + N ** 3 / 15, (17 * N ** 3) / 480];
const DELTA = [2 * N - (2 * N ** 2) / 3 - 2 * N ** 3, (7 * N ** 2) / 3 - (8 * N ** 3) / 5, (56 * N ** 3) / 15];

/** Degrees to metres: x to the east, y to the north. */
export function toGrid(lat: number, lon: number): { x: number; y: number } {
  const s = Math.sin(lat * RAD);
  const l = (lon - LON0) * RAD;
  const t = Math.sinh(Math.atanh(s) - E * Math.atanh(E * s));
  const xi = Math.atan2(t, Math.cos(l));
  const eta = Math.atanh(Math.sin(l) / Math.hypot(1, t));
  const x = ALPHA.reduce((sum, a, i) => sum + a * Math.cos(2 * (i + 1) * xi) * Math.sinh(2 * (i + 1) * eta), eta);
  const y = ALPHA.reduce((sum, a, i) => sum + a * Math.sin(2 * (i + 1) * xi) * Math.cosh(2 * (i + 1) * eta), xi);
  return { x: X0 + K0 * A * x, y: Y0 + K0 * A * y };
}

export function fromGrid(x: number, y: number): { lat: number; lon: number } {
  const xi = (y - Y0) / (K0 * A);
  const eta = (x - X0) / (K0 * A);
  const xi1 = BETA.reduce((sum, b, i) => sum - b * Math.sin(2 * (i + 1) * xi) * Math.cosh(2 * (i + 1) * eta), xi);
  const eta1 = BETA.reduce((sum, b, i) => sum - b * Math.cos(2 * (i + 1) * xi) * Math.sinh(2 * (i + 1) * eta), eta);
  const chi = Math.asin(Math.sin(xi1) / Math.cosh(eta1));
  const lat = DELTA.reduce((sum, d, i) => sum + d * Math.sin(2 * (i + 1) * chi), chi);
  return { lat: lat / RAD, lon: LON0 + Math.atan2(Math.sinh(eta1), Math.cos(xi1)) / RAD };
}
