// Shape of public/data/demo.json, written by the Rust importer (importer/src).

export type IssuerStatus = 'active' | 'updated' | 'cancelled' | 'withdrawn';
export type AlertState = 'active' | 'cancelled' | 'expired' | 'upcoming' | 'withdrawn';
export type SourceState = 'never' | 'current' | 'stale';

export type Scope = 'county' | 'voivodeship' | 'station';

export interface Source {
  id: string;
  name: string;
  publisher: string;
  category: string;
  url: string;
  stale_after_minutes: number;
  /** What its notices are about; missing in files from before 22 December 2026, see `scopeOf`. */
  scope?: Scope;
  /** Counties where the source measures at all; missing: not limited to places. */
  counties?: string[];
}

export interface SourceStatus {
  id: string;
  state: SourceState;
  last_check: string | null;
  last_success: string | null;
  last_error: string | null;
  alert_count: number;
}

/** Both values as published; times are RFC 3339, null is "not given". */
export interface FieldChange {
  field: 'title' | 'level' | 'probability' | 'valid_from' | 'valid_until' | 'value' | 'hours' | 'comment' | 'issued_by';
  from: string | null;
  to: string | null;
}

export interface Change {
  added: string[];
  removed: string[];
  status_from: IssuerStatus | null;
  text_changed: boolean;
  /** The issuer's area description or sub-areas changed (hydro basins). */
  notes_changed?: boolean;
  fields?: FieldChange[];
}

export interface HistoryEntry {
  revision: number;
  time: string;
  /** The check that first read this version (live sources). */
  observed_at?: string;
  status: IssuerStatus;
  /** Only the day of publication is known. */
  date_only?: boolean;
  areas: string[];
  text: string;
  area_notes?: Record<string, string>;
  change: Change | null;
}

/** What one station measured (GIOŚ), as in importer/src/model.rs. */
export interface Measurement {
  station_id: number;
  station: string | null;
  lat: number | null;
  lon: number | null;
  pollutant: string;
  /** µg/m³ */
  value: number | null;
  threshold: string;
  definition: string | null;
  from: string;
  hours: number | null;
}

export interface Alert {
  key: string;
  source: string;
  event: string;
  state: AlertState;
  revision: number;
  issued_at: string;
  title: string | null;
  level: string | null;
  text: string;
  valid_from: string | null;
  valid_until: string | null;
  probability?: string | null;
  issued_by?: string | null;
  comment?: string | null;
  /** Issuer's description per area (IMGW hydro: the river basin), by code. */
  area_notes?: Record<string, string>;
  /** Issuer's codes of the river sections and basins it covers (IMGW hydro), see model/hydro.ts. */
  parts?: string[];
  measurement?: Measurement;
  /** The issuer's page about this alert, when it has its own (RCB). */
  url?: string;
  /** An announced exercise, not a threat. */
  exercise?: boolean;
  /** The issuer gave no end; `valid_until` is our rule. */
  end_assumed?: boolean;
  /** Only the day of publication is known. */
  date_only?: boolean;
  areas: string[];
  unassigned: string[];
  history: HistoryEntry[];
}

export interface AreaAlert {
  key: string;
  covers_now: boolean;
  revisions: number[];
}

export interface Snapshot {
  at: string;
  sources: SourceStatus[];
  alerts: Alert[];
  by_area: Record<string, AreaAlert[]>;
}

export interface DemoData {
  generated_by: string;
  label: string;
  default_time: string;
  clock: string[];
  sources: Source[];
  areas: Record<string, { label: string; kind: string }>;
  unassigned: { source: string; event: string; revision: number; area: string }[];
  snapshots: Snapshot[];
}

export interface AreaInfo {
  teryt: string;
  name: string;
  label: string;
  /** A commune stands for the county it lies in; only the search has them. */
  kind: 'county' | 'city' | 'commune';
  /** The county of a commune, by name. */
  within?: string;
  /** The address of a commune (model/slugs.ts). */
  slug?: string;
  lx: number;
  ly: number;
}
