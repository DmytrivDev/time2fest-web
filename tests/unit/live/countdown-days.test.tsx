/**
 * SPEC-22b (2026-12-22): повний сайт показує довгі відліки з днями, як передстартовий: «9:16:49:16» замість «232:49:16»
 * (сцена головної, рядок кімнати) і «13961:03» (картка «до початку»). Менше доби — як і досі.
 */
import { describe, expect, it } from 'vitest';
import { WaitingScene } from '@/components/player/CountdownScene';
import { sceneCountdownParts } from '@/components/player/SceneMidnight';
import { roomCountdown } from '@/components/room/roomCountdown';
import type { Dataset, GuestRoomWindow } from '@/lib/data/types';
import { renderApp } from '../us1/render';

const S = 1_000;
const H = 3_600_000;
const D = 24 * H;
const NOW = Date.parse('2026-12-22T00:00:00Z');

function room(left: number) {
  const data = {
    eventsById: new Map([['e1', { id: 'e1', cityId: 'c1', midnightMs: NOW + left }]]),
    citiesById: new Map([['c1', { name: { uk: 'Токіо' } }]]),
  } as unknown as Dataset;
  const windows = [{ eventId: 'e1' }] as unknown as GuestRoomWindow[];
  return roomCountdown({ windows, data, known: true, now: NOW, stamps: [] }).timerText;
}

describe('відлік понад добу — з днями', () => {
  it('сцена (головна, країна): без `days` у пропсах — з днями', () => {
    expect(sceneCountdownParts(9 * D + 11 * H + 49 * 60 * S + 41 * S).text).toBe('9:11:49:41');
    expect(sceneCountdownParts(23 * H + 59 * 60 * S + 59 * S).text).toBe('23:59:59');
  });

  it('рядок кімнати', () => {
    expect(room(9 * D + 16 * H + 49 * 60 * S + 23 * S)).toBe('9:16:49:23');
    expect(room(5 * H + 3 * S)).toBe('05:00:03');
  });

  it('картка «до початку»: понад добу — з днями, від години — ГГ:ХХ:СС, менше години — хвилини й секунди', () => {
    const country = { name: { uk: 'Японія' }, flagCode: 'JP', illustrationId: 'postcard-template' };
    const far = renderApp(<WaitingScene country={country} waitingFor={{ title: 'Токіо', startsAt: NOW + 9 * D + 16 * H + 61 * S }} />, NOW);
    expect(far.container.querySelector('[data-waiting-left] b')).toHaveTextContent('9:16:01:01');
    far.unmount();
    const hours = renderApp(<WaitingScene country={country} waitingFor={{ title: 'Токіо', startsAt: NOW + 2 * H + 5 * 60 * S }} />, NOW);
    expect(hours.container.querySelector('[data-waiting-left] b')).toHaveTextContent('02:05:00');
    hours.unmount();
    const near = renderApp(<WaitingScene country={country} waitingFor={{ title: 'Токіо', startsAt: NOW + 12 * 60 * S + 5 * S }} />, NOW);
    expect(near.container.querySelector('[data-waiting-left] b')).toHaveTextContent('12:05');
  });
});
