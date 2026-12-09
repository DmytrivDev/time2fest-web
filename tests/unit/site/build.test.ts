import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSafeOutDir } from '../../../scripts/site/assemble.mjs';

const root = path.resolve('/repo');

describe('scripts/site/build.mjs --out guard (S3)', () => {
  it('accepts a direct child of the root named out / out-<name>', () => {
    for (const o of ['out', 'out-test', 'out-edge_test2', './out-int', path.join(root, 'out-x')]) expect(isSafeOutDir(o, root)).toBe(true);
  });

  it('rejects out-base, nested, parent, absolute-elsewhere and non-out names', () => {
    for (const o of ['out-base', './out-base', 'out/sub', '..', '../out', 'public', 'src', '.', 'outx/..', 'out.bak', path.resolve('/elsewhere/out')]) {
      expect(isSafeOutDir(o, root), o).toBe(false);
    }
  });
});
