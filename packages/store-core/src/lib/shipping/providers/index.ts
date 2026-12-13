import 'server-only'
import { queryOne } from '@/lib/shared/db'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { resolveDelhiveryToken, resolveShiprocketAuth, hasOwnDelhiveryToken, hasOwnShiprocketAuth } from '@/lib/integrations/resolve'
import { controlPlanePool } from '@/lib/tenant-registry'
import { delhiveryProvider } from '@/lib/shipping/providers/delhivery'
import { shiprocketProvider } from '@/lib/shipping/providers/shiprocket'
import { PROVIDER_IDS, type DeliveryProvider, type ProviderId } from '@/lib/shipping/providers/types'

export * from '@/lib/shipping/providers/types'

const PROVIDERS: Record<ProviderId, DeliveryProvider> = { delhivery: delhiveryProvider, shiprocket: shiprocketProvider }

export const DEFAULT_PROVIDER_KEY = 'default_shipping_provider'

export function isProviderId(v: unknown): v is ProviderId {
  return typeof v === 'string' && (PROVIDER_IDS as string[]).includes(v)
}

export function getProvider(id: ProviderId | string | null | undefined): DeliveryProvider {
  return PROVIDERS[isProviderId(id) ? id : 'delhivery']
}

/** The carrier an order's shipment is on (orders.shipping_provider; legacy rows are Delhivery). */
export function providerForOrder(order: { shipping_provider?: string | null } | null | undefined): DeliveryProvider {
  return getProvider(order?.shipping_provider)
}

let defaultCache: { at: number; id: ProviderId } | null = null

export function invalidateDefaultProvider() {
  defaultCache = null
}

/** The store's default carrier for new shipments and checkout quotes; Delhivery until it is set. */
export async function defaultProvider(_tenantId?: string): Promise<DeliveryProvider> {
  if (defaultCache && Date.now() - defaultCache.at < 30_000) return getProvider(defaultCache.id)
  const row = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = $1`, [DEFAULT_PROVIDER_KEY]).catch(() => null)
  const provider = getProvider(row?.value)
  defaultCache = { at: Date.now(), id: provider.id }
  return provider
}

/** A carrier is enabled when its credentials resolve for the tenant, own or platform. */
export async function enabledProviders(tenantId?: string): Promise<DeliveryProvider[]> {
  const id = tenantId ?? (await billingTenantId())
  const [dl, sr] = await Promise.all([
    resolveDelhiveryToken(id).then(t => !!t).catch(() => false),
    resolveShiprocketAuth(id).then(a => !!a).catch(() => false),
  ])
  return [dl && delhiveryProvider, sr && shiprocketProvider].filter(Boolean) as DeliveryProvider[]
}

/**
 * The carrier a new booking goes on. COD cash is remitted by the carrier account that ships it, so a COD
 * order must use an own-account carrier (the flagship's central accounts excepted): the store's default when
 * that is its own, else another own carrier; never a platform-billed one.
 */
export async function carrierForBooking(
  tenantId: string | undefined,
  opts: { cod: boolean; requested?: ProviderId | null }
): Promise<{ ok: true; provider: DeliveryProvider } | { ok: false; error: string }> {
  const base = opts.requested ? getProvider(opts.requested) : await defaultProvider(tenantId)
  if (!opts.cod) return { ok: true, provider: base }
  const id = tenantId ?? (await billingTenantId())
  const kind = await controlPlanePool()
    .query(`SELECT kind FROM tenants WHERE id = $1`, [id])
    .then(r => r.rows[0]?.kind)
    .catch(() => null)
  if (kind === 'flagship') return { ok: true, provider: base }
  const states = await providerStates(id)
  if (states[base.id] === 'own') return { ok: true, provider: base }
  if (!opts.requested) {
    const own = PROVIDER_IDS.find(p => states[p] === 'own')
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
