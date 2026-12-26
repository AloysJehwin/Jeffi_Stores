import { queryOne, query, getClient } from '@/lib/shared/db'
import { attachPriorPrices } from '@/lib/catalog/prior-price'
import { productToGmcItems, gmcItemProblem } from './mapper'
import { fetchProductsForPush, fetchProduct } from './product-fetch'
import { loadBrandGate, type PushScope } from '@/lib/channels/brand-approvals'
import { listedPart, loadProductGate } from '@/lib/channels/product-choice'
import { loadSalesVelocity } from './sales-velocity'
import {
  insertProductInput,
  deleteProductByOfferId,
  listProducts,
  resolveDataSource,
  merchantConfigured,
  GMC_PUSH_DISABLED,
} from './client'
import { catalogBaseUrl } from '@/lib/shared/customer-links'
import { loadFeedPlan } from './feed-plan'
import type { FeedPlan } from './feed-target'
import { SYNC_IN_PROGRESS_MESSAGE, groupSyncErrors, countSyncErrorItems, type MerchantSyncError } from './sync-errors'
import { isReviewRequest } from '@/lib/auth/review-request'

const ADMIN_EMAIL = 'jeffistoress@jeffistores.in'
// The Merchant API has no custombatch: items go as single inserts, CONCURRENCY at a time, in
// chunks of BATCH_SIZE so a chunk that fails as a whole is reported (and can stop the run) as one.
const BATCH_SIZE = 100
const CONCURRENCY = 5
const SYNC_LOCK_KEY = 84219573
// Consecutive whole-chunk failures with the same message before the rest of the run is skipped.
const MAX_REPEATED_BATCH_FAILURES = 3

// Abroad the items, their ids and the data source follow the store's country. India's calls keep the arguments they
// always had, so nothing about its products changes.
const planOpts = (plan: FeedPlan) => (plan.abroad ? { plan } : {})
const targetArgs = (plan: FeedPlan): [] | [FeedPlan['target']] => (plan.abroad ? [plan.target] : [])

export class MerchantSyncInProgressError extends Error {
  constructor() {
    super(SYNC_IN_PROGRESS_MESSAGE)
    this.name = 'MerchantSyncInProgressError'
  }
}

interface SyncResult {
  synced: number
  deleted: number
  /** Products held back because their brand isn't allowed on Google (Merchant → brand approvals). */
  skipped?: number
  errors: MerchantSyncError[]
  startedAt: string
  finishedAt: string
}

// Offer ids Google holds from our API data source (products from other sources are left alone).
async function getExistingGmcOfferIds(dataSource: string): Promise<Set<string>> {
  const offerIds = new Set<string>()
  let pageToken: string | undefined

  do {
    const res = await listProducts(pageToken)
    for (const item of res.products || []) {
      if (item.offerId && (!item.dataSource || item.dataSource === dataSource)) offerIds.add(item.offerId)
    }
    pageToken = res.nextPageToken
  } while (pageToken)

  return offerIds
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

async function saveSyncStatus(
  result: Partial<SyncResult> & { status: 'running' | 'success' | 'error'; error?: string }
) {
  // A review session pushes to its own Merchant Center: the store's sync history stays the store's.
  if (await isReviewRequest()) return
  try {
    await query(
      `INSERT INTO merchant_sync_log (status, synced, deleted, errors, started_at, finished_at)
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

/** Push the catalogue (or, with a scope, only some brands, categories or products) to Google Merchant Center. */
export async function syncAllProductsToMerchant(scope: PushScope | null = null): Promise<SyncResult> {
  if (GMC_PUSH_DISABLED) {
    const now = new Date().toISOString()
    return {
      synced: 0,
      deleted: 0,
      errors: [{ sku: '__disabled__', error: 'GMC push is disabled in this environment' }],
      startedAt: now,
      finishedAt: now,
    }
  }
  if (!(await merchantConfigured())) {
    const now = new Date().toISOString()
    return {
      synced: 0,
      deleted: 0,
      errors: [{ sku: '__config__', error: 'Google Merchant is not connected' }],
      startedAt: now,
      finishedAt: now,
    }
  }
  // Session-level advisory lock held on one dedicated connection for the whole run: a second
  // request is refused, and a crashed pod drops the connection, which releases the lock.
  const client = await getClient()
  let locked = false
  let unlockFailed = false
  try {
    const lockRes = await client.query<{ acquired: boolean }>(`SELECT pg_try_advisory_lock($1) AS acquired`, [
      SYNC_LOCK_KEY,
    ])
    locked = !!lockRes.rows[0]?.acquired
    if (!locked) throw new MerchantSyncInProgressError()
    return await runFullSync(scope)
  } finally {
    if (locked) {
      await client.query(`SELECT pg_advisory_unlock($1)`, [SYNC_LOCK_KEY]).catch(() => {
        unlockFailed = true
      })
    }
    // Destroy rather than pool a connection that may still hold the lock.
    client.release(unlockFailed || undefined)
  }
}

export async function isMerchantSyncRunning(): Promise<boolean> {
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

/** The store's lists follow what was sent and taken down; the next status refresh brings Google's own word. */
async function noteSent(items: any[]): Promise<void> {
  if (!items.length || (await isReviewRequest())) return
  await query(
    `INSERT INTO merchant_gmc_status (offer_id, title, status, item_group_id, link)
     SELECT DISTINCT ON (offer_id) offer_id, title, 'pending', item_group_id, link FROM jsonb_to_recordset($1::jsonb) AS i(offer_id text, title text, item_group_id text, link text)
     ON CONFLICT (offer_id) DO NOTHING`,
    [JSON.stringify(items.map(i => ({ offer_id: i.offerId, title: i.productAttributes?.title, item_group_id: i.productAttributes?.itemGroupId, link: i.productAttributes?.link })))]
  ).catch(() => {})
}

async function noteGone(offerId: string): Promise<void> {
  if (await isReviewRequest()) return
  await query(`DELETE FROM merchant_gmc_status WHERE offer_id = $1`, [offerId]).catch(() => {})
}

async function runFullSync(scope: PushScope | null): Promise<SyncResult> {
  const startedAt = new Date().toISOString()
  const errors: MerchantSyncError[] = []
  let synced = 0
  let deleted = 0
  let skipped = 0

  const finish = async () => {
    const result: SyncResult = { synced, deleted, skipped, errors, startedAt, finishedAt: new Date().toISOString() }
    await saveSyncStatus({ ...result, status: errors.length ? 'error' : 'success' })
    return result
  }

  const plan = await loadFeedPlan()
  let dataSource: string
  try {
    dataSource = await resolveDataSource(...targetArgs(plan))
  } catch (err: any) {
    errors.push({ sku: '__datasource__', error: err?.message || 'Merchant API data source unavailable' })
    return finish()
  }

  const baseUrl = await catalogBaseUrl()
  const products = await attachPriorPrices(await fetchProductsForPush(scope))
  const velocity = await loadSalesVelocity()
  const gate = await loadBrandGate('gmc')
  const choice = await loadProductGate('gmc')
  const allItems: any[] = []
  const activeOfferIds = new Set<string>()
  // Offers of products (or options) whose brand isn't allowed, or that the store doesn't list on Google: never pushed,
  // and taken down if Google has them.
  const blockedOfferIds = new Set<string>()

  for (const product of products) {
    try {
      const all = productToGmcItems(product, baseUrl, { velocity, ...planOpts(plan) })
      const allowed = gate.allows(product.brand_id)
      if (!allowed) skipped++
      const listed = allowed ? listedPart(product, choice) : null
      const items = listed === product ? all : listed ? productToGmcItems(listed, baseUrl, { velocity, ...planOpts(plan) }) : []
      if (listed !== product) {
        const sent = new Set(items.map(i => i.offerId))
        for (const item of all) if (item.offerId && !sent.has(item.offerId)) blockedOfferIds.add(item.offerId)
      }
      for (const item of items) {
        activeOfferIds.add(item.offerId)
        const problem = gmcItemProblem(item)
        if (problem) errors.push({ sku: item.offerId || product.sku, error: problem })
        else allItems.push(item)
      }
    } catch (err: any) {
      errors.push({ sku: product.sku, error: err.message })
    }
  }

  let lastBatchError = ''
  let repeatedFailures = 0
  for (let i = 0; i < allItems.length; i += BATCH_SIZE) {
    const batch = allItems.slice(i, i + BATCH_SIZE)
    if (repeatedFailures >= MAX_REPEATED_BATCH_FAILURES) {
      errors.push({
        sku: `batch-${i}`,
        error: `Skipped after ${MAX_REPEATED_BATCH_FAILURES} batches failed in a row: ${lastBatchError}`,
        items: allItems.length - i,
      })
      break
    }
    const outcomes = await mapLimit(batch, CONCURRENCY, async item => {
      try {
        await insertProductInput(item, { dataSource })
        return null
      } catch (err: any) {
        return String(err?.message || 'Rejected by Google')
      }
    })
    const failed = outcomes.filter((o): o is string => o !== null)
    synced += batch.length - failed.length
    await noteSent(batch.filter((_, idx) => outcomes[idx] === null))
    // A chunk where every insert failed for the same reason (auth, quota, outage) is one entry.
    if (failed.length === batch.length && new Set(failed).size === 1) {
      repeatedFailures = failed[0] === lastBatchError ? repeatedFailures + 1 : 1
      lastBatchError = failed[0]
      errors.push({ sku: `batch-${i}`, error: failed[0], items: batch.length })
      continue
    }
    repeatedFailures = 0
    outcomes.forEach((o, idx) => {
      if (o !== null) errors.push({ sku: batch[idx].offerId, error: o })
    })
  }

  // Nothing to take down: no need to ask for every offer Google has.
  if (scope && !blockedOfferIds.size) return finish()
  try {
    const existingIds = await getExistingGmcOfferIds(dataSource)
    for (const offerId of existingIds) {
      // A push of some brands, categories or products only takes down its own held-back offers; a full push also
      // removes offers for products that are gone.
      if (scope ? blockedOfferIds.has(offerId) : !activeOfferIds.has(offerId)) {
        try {
          await deleteProductByOfferId(offerId, dataSource, ...targetArgs(plan))
          await noteGone(offerId)
          deleted++
        } catch (err: any) {
          errors.push({ sku: offerId, error: err.message })
        }
      }
    }
  } catch (err: any) {
    errors.push({ sku: '__list__', error: err.message })
  }

  return finish()
}

export async function syncProductToMerchant(productId: string): Promise<void> {
  if (GMC_PUSH_DISABLED || !(await merchantConfigured())) return
  const row = await fetchProduct(productId)

  if (!row) return
  if (!(await loadBrandGate('gmc')).allows(row.brand_id)) return
  const product = listedPart(row, await loadProductGate('gmc', [productId]))
  if (!product) return

  // Inactive products stay in the feed as out_of_stock (handled by productToGmcItems),
  // so we upsert them rather than delete.
  await attachPriorPrices([product])
  const plan = await loadFeedPlan()
  const items = productToGmcItems(product, await catalogBaseUrl(), { velocity: await loadSalesVelocity(), ...planOpts(plan) })
  const dataSource = plan.abroad ? await resolveDataSource(plan.target) : null
  for (const item of items) {
    if (gmcItemProblem(item)) continue
    await (dataSource ? insertProductInput(item, { dataSource }) : insertProductInput(item))
    await noteSent([item])
  }
}

export async function getLastSyncStatus(): Promise<any> {
  try {
    return await queryOne(`SELECT * FROM merchant_sync_log ORDER BY started_at DESC LIMIT 1`, [])
  } catch (err) {
    console.error('[route]', err)
    return null
  }
}

export async function sendSyncFailureEmail(result: SyncResult): Promise<void> {
  if (await isReviewRequest()) return
  try {
    const { sendOperationalReport } = await import('../email')
    await sendOperationalReport({
      title: 'Google Merchant Sync',
      startedAt: result.startedAt,
      finishedAt: result.finishedAt,
      stats: { Synced: result.synced, Deleted: result.deleted, Errors: countSyncErrorItems(result.errors) },
      errors: groupSyncErrors(result.errors, 10).map(g => ({
        sku: `${g.count} item(s): ${g.skus.join(', ')}`,
        error: g.reason,
      })),
      kind: 'merchant_sync_report',
    })
  } catch (err) {
    console.error('[route]', err)
  }
}
