import { pick, pickStr } from '../mapping'
import { isObj, konnectList, KONNECT_LIMITS, type KonnectClient } from '../konnect/client'

// Which of our SKUs JioMart knows through Konnect. A product goes onto JioMart only through the portal's Excel
// file; Konnect then matches its SKU to ours (Products › Channel Mapping). Until it is matched and active, no
// stock or price reaches JioMart for it.

export const LISTING_KEYS = {
  sku: ['sku', 'seller_identifier', 'sellerSku'],
  channel: ['channel', 'orderingChannel', 'marketplace'],
  active: ['is_active', 'isActive', 'active', 'status'],
  mapped: ['is_mapped', 'mapped', 'channel_sku', 'channelSku', 'marketplace_sku'],
  channelSku: ['channel_sku', 'channelSku', 'marketplace_sku', 'article_id'],
} as const

export type ListingState = 'active' | 'inactive' | 'unmatched'

export interface JiomartListing {
  sku: string
  state: ListingState
  channelSku: string | null
  /** What to do, for staff. */
  sentence: string
}

export const LISTING_SENTENCE: Record<ListingState, string> = {
  active: 'Listed on JioMart and matched: stock and price go out from here.',
  inactive:
    'Matched on Konnect but inactive: no stock reaches JioMart. Turn the listing on in Konnect (Products › Channel Mapping) or in the JioMart seller portal.',
  unmatched:
    'Not matched on JioMart: list it with the category file from the JioMart seller portal, wait for approval, then match its SKU to ours in Konnect (Products › Channel Mapping).',
}

function stateOf(row: Record<string, unknown>): ListingState {
  const a = pick(row, LISTING_KEYS.active)
  const active = a === true || a === 1 || (typeof a === 'string' && /^(true|1|active|live)$/i.test(a))
  const mapped = pick(row, LISTING_KEYS.mapped)
  const isMapped = mapped === undefined ? true : mapped !== false && mapped !== 0 && mapped !== 'false'
  if (!isMapped) return 'unmatched'
  return active ? 'active' : 'inactive'
}

/** One state per asked SKU; a SKU Konnect doesn't return is unmatched. Asked in pages of 50. */
export async function jiomartListings(client: KonnectClient, skus: string[]): Promise<JiomartListing[]> {
  const found = new Map<string, JiomartListing>()
  const unique = [...new Set(skus.map(s => s.trim()).filter(Boolean))]
  for (let i = 0; i < unique.length; i += KONNECT_LIMITS.pageSize) {
    const batch = unique.slice(i, i + KONNECT_LIMITS.pageSize)
    for (const row of konnectList(await client.listings({ pageNo: 1, pageSize: batch.length, skus: batch }))) {
      if (!isObj(row)) continue
      const sku = pickStr(row, LISTING_KEYS.sku)
      const ch = (pickStr(row, LISTING_KEYS.channel) ?? '').toUpperCase()
      if (!sku || (ch && ch !== client.channel)) continue
      const state = stateOf(row)
      const prev = found.get(sku)
      if (prev?.state === 'active') continue
      found.set(sku, { sku, state, channelSku: pickStr(row, LISTING_KEYS.channelSku), sentence: LISTING_SENTENCE[state] })
    }
  }
  return unique.map(sku => found.get(sku) ?? { sku, state: 'unmatched', channelSku: null, sentence: LISTING_SENTENCE.unmatched })
}
