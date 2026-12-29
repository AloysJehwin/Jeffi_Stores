import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { resolveDelhiveryToken, resolveShiprocketAuth, hasOwnDelhiveryToken, hasOwnShiprocketAuth, resolveRegistryCourierCreds } from '@/lib/integrations/resolve'
import { controlPlanePool } from '@/lib/tenant-registry'
import { delhiveryProvider } from '@/lib/shipping/providers/delhivery'
import { shiprocketProvider } from '@/lib/shipping/providers/shiprocket'
import { courierRows, type CourierRow } from '@/lib/shipping/providers/registry'
import { genericCourier } from '@/lib/shipping/providers/generic/courier'
import { parseCourierConfig } from '@/lib/shipping/providers/generic/config'
import { MANUAL_PROVIDER_ID, manualProvider } from '@/lib/shipping/providers/manual'
import { PROVIDER_IDS, type CarrierId, type DeliveryProvider, type ProviderId } from '@/lib/shipping/providers/types'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION } from '@/lib/region/store-region'
import { INDIA_ONLY_CARRIERS } from '@/lib/region/country-policy'

export * from '@/lib/shipping/providers/types'
export { MANUAL_PROVIDER_ID } from '@/lib/shipping/providers/manual'

const PROVIDERS: Record<ProviderId, DeliveryProvider> = { delhivery: delhiveryProvider, shiprocket: shiprocketProvider }
const SLUG_RE = /^[a-z][a-z0-9_-]{1,31}$/

export const DEFAULT_PROVIDER_KEY = 'default_shipping_provider'

export function isProviderId(v: unknown): v is ProviderId {
  return typeof v === 'string' && (PROVIDER_IDS as string[]).includes(v)
}

/** A coded carrier, or a name shaped like a registry courier's slug (whether it exists is checked on use). */
export function isCarrierId(v: unknown): v is CarrierId {
  return isProviderId(v) || (typeof v === 'string' && SLUG_RE.test(v))
}

export function getProvider(id: CarrierId | null | undefined): DeliveryProvider {
  if (isProviderId(id)) return PROVIDERS[id]
  if (id === MANUAL_PROVIDER_ID) return manualProvider
  if (typeof id === 'string' && SLUG_RE.test(id)) return genericCourier(id)
  return PROVIDERS.delhivery
}

/** A registry courier can book for the tenant: valid settings and a key (its own, else the platform's). */
async function courierReady(row: CourierRow, tenantId: string): Promise<boolean> {
  if (row.builtin || !row.enabled || !row.baseUrl) return false
  const parsed = parseCourierConfig(row.config)
  if (!parsed.ok) return false
  if (parsed.config.auth.type === 'none') return true
  return resolveRegistryCourierCreds(row.slug, row.credentials, tenantId).then(c => !!c.values.api_key).catch(() => false)
}

const switchedOff = (rows: CourierRow[]) => new Set(rows.filter(r => !r.enabled).map(r => r.slug))

/** Delhivery and Shiprocket ship within India only. A region that can't be read answers India. */
async function outsideIndia(): Promise<boolean> {
  return !(await getStoreRegion().catch(() => INDIA_REGION)).isIndia
}
const rankIn = (rows: CourierRow[]) => (id: string) => rows.find(r => r.slug === id)?.priority ?? Number.MAX_SAFE_INTEGER

/** The carrier an order's shipment is on (orders.shipping_provider; legacy rows are Delhivery). */
export function providerForOrder(order: { shipping_provider?: string | null } | null | undefined): DeliveryProvider {
  return getProvider(order?.shipping_provider)
}

// Per tenant: one process can serve several stores, and their defaults differ.
const defaultCache = new Map<string, { at: number; id: CarrierId }>()

export function invalidateDefaultProvider() {
  defaultCache.clear()
}

/**
 * The store's default carrier for new shipments and checkout quotes: its setting unless the platform switched that
 * carrier off in the provider registry, else the first carrier by registry priority (a registry courier only when it
 * can book for the store); Delhivery when nothing else applies. Outside India only a registry courier the store picked
 * counts, else the manual carrier: registry couriers carry no country, so none is picked for it.
 */
export async function defaultProvider(tenantId?: string): Promise<DeliveryProvider> {
  const tid = tenantId ?? (await billingTenantId().catch(() => ''))
  const hit = defaultCache.get(tid)
  if (hit && Date.now() - hit.at < 30_000) return getProvider(hit.id)
  const [row, rows, abroad] = await Promise.all([
    queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = $1`, [DEFAULT_PROVIDER_KEY]).catch(() => null),
    courierRows(),
    outsideIndia(),
  ])
  const off = switchedOff(rows)
  const chosen = row?.value
  let id: CarrierId | null = null
  if (chosen && !off.has(chosen) && (isProviderId(chosen) ? !abroad : rows.some(r => r.slug === chosen && !r.builtin))) id = chosen
  if (!id && !abroad) {
    for (const r of rows) {
      if (!r.enabled) continue
      if (r.builtin ? isProviderId(r.slug) : tid && (await courierReady(r, tid))) {
        id = r.slug
        break
      }
    }
  }
  const provider = getProvider(id ?? (abroad ? MANUAL_PROVIDER_ID : 'delhivery'))
  defaultCache.set(tid, { at: Date.now(), id: provider.id })
  return provider
}

/** Carriers that can book for the tenant, by registry priority: coded ones whose credentials resolve (own or
 *  platform) and registry couriers with a key, minus the ones the platform switched off and, outside India,
 *  Delhivery and Shiprocket. */
export async function enabledProviders(tenantId?: string): Promise<DeliveryProvider[]> {
  const id = tenantId ?? (await billingTenantId())
  const [rows, abroad] = await Promise.all([courierRows(), outsideIndia()])
  const off = switchedOff(rows)
  const [dl, sr, custom] = await Promise.all([
    resolveDelhiveryToken(id).then(t => !!t).catch(() => false),
    resolveShiprocketAuth(id).then(a => !!a).catch(() => false),
    Promise.all(rows.filter(r => !r.builtin && r.enabled).map(async r => ((await courierReady(r, id)) ? genericCourier(r.slug) : null))),
  ])
  const coded = [dl && delhiveryProvider, sr && shiprocketProvider].filter(
    p => p && !off.has(p.id) && !(abroad && INDIA_ONLY_CARRIERS.includes(p.id))
  ) as DeliveryProvider[]
  const rank = rankIn(rows)
  return [...coded, ...(custom.filter(Boolean) as DeliveryProvider[])].sort((a, b) => rank(a.id) - rank(b.id))
}

/**
 * The carrier a new booking goes on. COD cash is remitted by the carrier account that ships it, so a COD
 * order must use an own-account carrier (the flagship's central accounts excepted): the store's default when
 * that is its own, else another own carrier; never a platform-billed one.
 */
export async function carrierForBooking(
  tenantId: string | undefined,
  opts: { cod: boolean; requested?: CarrierId | null }
): Promise<{ ok: true; provider: DeliveryProvider } | { ok: false; error: string }> {
  const base = opts.requested ? getProvider(opts.requested) : await defaultProvider(tenantId)
  const rows = await courierRows()
  const off = switchedOff(rows)
  if (off.has(base.id)) return { ok: false, error: `${base.label} is switched off for bookings right now. Pick another carrier.` }
  if (INDIA_ONLY_CARRIERS.includes(base.id) && (await outsideIndia())) {
    return { ok: false, error: `${base.label} ships within India only. Pick another carrier.` }
  }
  if (!opts.cod) return { ok: true, provider: base }
  const id = tenantId ?? (await billingTenantId())
  const kind = await controlPlanePool()
    .query(`SELECT kind FROM tenants WHERE id = $1`, [id])
    .then(r => r.rows[0]?.kind)
    .catch(() => null)
  if (kind === 'flagship') return { ok: true, provider: base }
  if (!isProviderId(base.id)) {
    const row = rows.find(r => r.slug === base.id)
    const own = row ? await resolveRegistryCourierCreds(row.slug, row.credentials, id).then(c => c.isOwn).catch(() => false) : false
    if (own) return { ok: true, provider: base }
  }
  const states = await providerStates(id)
  if (isProviderId(base.id) && states[base.id] === 'own') return { ok: true, provider: base }
  if (!opts.requested) {
    const own = PROVIDER_IDS.find(p => states[p] === 'own' && !off.has(p))
    if (own) return { ok: true, provider: getProvider(own) }
  }
  return {
    ok: false,
    error: `COD orders must ship on your own carrier account. ${base.label} is billed through the platform for this store; connect your own account to ship COD.`,
  }
}

export type ProviderAccountState = 'own' | 'platform' | 'not_connected'

/** How each carrier is connected for the tenant: its own login, the platform account, or not at all. */
export async function providerStates(tenantId?: string): Promise<Record<ProviderId, ProviderAccountState>> {
  const id = tenantId ?? (await billingTenantId())
  const flags = await controlPlanePool()
    .query(`SELECT own_delhivery, own_shiprocket FROM tenants WHERE id = $1`, [id])
    .then(r => r.rows[0] ?? {})
    .catch(() => ({}) as Record<string, unknown>)
  const state = async (own: boolean, hasOwn: () => Promise<boolean>, hasPlatform: () => Promise<boolean>): Promise<ProviderAccountState> => {
    if (own) return (await hasOwn().catch(() => false)) ? 'own' : 'not_connected'
    return (await hasPlatform().catch(() => false)) ? 'platform' : 'not_connected'
  }
  const [delhivery, shiprocket] = await Promise.all([
    state(flags.own_delhivery === true, () => hasOwnDelhiveryToken(id), () => resolveDelhiveryToken(id).then(t => !!t)),
    state(flags.own_shiprocket === true, () => hasOwnShiprocketAuth(id), () => resolveShiprocketAuth(id).then(a => !!a)),
  ])
  return { delhivery, shiprocket }
}
