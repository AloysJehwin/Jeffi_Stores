import 'server-only'
import { query, queryOne, queryMany, withTransaction } from '@/lib/shared/db'
import { deriveCode, type WarehouseInput } from './schemas'
import { deactivateWarehouseAtProviders, setDefaultAtProviders, syncWarehouseToProviders } from './provider-sync'
import { invalidateSiteControlsCache } from '@/lib/catalog/site-controls'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { countryNameFor } from '@/lib/shared/address-formats'
import { OPEN_ORDER_SQL, type ProviderLocation, type Warehouse, type WarehouseRow } from './types'
import { binCountSql, codeLockedSql, syncOpenShelf } from './open-shelf'

export { warehouseSchema, warehousePatchSchema, deriveCode, type WarehouseInput } from './schemas'

export type WhResult<T = Warehouse> = { ok: true; warehouse: T } | { ok: false; error: string; status: number }
const fail = (error: string, status = 400): { ok: false; error: string; status: number } => ({ ok: false, error, status })
export const CODE_LOCKED = 'The code is locked: shelf labels already use it'

const COLS = [
  'name', 'code', 'address', 'address_line2', 'contact_name', 'phone', 'email', 'city', 'state', 'pincode',
  'country', 'gstin', 'opens_at', 'closes_at', 'cutoff_time', 'working_days',
] as const

async function uniqueCode(name: string, wanted?: string | null, exceptId?: string): Promise<string> {
  const base = (wanted?.trim() || deriveCode(name)).toUpperCase()
  for (let i = 0; i < 50; i++) {
    const code = i === 0 ? base : `${base}${i + 1}`
    const hit = await queryOne(`SELECT 1 FROM warehouses WHERE code = $1 AND ($2::uuid IS NULL OR id <> $2)`, [code, exceptId ?? null])
    if (!hit) return code
  }
  return `${base}${Date.now() % 10000}`
}

export async function listWarehouses(opts: { activeOnly?: boolean } = {}): Promise<WarehouseRow[]> {
  const rows = await queryMany<Omit<WarehouseRow, 'providers'>>(
    `SELECT w.*,
            (SELECT COUNT(*)::int FROM product_warehouses pw WHERE pw.warehouse_id = w.id) AS product_count,
            (SELECT COUNT(*)::int FROM orders o WHERE o.warehouse_id = w.id AND ${OPEN_ORDER_SQL}) AS open_order_count,
            ${binCountSql('w')} AS bin_count,
            ${codeLockedSql('w')} AS code_locked
       FROM warehouses w
      ${opts.activeOnly ? 'WHERE w.is_active' : ''}
      ORDER BY w.is_default DESC, w.is_active DESC, w.name`
  )
  const providers = await queryMany<ProviderLocation>(`SELECT * FROM warehouse_provider_locations ORDER BY provider`)
  return rows.map(r => ({ ...r, providers: providers.filter(p => p.warehouse_id === r.id) }))
}

export async function getWarehouse(id: string): Promise<WarehouseRow | null> {
  return (await listWarehouses()).find(w => w.id === id) ?? null
}

/**
 * The default warehouse is the store's ship-from: mirror it into the delhivery_* site settings that the
 * delivery charge, the expected-delivery origin and shipment booking read. A pincode that is not 6 digits
 * leaves the stored origin untouched. The provider's registered name wins over the warehouse name.
 */
export async function syncDefaultToSiteSettings(id: string): Promise<void> {
  const w = await queryOne<Warehouse>(`SELECT * FROM warehouses WHERE id = $1 AND is_default AND is_active`, [id])
  if (!w) return
  const remote = await queryOne<{ remote_name: string | null }>(
    `SELECT remote_name FROM warehouse_provider_locations WHERE warehouse_id = $1 AND provider = 'delhivery' AND status = 'synced'`,
    [id]
  )
  const name = remote?.remote_name || w.name
  const settings: Array<[string, string]> = [
    ['delhivery_pickup_location', name],
    ['delhivery_seller_name', name],
    ['delhivery_seller_address', [w.address, w.address_line2].filter(Boolean).join(', ')],
    ['delhivery_seller_phone', w.phone ?? ''],
  ]
  if (/^\d{6}$/.test(w.pincode ?? '')) settings.push(['delhivery_origin_pincode', w.pincode as string])
  for (const [key, value] of settings) {
    await query(
      `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [key, value]
    )
  }
  invalidateSiteControlsCache()
}

async function isCodeLocked(id: string): Promise<boolean> {
  return !!(await queryOne<{ locked: boolean }>(`SELECT ${codeLockedSql('w')} AS locked FROM warehouses w WHERE w.id = $1`, [id]))?.locked
}

/** The country a warehouse gets when none is given: the store's, by its English name, as India's is written. */
async function storeCountryName(): Promise<string> {
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  return region.isIndia ? 'India' : countryNameFor(region.country)
}

/** Makes the warehouse and its open shelf together. `exactCode` refuses a taken code instead of suffixing it. */
export async function createWarehouse(input: WarehouseInput, opts: { exactCode?: boolean } = {}): Promise<WhResult> {
  const country = input.country || (await storeCountryName())
  const wanted = input.code?.trim().toUpperCase()
  if (opts.exactCode && wanted && (await queryOne(`SELECT 1 FROM warehouses WHERE code = $1`, [wanted])))
    return fail('Warehouse code already exists', 409)
  const code = await uniqueCode(input.name, input.code)
  const count = await queryOne<{ n: number }>(`SELECT COUNT(*)::int AS n FROM warehouses WHERE is_active`)
  const makeDefault = !!input.is_default || !count?.n
  const vals = COLS.map(k => {
    if (k === 'code') return code
    if (k === 'country') return country
    if (k === 'working_days') return input.working_days?.length ? input.working_days : [1, 2, 3, 4, 5, 6]
    return (input as Record<string, unknown>)[k] || null
  })
  const row = await withTransaction(async c => {
    if (makeDefault) await c.query(`UPDATE warehouses SET is_default = false WHERE is_default`)
    const r = await c.query<Warehouse>(
      `INSERT INTO warehouses (${COLS.join(', ')}, is_default)
       VALUES (${COLS.map((_, i) => `$${i + 1}`).join(', ')}, $${COLS.length + 1}) RETURNING *`,
      [...vals, makeDefault]
    )
    await syncOpenShelf(c, r.rows[0])
    return r.rows[0]
  })
  await syncWarehouseToProviders(row.id).catch(() => {})
  if (makeDefault) await syncDefaultToSiteSettings(row.id).catch(() => {})
  if (makeDefault) await setDefaultAtProviders(row.id).catch(() => {})
  return { ok: true, warehouse: row }
}

export async function updateWarehouse(id: string, input: Partial<WarehouseInput>): Promise<WhResult> {
  const cur = await queryOne<Warehouse>(`SELECT * FROM warehouses WHERE id = $1`, [id])
  if (!cur) return fail('Warehouse not found', 404)
  const sets: string[] = []
  const params: unknown[] = []
  let recode = false
  for (const k of COLS) {
    if (!(k in input)) continue
    let v: unknown = (input as Record<string, unknown>)[k] || null
    if (k === 'code') {
      // A blank code keeps the current one.
      const wanted = (v as string | null)?.trim().toUpperCase()
      if (!wanted || wanted === cur.code) continue
      if (await isCodeLocked(id)) return fail(CODE_LOCKED, 409)
      v = await uniqueCode(input.name ?? cur.name, wanted, id)
      recode = v !== cur.code
    }
    if ((k === 'name' || k === 'country') && !v) continue
    params.push(v)
    sets.push(`${k} = $${params.length}`)
  }
  params.push(id)
  await withTransaction(async c => {
    const r = sets.length
      ? await c.query<Warehouse>(`UPDATE warehouses SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`, params)
      : await c.query<Warehouse>(`SELECT * FROM warehouses WHERE id = $1`, [id])
    await syncOpenShelf(c, r.rows[0], { recode })
  })
  if (input.is_default && !cur.is_default) return setDefaultWarehouse(id)
  const fresh = (await queryOne<Warehouse>(`SELECT * FROM warehouses WHERE id = $1`, [id]))!
  if (fresh.is_active) await syncWarehouseToProviders(id).catch(() => {})
  if (fresh.is_default) await syncDefaultToSiteSettings(id).catch(() => {})
  return { ok: true, warehouse: fresh }
}

export async function setDefaultWarehouse(id: string): Promise<WhResult> {
  const cur = await queryOne<Warehouse>(`SELECT * FROM warehouses WHERE id = $1`, [id])
  if (!cur) return fail('Warehouse not found', 404)
  if (!cur.is_active) return fail('Activate the warehouse before making it the default', 409)
  await withTransaction(async c => {
    await c.query(`UPDATE warehouses SET is_default = false, updated_at = NOW() WHERE is_default AND id <> $1`, [id])
    await c.query(`UPDATE warehouses SET is_default = true, updated_at = NOW() WHERE id = $1`, [id])
  })
  await syncWarehouseToProviders(id).catch(() => {})
  await syncDefaultToSiteSettings(id).catch(() => {})
  await setDefaultAtProviders(id).catch(() => {})
  return { ok: true, warehouse: { ...cur, is_default: true } }
}

export async function setWarehouseActive(id: string, active: boolean): Promise<WhResult> {
  const cur = await queryOne<Warehouse>(`SELECT * FROM warehouses WHERE id = $1`, [id])
  if (!cur) return fail('Warehouse not found', 404)
  if (!active && cur.is_default) return fail('Make another warehouse the default before deactivating this one', 409)
  await withTransaction(async c => {
    await c.query(`UPDATE warehouses SET is_active = $2, updated_at = NOW() WHERE id = $1`, [id, active])
    await syncOpenShelf(c, { ...cur, is_active: active })
  })
  if (active) await syncWarehouseToProviders(id).catch(() => {})
  else await deactivateWarehouseAtProviders(id).catch(() => {})
  return { ok: true, warehouse: { ...cur, is_active: active } }
}

/** Refuses while the warehouse still has bins, stock, assigned products or open orders. Its open shelf goes with it. */
export async function removeWarehouse(id: string): Promise<WhResult<WarehouseRow>> {
  const w = await getWarehouse(id)
  if (!w) return fail('Warehouse not found', 404)
  if (w.is_default) return fail('The default warehouse cannot be removed', 409)
  if (w.bin_count) return fail(`It still has ${w.bin_count} shelf locations`, 409)
  if (w.code_locked) return fail('It still holds stock on its open shelf', 409)
  if (w.product_count) return fail(`It still has ${w.product_count} assigned products`, 409)
  if (w.open_order_count) return fail(`It still has ${w.open_order_count} open orders`, 409)
  await deactivateWarehouseAtProviders(id).catch(() => {})
  await query(`DELETE FROM warehouse_provider_locations WHERE warehouse_id = $1`, [id])
  await query(`DELETE FROM warehouses WHERE id = $1`, [id])
  return { ok: true, warehouse: w }
}
