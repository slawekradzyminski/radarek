// Kinds of warnings and their names.

export const CATEGORY_LABEL: Record<string, string> = {
  meteo: 'Meteo',
  rcb: 'Komunikat RCB',
  hydro: 'Hydro',
  air: 'Jakość powietrza',
};

/** Short form after a number: "1 alert RCB", "2 alerty meteo". */
export const CATEGORY_SHORT: Record<string, string> = {
  meteo: 'meteo',
  rcb: 'RCB',
  hydro: 'hydro',
};

/** Categories planned in the README, shown as filters even without a source. */
export const KNOWN_CATEGORIES = ['meteo', 'rcb', 'hydro', 'air'];

/** "Meteo", "Meteo i Hydro" — the categories the filter lets through. */
export function filterName(categories: Set<string>): string {
  const names = KNOWN_CATEGORIES.filter((c) => categories.has(c)).map((c) => CATEGORY_LABEL[c]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} i ${names.at(-1)}` : (names[0] ?? '');
}
