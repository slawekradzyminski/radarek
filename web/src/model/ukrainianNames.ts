/**
 * Ukrainian names of places in Polish letters. Large towns have Polish names;
 * the others are transcribed by the rules of PWN, with the endings -ськ and
 * -ський as Polish maps write them (Kramatorsk, not Kramatorśk).
 */
const POLISH: Record<string, string> = {
  Київ: 'Kijów', Львів: 'Lwów', Харків: 'Charków', Одеса: 'Odessa', Дніпро: 'Dniepr', Луцьк: 'Łuck', Рівне: 'Równe', Чернігів: 'Czernihów',
  Житомир: 'Żytomierz', Тернопіль: 'Tarnopol', Чернівці: 'Czerniowce', Ужгород: 'Użhorod', Запоріжжя: 'Zaporoże', Херсон: 'Chersoń',
  Миколаїв: 'Mikołajów', Вінниця: 'Winnica', Полтава: 'Połtawa', Хмельницький: 'Chmielnicki', Донецьк: 'Donieck', Луганськ: 'Ługańsk',
  'Кривий Ріг': 'Krzywy Róg', 'Біла Церква': 'Biała Cerkiew', Умань: 'Humań', Чорнобиль: 'Czarnobyl', Бердичів: 'Berdyczów',
};

const PLAIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'w', г: 'h', ґ: 'g', д: 'd', е: 'e', ж: 'ż', з: 'z', и: 'y', і: 'i', ї: 'ji', й: 'j', к: 'k', л: 'ł', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'ch', ц: 'c', ч: 'cz', ш: 'sz', щ: 'szcz', ы: 'y', э: 'e', ё: 'jo', ъ: '',
};
const SOFT: Record<string, string> = { є: 'e', ю: 'u', я: 'a' };
const ACUTE: Record<string, string> = { з: 'ź', с: 'ś', ц: 'ć', н: 'ń' };
const CONSONANT = /[бвгґджзйклмнпрстфхцчшщ]/;

function word(source: string): string {
  const s = source.toLowerCase().replace(/([сцз])ький$/, '$1кі').replace(/([сцз])ьк/g, '$1к');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const [c, before, after] = [s[i], s[i - 1] ?? '', s[i + 1] ?? ''];
    if (/['’ʼ`]/.test(c)) continue;
    if (c === 'л') out += /[іїєюяь]/.test(after) ? 'l' : 'ł';
    else if (c in SOFT) out += (!CONSONANT.test(before) ? 'j' : before === 'л' ? '' : 'i') + SOFT[c];
    else if (c === 'ь') out += after === 'о' && before !== 'л' ? 'i' : '';
    else if (c in ACUTE && after === 'ь' && s[i + 2] !== 'о') out += ACUTE[c];
    else out += PLAIN[c] ?? c;
  }
  return source[0] === source[0].toLowerCase() ? out : out[0].toUpperCase() + out.slice(1);
}

export const inPolish = (name: string): string => POLISH[name] ?? name.replace(/[\u0400-\u04FF'’ʼ`]+/g, (w) => (/[\u0400-\u04FF]/.test(w) ? word(w) : w));
