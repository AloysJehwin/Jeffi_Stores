import 'server-only'
import { randomBytes } from 'crypto'
import { controlPlanePool } from '@/lib/tenant-registry'
import { DEFAULT_PROVIDER_KEY, PROVIDER_IDS, SHIPROCKET_COURIER_RULE_KEY, SHIPROCKET_WEBHOOK_TOKEN_KEY, isProviderId, providerStates, type ProviderId } from '@/lib/shipping/providers'
import { parseCourierRule, type CourierRule } from '@/lib/shipping/providers/shiprocket'
import { withTenantAdminPool, type TenantDbTarget } from '@controller/lib/provisioning/tenant-admin-pool'

// A store's carrier settings live in its own site_settings (its apps read them there); the controller writes
// through the tenant admin pool, as the provisioning seed does.

export const COURIER_RULES = ['recommended', 'cheapest', 'fastest'] as const

export interface ShippingSettings {
  defaultProvider: ProviderId
  courierRule: CourierRule
  /** A token is set for this store (the value is never returned). */
  webhookTokenSet: boolean
  /** Per carrier: own account, platform account or not connected. */
  providers: { id: ProviderId; state: 'own' | 'platform' | 'not_connected' }[]
}

export class ShippingSettingsError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
  }
}

async function targetFor(tenantId: string): Promise<TenantDbTarget> {
  const row = (
    await controlPlanePool().query(
      `SELECT i.rds_endpoint, i.rds_port, i.rds_db, i.iam_auth, i.db_secret_ref FROM tenant_infra i WHERE i.tenant_id = $1`,
      [tenantId]
    )
  ).rows[0]
  if (!row?.rds_endpoint) throw new ShippingSettingsError('This store is not provisioned yet.', 409)
  return { endpoint: row.rds_endpoint, port: row.rds_port, dbName: row.rds_db, iamAuth: row.iam_auth, dbSecretRef: row.db_secret_ref }
}

const KEYS = [DEFAULT_PROVIDER_KEY, SHIPROCKET_COURIER_RULE_KEY, SHIPROCKET_WEBHOOK_TOKEN_KEY]

export async function loadShippingSettings(tenantId: string): Promise<ShippingSettings> {
  const [target, states] = await Promise.all([targetFor(tenantId), providerStates(tenantId)])
  const rows = await withTenantAdminPool(target, p => p.query(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [KEYS]))
  const s = Object.fromEntries(rows.rows.map((r: { key: string; value: string }) => [r.key, r.value]))
  return {
    defaultProvider: isProviderId(s[DEFAULT_PROVIDER_KEY]) ? s[DEFAULT_PROVIDER_KEY] : 'delhivery',
    courierRule: parseCourierRule(s[SHIPROCKET_COURIER_RULE_KEY]),
    webhookTokenSet: !!s[SHIPROCKET_WEBHOOK_TOKEN_KEY],
    providers: PROVIDER_IDS.map(id => ({ id, state: states[id] })),
  }
}

export interface ShippingSettingsPatch {
  defaultProvider?: ProviderId
  courierRule?: (typeof COURIER_RULES)[number]
  generateWebhookToken?: boolean
}

/** Saves the given settings; returns a freshly minted webhook token (shown once) when asked for one. */
export async function saveShippingSettings(tenantId: string, patch: ShippingSettingsPatch): Promise<{ generatedWebhookToken?: string }> {
  const states = await providerStates(tenantId)
  if (patch.defaultProvider && states[patch.defaultProvider] === 'not_connected') {
    throw new ShippingSettingsError(`${patch.defaultProvider === 'shiprocket' ? 'Shiprocket' : 'Delhivery'} is not connected for this store.`, 422)
  }
  if (patch.generateWebhookToken && states.shiprocket !== 'own') {
    throw new ShippingSettingsError('A webhook token is only needed with your own Shiprocket account.', 422)
  }
  const generated = patch.generateWebhookToken ? randomBytes(24).toString('hex') : undefined
  const writes: [string, string][] = []
  if (patch.defaultProvider) writes.push([DEFAULT_PROVIDER_KEY, patch.defaultProvider])
  if (patch.courierRule) writes.push([SHIPROCKET_COURIER_RULE_KEY, patch.courierRule])
  if (generated) writes.push([SHIPROCKET_WEBHOOK_TOKEN_KEY, generated])
  if (!writes.length) return {}
  const target = await targetFor(tenantId)
  await withTenantAdminPool(target, async pool => {
    for (const [key, value] of writes) {
      await pool.query(
        `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, value]
      )
    }
  })
  return generated ? { generatedWebhookToken: generated } : {}
}
