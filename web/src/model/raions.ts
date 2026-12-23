/**
 * The raions of the three Ukrainian oblasts next to Poland, by the id used in
 * alerts.in.ua. `source` is the name there and in OCHA's boundaries. The API's
 * `location_oblast_uid` repeats the raion's own id, so the oblast is kept here.
 */
export interface Raion {
  uid: string;
  oblast: string;
  /** "rejon kowelski" */
  name: string;
  source: string;
}

export const OBLASTS: Record<string, { name: string; source: string }> = {
  '8': { name: 'obwód wołyński', source: 'Волинська область' },
  '27': { name: 'obwód lwowski', source: 'Львівська область' },
  '11': { name: 'obwód zakarpacki', source: 'Закарпатська область' },
};

const of = (oblast: string, rows: [string, string, string][]): Raion[] => rows.map(([uid, name, source]) => ({ uid, oblast, name: `rejon ${name}`, source: `${source} район` }));

export const RAIONS: Raion[] = [
  ...of('8', [
    ['38', 'włodzimierski', 'Володимирський'],
    ['39', 'łucki', 'Луцький'],
    ['40', 'kowelski', 'Ковельський'],
    ['41', 'kamień-koszyrski', 'Камінь-Каширський'],
  ]),
  ...of('27', [
    ['88', 'samborski', 'Самбірський'],
    ['89', 'stryjski', 'Стрийський'],
    ['90', 'lwowski', 'Львівський'],
    ['91', 'drohobycki', 'Дрогобицький'],
    ['92', 'szeptycki', 'Шептицький'],
    ['93', 'jaworowski', 'Яворівський'],
    ['94', 'złoczowski', 'Золочівський'],
  ]),
  ...of('11', [
    ['61', 'berehowski', 'Берегівський'],
    ['62', 'chuściański', 'Хустський'],
    ['63', 'rachowski', 'Рахівський'],
    ['64', 'tiaczowski', 'Тячівський'],
    ['65', 'mukaczewski', 'Мукачівський'],
    ['66', 'użhorodzki', 'Ужгородський'],
  ]),
];
