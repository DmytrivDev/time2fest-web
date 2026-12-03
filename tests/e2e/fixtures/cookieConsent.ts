import type { Page } from '@playwright/test';

/**
 * Згода на cookies уже дана (передстартовий сайт, дрібниці перед Creem): плашка внизу не з’являється й не перекриває
 * кнопки. Пише лише `consent` у стан гостя, якщо стану ще немає (решта полів — типові, `sanitizeGuest`).
 */
export async function cookiesAnswered(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const key = 't2f:guest:v1';
    try {
      if (localStorage.getItem(key)) return;
      const consent = { answered: true, necessary: true, analytics: false, marketing: false, facebookVideo: false };
      localStorage.setItem(key, JSON.stringify({ state: { v: 1, id: `g-e2e-${Math.random().toString(36).slice(2)}`, consent }, version: 1 }));
    } catch {
      // без сховища — плашка покажеться, тест її закриє сам
    }
  });
}
