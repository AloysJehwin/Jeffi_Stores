import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'

// Couriers in the controller's provider registry (provider_registry, kind 'courier'): switches and priority for the
// coded carriers, plus generic HTTP couriers. No rows (table missing, control plane down) = today's behaviour.

export interface CourierRow {
  slug: string
  label: string
  builtin: boolean
  enabled: boolean
  priority: number
  baseUrl: string | null
  config: unknown
  /** field -> env var name. */
  credentials: Record<string, string>
}

const TTL_MS = 30_000
let cache: { at: number; rows: CourierRow[] } | null = null

export function invalidateCourierRegistry(): void {
  cache = null
}

export async function courierRows(): Promise<CourierRow[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.rows
  try {
    const r = await controlPlanePool().query<{
      slug: string; label: string; builtin: boolean; enabled: boolean; priority: number; base_url: string | null; config: unknown; credentials: unknown
    }>(`SELECT slug, label, builtin, enabled, priority, base_url, config, credentials FROM provider_registry WHERE kind = 'courier' ORDER BY priority, slug`)
    const rows = r.rows.map(x => ({
      slug: x.slug, label: x.label, builtin: x.builtin === true, enabled: x.enabled !== false, priority: Number(x.priority) || 0,
      baseUrl: x.base_url, config: x.config ?? {},
      credentials: x.credentials && typeof x.credentials === 'object' && !Array.isArray(x.credentials) ? (x.credentials as Record<string, string>) : {},
    }))
    cache = { at: Date.now(), rows }
    return rows
  } catch {
    return cache?.rows ?? []
  }
}

export async function courierRow(slug: string): Promise<CourierRow | null> {
  return (await courierRows()).find(r => r.slug === slug) ?? null
}

/** The last loaded label, for the synchronous `label` of a generic courier. */
export function cachedCourierLabel(slug: string): string | null {
  return cache?.rows.find(r => r.slug === slug)?.label ?? null
}
