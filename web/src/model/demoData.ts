// The demo scenario as the Rust importer writes it, shared by the unit tests.

import { readFileSync } from 'node:fs';
import type { AreaInfo, DemoData } from '../types';

// public/data/demo.json is written by the Rust importer (`npm test` runs it first).
export const data: DemoData = JSON.parse(readFileSync(new URL('../../public/data/demo.json', import.meta.url), 'utf8'));
export const areas: AreaInfo[] = JSON.parse(
  readFileSync(new URL('../../public/geo/powiaty.geojson', import.meta.url), 'utf8'),
).features.map((f: { properties: AreaInfo }) => f.properties);

export const at = (hhmm: string) => data.snapshots.find((s) => s.at === `2026-01-01T${hhmm}:00Z`)!;
export const all = new Set(data.sources.map((s) => s.category));
export const name = (c: string) => areas.find((a) => a.teryt === c)!.label;
