import 'server-only'
import type { PoolClient } from 'pg'
import { countryInfo, isSupportedStoreCurrency, isValidTimeZone } from '@jeffi/i18n'
import { clearTenantCache, controlPlanePool, getTenant } from '@/lib/tenant-registry'
import { INDIA_REGION, TAX_REGIMES, defaultsForCountry, invalidateStoreRegionCache, isIndiaStore, type StoreRegion, type TaxRegime } from '@/lib/region'
import { controllerAudit } from '@/lib/controller-auth/audit'
import { withTenantAdminPool, type TenantDbTarget } from '@controller/lib/provisioning/tenant-admin-pool'
import { subscribedCurrency } from './country-prices'
import { normalCountry } from './signup-countries'
import { readTenantRegion, regionSettings, repriceAsEntered, writeTenantRegion } from './tenant-region'

// Staff changes to a store's region. Currency and country lock once money is recorded in the store: any row in
// MONEY_TABLES, whose amounts are in the store currency. The store's site_settings are written in the transaction
// that checks the lock, then the tenants row (the master copy), so a failure part-way leaves the master unchanged and
// a retry converges. The country also waits while the workspace's billing holds it (billingHold); a new country
// starts the wallet's currency and the fixed price version afresh, with the tenants row.

export const MONEY_TABLES = [
  'orders', 'payments', 'payment_refunds', 'bank_transfer_proofs', 'cash_sales', 'invoices', 'quotations', 'purchase_orders',
] as const

export interface RegionPatch {
  country?: string
  currency?: string
  timeZone?: string
  taxRegime?: TaxRegime
  fyStartMonth?: number
}

export interface RegionActor {
  id: string | null
  email?: string | null
  request?: Pick<Request, 'headers'> | null
}

/** What keeps a workspace in its country: a running subscription, or money in a wallet kept in its own currency. */
export type BillingHold = 'subscription' | 'wallet'

export type RegionFailure = {
  ok: false
  status: 400 | 404 | 409
  code: 'invalid' | 'not_found' | 'flagship' | 'locked' | 'billing'
  field?: keyof RegionPatch
  tables?: string[]
  reason?: BillingHold
}
export type RegionResult = { ok: true; region: StoreRegion; provisioned: boolean } | RegionFailure

export interface RegionStatus {
  region: StoreRegion
  provisioned: boolean
  flagship: boolean
  /** Money tables that already hold a row (currency and country are locked while any does); null when unreadable. */
  lockedBy: string[] | null
}

/** The region a patch leads to, or the first field that can't be taken. A new country starts from its defaults. */
export function nextRegion(before: StoreRegion, p: RegionPatch): StoreRegion | { field: keyof RegionPatch } {
  const country = normalCountry(p.country ?? before.country)
  const info = countryInfo(country)
  if (!info) return { field: 'country' }
  if (isIndiaStore({ country })) {
    // India has one answer for each; a patch may only restate it.
    const restated: [keyof RegionPatch, unknown, unknown][] = [
      ['currency', p.currency?.trim().toUpperCase(), INDIA_REGION.currency],
      ['timeZone', p.timeZone?.trim(), INDIA_REGION.timeZone],
      ['taxRegime', p.taxRegime, INDIA_REGION.taxRegime],
      ['fyStartMonth', p.fyStartMonth, INDIA_REGION.fyStartMonth],
    ]
    const clash = restated.find(([, v, india]) => v !== undefined && v !== india)
    return clash ? { field: clash[0] } : INDIA_REGION
  }
  const sameCountry = country === before.country
  const base = sameCountry ? before : defaultsForCountry(country)
  // Zones are kept as the country table spells them; the store's current zone may stay even if the table lacks it.
  const asked = p.timeZone?.trim()
  const zone = asked
    ? info.timeZones.find(z => z.toLowerCase() === asked.toLowerCase()) ?? (sameCountry && asked === before.timeZone ? asked : null)
    : base.timeZone
  if (!zone) return { field: 'timeZone' }
  const next: StoreRegion = {
    country,
    currency: p.currency?.trim().toUpperCase() || base.currency,
    timeZone: zone,
    taxRegime: p.taxRegime ?? base.taxRegime,
    fyStartMonth: p.fyStartMonth ?? base.fyStartMonth,
    isIndia: false,
  }
  if (!isSupportedStoreCurrency(next.currency)) return { field: 'currency' }
  if (!isValidTimeZone(next.timeZone)) return { field: 'timeZone' }
  if (next.taxRegime === 'in_gst' || !TAX_REGIMES.includes(next.taxRegime)) return { field: 'taxRegime' }
  if (!Number.isInteger(next.fyStartMonth) || next.fyStartMonth < 1 || next.fyStartMonth > 12) return { field: 'fyStartMonth' }
  return next
}

async function storeDb(tenantId: string): Promise<TenantDbTarget | null> {
  const row = (
    await controlPlanePool().query(
      'SELECT rds_endpoint, rds_port, rds_db, iam_auth, db_secret_ref FROM tenant_infra WHERE tenant_id = $1',
      [tenantId]
    )
  ).rows[0]
  return row?.rds_endpoint
    ? { endpoint: row.rds_endpoint, port: row.rds_port, dbName: row.rds_db, iamAuth: row.iam_auth, dbSecretRef: row.db_secret_ref }
    : null
}

async function inStore<T>(target: TenantDbTarget, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  return withTenantAdminPool(target, async pool => {
    const c = await pool.connect()
    try {
      await c.query('BEGIN')
      await c.query(`SET LOCAL lock_timeout = '5s'`)
      const out = await fn(c)
      await c.query('COMMIT')
      return out
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      c.release()
    }
  })
}

/** The money tables holding a row; a table the store's schema lacks counts as empty. */
async function moneyRows(c: PoolClient, lock: boolean): Promise<string[]> {
  const present: string[] = (
    await c.query(`SELECT t FROM unnest($1::text[]) AS t WHERE to_regclass('public.' || t) IS NOT NULL`, [[...MONEY_TABLES]])
  ).rows.map(r => r.t)
  if (!present.length) return []
  // SHARE holds off new rows until the transaction ends, so no first sale lands between this check and the write.
  if (lock) await c.query(`LOCK TABLE ${present.map(t => `public.${t}`).join(', ')} IN SHARE MODE`)
  const row = (await c.query(`SELECT ${present.map(t => `EXISTS (SELECT 1 FROM public.${t}) AS "${t}"`).join(', ')}`)).rows[0] ?? {}
  return present.filter(t => row[t] === true)
}

async function writeSettings(c: PoolClient, settings: Record<string, string>): Promise<void> {
  const keys = Object.keys(settings)
  await c.query(
    `INSERT INTO site_settings (key, value, updated_at)
     SELECT k, v, NOW() FROM unnest($1::text[], $2::text[]) AS s(k, v)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [keys, keys.map(k => settings[k])]
  )
}

// Store pods keep their own region cache and catch up within its lifetime.
function refreshCaches(): void {
  clearTenantCache()
  invalidateStoreRegionCache()
}

/** Why the workspace's country can't change now, if anything holds it (a first checkout not paid doesn't). */
export async function billingHold(tenantId: string): Promise<BillingHold | null> {
  if (await subscribedCurrency(tenantId)) return 'subscription'
  const { rows } = await controlPlanePool().query(
    `SELECT 1 FROM tenant_wallets WHERE tenant_id = $1 AND shown_currency IS NOT NULL AND balance <> 0`,
    [tenantId]
  )
  return rows.length ? 'wallet' : null
}

/** The tenants row of a new country, with the wallet's currency, its rate and the fixed version cleared in one step. */
async function moveCountry(tenantId: string, next: StoreRegion): Promise<void> {
  const c = await controlPlanePool().connect()
  try {
    await c.query('BEGIN')
    await writeTenantRegion(tenantId, next, c)
    await c.query(
      `UPDATE tenant_wallets SET shown_currency = NULL, per_inr = NULL, price_set_id = NULL, updated_at = now() WHERE tenant_id = $1`,
      [tenantId]
    )
    await c.query(`DELETE FROM tenant_price_sets WHERE tenant_id = $1`, [tenantId])
    await c.query('COMMIT')
  } catch (err) {
    await c.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    c.release()
  }
}

const describe = (r: StoreRegion) => `${r.country} ${r.currency} ${r.timeZone}`
const plain = ({ country, currency, timeZone, taxRegime, fyStartMonth }: StoreRegion) => ({ country, currency, timeZone, taxRegime, fyStartMonth })

export async function regionStatus(tenantId: string): Promise<RegionStatus | null> {
  const tenant = await getTenant(tenantId)
  if (!tenant) return null
  const region = await readTenantRegion(tenantId)
  const target = await storeDb(tenantId)
  const lockedBy = target ? await inStore(target, c => moneyRows(c, false)).catch(() => null) : []
  return { region, provisioned: !!target, flagship: tenant.kind === 'flagship', lockedBy }
}

export async function setStoreRegion(tenantId: string, patch: RegionPatch, actor: RegionActor): Promise<RegionResult> {
  const tenant = await getTenant(tenantId)
  if (!tenant) return { ok: false, status: 404, code: 'not_found' }
  if (tenant.kind === 'flagship') return { ok: false, status: 409, code: 'flagship' }
  const before = await readTenantRegion(tenantId)
  const next = nextRegion(before, patch)
  if ('field' in next) return { ok: false, status: 400, code: 'invalid', field: next.field }

  const countryChange = next.country !== before.country
  if (countryChange) {
    const reason = await billingHold(tenantId)
    if (reason) return { ok: false, status: 409, code: 'billing', reason }
  }
  const moneyChange = countryChange || next.currency !== before.currency
  const target = await storeDb(tenantId)
  if (target) {
    const lockedBy = await inStore(target, async c => {
      const tables = moneyChange ? await moneyRows(c, true) : []
      if (!tables.length) {
        await writeSettings(c, regionSettings(next))
        if (before.isIndia && !next.isIndia) await repriceAsEntered(c)
      }
      return tables
    })
    if (lockedBy.length) return { ok: false, status: 409, code: 'locked', tables: lockedBy }
  }
  if (countryChange) await moveCountry(tenantId, next)
  else await writeTenantRegion(tenantId, next)
  refreshCaches()
  await controllerAudit({
    actorId: actor.id,
    actorEmail: actor.email ?? null,
    action: 'region_changed',
    entityType: 'tenant',
    entityId: tenantId,
    summary: `Region ${describe(before)} -> ${describe(next)}`,
    metadata: { before: plain(before), after: plain(next), provisioned: !!target },
    request: actor.request ?? null,
  })
  return { ok: true, region: next, provisioned: !!target }
}

/** Copy the tenants row's region into the store's site_settings again (overwriting them). */
export async function resyncStoreRegion(tenantId: string, actor?: RegionActor): Promise<RegionResult> {
  const tenant = await getTenant(tenantId)
  if (!tenant) return { ok: false, status: 404, code: 'not_found' }
  if (tenant.kind === 'flagship') return { ok: false, status: 409, code: 'flagship' }
  const region = await readTenantRegion(tenantId)
  const target = await storeDb(tenantId)
  if (target) {
    await inStore(target, async c => {
      await writeSettings(c, regionSettings(region))
      if (!region.isIndia) await repriceAsEntered(c)
    })
  }
  refreshCaches()
  if (actor) {
    await controllerAudit({
      actorId: actor.id,
      actorEmail: actor.email ?? null,
      action: 'region_resynced',
      entityType: 'tenant',
      entityId: tenantId,
      summary: `Region resynced: ${describe(region)}`,
      metadata: { region: plain(region), provisioned: !!target },
      request: actor.request ?? null,
    })
  }
  return { ok: true, region, provisioned: !!target }
}
