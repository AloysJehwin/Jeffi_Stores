import 'server-only'
import { resolveRegistryCourierCreds } from '@/lib/integrations/resolve'
import { encryptToken } from '@/lib/crypto/token-cipher'
import { deleteIntegrationCredential, getIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry'
import { billingTenantId } from '@/lib/tenancy/tenant-context'
import type { StoreRegion } from '@/lib/region/store-region'

// The store's own Ship24 account, kept like a registry courier's keys (tenant_integration_credentials 'courier:ship24',
// encrypted). There is no platform account: no env names are passed, so an unconnected store reads "not connected".
// The key and the webhook secret never leave the server.

export const SHIP24_PROVIDER = 'courier:ship24'

export interface Ship24Account {
  apiKey: string
  webhookSecret: string
}

/** The store's Ship24 key and webhook secret, or null when it has not connected Ship24 (a failed read included). */
export async function ship24Account(tenantId: string): Promise<Ship24Account | null> {
  const creds = await resolveRegistryCourierCreds('ship24', {}, tenantId).catch(() => null)
  if (!creds?.isOwn || !creds.values.api_key) return null
  return { apiKey: creds.values.api_key, webhookSecret: creds.values.webhook_secret ?? '' }
}

export async function ship24Connected(tenantId: string): Promise<boolean> {
  return !!(await ship24Account(tenantId))
}

/** What the admin card may show: never the key or the secret, only whether they are set. */
export async function ship24Summary(tenantId: string): Promise<{ connected: boolean; webhookSecretSet: boolean; updatedAt: string | null }> {
  const [account, row] = await Promise.all([ship24Account(tenantId), getIntegrationCredential(tenantId, SHIP24_PROVIDER).catch(() => null)])
  const updatedAt = row?.meta?.updated_at
  return { connected: !!account, webhookSecretSet: !!account?.webhookSecret, updatedAt: account && typeof updatedAt === 'string' ? updatedAt : null }
}

/** Saves the store's key; a secret left empty keeps the one saved before. */
export async function saveShip24Account(tenantId: string, input: { apiKey: string; webhookSecret?: string | null }, by: string | null): Promise<void> {
  const prev = await ship24Account(tenantId)
  const webhookSecret = input.webhookSecret?.trim() || prev?.webhookSecret || ''
  await saveIntegrationCredential({
    tenantId,
    provider: SHIP24_PROVIDER,
    label: 'Ship24',
    configEnc: encryptToken(JSON.stringify({ api_key: input.apiKey.trim(), webhook_secret: webhookSecret })),
    meta: { updated_at: new Date().toISOString(), updated_by: by, has_webhook_secret: !!webhookSecret },
  })
}

export async function deleteShip24Account(tenantId: string): Promise<void> {
  await deleteIntegrationCredential(tenantId, SHIP24_PROVIDER)
}

/** The region marked as hearing of parcels on their way back (lib/export/region.ts), when it is a store abroad with
 *  Ship24 connected: its lists and exports then show the rto_* statuses again. An Indian store's region is unchanged. */
export async function withReturnLegs<R extends StoreRegion>(region: R): Promise<R & { returnLegs?: boolean }> {
  if (region.isIndia) return region
  const id = await billingTenantId().catch(() => null)
  return id && (await ship24Connected(id)) ? { ...region, returnLegs: true } : region
}
