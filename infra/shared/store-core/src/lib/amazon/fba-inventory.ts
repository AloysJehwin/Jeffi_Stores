import { queryMany } from '@/lib/shared/db'
import { resolveAmazonCreds } from '@/lib/integrations/resolve'
import { spApiRequest } from './client'

// FBA Inventory API summaries: what Amazon holds in its warehouses. For reading only; it never moves
// our stock or what we push to Amazon.

type Db = { query: (s: string, p?: any[]) => Promise<any> }

const PATH = '/fba/inventory/v1/summaries'
const PAGE_PAUSE_MS = 550 // 2 requests a second; a next page token dies 30 seconds after it is made
const MAX_PAGES = 1000
const RETRIES = 3

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const int = (v: unknown) => Math.round(Number(v) || 0)

// Short waits, so a throttled page is retried before its token expires.
async function get(query: Record<string, string | undefined>): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await spApiRequest('GET', PATH, { query })
    } catch (e: any) {
      if (e?.status !== 429 || attempt >= RETRIES) throw e
      await sleep(1000 * 2 ** attempt)
    }
  }
}

export function mapInventory(s: any) {
  const d = s?.inventoryDetails ?? {}
  return {
    sku: String(s?.sellerSku ?? ''),
    fnsku: String(s?.fnSku ?? ''),
    asin: s?.asin ?? null,
    name: s?.productName ?? null,
    fulfillable: int(d.fulfillableQuantity),
    inboundWorking: int(d.inboundWorkingQuantity),
    inboundShipped: int(d.inboundShippedQuantity),
    inboundReceiving: int(d.inboundReceivingQuantity),
    reserved: int(d.reservedQuantity?.totalReservedQuantity),
    unfulfillable: int(d.unfulfillableQuantity?.totalUnfulfillableQuantity),
    total: int(s?.totalQuantity),
  }
}

/** Every page, or a throw: a partial list must never replace the stored one. */
async function readSummaries(): Promise<any[]> {
  const creds = await resolveAmazonCreds()
  const query = { details: 'true', granularityType: 'Marketplace', granularityId: creds.marketplaceId, marketplaceIds: creds.marketplaceId }
  const out: any[] = []
  let nextToken: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    if (page) await sleep(PAGE_PAUSE_MS)
    const res = await get({ ...query, nextToken })
    const list = res?.payload?.inventorySummaries
    if (!Array.isArray(list)) throw new Error('Amazon returned no FBA inventory list')
    out.push(...list)
    nextToken = res?.pagination?.nextToken ?? res?.payload?.pagination?.nextToken
    if (!nextToken) return out
  }
  throw new Error('Amazon returned too many pages of FBA inventory')
}

/** Replaces the stored list with a complete read. The caller holds the job lock. */
export async function syncFbaInventory(db: Db): Promise<number> {
  const rows = (await readSummaries()).map(mapInventory).filter(r => r.sku)
  await db.query('BEGIN')
  try {
    await db.query('DELETE FROM amazon_fba_inventory')
    for (const r of rows) {
      await db.query(
        `INSERT INTO amazon_fba_inventory (sku, fnsku, asin, name, fulfillable, inbound_working, inbound_shipped, inbound_receiving, reserved, unfulfillable, total, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now())
         ON CONFLICT (sku, fnsku) DO UPDATE SET asin=EXCLUDED.asin, name=EXCLUDED.name, fulfillable=EXCLUDED.fulfillable,
           inbound_working=EXCLUDED.inbound_working, inbound_shipped=EXCLUDED.inbound_shipped, inbound_receiving=EXCLUDED.inbound_receiving,
           reserved=EXCLUDED.reserved, unfulfillable=EXCLUDED.unfulfillable, total=EXCLUDED.total, updated_at=now()`,
        [r.sku, r.fnsku, r.asin, r.name, r.fulfillable, r.inboundWorking, r.inboundShipped, r.inboundReceiving, r.reserved, r.unfulfillable, r.total]
      )
    }
    await db.query('COMMIT')
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    throw e
  }
  return rows.length
}

/** Orders & stock tab. */
export async function loadFbaInventory() {
  const rows = await queryMany<any>(`SELECT * FROM amazon_fba_inventory ORDER BY name NULLS LAST, sku LIMIT 2000`)
  return { fba: rows }
}
