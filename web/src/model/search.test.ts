import { describe, expect, it } from 'vitest';
import { areas } from './demoData';
import { normalize, searchAreas } from './search';

describe('search', () => {
  it('ignores case and Polish letters', () => {
    expect(normalize('ŁÓDŹ')).toBe('lodz');
    expect(searchAreas(areas, 'lodz')[0].label).toBe('Łódź');
  });

  it('puts the city before the county of the same stem', () => {
    const r = searchAreas(areas, 'tarnow').map((a) => a.label);
    expect(r[0]).toBe('Tarnów');
    expect(r).toContain('powiat tarnowski');
  });

  it('accepts "powiat …" and TERYT codes', () => {
    expect(searchAreas(areas, 'powiat krakowski')[0].teryt).toBe('1206');
    expect(searchAreas(areas, '1216')[0].label).toBe('powiat tarnowski');
  });

  it('keeps leading zeros of codes', () => {
    expect(searchAreas(areas, 'bolesławiec')[0].teryt).toBe('0201');
  });
});
