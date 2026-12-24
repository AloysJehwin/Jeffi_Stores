import { REGION_KEYS, parseStoreRegion, type StoreRegion } from '@jeffi/i18n'
import { db } from './db.js'
import { poolsForTenant } from './pools.js'
import { PLATFORM_TENANT_ID } from './templates-v2.js'

// The store's own settings that decide how its messages go out, read in one query and cached 30 s: its Site Controls
// switches (feature_sms_enabled / feature_whatsapp_enabled) and its region. A workspace without its own store DB has
// neither: switches on, India. An unset switch is on.
const SWITCHES: Record<string, 'sms' | 'whatsapp'> = { feature_sms_enabled: 'sms', feature_whatsapp_enabled: 'whatsapp' }
const KEYS = [...Object.keys(SWITCHES), ...Object.values(REGION_KEYS)]

export interface StoreSettings {
  /** Channels it may not send on: switched off, or every channel but email for a store outside India. */
  off: ReadonlySet<string>
  region: StoreRegion
}

const cache = new Map<string, { at: number; settings: StoreSettings }>()

export async function storeSettings(tenantId: string): Promise<StoreSettings> {
  const hit = cache.get(tenantId)
  if (hit && Date.now() - hit.at < 30_000) return hit.settings
  const found = await poolsForTenant(tenantId).catch(() => null)
  const store = found?.pools?.tenant
  const own = !!store && (tenantId === PLATFORM_TENANT_ID || found!.pool !== db)
  const rows = own
    ? await Promise.resolve()
        .then(() => store!.query<{ key: string; value: string | null }>(`SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`, [KEYS]))
        .then(r => (Array.isArray(r?.rows) ? r.rows : []))
        .catch(() => [])
    : []
  const region = parseStoreRegion(Object.fromEntries(rows.map(r => [r.key, r.value])))
  const off = new Set(rows.filter(r => SWITCHES[r.key] && r.value && r.value.toLowerCase() !== 'true').map(r => SWITCHES[r.key]))
  // Every SMS and WhatsApp sender is an Indian number: a store abroad sends email only.
  if (!region.isIndia) for (const channel of Object.values(SWITCHES)) off.add(channel)
  const settings: StoreSettings = { off, region }
  cache.set(tenantId, { at: Date.now(), settings })
  return settings
}

export const storeRegion = async (tenantId: string): Promise<StoreRegion> => (await storeSettings(tenantId)).region
