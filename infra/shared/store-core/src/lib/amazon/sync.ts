import { queryOne, query, getClient } from '@/lib/shared/db'
import { fetchProductsForPush, fetchProduct } from '@/lib/merchant/product-fetch'
import type { PushScope } from '@/lib/channels/brand-approvals'
import { loadProductGate, type ProductGate } from '@/lib/channels/product-choice'
import type { AmazonListing } from './mapper'
import { amazonCanGroup, amazonOfferListing, amazonProductType, familyToAmazon } from '@/lib/channel-standard/amazon'
import { familyFromRow } from '@/lib/channel-standard/family'
import { loadChannelContext, prepareWith, type ChannelContext } from '@/lib/channel-standard/load'
import { resolveRule } from '@/lib/channel-standard/rules'
import type { StandardIssue } from '@/lib/channel-standard/types'
import { applyAmazonMap } from '@/lib/channel-standard/field-maps/apply'
import { amazonFieldCache, loadStoredRows } from '@/lib/channel-standard/field-maps/store'
import type { ChannelField, StoredRow } from '@/lib/channel-standard/field-maps/maps'
import { getBusinessValues } from '@/lib/catalog/site-controls'
import {
  putListingsItem,
  patchListingsItem,
  validateListingsItem,
  deleteListingsItem,
  matchAsin,
  AMAZON_PUSH_DISABLED,
  amazonConfigured,
  getMarketplaceId,
  getListingsRestrictions,
} from './client'
import { listingQuantities } from './stock'
import { submissionProblems } from './submission'
import { requirementsAdvisor, variationThemes } from './product-types'
import { countSyncErrorItems } from '@/lib/merchant/sync-errors'
import { AMAZON_SYNC_IN_PROGRESS_MESSAGE, amazonErrorReason, groupAmazonSyncErrors } from './sync-errors'

// Amazon catalog push — analog of src/lib/merchant/sync.ts (Google).
// Unlike GMC (which has a /products/batch), SP-API Listings Items is one PUT per SKU, so we
// push with a bounded concurrency pool + 429 backoff. Distinct advisory lock from GMC.
const ADMIN_EMAIL = 'jeffistoress@jeffistores.in'
const CONCURRENCY = 5
const SYNC_LOCK_KEY = 84219575
const MAX_RETRIES = 3

export class AmazonSyncInProgressError extends Error {
  constructor() {
    super(AMAZON_SYNC_IN_PROGRESS_MESSAGE)
    this.name = 'AmazonSyncInProgressError'
  }
}

interface SyncResult {
  synced: number
  deleted: number
  /** Products held back because their brand isn't approved for Amazon (brand gating). */
  skipped?: number
  errors: Array<{ sku: string; error: string }>
  /** Units the channel standard held back, with what each lacks (not push failures). */
  heldBack?: Array<{ sku: string; error: string }>
  startedAt: string
  finishedAt: string
}

async function saveSyncStatus(
  result: Partial<SyncResult> & { status: 'running' | 'success' | 'error'; error?: string }
) {
  try {
    await query(
      `INSERT INTO amazon_sync_log (status, synced, deleted, errors, started_at, finished_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING`,
      [
        result.status,
        result.synced ?? 0,
        result.deleted ?? 0,
        result.errors ? JSON.stringify(result.errors) : null,
        result.startedAt ?? new Date().toISOString(),
        result.finishedAt ?? null,
      ]
    )
  } catch (_) {}
}

// PUT one listing with retry/backoff on HTTP 429 (rate limit). For offer-only listings, follow
// with a targeted PATCH of purchasable_offer — a bundled offer-only PUT silently drops the offer
// (listing stays DISCOVERABLE-not-BUYABLE), so the offer must be patched in separately.
// `quantity`: what Amazon should show for this SKU (stock.ts); the listing's own count gives way to it.
async function putWithBackoff(sku: string, listing: any, fba = false, quantity?: number): Promise<void> {
  const offer = listing?.attributes?.purchasable_offer
  // An FBA SKU only takes the price: a PUT carrying our quantity would turn it merchant-fulfilled.
  if (fba) {
    if (!offer) return
    const patched = await patchListingsItem(sku, listing.productType, [{ op: 'replace', path: '/attributes/purchasable_offer', value: offer }])
    const refused = submissionProblems(patched)
    if (refused.length) throw new Error(refused.join('; ').slice(0, 300))
    return
  }
  const availability = listing?.attributes?.fulfillment_availability?.[0]
  const counted = quantity !== undefined && !!availability
  if (counted) listing = { ...listing, attributes: { ...listing.attributes, fulfillment_availability: [{ ...availability, quantity }] } }
  let attempt = 0
  let res: any
  for (;;) {
    try {
      res = await putListingsItem(sku, listing)
      break
    } catch (err: any) {
      const is429 = err?.status === 429
      if (!is429 || attempt >= MAX_RETRIES) throw err
      attempt++
      const retryAfter = Number(err?.retryAfter) || 0
      const waitMs = retryAfter > 0 ? retryAfter * 1000 : 1000 * Math.pow(2, attempt)
      await new Promise(r => setTimeout(r, waitMs))
    }
  }

  const problems = submissionProblems(res)
  if (problems.length) throw new Error(problems.join('; ').slice(0, 300))

  if (listing?.requirements === 'LISTING_OFFER_ONLY' && offer) {
    try {
      await patchListingsItem(sku, listing.productType, [
        { op: 'replace', path: '/attributes/purchasable_offer', value: offer },
      ])
    } catch {
      /* offer patch failure is surfaced by the later status refresh */
    }
  }

  // Without a number of ours the PUT sent the raw count; the next stock run puts it right.
  try {
    await query(`UPDATE amazon_inventory_state SET pushed_qty = $2 WHERE sku = $1`, [sku, counted ? quantity : null])
  } catch {
    /* no stock row yet */
  }

  // The store's lists say "sent" from here on; the next status refresh brings Amazon's own word.
  await query(`INSERT INTO amazon_listing_status (sku, title, status) VALUES ($1, $2, 'pending') ON CONFLICT (sku) DO NOTHING`, [
    sku,
    listing?.attributes?.item_name?.[0]?.value ?? null,
  ]).catch(() => {})

  // Store-on-push: persist the ASIN this SKU is now listed against (highest confidence).
  const asin = (listing?.attributes?.merchant_suggested_asin as any)?.[0]?.value
  if (asin) await persistListedAsin(sku, String(asin)).catch(() => {})
}

// Write the confirmed ASIN back onto the sub-variant, variant or simple product with this SKU.
async function persistListedAsin(sku: string, asin: string): Promise<void> {
  for (const table of ['product_sub_variants', 'product_variants', 'products']) {
    const upd = await query(`UPDATE ${table} SET asin = $1, asin_match = 'listed' WHERE sku = $2`, [asin, sku])
    if ((upd as any)?.rowCount) return
  }
}

/** SKUs the last status refresh saw as fulfilled by Amazon. */
async function fbaSkus(): Promise<Set<string>> {
  const res: any = await query(`SELECT sku FROM amazon_listing_status WHERE summaries->0->>'fulfillmentChannel' = 'AMAZON'`)
  return new Set((res?.rows ?? []).map((r: any) => String(r.sku)))
}

// Run tasks through a fixed-size worker pool (SP-API Listings PUT ~5 rps).
async function runPool<T>(items: T[], worker: (item: T) => Promise<void>): Promise<void> {
  let i = 0
  const workers = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      await worker(items[idx])
    }
  })
  await Promise.all(workers)
}

/** Push the catalogue (or, with a scope, only some brands/categories) to Amazon; unapproved brands are held back. */
export async function syncAllProductsToAmazon(scope: PushScope | null = null): Promise<SyncResult> {
  if (AMAZON_PUSH_DISABLED) {
    const now = new Date().toISOString()
    return {
      synced: 0,
      deleted: 0,
      errors: [{ sku: '__disabled__', error: 'Amazon push is disabled in this environment' }],
      startedAt: now,
      finishedAt: now,
    }
  }
  if (!(await amazonConfigured())) {
    const now = new Date().toISOString()
    return {
      synced: 0,
      deleted: 0,
      errors: [{ sku: '__config__', error: 'Amazon is not connected' }],
      startedAt: now,
      finishedAt: now,
    }
  }
  // Session-level lock held on one dedicated connection for the whole run (pooled query() calls
  // would take and release it on different connections). A dropped connection releases it.
  const client = await getClient()
  let locked = false
  let unlockFailed = false
  try {
    const lockRes = await client.query<{ acquired: boolean }>(`SELECT pg_try_advisory_lock($1) AS acquired`, [
      SYNC_LOCK_KEY,
    ])
    locked = !!lockRes.rows[0]?.acquired
    if (!locked) throw new AmazonSyncInProgressError()
    return await runFullSync(scope)
  } finally {
    if (locked) {
      await client.query(`SELECT pg_advisory_unlock($1)`, [SYNC_LOCK_KEY]).catch(() => {
        unlockFailed = true
      })
    }
    client.release(unlockFailed || undefined)
  }
}

export async function isAmazonSyncRunning(): Promise<boolean> {
  try {
    const row = await queryOne<{ running: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM pg_locks
         WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
           AND classid = 0 AND objid = $1 AND objsubid = 1
       ) AS running`,
      [SYNC_LOCK_KEY]
    )
    return !!row?.running
  } catch {
    return false
  }
}

// Match an ASIN, swallowing catalog API errors (rate limits, transient) so a failed lookup
// degrades to full-create rather than crashing the whole product.
async function safeMatchAsin(input: Parameters<typeof matchAsin>[0]) {
  try {
    return await matchAsin(input)
  } catch {
    return null
  }
}

// Decide the listing strategy for ONE product, unit by unit (sub-variants included):
//   ASIN match  -> offer-only listing (bypasses the brand-creation gate; authorized reseller)
//   no match    -> created through the channel standard (family, theme, unit images)
// Units with a blocking issue (lib/channel-standard/validate.ts) are not created and are reported.
// A stored ASIN is trusted (skip the catalog search) when it came from a GTIN match or a real
// listing — not a fuzzy keyword guess.
const trusted = (asin: string | null, match: string | null) => (asin && (match === 'gtin' || match === 'listed') ? asin : null)

interface AmazonRun {
  marketplaceId: string
  cx: ChannelContext
  themes: Map<string, Promise<string[] | null>>
  /** The store's field map rows and each product type's fields (field maps). */
  maps: StoredRow[]
  fieldsFor: (productType: string) => Promise<ChannelField[] | null>
  business: { name: string | null; address: string | null } | null
  /** What the store lists on Amazon; without it, everything is looked at. */
  choice?: ProductGate
}

async function amazonRun(choice?: ProductGate): Promise<AmazonRun> {
  const [marketplaceId, cx, maps, b] = await Promise.all([
    getMarketplaceId(),
    loadChannelContext('amazon'),
    loadStoredRows('amazon').catch(() => []),
    getBusinessValues().catch(() => null),
  ])
  const business = b && (b.sellerName || b.sellerAddress) ? { name: b.sellerName || null, address: b.sellerAddress || null } : null
  return { marketplaceId, cx, themes: new Map(), maps, fieldsFor: amazonFieldCache(), business, choice }
}

/** Whether the store lists anything of a product on Amazon: all of it, an option or a sub-option. */
const listsAny = (product: any, choice: ProductGate) =>
  choice.all || familyFromRow(product).units.some(u => choice.allows(u.productId, u.variantId, u.subVariantId))

function themesFor(run: AmazonRun, productType: string): Promise<string[] | null> {
  let hit = run.themes.get(productType)
  if (!hit) {
    hit = variationThemes(productType)
    run.themes.set(productType, hit)
  }
  return hit
}

interface Resolved {
  listings: AmazonListing[]
  /** Units held back, with what they lack. */
  blocked: Array<{ sku: string; error: string }>
  issues: StandardIssue[]
  productType: string
}

async function resolveListingsForProduct(product: any, run: AmazonRun): Promise<Resolved> {
  const raw = familyFromRow(product)
  const productType = amazonProductType(raw, resolveRule('amazon', run.cx.rules, raw))
  const themes = await themesFor(run, productType)
  const { family: f, plan, rule, issues } = prepareWith(raw, 'amazon', run.cx, amazonCanGroup(themes))
  const brand = f.brand ?? ''
  const gtinExempt = !!f.brandId && run.cx.exempt.has(f.brandId)
  // Options the store doesn't list are left out here, not in the family: they still tell whose barcode is whose.
  const off = new Set(f.units.filter(u => run.choice?.allows(u.productId, u.variantId, u.subVariantId) === false).map(u => u.key))

  const offers: AmazonListing[] = []
  const offered = new Set<string>()
  for (const u of f.units) {
    if (!u.active || u.price == null || !u.sku || off.has(u.key)) continue
    const asin =
      trusted(u.asin, u.asinMatch) ||
      (await safeMatchAsin({ gtin: u.gtin ?? undefined, brand, mpn: u.mpn ?? undefined, name: `${brand} ${f.name} ${u.values.join(' ')}`.trim() }))?.asin
    if (!asin) continue
    offers.push(amazonOfferListing(f, u, asin, run.marketplaceId))
    offered.add(u.key)
  }

  const errs = issues.filter(i => i.severity === 'error')
  const famErrs = errs.filter(i => !i.unitKey)
  const blocked: Resolved['blocked'] = []
  const skip = new Set([...offered, ...off])
  for (const u of f.units) {
    if (skip.has(u.key)) continue
    const mine = [...famErrs, ...errs.filter(i => i.unitKey === u.key)]
    if (!mine.length) continue
    skip.add(u.key)
    blocked.push({ sku: u.sku ?? f.sku, error: [...new Set(mine.map(i => i.message))].join(' ').slice(0, 300) })
  }
  const built = familyToAmazon(f, plan, rule, { marketplaceId: run.marketplaceId, productType, themes, gtinExempt }, skip)
  const mapped = applyAmazonMap(f, built, productType, { rows: run.maps, fields: await run.fieldsFor(productType), business: run.business, marketplaceId: run.marketplaceId })
  for (const u of f.units) {
    if (!mapped.held.has(u.key)) continue
    const mine = mapped.issues.filter(i => i.unitKey === u.key)
    blocked.push({ sku: u.sku ?? f.sku, error: [...new Set(mine.map(i => i.message))].join(' ').slice(0, 300) })
  }
  return { listings: [...offers, ...mapped.listings], blocked, issues: [...issues, ...mapped.issues], productType }
}

async function runFullSync(scope: PushScope | null): Promise<SyncResult> {
  const startedAt = new Date().toISOString()
  const errors: Array<{ sku: string; error: string }> = []
  const heldBack: Array<{ sku: string; error: string }> = []
  let synced = 0
  let skipped = 0
  const deleted = 0

  const products = await fetchProductsForPush(scope)
  const choice = await loadProductGate('amazon')
  const run = await amazonRun(choice)
  const listings: Array<{ sku: string; listing: unknown }> = []

  for (const product of products) {
    if (!listsAny(product, choice)) continue
    if (!run.cx.allows(product.brand_id)) {
      skipped++
      continue
    }
    try {
      const r = await resolveListingsForProduct(product, run)
      for (const l of r.listings) listings.push({ sku: l.sku, listing: l })
      heldBack.push(...r.blocked)
    } catch (err: any) {
      errors.push({ sku: product.sku, error: amazonErrorReason(err.message) })
    }
  }

  const [fba, stock] = await Promise.all([fbaSkus(), listingQuantities(listings.map(l => l.sku))])
  await runPool(listings, async ({ sku, listing }) => {
    try {
      await putWithBackoff(sku, listing, fba.has(sku), stock.get(sku))
      synced++
    } catch (err: any) {
      errors.push({ sku, error: amazonErrorReason(err.message) })
    }
  })

  const finishedAt = new Date().toISOString()
  const result: SyncResult = { synced, deleted, skipped, errors, heldBack, startedAt, finishedAt }
  await saveSyncStatus({ ...result, status: errors.length ? 'error' : 'success' })
  return result
}

export async function syncProductToAmazon(productId: string): Promise<void> {
  if (AMAZON_PUSH_DISABLED || !(await amazonConfigured())) return
  const product = await fetchProduct(productId)
  if (!product) return
  const run = await amazonRun(await loadProductGate('amazon', [productId]))
  if (!run.cx.allows(product.brand_id)) return

  const { listings } = await resolveListingsForProduct(product, run)
  const [fba, stock] = await Promise.all([fbaSkus(), listingQuantities(listings.map(l => l.sku))])
  for (const l of listings) {
    await putWithBackoff(l.sku, l, fba.has(l.sku), stock.get(l.sku))
  }
}

export async function deleteProductFromAmazon(sku: string): Promise<void> {
  if (AMAZON_PUSH_DISABLED || !(await amazonConfigured())) return
  await deleteListingsItem(sku)
}

// Validate one product's listing(s) against Amazon's productType schema WITHOUT publishing.
// Returns per-SKU issues so we can confirm the mapper before enabling real pushes. This does
// NOT write anything, so it works even with AMAZON_PUSH_DISABLED=true.
export async function validateProductForAmazon(
  productId: string
): Promise<
  Array<{ sku: string; productType: string; requirements?: string; status?: string; issues: any[]; error?: string; requires?: string }>
> {
  if (!(await amazonConfigured()))
    return [{ sku: '__config__', productType: '', issues: [], error: 'Amazon is not connected' }]
  const product = await fetchProduct(productId)
  if (!product) return [{ sku: '__notfound__', productType: '', issues: [], error: 'Product not found' }]

  const out: Array<{
    sku: string
    productType: string
    requirements: string
    status?: string
    issues: any[]
    error?: string
    requires?: string
  }> = []
  const advise = requirementsAdvisor()
  const resolved = await resolveListingsForProduct(product, await amazonRun())
  // What the channel standard found missing comes first, as one row.
  if (resolved.issues.length)
    out.push({
      sku: product.sku,
      productType: resolved.productType,
      requirements: 'STANDARD',
      status: resolved.issues.some(i => i.severity === 'error') ? 'INVALID' : 'VALID',
      issues: resolved.issues.map(i => ({ code: i.code, message: i.message, severity: i.severity.toUpperCase(), attributeNames: [i.field], unitKey: i.unitKey })),
    })
  for (const l of resolved.listings) {
    const requires = await advise([l], product.name)
    try {
      const res = await validateListingsItem(l.sku, l)
      out.push({
        sku: l.sku,
        productType: l.productType,
        requirements: l.requirements,
        status: res?.status,
        issues: res?.issues || [],
        requires,
      })
    } catch (err: any) {
      out.push({ sku: l.sku, productType: l.productType, requirements: l.requirements, issues: [], error: err.message, requires })
    }
  }
  return out
}

export interface AmazonDryRunRow {
  productId: string
  sku: string
  name: string
  brand: string
  strategy: 'offer-only' | 'create'
  asin: string | null
  listable: boolean | null
  postable: boolean | null // VALIDATION_PREVIEW passed (would actually post)
  blockReason?: string // top issue code/message if not postable
  requires?: string // what the product type definition says the listings lack
}

export interface AmazonDryRunReport {
  scanned: number
  offerOnly: number
  create: number
  postable: number
  blocked: number
  rows: AmazonDryRunRow[]
  truncated: boolean
}

// DRY RUN: for up to `limit` active products the store lists on Amazon, report whether each matches an existing ASIN
// (=> offer-only) or would be full-create, whether the matched ASIN is listable, and whether an
// offer VALIDATION_PREVIEW actually passes (postable). Writes NOTHING to Amazon.
export async function dryRunAmazonSync(limit = 100, scope: PushScope | null = null): Promise<AmazonDryRunReport> {
  const choice = await loadProductGate('amazon')
  const products = (await fetchProductsForPush(scope)).filter(p => listsAny(p, choice))
  const slice = products.slice(0, limit)
  const run = await amazonRun(choice)
  const advise = requirementsAdvisor()
  const rows: AmazonDryRunRow[] = []

  for (const product of slice) {
    if (!run.cx.allows(product.brand_id)) {
      rows.push({
        productId: product.id,
        sku: product.sku,
        name: product.name,
        brand: product.brands?.name || '',
        strategy: 'create',
        asin: null,
        listable: false,
        postable: false,
        blockReason: 'Brand not approved for Amazon',
      })
      continue
    }
    try {
      const resolved = await resolveListingsForProduct(product, run)
      const listings = resolved.listings
      const l = listings[0]
      const isOffer = l?.requirements === 'LISTING_OFFER_ONLY'
      const asin = isOffer ? ((l.attributes as any)?.merchant_suggested_asin?.[0]?.value ?? null) : null

      let postable: boolean | null = null
      let blockReason: string | undefined
      if (l) {
        try {
          const res = await validateListingsItem(l.sku, l)
          postable = res?.status === 'VALID'
          if (!postable) {
            const iss = (res?.issues || [])[0]
            blockReason = iss ? `${iss.code || ''}: ${String(iss.message || '').slice(0, 80)}` : 'invalid'
          }
        } catch (err: any) {
          postable = null
          blockReason = err.message?.slice(0, 80)
        }
      }

      let listable: boolean | null = null
      if (asin) {
        try {
          const restrictions = (await getListingsRestrictions(asin))?.restrictions ?? []
          listable = !restrictions.length
          if (!listable) blockReason = String(restrictions[0]?.reasons?.[0]?.message || 'Amazon restricts this ASIN for your account').slice(0, 120)
        } catch {
          listable = null
        }
      }

      // The table shows blockReason, so Amazon's requirements lead it unless the ASIN itself is restricted.
      const requires = await advise(listings, product.name)
      if (requires && postable !== true) blockReason = (listable === false ? [blockReason, requires] : [requires, blockReason]).filter(Boolean).join('. ')
      // Units the standard held back lead: they would never be sent.
      if (resolved.blocked.length) {
        if (!l) postable = false
        blockReason = [`${resolved.blocked.length} unit${resolved.blocked.length === 1 ? '' : 's'} held back: ${resolved.blocked[0].error}`, blockReason].filter(Boolean).join('. ').slice(0, 300)
      }

      rows.push({
        productId: product.id,
        sku: product.sku,
        name: product.name,
        brand: product.brands?.name || '',
        strategy: isOffer ? 'offer-only' : 'create',
        asin,
        listable,
        postable,
        blockReason,
        requires,
      })
    } catch (err: any) {
      rows.push({
        productId: product.id,
        sku: product.sku,
        name: product.name,
        brand: product.brands?.name || '',
        strategy: 'create',
        asin: null,
        listable: null,
        postable: null,
        blockReason: err.message?.slice(0, 80),
      })
    }
  }

  const offerOnly = rows.filter(r => r.strategy === 'offer-only').length
  return {
    scanned: rows.length,
    offerOnly,
    create: rows.length - offerOnly,
    postable: rows.filter(r => r.postable === true).length,
    blocked: rows.filter(r => r.postable === false).length,
    rows,
    truncated: products.length > slice.length,
  }
}

export async function getLastAmazonSyncStatus(): Promise<any> {
  try {
    return await queryOne(`SELECT * FROM amazon_sync_log ORDER BY started_at DESC LIMIT 1`, [])
  } catch (err) {
    return null
  }
}

export async function sendAmazonSyncFailureEmail(result: SyncResult): Promise<void> {
  try {
    // A service should describe what happened; the email service renders and audits it. This
    // built its own SES transport and sent bare <h2>/<ul> HTML, so it looked nothing like the
    // rest of the system's mail and never appeared in /admin/audit?tab=mail_log.
    const { sendOperationalReport } = await import('../email')
    await sendOperationalReport({
      title: 'Amazon Marketplace Sync',
      startedAt: result.startedAt,
      finishedAt: result.finishedAt,
      stats: { Synced: result.synced, Errors: countSyncErrorItems(result.errors) },
      errors: groupAmazonSyncErrors(result.errors, 10).map(g => ({
        sku: `${g.count} item(s): ${g.skus.join(', ')}`,
        error: g.reason,
      })),
      kind: 'amazon_sync_report',
    })
  } catch (_) {}
}
