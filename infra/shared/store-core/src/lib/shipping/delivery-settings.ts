import { queryMany } from '@/lib/shared/db'
import { REGION_KEYS, parseStoreRegion } from '@/lib/region/store-region'
import type { DeliverySettings } from '@/lib/shipping/delivery-rules'

export type { DeliverySettings, ApplyDeliverySource, ApplyDeliveryResult } from '@/lib/shipping/delivery-rules'
export { applyDeliveryRules } from '@/lib/shipping/delivery-rules'

const DEFAULTS: DeliverySettings = {
  enabled: true,
  freeThreshold: 0,
  ratePerKg: 0,
  freeWeightCeilingKg: 3,
}

const KEYS = [
  'delivery_charges_enabled',
  'delivery_free_threshold',
  'delivery_rate_per_kg',
  'delivery_free_weight_ceiling_kg',
  REGION_KEYS.country,
]

let cache: { value: DeliverySettings; expiresAt: number } | null = null
const TTL_MS = 30 * 1000

export async function getDeliverySettings(): Promise<DeliverySettings> {
  if (cache && Date.now() < cache.expiresAt) return cache.value

  try {
    const rows = await queryMany<{ key: string; value: string }>(
      `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
      [KEYS]
    )
    const map = new Map(rows.map(r => [r.key, r.value]))
    const parseNum = (v: string | undefined, def: number) => {
      if (v == null || v === '') return def
      const n = parseFloat(v)
      return Number.isFinite(n) ? n : def
    }
    // These are India's rules. Abroad the zones price delivery (lib/shipping/zones), so no reader (product page, cart
    // bar, home page, ads) may promise free delivery from them: charges on, no threshold.
    const india = parseStoreRegion(Object.fromEntries(map)).isIndia
    const result: DeliverySettings = {
      enabled: !india || (map.get('delivery_charges_enabled') ?? 'true').toLowerCase() === 'true',
      freeThreshold: india ? Math.max(0, parseNum(map.get('delivery_free_threshold'), 0)) : 0,
      ratePerKg: Math.max(0, parseNum(map.get('delivery_rate_per_kg'), 0)),
      freeWeightCeilingKg: Math.max(0, parseNum(map.get('delivery_free_weight_ceiling_kg'), 3)),
    }
    cache = { value: result, expiresAt: Date.now() + TTL_MS }
    return result
  } catch {
    return DEFAULTS
  }
}

export function invalidateDeliverySettingsCache() {
  cache = null
}
