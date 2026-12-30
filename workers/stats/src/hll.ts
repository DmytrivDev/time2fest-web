// HyperLogLog (Flajolet et al.) with the improved raw estimator of Ertl (2017): how many DIFFERENT hashes were seen, from 4096
// small numbers, without keeping any hash. Standard error 1.04 / sqrt(4096) = 1.6 %. Merge = max per register, so a repeated
// delivery changes nothing.

export const HLL_P = 12;
export const HLL_M = 1 << HLL_P;
const Q = 64 - HLL_P;

/** `[register, rank]` of a hash (at least 8 bytes): the first 12 bits name the register, the rank counts the leading zeros of the other 52. */
export function hllSlot(hash: Uint8Array): [number, number] {
  const v = new DataView(hash.buffer, hash.byteOffset, hash.byteLength);
  const hi = v.getUint32(0);
  const index = hi >>> (32 - HLL_P);
  const rest = hi & ((1 << (32 - HLL_P)) - 1);
  const zeros = rest !== 0 ? Math.clz32(rest) - HLL_P : 32 - HLL_P + Math.clz32(v.getUint32(4));
  return [index, zeros + 1];
}

function sigma(x: number): number {
  if (x === 1) return Infinity;
  let y = 1;
  let z = x;
  let a = x;
  for (let before = NaN; z !== before; ) {
    before = z;
    a *= a;
    z += a * y;
    y += y;
  }
  return z;
}

function tau(x: number): number {
  if (x === 0 || x === 1) return 0;
  let y = 1;
  let z = 1 - x;
  let a = x;
  for (let before = NaN; z !== before; ) {
    before = z;
    a = Math.sqrt(a);
    y *= 0.5;
    z -= (1 - a) ** 2 * y;
  }
  return z / 3;
}

/** The estimated number of different hashes. */
export function hllCount(regs: Uint8Array): number {
  const c = new Array<number>(Q + 2).fill(0);
  for (const r of regs) c[Math.min(r, Q + 1)]! += 1;
  let z = HLL_M * tau(1 - c[Q + 1]! / HLL_M);
  for (let k = Q; k >= 1; k -= 1) z = 0.5 * (z + c[k]!);
  z += HLL_M * sigma(c[0]! / HLL_M);
  return Math.round((HLL_M * HLL_M) / (2 * Math.LN2) / z);
}
