/**
 * The regions of Ukraine and the raions of the three Ukrainian oblasts next to Poland, by the id used in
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

export interface Region {
  uid: string;
  name: string;
  source: string;
  /** How many raions it has; when each has its own alarm, the whole region is under one. */
  raions: number;
}

/** All of Ukraine: the oblasts, Crimea and the two cities apart from them, by the same ids. */
export const REGIONS: Region[] = (
  [
    ['3', 'obwód chmielnicki', 'Хмельницька область', 3],
    ['4', 'obwód winnicki', 'Вінницька область', 6],
    ['5', 'obwód rówieński', 'Рівненська область', 4],
    ['8', 'obwód wołyński', 'Волинська область', 4],
    ['9', 'obwód dniepropetrowski', 'Дніпропетровська область', 7],
    ['10', 'obwód żytomierski', 'Житомирська область', 4],
    ['11', 'obwód zakarpacki', 'Закарпатська область', 6],
    ['12', 'obwód zaporoski', 'Запорізька область', 5],
    ['13', 'obwód iwanofrankiwski', 'Івано-Франківська область', 6],
    ['14', 'obwód kijowski', 'Київська область', 7],
    ['15', 'obwód kirowohradzki', 'Кіровоградська область', 4],
    ['16', 'obwód ługański', 'Луганська область', 8],
    ['17', 'obwód mikołajowski', 'Миколаївська область', 4],
    ['18', 'obwód odeski', 'Одеська область', 7],
    ['19', 'obwód połtawski', 'Полтавська область', 4],
    ['20', 'obwód sumski', 'Сумська область', 5],
    ['21', 'obwód tarnopolski', 'Тернопільська область', 3],
    ['22', 'obwód charkowski', 'Харківська область', 7],
    ['23', 'obwód chersoński', 'Херсонська область', 5],
    ['24', 'obwód czerkaski', 'Черкаська область', 4],
    ['25', 'obwód czernihowski', 'Чернігівська область', 5],
    ['26', 'obwód czerniowiecki', 'Чернівецька область', 3],
    ['27', 'obwód lwowski', 'Львівська область', 7],
    ['28', 'obwód doniecki', 'Донецька область', 8],
    ['29', 'Krym', 'Автономна Республіка Крим', 10],
    ['30', 'Sewastopol', 'м. Севастополь', 0],
    ['31', 'Kijów', 'м. Київ', 0],
  ] as [string, string, string, number][]
).map(([uid, name, source, raions]) => ({ uid, name, source, raions }));

/** Kilometres from the nearest point of a raion to Poland; 0 on the border. Measured on the simplified shapes, checked in ukraine.test.ts. */
export const KM_TO_POLAND: Record<string, number> = { '38': 0, '39': 32, '40': 0, '41': 71, '61': 72, '62': 42, '63': 117, '64': 87, '65': 9, '66': 0, '88': 0, '89': 17, '90': 0, '91': 20, '92': 0, '93': 0, '94': 47 };

/** The three next to Poland, whose alarms are kept raion by raion. */
export const OBLASTS: Record<string, Region> = Object.fromEntries(REGIONS.filter((r) => ['8', '27', '11'].includes(r.uid)).map((r) => [r.uid, r]));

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
