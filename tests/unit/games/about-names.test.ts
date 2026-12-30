import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const json = (file: string) => JSON.parse(readFileSync(file, 'utf8'));

/** Сторінка «Про нас» не імпортує ігри (`isolation.test.ts`), тож тримає свої копії п'яти рядків - вони мають збігатися. */
describe('назви ігор на «Про нас»', () => {
  it.each(['en', 'uk', 'es', 'fr'])('%s: ті самі, що в іграх', (locale) => {
    const about = json(`messages/${locale}.json`).prelaunch.about;
    const { names, scene } = json(`content/games/texts/${locale}.json`);
    expect([about.gameQuestion, about.gameScene, about.gameOrder, about.gameTemperature, about.gameWeather]).toEqual([scene.question, names.scene, names.order, names.temperature, names.weather]);
  });
});
