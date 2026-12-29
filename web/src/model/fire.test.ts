import { describe, expect, it } from 'vitest';
import { countryFireText, countyFire, countyFireText, fireNow, inSeason, type FireCode, type FireFile, type FireAreas } from './fire';

const summer = new Date('2027-07-10T12:00:00Z');
const winter = new Date('2026-12-28T12:00:00Z');
const file = (codes: FireCode[], at = '2027-07-10T11:00:00Z', read = summer): FireFile => ({ last_check: read.toISOString(), last_success: read.toISOString(), last_error: null, zones: codes.map((code, i) => ({ zone: `s_${i}`, code, at })) });
const geo: FireAreas = { features: [['1465'], ['1465', '1408'], ['1261']].map((counties, i) => ({ properties: { zone: `s_${i}`, counties } })) };
const text = (codes: FireCode[], county: string) => countyFireText(countyFire(fireNow(file(codes), summer), geo, county));

describe('danger of forest fires', () => {
  it('is over in winter, but only when it was read', () => {
    expect(fireNow(file([-2, 0], '2026-10-22T11:00:00Z', winter), winter).state).toBe('off');
    expect(fireNow(file([-2], '2026-10-22T11:00:00Z', new Date('2026-12-20T12:00:00Z')), winter).state).toBe('unknown');
    expect(fireNow(null, winter).state).toBe('unknown');
  });

  it('the season is from 1 March to 30 September in Poland', () => {
    const days = ['2027-02-28T22:59:00Z', '2027-02-28T23:00:00Z', '2027-09-30T21:59:00Z', '2027-09-30T22:00:00Z'];
    expect(days.map((d) => inSeason(new Date(d)))).toEqual([false, true, true, false]);
  });

  it('shows a degree set outside the usual season', () => {
    expect(fireNow(file([2], '2026-12-28T08:00:00Z', winter), winter).state).toBe('fresh');
  });

  it('old degrees and zones without data are unknown in the season, never "no danger"', () => {
    expect(fireNow(file([3, 0], '2027-07-09T07:00:00Z'), summer)).toMatchObject({ state: 'unknown', at: null });
    expect(fireNow(file([-2, -1]), summer).state).toBe('unknown');
  });

  it('names the highest degree of a county and says when it is only in a part', () => {
    expect(text([3, 3, 1], '1465')).toBe('zagrożenie duże');
    expect(text([1, 3, 1], '1465')).toBe('zagrożenie duże w części powiatu');
    expect(text([-2, 2, 1], '1465')).toBe('zagrożenie średnie w części powiatu');
    expect(text([3, 3, -1], '1261')).toBe('teren bez prognozy');
    // One part without a forecast, the other only without news.
    expect(text([-1, -2, 1], '1465')).toBe('brak aktualnych danych');
    expect(text([3, 3, -2], '1261')).toBe('brak aktualnych danych');
  });

  it('names the highest degree of the country', () => {
    expect(countryFireText(fireNow(file([3, 1, 3]), summer))).toBe('zagrożenie duże w 2 strefach');
    expect(countryFireText(fireNow(file([0, -2]), summer))).toBe('brak zagrożenia');
  });
});
