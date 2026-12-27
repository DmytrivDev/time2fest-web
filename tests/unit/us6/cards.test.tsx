import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { CookieBanner, CookieSettings } from '@/components/legal/Cookies';
import { PassGate } from '@/components/pass/PassGate';
import { PassInfo } from '@/components/pass/PassInfo';
import { PassOffer } from '@/components/pass/PassOffer';
import { ShareContent } from '@/components/stamp/Share';
import { ToastBenefits, ToastTiers } from '@/components/toast/ToastTiers';
import type { ToastTier } from '@/lib/toast/tiers';
import { useState } from 'react';
import { renderPage, renderPlain } from './render';

const MIN = 60_000;
const NOW = Date.parse('2027-01-01T00:06:00Z');
const pt = (eventId: string, flagCode: string, city: string, midnightMs: number) => ({ eventId, flagCode, city, midnightMs });
const met = [pt('evt_paris_2027', 'FR', 'Париж', NOW - 66 * MIN), pt('evt_london_2027', 'GB', 'Лондон', NOW - 6 * MIN)];
const next = [pt('evt_azores_2027', 'PT', 'Азорські острови', NOW + 54 * MIN), pt('cv', 'CV', 'Прая', NOW + 54 * MIN + 1), pt('br', 'BR', 'Ріо-де-Жанейро', NOW + 174 * MIN)];
const offer = (extra: Partial<Parameters<typeof PassOffer>[0]> = {}) => <PassOffer count={2} met={met} next={next} now={NOW} {...extra} />;

const coralButtons = () => [...document.querySelectorAll('[data-variant="coral"]')];

describe('PassOffer — «Наступна північ» (рішення 2026-11-01)', () => {
  it('«2 Нових роки вже твої — далі буде ще краще», шлях (зустріли / зараз / попереду), наступна північ «за 54 хв», одна коралова', () => {
    renderPage(offer({ onClose: () => undefined, onDetails: () => undefined }));
    expect(screen.getByText('Твій новорічний шлях', { selector: 'p' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: '2 Нових роки вже твої — далі буде ще краще' })).toBeInTheDocument();
    const path = screen.getByRole('list', { name: 'Твій новорічний шлях' });
    expect(within(path).getByText(/^Париж, .* — зустріли$/)).toBeInTheDocument();
    expect(within(path).getByText('зараз')).toBeInTheDocument();
    expect(within(path).getByText(/^Ріо-де-Жанейро, .* — попереду$/)).toBeInTheDocument();
    expect(path.querySelectorAll('[data-round="true"]')).toHaveLength(5);
    expect(screen.getByText('Наступна північ · за 54 хв')).toBeInTheDocument();
    expect(screen.getByText(/^Азорські острови · /)).toBeInTheDocument();
    expect(screen.getByText('З пасом — нагадаємо перед північчю')).toBeInTheDocument();
    expect(coralButtons()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Оформити пас · $7' })).toHaveAttribute('data-variant', 'coral');
  });

  it('коралова кнопка робить кнопку звуку нейтральною', () => {
    renderPage(offer());
    expect(screen.getByTestId('sound')).toHaveTextContent('neutral');
  });

  it('множина: «5 Нових років уже твої»', () => {
    renderPage(offer({ count: 5 }));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('5 Нових років уже твої — далі буде ще краще');
  });

  it('довга ніч: у шляху — останні 4 зустрінуті; на телефоні ранніші позначено data-wide', () => {
    const long = [pt('a', 'JP', 'Токіо', NOW - 600 * MIN), pt('b', 'AE', 'Дубай', NOW - 300 * MIN), ...met, pt('c', 'NZ', 'Окленд', NOW - 800 * MIN)].sort((x, y) => x.midnightMs - y.midnightMs);
    renderPage(offer({ count: 5, met: long }));
    const path = screen.getByRole('list', { name: 'Твій новорічний шлях' });
    expect(within(path).queryByText(/^Окленд/)).toBeNull();
    expect(path.querySelectorAll('[data-met][data-wide]')).toHaveLength(2);
  });

  it('«Оформити пас», «Детальніше» (десктоп і телефон), «×», Esc', () => {
    const onGetPass = vi.fn();
    const onClose = vi.fn();
    const onDetails = vi.fn();
    renderPage(offer({ onGetPass, onClose, onDetails }));
    fireEvent.click(screen.getByRole('button', { name: 'Оформити пас · $7' }));
    expect(onGetPass).toHaveBeenCalledOnce();
    screen.getAllByRole('button', { name: 'Детальніше' }).forEach((b) => fireEvent.click(b));
    expect(onDetails).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Закрити пропозицію' }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('PassInfo', () => {
  it('«Що дає Новорічний пас»: головні функції з поясненням, «Ще в пасі:», ціна, одна коралова', () => {
    renderPage(<PassInfo onClose={() => undefined} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Що дає Новорічний пас' })).toBeInTheDocument();
    expect(screen.getByText('Додавай події в графік — нагадаємо перед кожною.')).toBeInTheDocument();
    expect(screen.getByText('Картка «Мої Нові роки»')).toBeInTheDocument();
    expect(screen.getByText('Ще в пасі:')).toBeInTheDocument();
    expect(coralButtons()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Детальніше' })).toBeNull();
  });
});

// Картка «Чайові» прибрана 2026-11-12: тепер рівні тосту — плитки й перелік того, що дає рівень (вікно тосту; «Тости світу» до свята — лише показ).
describe('рівні тосту — плитки й «що дає» (дошка `Desk-Toast-New`, 2026-11-12)', () => {
  function Tiers({ hasPass = false, onPick = () => undefined }: { hasPass?: boolean; onPick?: (v: number) => void }) {
    const [tier, setTier] = useState<ToastTier>(5);
    return (
      <>
        <ToastTiers
          value={tier}
          onChange={(v) => {
            setTier(v);
            onPick(v);
          }}
        />
        <ToastBenefits tier={tier} hasPass={hasPass} />
      </>
    );
  }

  it('$2 келих / $5 пляшка ігристого / $10 феєрверк (типово $5), без «найвигідніше»; галочки за рівнем', () => {
    renderPage(<Tiers />);
    expect(screen.getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['$2 · келих', '$5 · пляшка ігристого', '$10 · феєрверк']);
    expect(screen.getByRole('radio', { name: /^\$5/ })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: /^\$10/ })).not.toHaveTextContent('найвигідніше');
    const list = screen.getByRole('list', { name: 'Що дає тост' });
    expect(list.querySelectorAll('[data-on]')).toHaveLength(2);
    expect(within(list).getByText('Твій нік у привітанні опівночі').closest('li')).toHaveTextContent('з $10');
    fireEvent.click(screen.getByRole('radio', { name: /^\$10/ }));
    expect(list.querySelectorAll('[data-on]')).toHaveLength(4);
    expect(within(list).getByText(/Новорічний пас у подарунок/).closest('li')).toHaveTextContent('· окремо $7');
    expect(coralButtons()).toHaveLength(0);
  });

  it('з пасом: замість подарунка — «Новорічний пас у тебе вже є»', () => {
    const onPick = vi.fn();
    renderPage(<Tiers hasPass onPick={onPick} />);
    fireEvent.click(screen.getByRole('radio', { name: /^\$10/ }));
    expect(onPick).toHaveBeenCalledWith(10);
    expect(screen.getByText('Новорічний пас у тебе вже є')).toBeInTheDocument();
    expect(screen.queryByText('Новорічний пас у подарунок')).toBeNull();
  });

  it('лише показ («Тости світу» до свята, 2026-11-13): три плитки без вибору, усі пункти з рівнем, з якого діють', () => {
    renderPage(
      <>
        <ToastTiers />
        <ToastBenefits hasPass={false} readOnly />
      </>,
    );
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    const tiers = screen.getByRole('list', { name: 'Рівні тосту' });
    expect(within(tiers).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['🥂$2келих', '🍾$5пляшка ігристого', '🎆$10феєрверк']);
    const list = screen.getByRole('list', { name: 'Що дає тост' });
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Золотий тост у чаті «Світ»з $2',
      'Закріплений під трансляцією до наступної півночіз $5',
      'Твій нік у привітанні опівночіз $10',
      'Новорічний пас у подарунокз $10',
    ]);
  });
});

describe('PassGate', () => {
  it('«Щоб додавати в графік, потрібен Новорічний пас»; «Що дає пас» нейтральна, коралової немає', () => {
    const onWhat = vi.fn();
    renderPage(<PassGate onWhatPassGives={onWhat} onClose={() => undefined} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Щоб додавати в графік, потрібен Новорічний пас' })).toBeInTheDocument();
    // Безплатного нагадування немає (рішення 2026-11-01).
    expect(screen.queryByText(/безплатн/)).toBeNull();
    expect(coralButtons()).toHaveLength(0);
    expect(screen.getByTestId('sound')).toHaveTextContent('coral');
    fireEvent.click(screen.getByRole('button', { name: 'Що дає пас' }));
    expect(onWhat).toHaveBeenCalledTimes(1);
  });

  it('тихий режим: інший заголовок', () => {
    renderPage(<PassGate feature="quiet-mode" />);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('тихий режим чату');
  });
});

describe('CookieBanner', () => {
  it('bar: «Налаштувати», «Лише необхідні», «Прийняти» — рівноцінні, коралової немає; × окремо', () => {
    const onAccept = vi.fn();
    const onNecessary = vi.fn();
    const onCustomize = vi.fn();
    const onClose = vi.fn();
    renderPlain(
      <CookieBanner variant="bar" onAccept={onAccept} onNecessaryOnly={onNecessary} onCustomize={onCustomize} onClose={onClose} />,
    );
    const region = screen.getByRole('region', { name: 'Cookies на Time2Fest' });
    const buttons = within(region).getAllByRole('button');
    expect(buttons.map((b) => b.textContent || b.getAttribute('aria-label'))).toEqual([
      'Налаштувати',
      'Лише необхідні',
      'Прийняти',
      'Закрити — лише необхідні',
    ]);
    for (const b of buttons) expect(b).not.toHaveAttribute('data-variant', 'coral');
    for (const b of buttons) fireEvent.click(b);
    expect([onCustomize, onNecessary, onAccept, onClose].map((f) => f.mock.calls.length)).toEqual([1, 1, 1, 1]);
    expect(region).toHaveAttribute('data-cookie-banner', 'bar');
    expect(region).toHaveTextContent('Необхідні — завжди');
  });

  it('card і compact-текст; схована плашка недоступна; стан «не збережено»', () => {
    const onRetry = vi.fn();
    const { unmount } = renderPlain(<CookieBanner variant="card" />);
    expect(screen.getByRole('region', { name: 'Cookies на Time2Fest' })).toHaveAttribute('data-cookie-banner', 'card');
    // Поява без переходу прозорості (2026-12-22): видима плашка одразу непрозора; анімується лише виїзд униз.
    expect((document.querySelector('[data-cookie-banner="card"]') as HTMLElement).style.transition).toBe('none');
    unmount();
    const r2 = renderPlain(<CookieBanner variant="bar" compact hidden />);
    const hidden = document.querySelector('[data-cookie-banner="bar"]')!;
    expect(hidden).toHaveTextContent('Необхідні — завжди; аналітика, реклама й відео з Facebook — лише з твоєї згоди.');
    expect(hidden).toHaveAttribute('data-hidden', 'true');
    expect(hidden).toHaveAttribute('aria-hidden', 'true');
    expect((hidden as HTMLElement).style.transition).toBe('');
    r2.unmount();
    renderPlain(<CookieBanner variant="bar" saveFailed onRetry={onRetry} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Не вдалося зберегти вибір');
    fireEvent.click(screen.getByRole('button', { name: 'Спробувати ще' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('CookieSettings', () => {
  it('дві категорії (2026-11-26: без аналітики й маркетингу): «Необхідні» завжди ввімкнені, Facebook перемикається; зберігає вибір', () => {
    const onSave = vi.fn();
    renderPlain(<CookieSettings value={{ analytics: false, marketing: false, facebookVideo: false }} onSave={onSave} />);
    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(2);
    expect(screen.getByRole('switch', { name: 'Необхідні' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Необхідні' })).toBeChecked();
    expect(screen.getByText('Завжди увімкнені')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('switch', { name: 'Відео з Facebook' }));
    fireEvent.click(screen.getByRole('button', { name: 'Зберегти вибір' }));
    expect(onSave).toHaveBeenCalledWith({ analytics: false, marketing: false, facebookVideo: true });
    expect(screen.getByText(/«Налаштуваннях cookies» внизу сторінки/)).toBeInTheDocument();
  });

  it('коралова «Зберегти вибір» робить звук нейтральним', () => {
    renderPage(<CookieSettings value={{ analytics: false, marketing: false, facebookVideo: false }} />);
    expect(screen.getByTestId('sound')).toHaveTextContent('neutral');
    expect(coralButtons()).toHaveLength(1);
  });
});

describe('ShareContent', () => {
  const url = 'https://time2fest.com/country/australia/';
  const card = {
    url,
    svgFor: (ratio: string) => `<svg xmlns="http://www.w3.org/2000/svg" data-ratio="${ratio}"/>`,
    previewAlt: 'Прев’ю картки: Сідней · Новий рік о 12:00 за твоїм часом',
    shareText: 'Мій Новий рік 2027: Сідней',
  };

  it('прев’ю 9:16 → 1:1, alt = підпис картки, «генерується» до завантаження', () => {
    renderPage(<ShareContent {...card} />);
    const img = screen.getByRole('img');
    expect(img).toHaveAttribute('alt', 'Прев’ю картки: Сідней · Новий рік о 12:00 за твоїм часом');
    expect(img).toHaveAttribute('width', '1080');
    expect(img).toHaveAttribute('height', '1920');
    expect(screen.getByText('Готуємо картку')).toBeInTheDocument();
    fireEvent.load(img);
    expect(screen.queryByText('Готуємо картку')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '1:1' }));
    expect(screen.getByRole('img')).toHaveAttribute('height', '1080');
  });

  it('картинки ще вантажаться: скелетон лишається, недомальовану картку не зберегти', () => {
    renderPage(<ShareContent {...card} ready={false} />);
    fireEvent.load(screen.getByRole('img'));
    expect(screen.getByText('Готуємо картку')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Завантажити зображення' })).toBeDisabled();
  });

  it('системний шеринг — першим і єдиною кораловою; WhatsApp — посилання', () => {
    renderPage(<ShareContent {...card} />);
    const actions = within(document.querySelector('[data-row="actions"]') as HTMLElement).getAllByRole('listitem');
    expect(within(actions[0]!).getByRole('button', { name: 'Поділитися…' })).toHaveAttribute('data-variant', 'coral');
    expect(coralButtons()).toHaveLength(1);
    const wa = screen.getByRole('link', { name: 'WhatsApp' });
    expect(wa.getAttribute('href')).toBe(`https://wa.me/?text=${encodeURIComponent(`Мій Новий рік 2027: Сідней ${url}`)}`);
    expect(wa).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('«Поділитися…» викликає системний шеринг з адресою', async () => {
    const onNativeShare = vi.fn();
    renderPage(<ShareContent {...card} onNativeShare={onNativeShare} />);
    fireEvent.click(screen.getByRole('button', { name: 'Поділитися…' }));
    await vi.waitFor(() => expect(onNativeShare).toHaveBeenCalled());
    expect(onNativeShare.mock.calls[0]![0].url).toBe(url);
  });

  it('«Копіювати посилання» → «Посилання скопійовано»', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderPage(<ShareContent {...card} />);
    fireEvent.click(screen.getByRole('button', { name: 'Копіювати посилання' }));
    await vi.waitFor(() => expect(screen.getAllByText('Посилання скопійовано').length).toBeGreaterThan(0));
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it('«Завантажити зображення» віддає PNG, збій — повідомлення', async () => {
    const onDownload = vi.fn();
    const blob = new Blob(['x'], { type: 'image/png' });
    const { unmount } = renderPage(<ShareContent {...card} renderPng={() => Promise.resolve(blob)} onDownload={onDownload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Завантажити зображення' }));
    await vi.waitFor(() => expect(onDownload).toHaveBeenCalledWith(blob, 'time2fest-stamp-9x16.png'));
    unmount();
    renderPage(<ShareContent {...card} renderPng={() => Promise.reject(new Error('x'))} onDownload={onDownload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Завантажити зображення' }));
    await vi.waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Не вдалося підготувати зображення'));
  });
});
