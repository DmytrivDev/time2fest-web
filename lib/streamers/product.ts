/** Продукт оплати з рівнем (SPEC-27): `tier: 'streamer'` - пас для стрімера, без нього - звичайний Новорічний пас. */
import type { Product } from '@/lib/api/contracts/checkout';

export const STREAMER_PRODUCT: Product = { kind: 'pass', tier: 'streamer' };
export const isStreamerProduct = (p: Product): boolean => p.tier === 'streamer';
