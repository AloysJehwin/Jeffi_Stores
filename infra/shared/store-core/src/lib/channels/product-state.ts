import { unitsSql } from './product-choice'
import { productChannel, type ProductChannel } from './product-channels'

// Where the store's products stand on a channel, in SQL: the units of product-choice.ts joined to what the channel's
// syncs keep of it (the marketplaces' listings, Amazon's and Google's status tables).

interface Mirror {
  join: string
  /** 'live', 'sent' or 'problem'; null when the channel doesn't have it. */
  state: string
  /** The channel's own words about a problem. */
  reason: string
  /** It can be bought there: true as well when we can't know that it can't. */
  onSale: string
  /** The channel stores and ships it, so its stock there isn't ours to set. */
  theirs: string
}

/** The message of the first entry of a list of issues that `worst` picks, else of its first entry. */
const issueText = (list: string, worst: string, field: string) =>
  `(COALESCE(jsonb_path_query_first(${list}, '$[*] ? (${worst})'), ${list}->0)->>'${field}')`

const byStatus = `(CASE m.status WHEN 'approved' THEN 'live' WHEN 'disapproved' THEN 'problem' WHEN 'pending' THEN 'sent' WHEN 'unknown' THEN 'sent' END)`

function mirror(channel: ProductChannel, unit: ReturnType<typeof unitsSql>): Mirror {
  const { silent, off } = productChannel(channel)
  if (silent) return { join: '', state: 'NULL::text', reason: 'NULL::text', onSale: 'false', theirs: 'false' }
  if (channel === 'amazon')
    return {
      join: `LEFT JOIN amazon_listing_status m ON m.sku = ${unit.sku} LEFT JOIN amazon_inventory_state i ON i.sku = m.sku`,
      // A listing with a warning is "pending" in the table and can be bought all the same.
      state: `(CASE WHEN m.status = 'pending' AND m.summaries->0->'status' @> '"BUYABLE"' THEN 'live' ELSE ${byStatus} END)`,
      reason: issueText('m.issues', '@.severity == "ERROR"', 'message'),
      onSale: `(m.sku IS NOT NULL AND COALESCE(i.pushed_qty, i.amazon_quantity, 1) > 0)`,
      theirs: `COALESCE(m.summaries->0->>'fulfillmentChannel' = 'AMAZON', false)`,
    }
  if (channel === 'gmc')
    return {
      // The offer id is our SKU with Google's characters (buildOfferId in merchant/mapper.ts).
      join: `LEFT JOIN merchant_gmc_status m ON m.offer_id = regexp_replace(${unit.sku}, '[^a-zA-Z0-9_:.-]', '_', 'g')`,
      state: byStatus,
      reason: issueText('m.item_issues', '@.servability == "disapproved"', 'description'),
      onSale: 'm.offer_id IS NOT NULL',
      theirs: 'false',
    }
  const stock = (condition: string) =>
    `EXISTS (SELECT 1 FROM marketplace_inventory_state i WHERE i.channel = m.channel AND i.marketplace_sku = m.marketplace_sku AND ${condition})`
  // A SKU matched with a listing is there once the marketplace took stock for it, or by the file it was sent with.
  const matched = off === 'file' ? `'live'` : `CASE WHEN ${stock('i.pushed_at IS NOT NULL AND i.push_error IS NULL')} THEN 'live' ELSE 'sent' END`
  return {
    join: `LEFT JOIN marketplace_listings m ON m.channel = '${channel}' AND m.product_id = p.id
      AND m.variant_id IS NOT DISTINCT FROM ${unit.variantId} AND m.sub_variant_id IS NOT DISTINCT FROM ${unit.subVariantId}`,
    state: `(CASE m.status WHEN 'live' THEN 'live' WHEN 'submitted' THEN 'sent' WHEN 'rejected' THEN 'problem' WHEN 'mapped' THEN ${matched} END)`,
    reason: `(m.issues->>0)`,
    onSale: `(m.status IN ('live', 'submitted', 'mapped') AND NOT ${stock('i.pushed_qty = 0')})`,
    theirs: 'false',
  }
}

/** The units of the outer query's product `p` with their state on the channel: a FROM clause and what to read of its rows. */
export function unitStatesSql(channel: ProductChannel) {
  const unit = unitsSql(channel)
  const { join, ...of } = mirror(channel, unit)
  return { ...unit, ...of, from: `${unit.from} ${join}` }
}

/** SQL: true when the outer query's product `p` has something the channel lists that `condition` holds for. */
export const someListedSql = (channel: ProductChannel, condition: (unit: ReturnType<typeof unitStatesSql>) => string) => {
  const u = unitStatesSql(channel)
  return `EXISTS (SELECT 1 FROM ${u.from} WHERE ${u.listed} AND ${condition(u)})`
}

/** How a product stands on a channel, counted in what is sold there one by one: its options, or the product itself. */
export interface Standing {
  units: number
  listed: number
  live: number
  sent: number
  problem: number
  /** Listed by the store, and not there. */
  missing: number
  /** Not listed by the store, and still on sale there. */
  still: number
  /** The channel stores and ships it. */
  theirs: number
  /** Of `still`: what it stores and ships, so that it stays on sale. */
  kept: number
  /** The channel's words about a problem. */
  reason: string | null
}

/** SQL: a subquery with one row, the Standing of the outer query's product `p`. */
export function standingSql(channel: ProductChannel): string {
  const u = unitStatesSql(channel)
  const count = (where: string) => `count(*) FILTER (WHERE ${where})::int`
  return `(SELECT count(*)::int AS units, ${count('x.listed')} AS listed,
      ${count(`x.listed AND x.state = 'live'`)} AS live, ${count(`x.listed AND x.state = 'sent'`)} AS sent,
      ${count(`x.listed AND x.state = 'problem'`)} AS problem, ${count('x.listed AND x.state IS NULL')} AS missing,
      ${count('NOT x.listed AND (x.on_sale OR x.theirs)')} AS still, ${count('x.theirs')} AS theirs,
      ${count('NOT x.listed AND x.theirs')} AS kept,
      min(x.reason) FILTER (WHERE x.listed AND x.state = 'problem') AS reason
    FROM (SELECT ${u.listed} AS listed, ${u.state} AS state, ${u.reason} AS reason, ${u.onSale} AS on_sale, ${u.theirs} AS theirs FROM ${u.from}) x)`
}

/** Products a seller channel could sell: no drafts and no digital goods. */
export const SELLABLE = ['p.is_draft = false', 'NOT COALESCE(p.is_digital, false)']
