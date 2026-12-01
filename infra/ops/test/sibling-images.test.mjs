// @ts-check
// Спільний вузол (rehearsal + production на t2f-main): прибирання образів одного середовища не чіпає образи іншого
// (2026-12-01: перше розгортання production видалило ціль відкату репетиції).
import { describe, expect, it } from 'vitest';
import { siblingShas } from '../lib/deploy.mjs';

const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);

/** @param {(argv: string[]) => { code: number, stdout: string } | Promise<never>} answer */
function site(answer, nodeDir = '/srv/t2f/production') {
  /** @type {string[][]} */
  const calls = [];
  return {
    calls,
    site: /** @type {any} */ ({
      nodeDir,
      transport: {
        kind: 'ssh',
        exec: async (/** @type {string[]} */ argv) => {
          calls.push(argv);
          return answer(argv);
        },
      },
    }),
  };
}

describe('siblingShas', () => {
  it('production бачить поточний образ, ціль відкату й останні успішні розгортання репетиції', async () => {
    const journal = [
      JSON.stringify({ kind: 'deploy', at: '2026-11-22T21:11:19Z', env: 'rehearsal', commit: C, imageBefore: null, imageAfter: `t2f-server:${C}`, workerVersionBefore: null, workerVersionAfter: null, edgeSecretGeneration: 2, result: 'ok', failedStep: null }),
      JSON.stringify({ kind: 'deploy', at: '2026-12-01T12:00:49Z', env: 'rehearsal', commit: A, imageBefore: `t2f-server:${B}`, imageAfter: `t2f-server:${A}`, workerVersionBefore: null, workerVersionAfter: null, edgeSecretGeneration: 2, result: 'ok', failedStep: null }),
    ].join('\n');
    const s = site(() => ({ code: 0, stdout: `T2F_SERVER_SHA=${A}\n---t2f-journal---\n${journal}\n` }));
    const shas = await siblingShas(s.site, 'production');
    expect(shas).toEqual(expect.arrayContaining([A, B, C]));
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0]?.at(-1)).toBe('/srv/t2f/rehearsal');
  });

  it('стан сусіда не прочитано (код ≠ 0 чи збій) — null: нічого не прибирати', async () => {
    expect(await siblingShas(site(() => ({ code: 255, stdout: '' })).site, 'production')).toBeNull();
    expect(await siblingShas(site(() => Promise.reject(new Error('ssh'))).site, 'production')).toBeNull();
  });

  it('локальна ціль — без сусідів', async () => {
    const s = site(() => ({ code: 0, stdout: '' }));
    s.site.transport.kind = 'local';
    expect(await siblingShas(s.site, 'rehearsal')).toEqual([]);
    expect(s.calls).toHaveLength(0);
  });
});
