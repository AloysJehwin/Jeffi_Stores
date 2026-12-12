import 'server-only'
import { getRedisClient } from '@/lib/shared/redis'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { enabledProviders, getProvider, isProviderId } from '@/lib/shipping/providers'
import { computeEddBreakdown, eddSettingsFromValues, type EddBreakdown, type EddSettings, type EddStore } from '@/lib/shipping/edd'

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
}

/** Carrier-quoted transit days for a lane, cached per tenant, carrier and lane; null when unknown. */
export async function carrierTransitDays(carrier: string, tenantId: string | undefined, originPin: string, destPin: string): Promise<number | null> {
  if (!isProviderId(carrier) || !/^\d{6}$/.test(originPin) || !/^\d{6}$/.test(destPin)) return null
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
  const { tenantId, ...rest } = opts
  const base = { ...rest, settings }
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
