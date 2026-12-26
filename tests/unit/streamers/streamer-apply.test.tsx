/** Заявка на пас для стрімера `/apply/` (2026-12-26): поля й помилки, відправлення, відмови; посилань на сторінку на сайті немає. */
import { act, fireEvent, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StreamerApply } from '@/components/streamers/StreamerApply';
import { createHttpStreamers } from '@/lib/api/http/streamers';
import { fail, ok, type ApiResult } from '@/lib/api/result';
import { getService, setServicesForTest } from '@/lib/api/services';
import { renderWithApp } from '../_support/render';

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
const apply = vi.fn<(x: unknown) => Promise<ApiResult<{ status: 'received' }>>>();
const VALUES = { 'Посилання на канал': 'twitch.tv/nova', 'Назва каналу': 'Nova Live', 'Твоє ім’я': 'Nova', Email: 'Nova@example.com' };
const field = (label: string) => screen.getByLabelText(new RegExp(`^${label}`, 'i'));
const fill = (more: Partial<Record<keyof typeof VALUES, string>> = {}) => {
  for (const [label, value] of Object.entries({ ...VALUES, ...more })) fireEvent.change(field(label), { target: { value } });
};
const send = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Подати заявку' }));
  await settle();
};

beforeEach(() => {
  apply.mockReset().mockResolvedValue(ok({ status: 'received' }));
  setServicesForTest({ streamers: { ...getService('streamers'), apply } });
  renderWithApp(<StreamerApply />);
});

describe('заявка стрімера', () => {
  it('канал - перше поле; порожня форма показує помилку в кожному полі й нічого не шле', async () => {
    expect(screen.getAllByRole('textbox').map((x) => x.getAttribute('name'))).toEqual(['channel', 'channelName', 'name', 'email']);
    await send();
    expect(apply).not.toHaveBeenCalled();
    expect(screen.getByText('Додай посилання на свій канал.')).toBeInTheDocument();
    expect(screen.getByText('Введи назву каналу.')).toBeInTheDocument();
    expect(screen.getByText('Введи своє ім’я.')).toBeInTheDocument();
    expect(screen.getByText('Введи email: на нього прийде відповідь.')).toBeInTheDocument();
    expect(field('Посилання на канал')).toHaveFocus();
    fireEvent.change(field('Посилання на канал'), { target: { value: 'k' } });
    expect(screen.queryByText('Додай посилання на свій канал.')).toBeNull();
  });

  it('правильна заявка: сервіс отримує поля, на екрані - що далі й куди прийде лист', async () => {
    fill();
    await send();
    expect(apply).toHaveBeenCalledWith({ channel: 'twitch.tv/nova', name: 'Nova', channelName: 'Nova Live', email: 'Nova@example.com', locale: 'uk', trap: '' });
    expect(screen.getByRole('heading', { name: 'Заявку отримано' })).toBeInTheDocument();
    expect(screen.getByText('nova@example.com')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Подати заявку' })).toBeNull();
  });

  it('ліміт і збій: форма з введеним лишається; відмова поля стає помилкою поля', async () => {
    fill();
    apply.mockResolvedValueOnce(fail('rate_limited'));
    await send();
    expect(screen.getByText('Забагато спроб за сьогодні. Спробуй завтра.')).toBeInTheDocument();
    apply.mockResolvedValueOnce(fail('unavailable'));
    await send();
    expect(screen.getByText(/Не вдалося надіслати заявку/)).toBeInTheDocument();
    apply.mockResolvedValueOnce(fail('validation', { reason: 'channel' }));
    await send();
    expect(screen.getByText(/Не схоже на посилання на канал/)).toBeInTheDocument();
    expect(field('Посилання на канал')).toHaveValue('twitch.tv/nova');
  });
});

it('http: POST на край, приховане поле під своєю назвою, успіх лише за справжньою відповіддю', async () => {
  const calls: [string, RequestInit][] = [];
  const answer = (body: unknown, status = 200) =>
    createHttpStreamers({ fetch: (async (u: string, i: RequestInit) => (calls.push([u, i]), new Response(JSON.stringify(body), { status }))) as typeof fetch }).apply({ channel: 'kick.com/a', name: 'A', channelName: 'A', email: 'a@b.co', locale: 'en', trap: '' });
  expect((await answer({ ok: true, value: { status: 'received' } })).ok).toBe(true);
  expect(calls[0]![0]).toBe('/api/streamers/apply');
  expect(JSON.parse(String(calls[0]![1].body))).toEqual({ channel: 'kick.com/a', name: 'A', channelName: 'A', email: 'a@b.co', locale: 'en', t2f_topic: '' });
  expect((await answer({ ok: true, value: {} })).ok).toBe(false);
  expect(await answer({ ok: false, error: { code: 'validation', reason: 'email' } }, 400)).toMatchObject({ ok: false, error: { code: 'validation', reason: 'email' } });
});

it('на сторінку немає посилань ні в меню, ні в підвалі, ні деінде (рішення власника: лише з реклами)', () => {
  const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
  const linked = ['app', 'components'].flatMap(walk).filter((f) => /path\('apply'\)|href=["'{`]+\/apply/.test(readFileSync(f, 'utf8')));
  expect(linked).toEqual([]);
});
