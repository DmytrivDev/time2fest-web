/**
 * Ціна й версія ціни для картки паса (SPEC-27): пас для стрімера - з довідника стрімерів, решта режимів - зі знімка `site`.
 * Поки ціна паса для стрімера в дорозі, `price` порожня й версії немає - «Оплатити» не активна.
 */
import { useSitePrices, useSiteState } from '@/lib/api/hooks/site';
import { useStreamerProduct } from '@/lib/api/hooks/streamers';
import { formatUsd } from '@/lib/offers/format';
import { passPriceVersion } from '@/lib/offers/prices';
import { usePassStore } from '@/stores/pass';

export interface PassOffer {
  price: string | undefined;
  version: number | undefined;
}

export function usePassOffer(): PassOffer {
  const streamer = usePassStore((st) => st.mode === 'streamer');
  const site = formatUsd(useSitePrices().pass);
  const siteVersion = passPriceVersion(useSiteState().state);
  const { product } = useStreamerProduct();
  if (!streamer) return { price: site, version: siteVersion };
  return { price: product && formatUsd(product.price.amount / 100), version: product?.priceVersion };
}
