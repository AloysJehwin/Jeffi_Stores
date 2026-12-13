import { controlPlanePool } from '@/lib/tenant-registry'
import { hasOwnDelhiveryToken, hasOwnShiprocketAuth } from '@/lib/integrations/resolve'
import { billingTenantId } from '@/lib/tenancy/tenant-context'

export type ShippingAccountMode = 'own' | 'platform'

/**
 * Which carrier account a NEW shipment for this tenant goes on: `own` (the store's connected credentials, no
 * wallet charge) or `platform` (the central account, wallet-billed; Jeffi Stores is a platform-mode tenant).
 * Errors when the tenant is in own mode with nothing connected, or the mode can't be read. Fails closed.
 */
export async function resolveShippingAccount(
  tenantId?: string | null,
  provider: 'delhivery' | 'shiprocket' = 'delhivery'
): Promise<{ ok: true; mode: ShippingAccountMode } | { ok: false; error: string }> {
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
