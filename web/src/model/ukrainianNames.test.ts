import { expect, it } from 'vitest';
import { inPolish } from './ukrainianNames';

it('writes Ukrainian names in Polish letters', () => {
  const names = {
    Київ: 'Kijów', 'Кривий Ріг': 'Krzywy Róg', Ковель: 'Kowel', Славутич: 'Sławutycz', Сеньківка: 'Seńkiwka', Рокитне: 'Rokytne', Ріпки: 'Ripky',
    Єліне: 'Jeline', Краматорськ: 'Kramatorsk', Таврійський: 'Tawrijski', Красятичі: 'Krasiatyczi', 'Тур’я': 'Turja', 'Велика Олександрівка': 'Wełyka Ołeksandriwka',
    'Івано-Франківськ': 'Iwano-Frankiwsk', Гніздище: 'Hnizdyszcze', Доброслав: 'Dobrosław', Стольне: 'Stolne', Любеч: 'Lubecz', Корюківка: 'Koriukiwka', Синьове: 'Syniowe',
  };
  for (const [source, polish] of Object.entries(names)) expect(inPolish(source)).toBe(polish);
});
it('leaves Latin letters as they are', () => expect(inPolish("Kovel' 2")).toBe("Kovel' 2"));
