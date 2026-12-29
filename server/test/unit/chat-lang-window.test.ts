/** SPEC-15 AC-12, AC-6, AC-33/37: language heuristic, room window, ids. */
import { describe, expect, it } from 'vitest';
import { greetingsCounterId, metId, newMessageId, timePendingId } from '../../src/domain/chat/ids';
import { detectLang } from '../../src/domain/chat/lang';
import { roomWriteAllowed as roomAllowed } from '@time2fest/rules/text';

describe('detectLang', () => {
  it('detects common cases', () => {
    expect(detectLang('З Новим роком, друзі')).toBe('uk');
    expect(detectLang('Happy new year everyone')).toBe('en');
    expect(detectLang('Feliz año nuevo a todos')).toBe('es');
    expect(detectLang('Bonne année à tous')).toBe('fr');
    expect(detectLang('С Новым годом, друзья')).toBe('ru');
    expect(detectLang("İstanbul'dan herkese mutlu yıllar! Boğaz bu gece çok güzel")).toBe('tr');
  });
  it('und for emoji, digits and RTL-only', () => {
    expect(detectLang('🎉🎉')).toBe('und');
    expect(detectLang('2027!!!')).toBe('und');
    expect(detectLang('سنة جديدة سعيدة')).toBe('und');
    expect(detectLang('שנה טובה')).toBe('und');
  });
});

describe('roomAllowed', () => {
  const cfg = { roomsPer10Min: 5, roomWindowMs: 600_000 };
  const t0 = 1_000_000;
  const recent = ['a', 'b', 'c', 'd', 'e'].map((room, i) => ({ room, at: t0 + i * 1000 }));
  it('5 rooms ok, 6th refused, used room again ok', () => {
    expect(roomAllowed(recent.slice(0, 4), 'e', t0 + 5000, cfg)).toBe(true);
    expect(roomAllowed(recent, 'f', t0 + 5000, cfg)).toBe(false);
    expect(roomAllowed(recent, 'a', t0 + 5000, cfg)).toBe(true);
  });
  it('6th allowed once the window passed', () => {
    expect(roomAllowed(recent, 'f', t0 + 599_000, cfg)).toBe(false);
    expect(roomAllowed(recent, 'f', t0 + 600_001, cfg)).toBe(true);
  });
});

describe('ids', () => {
  it('deterministic system ids', () => {
    expect(metId(1700000000000, 'country:UA')).toBe('met:1700000000000:country:UA');
    expect(timePendingId('ev1', 3, 'world')).toBe('tp:ev1:3:world');
    expect(greetingsCounterId('world', 28333333)).toBe('gc:world:28333333');
  });
  it('message id: 26 chars, time prefix sorts, random tail', () => {
    const a = newMessageId(1_700_000_000_000, () => 0);
    const b = newMessageId(1_700_000_000_001, () => 0.999);
    expect(a).toHaveLength(26);
    expect(a < b).toBe(true);
    expect(a).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(newMessageId(5, () => 0.5)).toBe(newMessageId(5, () => 0.5));
  });
});
