import { EBAY_LIMITS } from './config'
import { EbayError, ebaySentence, type EbayClient } from './client'

// Price per eBay site in its currency, and stock with it. A site's rule turns the store's price into the
// site's currency at the day's rate, adds a percentage and rounds to an ending; a price typed for one
// option and site wins. Price and stock go in bulk, one by one when eBay refuses the bulk.

export type PriceEnding = '.00' | '.95' | '.99' | 'none'

export interface SitePriceRule {
  /** Added on top of the converted price, in percent (may be negative). */
  percent: number
  ending: PriceEnding
}

export const DEFAULT_PRICE_RULE: SitePriceRule = { percent: 0, ending: 'none' }

/** Rules kept as JSON per site in the connection's fields. Unknown or broken entries fall back to no change. */
export function parsePriceRules(json: string | null | undefined): Record<string, SitePriceRule> {
  try {
    const o = JSON.parse(json || '{}')
    const out: Record<string, SitePriceRule> = {}
    for (const [site, r] of Object.entries(o as Record<string, any>)) {
      const percent = Number(r?.percent)
      const ending = ['.00', '.95', '.99', 'none'].includes(r?.ending) ? r.ending : 'none'
      out[site] = { percent: Number.isFinite(percent) ? percent : 0, ending }
    }
    return out
  } catch {
    return {}
  }
}

/** The smallest price with the wanted ending at or above `value` (in cents, so no float drift). */
export function roundToEnding(value: number, ending: PriceEnding): number {
  const cents = Math.round((value + Number.EPSILON) * 100)
  if (ending === 'none') return cents / 100
  const tail = ending === '.00' ? 0 : ending === '.95' ? 95 : 99
  let c = Math.floor(cents / 100) * 100 + tail
  if (c < cents) c += 100
  return c / 100
}

/**
 * The price on a site. `rate` = store currency for one unit of the site's currency (as orders keep it),
 * so the store's price divides by it. A typed price wins.
 */
export function sitePrice(input: { storePrice: number; rate: number; rule?: SitePriceRule | null; typed?: number | null }): number {
  if (input.typed != null && input.typed > 0) return roundToEnding(input.typed, 'none')
  if (!(input.rate > 0)) throw new EbayError('There is no exchange rate for this site today, so its price is not changed.', 0)
  const rule = input.rule ?? DEFAULT_PRICE_RULE
  const raw = (input.storePrice / input.rate) * (1 + rule.percent / 100)
  return roundToEnding(raw, rule.ending)
}

export interface PriceStockRow {
  ebaySku: string
  offerId: string
  quantity?: number | null
  price?: { value: number; currency: string } | null
}

export interface PriceStockResult {
  ebaySku: string
  ok: boolean
  error?: string
}

function requestFor(rows: PriceStockRow[]) {
  const bySku = new Map<string, PriceStockRow[]>()
  for (const r of rows) bySku.set(r.ebaySku, [...(bySku.get(r.ebaySku) ?? []), r])
  return [...bySku.entries()].map(([sku, list]) => {
    const qty = list.find(r => r.quantity != null)?.quantity
    return {
      sku,
      ...(qty != null ? { shipToLocationAvailability: { quantity: Math.max(0, Math.floor(qty)) } } : {}),
      // eBay sells the smaller of the item's and the offer's stock: send both.
      offers: list.map(r => ({
        offerId: r.offerId,
        ...(r.quantity != null ? { availableQuantity: Math.max(0, Math.floor(r.quantity)) } : {}),
        ...(r.price ? { price: { value: r.price.value.toFixed(2), currency: r.price.currency } } : {}),
      })),
    }
  })
}

async function sendBulk(client: EbayClient, rows: PriceStockRow[]): Promise<PriceStockResult[]> {
  const res = await client.raw({ api: 'inventory', path: '/sell/inventory/v1/bulk_update_price_quantity', method: 'POST', body: { requests: requestFor(rows) } })
  const answers: any[] = Array.isArray(res.body?.responses) ? res.body.responses : []
  return [...new Set(rows.map(r => r.ebaySku))].map(sku => {
    const mine = answers.filter(a => String(a.sku) === sku)
    const bad = mine.filter(a => Number(a.statusCode) >= 300)
    if (!mine.length) return { ebaySku: sku, ok: false, error: 'eBay gave no answer for this SKU. It is sent again with the next sync.' }
    if (!bad.length) return { ebaySku: sku, ok: true }
    const words = bad.flatMap(a => (Array.isArray(a.errors) ? a.errors : [])).map((e: any) => ebaySentence({ code: Number(e.errorId) || null, message: String(e.longMessage || e.message || '') }))
    return { ebaySku: sku, ok: false, error: [...new Set(words)].join(' ') || 'eBay refused this change.' }
  })
}

/** Stock and price for many SKUs: 25 to a call; a refused bulk call goes again one SKU at a time. */
export async function pushPriceQuantity(client: EbayClient, rows: PriceStockRow[]): Promise<PriceStockResult[]> {
  const skus = [...new Set(rows.map(r => r.ebaySku))]
  const out: PriceStockResult[] = []
  for (let i = 0; i < skus.length; i += EBAY_LIMITS.bulk) {
    const part = new Set(skus.slice(i, i + EBAY_LIMITS.bulk))
    const chunk = rows.filter(r => part.has(r.ebaySku))
    try {
      out.push(...(await sendBulk(client, chunk)))
    } catch (e) {
      if (!(e instanceof EbayError) || e.status !== 400 || part.size === 1) {
        out.push(...[...part].map(s => ({ ebaySku: s, ok: false, error: e instanceof Error ? e.message : 'eBay refused this change.' })))
        continue
      }
      for (const sku of part) {
        try {
          out.push(...(await sendBulk(client, chunk.filter(r => r.ebaySku === sku))))
        } catch (one) {
          out.push({ ebaySku: sku, ok: false, error: one instanceof Error ? one.message : 'eBay refused this change.' })
        }
      }
    }
  }
  return out
}

/** Only what changed since it was last sent (eBay takes 250 changes per listing and day). */
export function changedOnly(rows: PriceStockRow[], lastSent: Map<string, { quantity?: number | null; price?: number | null }>): PriceStockRow[] {
  return rows.filter(r => {
    const prev = lastSent.get(r.offerId)
    if (!prev) return true
    return (r.quantity != null && r.quantity !== prev.quantity) || (r.price != null && r.price.value !== prev.price)
  })
}
