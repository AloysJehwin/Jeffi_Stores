import { randomUUID } from 'node:crypto'
import { queryMany } from '@/lib/shared/db'
import type { ListingRow, ListingTaskResult } from '../adapter'
import { categoryTreeId, sitePolicies, suggestCategories, type EbayAspect, type SitePolicies, type SitePolicy } from './catalog'
import { EbayError, type EbayClient } from './client'
import { parseSites, type EbaySite } from './config'
import { listOnSite, refuseOnSite } from './list'
import type { EbaySiteSetup } from './listing'
import { parsePriceRules } from './pricing'
import type { RateSource } from './rates'
import { categoryChoice } from './store'

// The shared "send to the channel" button for eBay: each chosen product goes to every site the store sells on, at
// once (eBay answers each call), so the task the sync checks later only reads back what eBay said per SKU.

const KINDS = { payment: 'payment', return: 'return', fulfillment: 'shipping' } as const

/** The site's default policy of a kind, else its only one; several and none marked default is a question for staff. */
export function pickPolicies(p: SitePolicies, site: EbaySite): { policies: EbaySiteSetup['policies'] | null; problems: string[] } {
  const problems: string[] = []
  const pick = (list: SitePolicy[], kind: keyof typeof KINDS) => {
    const one = list.find(x => x.isDefault) ?? (list.length === 1 ? list[0] : null)
    if (!one) problems.push(list.length ? `${site.name} has ${list.length} ${KINDS[kind]} policies and none is the default: mark one as the default at eBay.` : `Make a ${KINDS[kind]} policy for ${site.name} at eBay (Account › Business policies).`)
    return one?.id ?? ''
  }
  const policies = { payment: pick(p.payment, 'payment'), return: pick(p.return, 'return'), fulfillment: pick(p.fulfillment, 'fulfillment') }
  return { policies: problems.length ? null : policies, problems }
}

export interface SubmitDeps {
  client: EbayClient
  appClient: EbayClient
  fields: Record<string, string>
  storeCurrency: string
  rateSource: RateSource
}

interface ProductFacts {
  categoryId: string | null
  name: string
  regulatory: EbaySiteSetup['regulatory']
}

// The product's maker and importer, else its brand's; eBay's EU sites (GPSR) take the importer as the responsible person.
async function productFacts(productIds: string[]): Promise<Map<string, ProductFacts>> {
  const rows = await queryMany<{ id: string; category_id: string | null; name: string; maker: string | null; maker_address: string | null; importer: string | null; importer_address: string | null }>(
    `SELECT p.id, p.category_id, p.name,
            COALESCE(p.manufacturer_name, b.manufacturer_name) AS maker, COALESCE(p.manufacturer_address, b.manufacturer_address) AS maker_address,
            COALESCE(p.importer_name, b.importer_name) AS importer, COALESCE(p.importer_address, b.importer_address) AS importer_address
       FROM products p LEFT JOIN brands b ON b.id = p.brand_id WHERE p.id = ANY($1::uuid[])`,
    [productIds]
  )
  return new Map(
    rows.map(r => [
      r.id,
      {
        categoryId: r.category_id,
        name: r.name,
        regulatory: r.maker
          ? {
              manufacturer: { companyName: r.maker, ...(r.maker_address ? { addressLine1: r.maker_address } : {}) },
              responsiblePersons: r.importer ? [{ companyName: r.importer, ...(r.importer_address ? { addressLine1: r.importer_address } : {}), types: ['EUResponsiblePerson'] }] : [],
            }
          : null,
      },
    ])
  )
}

async function productsOf(skus: string[]): Promise<string[]> {
  const rows = await queryMany<{ product_id: string }>(
    `SELECT DISTINCT product_id FROM marketplace_listings WHERE channel = 'ebay' AND lower(marketplace_sku) = ANY($1::text[])`,
    [skus.map(s => s.toLowerCase())]
  )
  return rows.map(r => r.product_id)
}

/** Lists the products behind the rows on every site; what eBay or the setup refused is kept on the offers in words. */
export async function submitToEbay(rows: ListingRow[], d: SubmitDeps): Promise<{ taskId: string; refused: string[] }> {
  const sites = parseSites(d.fields.sites)
  if (!sites.length) throw new EbayError('Choose the eBay sites you sell on in the eBay settings first.', 0)
  const location = (d.fields.location_key ?? '').trim()
  const productIds = await productsOf(rows.map(r => r.sku))
  const cats = await productFacts(productIds)
  const rules = parsePriceRules(d.fields.price_rules)
  const refused: string[] = []
  for (const site of sites) {
    const rate = await d.rateSource(site.currency, d.storeCurrency).catch(() => null)
    const { policies, problems } = pickPolicies(await sitePolicies(d.client, site.id), site)
    for (const productId of productIds) {
      const cat = cats.get(productId)
      const choice = await categoryChoice(cat?.categoryId ?? null, site.id)
      const missing = [...problems]
      if (!location) missing.push('Type the ship-from location name in the eBay settings.')
      if (!choice) {
        const hint = await suggestCategories(d.appClient, await categoryTreeId(d.appClient, site.id), cat?.name ?? '').catch(() => [])
        missing.push(`Confirm eBay's category for this product's category on ${site.name}${hint[0] ? ` (eBay suggests ${[...hint[0].path, hint[0].name].join(' › ')})` : ''}.`)
      }
      if (missing.length || !choice || !policies) {
        await refuseOnSite(productId, site.id, missing.join(' '))
        refused.push(`${cat?.name ?? productId} on ${site.name}: ${missing.join(' ')}`)
        continue
      }
      const setup: EbaySiteSetup = { site, categoryId: choice.ebayCategoryId, condition: choice.condition ?? 'NEW', policies, locationKey: location, aspects: choice.aspects as EbayAspect[], regulatory: site.gpsr ? cat?.regulatory ?? null : null }
      const r = await listOnSite(d.client, productId, setup, { rate, rule: rules[site.id] }).catch(async e => {
        if (!(e instanceof EbayError)) throw e
        // No rate for the site's currency, or a product without a price: said on that site's row.
        await refuseOnSite(productId, site.id, e.message)
        return { listingId: null, warnings: [], refused: e.message }
      })
      if (r.refused) refused.push(`${cat?.name ?? productId} on ${site.name}: ${r.refused}`)
    }
  }
  return { taskId: `ebay-${randomUUID()}`, refused }
}

/** What eBay said per SKU of a task, read back from the offers: live when every site took it. */
export async function ebayTaskResult(taskId: string): Promise<ListingTaskResult> {
  const offers = await queryMany<{ sku: string; site: string; status: string; listing_id: string | null; issues: string[] | null }>(
    `SELECT l.marketplace_sku AS sku, o.site, o.status, o.listing_id, o.issues
       FROM marketplace_listing_tasks t
       JOIN marketplace_listings l ON l.id = ANY(t.listing_ids)
       LEFT JOIN ebay_offers o ON o.our_sku = l.marketplace_sku
      WHERE t.channel = 'ebay' AND t.task_id = $1`,
    [taskId]
  )
  const bySku = new Map<string, typeof offers>()
  for (const o of offers) bySku.set(o.sku, [...(bySku.get(o.sku) ?? []), o])
  const rows = [...bySku].map(([sku, list]) => {
    const placed = list.filter(o => o.site)
    // Live while one site lists it; a site that refused, or refused a later change, is a note on the row.
    const onEbay = placed.filter(o => o.status === 'listed' || o.listing_id)
    const bad = placed.filter(o => o.status !== 'listed')
    return {
      sku,
      ok: onEbay.length > 0,
      listingRef: placed.find(o => o.listing_id)?.listing_id ?? null,
      issues: placed.length ? bad.flatMap(o => (o.issues ?? []).map(i => `${o.site}: ${i}`)) : ['Not listed on any eBay site: check the eBay settings.'],
    }
  })
  const okCount = rows.filter(r => r.ok).length
  return { taskId, status: !rows.length ? 'failed' : okCount === rows.length ? 'done' : okCount ? 'partial' : 'failed', rows }
}
