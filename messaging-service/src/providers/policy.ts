import { db } from '../db.js'
import { poolsForTenant } from '../pools.js'
import { PLATFORM_TENANT_ID } from '../templates-v2.js'
import { twilioConfigured } from './twilio.js'
import { awsSmsConfigured, awsWhatsAppConfigured } from './aws.js'
import { metaWhatsAppConfigured } from './meta.js'

// Which provider carries a tenant's SMS / WhatsApp, as the app decides it (lib/providers/policy.ts): a
// tenant row in platform_provider_settings beats the platform default (tenant_id NULL); with neither,
// the store's own Site Controls choice (feature_*_provider); else Twilio. Any failure means Twilio.

export type MessagingProvider = 'twilio' | 'aws' | 'meta'
type Policy = { sms: MessagingProvider; whatsapp: MessagingProvider }

const TTL_MS = 30_000
const cache = new Map<string, { at: number; policy: Policy }>()
const valid = (v: unknown, channel?: string): MessagingProvider | undefined => (v === 'twilio' || v === 'aws' || (v === 'meta' && channel === 'whatsapp') ? v : undefined)

export function invalidateProviderPolicy() {
  cache.clear()
  dltCache.clear()
}

// Site Controls live in the store's own DB; a workspace without one has no choice to make.
async function storeChoice(tenantId: string): Promise<Record<string, string>> {
  const found = await poolsForTenant(tenantId).catch(() => null)
  const store = found?.pools?.tenant
  if (!store || (tenantId !== PLATFORM_TENANT_ID && found!.pool === db)) return {}
  const r = await store
    .query<{ key: string; value: string | null }>(`SELECT key, value FROM site_settings WHERE key IN ('feature_sms_provider','feature_whatsapp_provider')`)
    .catch(() => null)
  return Object.fromEntries((r?.rows ?? []).map(x => [x.key, x.value ?? '']))
}

async function resolve(tenantId: string): Promise<Policy> {
  const hit = cache.get(tenantId)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.policy
  let rows: { tenant_id: string | null; key: string; value: unknown }[] = []
  let ok = true
  try {
    rows = (await db.query<{ tenant_id: string | null; key: string; value: unknown }>(
      `SELECT tenant_id, key, value FROM platform_provider_settings
        WHERE key IN ('sms_provider','whatsapp_provider') AND (tenant_id IS NULL OR tenant_id = $1::uuid)`,
      [tenantId === PLATFORM_TENANT_ID ? null : tenantId])).rows
  } catch {
    ok = false // control plane unreachable: not cached, the next send retries
  }
  const pick = (key: string) => {
    const ch = key === 'whatsapp_provider' ? 'whatsapp' : 'sms'
    return valid(rows.find(r => r.tenant_id && r.key === key)?.value, ch) ?? valid(rows.find(r => !r.tenant_id && r.key === key)?.value, ch)
  }
  let sms = pick('sms_provider')
  let whatsapp = pick('whatsapp_provider')
  if (!sms || !whatsapp) {
    const s = await storeChoice(tenantId)
    sms ??= s.feature_sms_provider === 'aws' ? 'aws' : undefined
    whatsapp ??= s.feature_whatsapp_provider === 'aws' ? 'aws' : s.feature_whatsapp_provider === 'meta' ? 'meta' : undefined
  }
  const policy: Policy = { sms: sms ?? 'twilio', whatsapp: whatsapp ?? 'twilio' }
  if (ok) cache.set(tenantId, { at: Date.now(), policy })
  return policy
}

// Same rule as the app (lib/shared/messaging): the chosen provider while it is configured, else the other one if THAT
// is, logged once per process; neither configured keeps the choice. Callers skip this for a store's own sender row.
const warned = new Set<string>()
const configuredFor = (channel: 'sms' | 'whatsapp'): Record<MessagingProvider, boolean> =>
  ({ twilio: twilioConfigured(), aws: channel === 'sms' ? awsSmsConfigured() : awsWhatsAppConfigured(), meta: channel === 'whatsapp' && metaWhatsAppConfigured() })

export function withFallback(channel: 'sms' | 'whatsapp', chosen: MessagingProvider): MessagingProvider {
  const ready = configuredFor(channel)
  const other: MessagingProvider = chosen === 'twilio' ? 'aws' : 'twilio'
  if (ready[chosen] || !ready[other]) return chosen
  const key = `${channel}:${chosen}`
  if (!warned.has(key)) {
    warned.add(key)
    console.warn(`[messaging] ${channel} is set to ${chosen} but it isn't configured; sending through ${other} instead`)
  }
  return other
}

export async function messagingProvider(tenantId: string, channel: 'sms' | 'whatsapp'): Promise<MessagingProvider> {
  try {
    return withFallback(channel, (await resolve(tenantId))[channel])
  } catch {
    return 'twilio'
  }
}

const dltCache = new Map<string, { at: number; id: string }>()

/** India DLT entity id from the provider settings: the tenant's row, else the platform default (tenant_id NULL). '' = none. */
export async function smsDltEntityId(tenantId?: string | null): Promise<string> {
  const tid = tenantId && tenantId !== PLATFORM_TENANT_ID ? tenantId : null
  const k = tid ?? 'platform'
  const hit = dltCache.get(k)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.id
  try {
    const r = await db.query<{ tenant_id: string | null; value: unknown }>(
      `SELECT tenant_id, value FROM platform_provider_settings
        WHERE key = 'sms_dlt_entity_id' AND (tenant_id IS NULL OR tenant_id = $1::uuid)`, [tid])
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
    const id = str(r.rows.find(x => x.tenant_id)?.value) || str(r.rows.find(x => !x.tenant_id)?.value)
    dltCache.set(k, { at: Date.now(), id })
    return id
  } catch {
    return ''
  }
}
