import { controlPlanePool } from '@/lib/tenant-registry'
import { hasOwnDelhiveryToken } from '@/lib/integrations/resolve'
import { billingTenantId } from '@/lib/tenancy/tenant-context'

export type ShippingAccountMode = 'own' | 'platform'

/**
 * Which Delhivery account a NEW shipment for this tenant goes on: `own` (the store's connected token, no
 * wallet charge) or `platform` (the central account, wallet-billed; Jeffi Stores is a platform-mode tenant).
 * Errors when the tenant is in own mode with no token connected, or the mode can't be read. Fails closed.
 */
export async function resolveShippingAccount(
  tenantId?: string | null
): Promise<{ ok: true; mode: ShippingAccountMode } | { ok: false; error: string }> {
  const id = tenantId ?? (await billingTenantId().catch(() => null))
  const res = id
    ? await controlPlanePool()
        .query(`SELECT own_delhivery FROM tenants WHERE id = $1`, [id])
        .catch(() => null)
    : null
  if (!res?.rows[0]) return { ok: false, error: 'Could not read the store delivery account. Try again shortly.' }
  const own = res.rows[0].own_delhivery === true
  if (!own) return { ok: true, mode: 'platform' }
  const hasToken = await hasOwnDelhiveryToken(id as string).catch(() => null)
  if (hasToken == null) return { ok: false, error: 'Could not read the store delivery account. Try again shortly.' }
  if (!hasToken) {
    return {
      ok: false,
      error: 'This store ships on its own Delhivery account but no Delhivery API token is connected. Connect it first.',
    }
  }
  return { ok: true, mode: 'own' }
}
