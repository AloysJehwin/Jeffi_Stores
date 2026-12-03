import { isMarketplaceSource, MARKETPLACE_SOURCES_SQL } from './sources'

// The marketplace tells its own buyer everything. We never mail, text, call, push, retarget or ask for a
// review about a marketplace order. Every buyer-facing send or selection checks here; staff and owner
// alerts are not affected. Staff actions that would message are also refused by order-guard.ts.

export const mayContactBuyer = (source: string | null | undefined): boolean => !isMarketplaceSource(source)

export const NO_BUYER_CONTACT = 'The marketplace handles this buyer, so nothing about the order is sent from here.'

/** SQL condition for selections of orders whose buyer we may contact. */
export const buyerContactSql = (alias = 'o'): string => `COALESCE(${alias}.source, '') NOT IN ${MARKETPLACE_SOURCES_SQL}`
