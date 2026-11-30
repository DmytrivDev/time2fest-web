import { LEGAL_TEXT_VERSIONS, type CheckoutStartRequest } from '@/lib/api/contracts/checkout';

/** The price version and the consent every valid start carries (SPEC-17); spread into a test request. */
export const PAY: Pick<CheckoutStartRequest, 'priceVersion' | 'consent'> = {
  priceVersion: 1,
  consent: { age18: true, immediateSupply: true, textVersion: LEGAL_TEXT_VERSIONS.at(-1)! },
};
