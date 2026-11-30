/**
 * The grant reference of a purchase pass (SPEC-17 A17-01): `creem:<orderId>`. One definition for the processor (grant,
 * revoke), the reconciliation and the rights view (both join passes to orders by it in SQL). Pure.
 */
export const CREEM_GRANT_PREFIX = 'creem:';

export const grantRefOf = (orderId: string): string => `${CREEM_GRANT_PREFIX}${orderId}`;

/** The SQL expression of an order's grant ref (`<alias>.id`); the prefix is a constant, never input. */
export const grantRefSql = (orderAlias: string): string => `'${CREEM_GRANT_PREFIX}' || ${orderAlias}.id::text`;
