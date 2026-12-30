import { controlPlanePool } from '@/lib/tenant-registry'
import { hasOwnDelhiveryToken, hasOwnShiprocketAuth, resolveRegistryCourierCreds } from '@/lib/integrations/resolve'
import { courierRow } from '@/lib/shipping/providers/registry'
import { parseCourierConfig } from '@/lib/shipping/providers/generic/config'
import type { CarrierId } from '@/lib/shipping/providers/types'
import { billingTenantId } from '@/lib/tenancy/tenant-context'

export type ShippingAccountMode = 'own' | 'platform'

/**
 * Which carrier account a NEW shipment for this tenant goes on: `own` (the store's connected credentials, no
 * wallet charge) or `platform` (the central account, wallet-billed; Jeffi Stores is a platform-mode tenant).
 * Errors when the tenant is in own mode with nothing connected, or the mode can't be read. Fails closed.
 */
export async function resolveShippingAccount(
  tenantId?: string | null,
  provider: CarrierId = 'delhivery'
): Promise<{ ok: true; mode: ShippingAccountMode } | { ok: false; error: string }> {
  if (provider !== 'delhivery' && provider !== 'shiprocket') return registryCourierAccount(tenantId, provider)
  const label = provider === 'shiprocket' ? 'Shiprocket' : 'Delhivery'
  const flag = provider === 'shiprocket' ? 'own_shiprocket' : 'own_delhivery'
  const id = tenantId ?? (await billingTenantId().catch(() => null))
  const res = id
    ? await controlPlanePool()
        .query(`SELECT ${flag} FROM tenants WHERE id = $1`, [id])
        .catch(() => null)
    : null
  if (!res?.rows[0]) return { ok: false, error: 'Could not read the store delivery account. Try again shortly.' }
  const own = res.rows[0][flag] === true
  if (!own) return { ok: true, mode: 'platform' }
  const connected = await (provider === 'shiprocket' ? hasOwnShiprocketAuth : hasOwnDelhiveryToken)(id as string).catch(() => null)
  if (connected == null) return { ok: false, error: 'Could not read the store delivery account. Try again shortly.' }
  if (!connected) {
    return {
      ok: false,
      error: `This store ships on its own ${label} account but no ${label} ${provider === 'shiprocket' ? 'login' : 'API token'} is connected. Connect it first.`,
    }
  }
  return { ok: true, mode: 'own' }
}

/** A provider-registry courier: `own` on the store's own keys, `platform` (wallet-billed) on the platform's. */
async function registryCourierAccount(tenantId: string | null | undefined, slug: string): Promise<{ ok: true; mode: ShippingAccountMode } | { ok: false; error: string }> {
  const id = tenantId ?? (await billingTenantId().catch(() => null))
  const row = await courierRow(slug)
  if (!id || !row || row.builtin || !row.enabled) return { ok: false, error: `${row?.label ?? slug} is not available for bookings right now.` }
  const creds = await resolveRegistryCourierCreds(slug, row.credentials, id).catch(() => null)
  if (!creds) return { ok: false, error: 'Could not read the store delivery account. Try again shortly.' }
  if (creds.isOwn) return { ok: true, mode: 'own' }
  const parsed = parseCourierConfig(row.config)
  if (creds.values.api_key || (parsed.ok && parsed.config.auth.type === 'none')) return { ok: true, mode: 'platform' }
  return { ok: false, error: `${row.label} has no account for this store. Connect one first.` }
}
