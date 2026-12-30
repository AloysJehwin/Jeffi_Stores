import 'server-only'
import { getRedisClient } from '@/lib/shared/redis'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { enabledProviders, getProvider, isCarrierId } from '@/lib/shipping/providers'
import { EDD_DEFAULTS, computeEddBreakdown, eddSettingsFromValues, type EddBreakdown, type EddSettings, type EddStore } from '@/lib/shipping/edd'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { zoneFor } from '@/lib/shipping/zones'
import { loadShippingZones } from '@/lib/shipping/zones-load'

const CACHE_TTL_S = 12 * 60 * 60
const CARRIER_TIMEOUT_MS = 1500
const DEFAULT_WEIGHT_KG = 0.5

type Opts = {
  pin: string
  originPin?: string
  handlingDays?: number
  extraDays?: number
  settings?: EddSettings
  store?: EddStore
  from?: Date
  tenantId?: string
  /** Outside India: the address's country, the store's own when left out. */
  country?: string | null
}

/** Outside India: the longest transit of the zone that takes the address; null when no zone does or it names none. */
async function zoneTransit(country: string, postcode: string): Promise<number | null> {
  const found = zoneFor(await loadShippingZones(), country, postcode)
  return found.zone ? (found.zone.transitDaysMax ?? found.zone.transitDaysMin) : null
}

/** Carrier-quoted transit days for a lane, cached per tenant, carrier and lane; null when unknown. */
export async function carrierTransitDays(carrier: string, tenantId: string | undefined, originPin: string, destPin: string): Promise<number | null> {
  if (!isCarrierId(carrier) || !/^\d{6}$/.test(originPin) || !/^\d{6}$/.test(destPin)) return null
  const tenant = tenantId ?? (await billingTenantId().catch(() => ''))
  const key = `edd:transit:${tenant}:${carrier}:${originPin}:${destPin}`
  const redis = getRedisClient()
  const hit = await redis.get(key).catch(() => null)
  if (hit != null && hit !== '') {
    const n = Number(hit)
    if (Number.isFinite(n) && n >= 0) return n
  }
  const days = await Promise.race([
    getProvider(carrier).transitDays({ originPin, destPin, cod: false, weightKg: DEFAULT_WEIGHT_KG }, tenant || undefined).catch(() => null),
    new Promise<null>(resolve => setTimeout(() => resolve(null), CARRIER_TIMEOUT_MS)),
  ])
  if (days != null) await redis.set(key, String(days), 'EX', CACHE_TTL_S).catch(() => {})
  return days
}

/**
 * The checkout delivery promise, used by every place that computes it (preview, product cards, stored
 * order date): the chosen carrier's transit when it is enabled and answers, else the store's zone rules.
 */
export async function resolveCheckoutEddBreakdown(opts: Opts): Promise<EddBreakdown> {
  const settings = opts.settings ?? (opts.store ? eddSettingsFromValues(opts.store) : undefined)
  const { tenantId, country, ...rest } = opts
  const base = { ...rest, settings }
  const region = await getStoreRegion().catch(() => INDIA_REGION)
  if (!region.isIndia) {
    // The zone's transit in the store's calendar: no carrier quote, no PIN zones. No zone days: the rest-of-country figure.
    const transit = await zoneTransit(String(country || region.country), String(opts.pin ?? '')).catch(() => null)
    const b = computeEddBreakdown({ ...base, transitOverride: transit ?? (settings ?? EDD_DEFAULTS).restDays, timeZone: region.timeZone })
    return { ...b, source: 'rules' }
  }
  if (!settings || settings.source === 'rules') return { ...computeEddBreakdown(base), source: 'rules' }
  const originPin = opts.originPin ?? opts.store?.delhiveryOriginPincode ?? ''
  const tenant = tenantId ?? (await billingTenantId().catch(() => undefined))
  const enabled = await enabledProviders(tenant).catch(() => [])
  if (!enabled.some(p => p.id === settings.source)) return { ...computeEddBreakdown(base), source: 'rules' }
  const transit = await carrierTransitDays(settings.source, tenant, originPin, String(opts.pin ?? ''))
  const b = computeEddBreakdown({ ...base, transitOverride: transit })
  return { ...b, source: transit != null ? settings.source : 'rules' }
}

export async function resolveCheckoutEdd(opts: Opts): Promise<string> {
  return (await resolveCheckoutEddBreakdown(opts)).edd
}
