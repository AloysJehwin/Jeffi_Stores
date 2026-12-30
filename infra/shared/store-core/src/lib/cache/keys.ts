import { createHash } from 'crypto'
import { FLAGSHIP_TENANT_ID } from '@/lib/tenancy/tenant-context'

/** What a write can make stale, per store. */
export type CacheDomain = 'catalog' | 'settings' | 'site'

export const PLATFORM_SCOPE = 'platform'
/** Plans change in the control plane, not in any one store. */
export const PLANS_TAG = 'global:plans'

/** The database a tenant context reads: no context is the platform's own. */
export function scopeFor(tenant: { tenantId: string } | null | undefined): string {
  return tenant?.tenantId || PLATFORM_SCOPE
}

// A separator inside a segment would let one scope's key read as another's.
function segment(value: string): string {
  if (!/^[A-Za-z0-9_.-]+$/.test(value)) throw new Error(`Unsafe cache key segment: ${JSON.stringify(value)}`)
  return value
}

export function storeTag(scope: string, domain: CacheDomain): string {
  return `store:${segment(scope)}:${domain}`
}

/** The tags a write under `scope` bumps. The flagship runs with and without its tenant id, so both. */
export function writeTags(scope: string, domains: CacheDomain[]): string[] {
  const flagship = scope === PLATFORM_SCOPE || scope === FLAGSHIP_TENANT_ID
  const scopes = flagship ? [PLATFORM_SCOPE, FLAGSHIP_TENANT_ID] : [scope]
  return scopes.flatMap(s => domains.map(d => storeTag(s, d)))
}

/** The domain a tag names, for listeners that clear their own caches. */
export function tagDomain(tag: string): CacheDomain | 'plans' | null {
  if (tag === PLANS_TAG) return 'plans'
  const match = /^store:[A-Za-z0-9_.-]+:(catalog|settings|site)$/.exec(tag)
  return match ? (match[1] as CacheDomain) : null
}

/** JSON with sorted object keys, so equal arguments always give one cache key. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'null'
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (value instanceof Date) return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const record = value as Record<string, unknown>
  const body = Object.keys(record)
    .filter(k => record[k] !== undefined)
    .sort()
    .map(k => `${JSON.stringify(k)}:${stableStringify(record[k])}`)
  return `{${body.join(',')}}`
}

/** `<scope>:<namespace>:<hash of args>`; the module adds its prefix and release. */
export function entryKey(scope: string, namespace: string, args: unknown): string {
  const hash = createHash('sha256').update(stableStringify(args)).digest('hex').slice(0, 32)
  return `${segment(scope)}:${segment(namespace)}:${hash}`
}
