// @vitest-environment jsdom
/**
 * SPEC-22b (рішення власника 2026-12-22: festive = time2fest.com + живі функції): «Ціни», «Допомога» з формою звернення і
 * 404 повного сайту — ті самі сторінки, що на time2fest.com (`components/prelaunch/*Page.tsx`: тексти, блоки, вигляд),
 * в оболонці повного сайту. «Ціни» — лише повний сайт (`page.full.tsx`): демо сторінки не має; 301 `/pricing/` → `/pass/`
 * прибрано. У vitest `FULL_SITE_BUILD` = true.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactElement } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FestiveHelp, FestiveNotFound, FestivePricing } from '@/components/shell/FestivePages';
import { FestiveHelpLazy, FestiveNotFoundLazy } from '@/components/shell/FestivePagesLazy';
import { fullSiteMessages } from '@/lib/i18n/messages';
import { siteData } from '@/lib/prelaunch/siteData';
import en from '@/messages/en.json';
import uk from '@/messages/uk.json';
import * as files from '../../../scripts/prelaunch/seo-files.mjs';
import { stubBrowserApis } from '../us1/render';

let sessionUser: { email: string } | null = null;
vi.mock('@/lib/api/hooks/auth', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/hooks/auth')>()),
  useSession: () => ({ session: sessionUser ? { user: sessionUser } : null }),
}));

const messages = fullSiteMessages('uk', { uk: uk as never, en: en as never });
const pl = (uk as unknown as { prelaunch: Record<string, Record<string, string>> }).prelaunch;
const data = siteData('uk');

beforeAll(() => stubBrowserApis());
afterEach(() => {
  sessionUser = null;
});

function renderUi(ui: ReactElement) {
  return render(
    <NextIntlClientProvider locale="uk" messages={messages as never}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe('«Ціни» повного сайту = time2fest.com', () => {
  it('ті самі блоки й тексти, кнопка на /pass/ без мовного префікса; оболонка повного сайту', () => {
    const { container } = renderUi(<FestivePricing data={data} />);
    const blocks = [...container.querySelectorAll('[data-block]')].map((n) => n.getAttribute('data-block'));
    expect(blocks).toEqual(['pricing-head', 'pricing-compare', 'pricing-pay']);
    expect(screen.getByRole('heading', { level: 1, name: pl.pricing!.title })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: pl.pricing!.faqTitle })).toBeInTheDocument();
    const buy = [...container.querySelectorAll('main a')].filter((a) => a.textContent?.includes(pl.pricing!.buy!));
    expect(buy.length).toBeGreaterThan(0);
    // `next/link` у тестах без `trailingSlash` — кінцеву риску не перевіряємо (як full-site-shell.test).
    for (const a of buy) expect(a.getAttribute('href')).toMatch(/^\/pass\/?$/);
    // Оболонка: розмітка `.page` time2fest.com з мовою, один main, шапка й підвал.
    expect(container.querySelector('[data-page="S-PL-PRICING"][data-locale="uk"]')).not.toBeNull();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('banner')).toHaveLength(1);
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
  });

  it('сторінка — той самий `PricingBody`, не копія; ті самі метадані й JSON-LD, що в мовному дереві', () => {
    const page = readFileSync('app/pricing/page.full.tsx', 'utf8');
    expect(page).toMatch(/pageMetadata\(SITE_LOCALE, 'pricing'\)/);
    expect(page).toMatch(/<JsonLd locale=\{SITE_LOCALE\} page="pricing" \/>/);
    expect(readFileSync('components/shell/FestivePages.tsx', 'utf8')).toMatch(/<PricingBody \/>/);
    const pre = readFileSync('app/[locale]/pricing/page.pl.tsx', 'utf8');
    expect(pre).toMatch(/pageMetadata\(await localeOf\(params\), 'pricing'\)/);
    expect(pre).toMatch(/page="pricing"/);
  });
});

describe('демо без «Цін»', () => {
  // Правило Next для файлів маршрутів: `page.<розширення>`, розширення — з `pageExtensions`.
  const isPage = (name: string, exts: readonly string[]) => new RegExp(`^page\\.(?:${exts.map((e) => e.replace('.', '\\.')).join('|')})$`).test(name);
  const DEMO_EXTS = ['tsx', 'ts', 'jsx', 'js'];

  it('у app/pricing — лише page.full.tsx: розширення демо його не бачать, повний сайт з `full.tsx` — бачить', () => {
    expect(readdirSync('app/pricing')).toEqual(['page.full.tsx']);
    expect(isPage('page.full.tsx', DEMO_EXTS)).toBe(false);
    expect(isPage('page.full.tsx', ['pl.tsx'])).toBe(false);
    expect(isPage('page.full.tsx', ['full.tsx', ...DEMO_EXTS])).toBe(true);
    expect(existsSync('app/pricing/page.tsx')).toBe(false);
  });

  it('демо й передстарт: `pageExtensions` без `full.tsx`', () => {
    const cfg = readFileSync('next.config.ts', 'utf8');
    const line = cfg.split('\n').find((l) => l.trimStart().startsWith('pageExtensions:')) ?? '';
    // Розширення `full.tsx` — лише за умови «ні демо, ні передстарт».
    if (line.includes('full.tsx')) expect(line).toMatch(/DEMO_BUILD|PRELAUNCH_BUILD/);
    expect(line).toMatch(/PRELAUNCH_BUILD \? \['pl\.tsx'\]/);
  });

  it('«Допомога» й 404: шматок time2fest.com — лише за умовою збірки (демо отримує null)', () => {
    const lazy = readFileSync('components/shell/FestivePagesLazy.tsx', 'utf8');
    expect(lazy).toMatch(/NEXT_PUBLIC_DEMO === '1'/);
    expect(lazy).toMatch(/NEXT_PUBLIC_PRELAUNCH !== '1'/);
    expect(FestiveHelpLazy).not.toBeNull();
    expect(FestiveNotFoundLazy).not.toBeNull();
  });
});

describe('301 /pricing/ → /pass/ прибрано', () => {
  it('повний сайт: правил з /pricing немає, /toasts → /pricing/; sitemap з /pricing/', () => {
    expect(files.FULL_SITE_DROPPED).toEqual({});
    const rules = files.redirectsFile({ fullSite: true }).text.split('\n').filter((l) => l && !l.startsWith('#'));
    expect(rules.some((l) => /^(\/(uk|es|fr|en))?\/pricing/.test(l))).toBe(false);
    expect(rules).toContain('/toasts /pricing/ 301');
    expect(rules).toContain('/uk/toasts /uk/pricing/ 301');
    expect(files.FULL_SITE_STATIC_ROUTES).toContain('/pricing/');
  });
});

describe('«Допомога» повного сайту = time2fest.com', () => {
  it('форма звернення, часті питання й «Коротко про сайт»; посилання без мовного префікса', () => {
    const { container } = renderUi(<FestiveHelp data={data} />);
    const blocks = [...container.querySelectorAll('[data-block]')].map((n) => n.getAttribute('data-block'));
    expect(blocks).toEqual(['help-head', 'help-form', 'help-faq', 'help-more']);
    expect(container.querySelector('#contact form[data-help-form]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: (pl.helpPage as unknown as { title: string }).title })).toBeInTheDocument();
    expect(container.querySelector('[data-block="help-form"] a[href="/privacy/"]')).not.toBeNull();
    expect(container.querySelector('[data-page="S-PL-HELP"]')).not.toBeNull();
  });

  it('людина увійшла — пошта облікового запису, як на time2fest.com', () => {
    sessionUser = { email: 'me@example.com' };
    const { container } = renderUi(<FestiveHelp data={data} />);
    expect(container.querySelector('[data-help-email="account"]')?.textContent).toContain('me@example.com');
  });

  it('сторінка повного сайту бере форму, демо — текстовий документ', () => {
    const page = readFileSync('app/help/page.tsx', 'utf8');
    expect(page).toMatch(/if \(FULL_SITE_BUILD && FestiveHelpLazy\)/);
    expect(page).toMatch(/<SiteLegalPage id="help" \/>/);
  });
});

describe('404 повного сайту = time2fest.com', () => {
  it('тексти й кнопки — `prelaunch.notFound`, адреси без мовного префікса', () => {
    const t = pl.notFound!;
    const { container } = renderUi(<FestiveNotFound data={data} />);
    expect(screen.getByRole('heading', { level: 1, name: t.title })).toBeInTheDocument();
    expect(screen.getByText(t.text!)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: t.home })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: t.countries }).getAttribute('href')).toMatch(/^\/countries\/?$/);
    expect(container.querySelector('[data-page="S-PL-404"]')?.textContent).toContain('404');
  });

  it('метадані — як у мовному дереві (`pageMetadata(…, notFound)`); демо — StaticShell, як було', () => {
    const page = readFileSync('app/not-found.tsx', 'utf8');
    expect(page).toMatch(/pageMetadata\(SITE_LOCALE, 'notFound'\)/);
    expect(page).toMatch(/if \(FULL_SITE_BUILD && FestiveNotFoundLazy\)/);
    expect(page).toMatch(/<StaticShell>\s*<NotFoundContent \/>/);
  });
});
