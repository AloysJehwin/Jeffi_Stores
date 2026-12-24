import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { INDIA_REGION, REGION_KEYS, TAX_REGIMES, defaultsForCountry, isIndiaStore, type StoreRegion } from '@/lib/region'
import type { SignupRegion } from '@controller/lib/catalog/onboard-schema'
import { HOME_COUNTRY, normalCountry } from './signup-countries'

// A store's region is kept on its control-plane tenants row (the master copy) and copied into the store's
// site_settings under REGION_KEYS at provisioning, on a staff change and on Resync.

type Queryable = { query: (sql: string, params?: unknown[]) => Promise<unknown> }

export interface RegionRow {
  country?: string | null
  currency?: string | null
  time_zone?: string | null
  tax_regime?: string | null
  fy_start_month?: number | string | null
}

/** The region a new store starts with: its country's defaults plus the owner's picks. No region means India. */
export function signupRegion(r: SignupRegion | null | undefined): StoreRegion {
  const country = normalCountry(r?.country)
  if (!country || country === HOME_COUNTRY) return INDIA_REGION
  const d = defaultsForCountry(country)
  return { ...d, country, currency: r?.currency || d.currency, timeZone: r?.timeZone || d.timeZone, isIndia: isIndiaStore({ country }) }
}

/** A tenants row as a region; a column left empty takes its country's default, a row without a country is India. */
export function regionFromRow(row: RegionRow | null | undefined): StoreRegion {
  const country = normalCountry(row?.country)
  if (!country) return INDIA_REGION
  const d = defaultsForCountry(country)
  const india = isIndiaStore({ country })
  // GST never reaches a store outside India, even from a column left at its India default.
  const tax = TAX_REGIMES.find(x => x === row?.tax_regime && (india || x !== 'in_gst'))
  const fy = Number(row?.fy_start_month)
  return {
    country,
    currency: row?.currency?.trim().toUpperCase() || d.currency,
    timeZone: row?.time_zone?.trim() || d.timeZone,
    taxRegime: tax ?? d.taxRegime,
    fyStartMonth: Number.isInteger(fy) && fy >= 1 && fy <= 12 ? fy : d.fyStartMonth,
    isIndia: india,
  }
}

export async function readTenantRegion(tenantId: string): Promise<StoreRegion> {
  const r = (await controlPlanePool().query(
    'SELECT country, currency, time_zone, tax_regime, fy_start_month FROM tenants WHERE id = $1',
    [tenantId]
  )) as { rows?: RegionRow[] } | undefined
  return regionFromRow(r?.rows?.[0])
}

export async function writeTenantRegion(tenantId: string, region: StoreRegion, db: Queryable = controlPlanePool()): Promise<void> {
  await db.query(
    'UPDATE tenants SET country = $2, currency = $3, time_zone = $4, tax_regime = $5, fy_start_month = $6, updated_at = NOW() WHERE id = $1',
    [tenantId, region.country, region.currency, region.timeZone, region.taxRegime, region.fyStartMonth]
  )
}

/** The submit route's write: the five tenants columns, India's defaults when no region came. */
export async function saveSignupRegion(tenantId: string, r: SignupRegion | null | undefined): Promise<StoreRegion> {
  const region = signupRegion(r)
  await writeTenantRegion(tenantId, region)
  return region
}

/** The region as the store's site_settings keys. */
export function regionSettings(region: StoreRegion): Record<string, string> {
  return {
    [REGION_KEYS.country]: region.country,
    [REGION_KEYS.currency]: region.currency,
    [REGION_KEYS.timeZone]: region.timeZone,
    [REGION_KEYS.taxRegime]: region.taxRegime,
    [REGION_KEYS.fyStartMonth]: String(region.fyStartMonth),
  }
}

export const REGION_SETTING_KEYS: ReadonlySet<string> = new Set(Object.values(REGION_KEYS))

/**
 * Outside India a store charges prices as entered: its price_as_entered triggers (admin-service SQL) only apply to rows
 * saved once its settings name the country, so rows saved before that are re-saved here. A store schema without the
 * function yet is left for the next save.
 */
export async function repriceAsEntered(db: Queryable): Promise<void> {
  const r = (await db.query(`SELECT to_regprocedure('public.reprice_as_entered()') IS NOT NULL AS ready`)) as { rows?: { ready?: boolean }[] }
  if (r.rows?.[0]?.ready) await db.query('SELECT public.reprice_as_entered()')
}
