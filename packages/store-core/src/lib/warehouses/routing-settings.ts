import 'server-only'
import { query, queryOne } from '@/lib/shared/db'
import { routingSettingsSchema } from './schemas'
import { DEFAULT_ROUTING, type RoutingSettings } from './types'

const KEY = 'warehouse_routing'

export { routingSettingsSchema }

export async function loadRoutingSettings(): Promise<RoutingSettings> {
  const row = await queryOne<{ value: string }>(`SELECT value FROM site_settings WHERE key = $1`, [KEY]).catch(() => null)
  if (!row?.value) return DEFAULT_ROUTING
  try {
    const parsed = routingSettingsSchema.partial().safeParse(JSON.parse(row.value))
    return parsed.success ? { ...DEFAULT_ROUTING, ...parsed.data } : DEFAULT_ROUTING
  } catch {
    return DEFAULT_ROUTING
  }
}

export async function saveRoutingSettings(s: RoutingSettings): Promise<RoutingSettings> {
  await query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [KEY, JSON.stringify(s)]
  )
  return s
}
