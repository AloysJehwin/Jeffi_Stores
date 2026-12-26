import { loadChannelContext, prepareProducts } from '@/lib/channel-standard/load'
import { isStandardChannel, type CanonicalUnit } from '@/lib/channel-standard/types'
import { loadFeedPlan } from '@/lib/merchant/feed-plan'
import { gmcItemProblem, productToGmcItems } from '@/lib/merchant/mapper'
import { fetchProductsByIds } from '@/lib/merchant/product-fetch'
import { catalogBaseUrl } from '@/lib/shared/customer-links'
import { queryMany } from '@/lib/shared/db'
import { resolveTenantId } from '@/lib/tenancy/tenant-context'
import { loadBrandGate } from './brand-approvals'
import { productChannel, type ProductChannel } from './product-channels'
import { SELLABLE, unitStatesSql } from './product-state'

// Whether what the store lists on a channel can be sent there, by the same checks the pushes make: the channel standard
// for the marketplaces and Amazon, Google's own rules for its feed.

/** What keeps an option (or the product itself) off the channel, in words; null when it can go. */
export type Held = (variantId?: string | null, subVariantId?: string | null) => string | null

const BATCH = 200

const notApproved = (channel: ProductChannel) => `This brand isn't approved for ${productChannel(channel).name}. Approve it on the Brand approvals tab first.`

/** An offer on a listing Amazon has already needs only a price and a SKU; the rest is the listing's own (amazon/sync.ts). */
const joinsListing = (u: CanonicalUnit | undefined) => !!u?.asin && (u.asinMatch === 'gtin' || u.asinMatch === 'listed') && u.price != null && !!u.sku

/** For a channel without a standard profile only its brands are known here; the rest it says itself when it is sent. */
async function brandHeld(channel: ProductChannel, ids: string[]): Promise<Map<string, Held>> {
  const [rows, gate] = await Promise.all([
    queryMany<{ id: string; brand_id: string | null }>('SELECT id::text, brand_id::text FROM products WHERE id = ANY($1::uuid[])', [ids]),
    loadBrandGate(channel),
  ])
  return new Map(rows.map(r => [r.id, () => (gate.allows(r.brand_id) ? null : notApproved(channel))]))
}

async function standardHeld(channel: ProductChannel, ids: string[]): Promise<Map<string, Held>> {
  if (!isStandardChannel(channel)) return brandHeld(channel, ids)
  const { name } = productChannel(channel)
  const cx = await loadChannelContext(channel)
  const out = new Map<string, Held>()
  for (const [id, p] of await prepareProducts(channel, ids, cx)) {
    const errors = p.issues.filter(i => i.severity === 'error')
    out.set(id, (v = null, s = null) => {
      const unit = p.family.units.find(u => u.variantId === v && u.subVariantId === s)
      if (channel === 'amazon' && joinsListing(unit)) return cx.allows(p.family.brandId) ? null : notApproved(channel)
      if (p.plan.mode === 'exclude') return `A rule on the Conversions tab keeps this product off ${name}.`
      return errors.find(i => !i.unitKey || i.unitKey === unit?.key)?.message ?? null
    })
  }
  return out
}

async function googleHeld(ids: string[]): Promise<Map<string, Held>> {
  const [rows, gate, plan, base] = await Promise.all([fetchProductsByIds(ids), loadBrandGate('gmc'), loadFeedPlan(), catalogBaseUrl()])
  const problems = (product: any): Map<string, string | null> => {
    const items = productToGmcItems(product, base, plan.abroad ? { plan } : {})
    const options: any[] = product.has_variants ? product.product_variants ?? [] : []
    if (!options.length) return new Map([['', items[0] ? gmcItemProblem(items[0]) : null]])
    // An option without a price is no item.
    const priced = options.filter(v => v.price != null)
    const by = new Map(priced.map((v, i) => [String(v.id), gmcItemProblem(items[i])]))
    return new Map(options.map(v => [String(v.id), by.has(String(v.id)) ? by.get(String(v.id))! : 'Missing or zero price']))
  }
  return new Map(
    rows.map((product: any) => {
      const allowed = gate.allows(product.brand_id)
      const by = allowed ? problems(product) : null
      return [String(product.id), (v => (by ? by.get(v ?? '') ?? by.get('') ?? null : notApproved('gmc'))) as Held]
    })
  )
}

/** What holds products back, by product id; for ids given, not the whole catalogue. */
export async function heldBack(channel: ProductChannel, productIds: string[]): Promise<Map<string, Held>> {
  if (!productIds.length || productChannel(channel).silent) return new Map()
  return channel === 'gmc' ? googleHeld(productIds) : standardHeld(channel, productIds)
}

export const takesInactive = (channel: ProductChannel) => !!productChannel(channel).inactive

export interface Waiting {
  /** Something of it is listed, isn't there yet and can go. */
  not_sent: string[]
  /** Something of it is listed, isn't there and can't go. */
  blocked: string[]
}

async function findWaiting(channel: ProductChannel): Promise<Waiting> {
  const u = unitStatesSql(channel)
  const rows = await queryMany<{ id: string; active: boolean; missing: [string | null, string | null][] }>(
    `SELECT p.id::text, COALESCE(p.is_active, true) AS active, json_agg(json_build_array(x.v, x.s)) AS missing
       FROM products p
       JOIN LATERAL (SELECT ${u.variantId} AS v, ${u.subVariantId} AS s FROM ${u.from} WHERE ${u.listed} AND ${u.state} IS NULL) x ON true
      WHERE ${SELLABLE.join(' AND ')}
      GROUP BY p.id`
  )
  const out: Waiting = { not_sent: [], blocked: [] }
  const ask = rows.filter(r => r.active || takesInactive(channel))
  for (const r of rows) if (!r.active && !takesInactive(channel)) out.blocked.push(r.id)
  for (let i = 0; i < ask.length; i += BATCH) {
    const batch = ask.slice(i, i + BATCH)
    const held = await heldBack(channel, batch.map(r => r.id))
    for (const r of batch) {
      const why = r.missing.map(([v, s]) => held.get(r.id)?.(v, s) ?? null)
      if (why.some(w => !w)) out.not_sent.push(r.id)
      if (why.some(Boolean)) out.blocked.push(r.id)
    }
  }
  return out
}

// The checks read every waiting product, and a list asks again for each page it loads on.
const TTL_MS = 30_000
const cache = new Map<string, { at: number; value: Promise<Waiting> }>()

/** The products that wait to be sent to a channel, by whether they can go; a store's answer is kept for half a minute. */
export async function waitingProducts(channel: ProductChannel): Promise<Waiting> {
  const key = `${(await resolveTenantId()) ?? ''}:${channel}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value
  const value = findWaiting(channel)
  cache.set(key, { at: Date.now(), value })
  value.catch(() => cache.delete(key))
  return value
}

/** After a choice or a push, the next question is answered anew. */
export function forgetWaiting(): void {
  cache.clear()
}
