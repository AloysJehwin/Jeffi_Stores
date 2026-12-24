// A store's languages, kept in site_settings. With nothing set a store offers English only.
import { DEFAULT_LOCALE, LOCALES, isOffered, type Locale } from '@jeffi/i18n'
import { query, queryMany } from '@/lib/shared/db'
import { getCurrentTenant } from '@/lib/tenancy/tenant-context'

export type StoreLocales = { defaultLocale: Locale; enabled: Locale[] }

export const STORE_LOCALE_DEFAULT_KEY = 'locale_default'
/** Comma separated codes. */
export const STORE_LOCALES_KEY = 'locales_enabled'

const ENGLISH_ONLY: StoreLocales = { defaultLocale: DEFAULT_LOCALE, enabled: [DEFAULT_LOCALE] }
const TTL_MS = 30_000
const cache = new Map<string, { value: StoreLocales; expiresAt: number }>()

// A beta language is the owner's choice; a hidden one is offered nowhere, so it drops out (and saving drops it too).
const usable = (code: unknown): code is Locale => isOffered(code, { beta: true })

/** The default is always offered. */
export function parseStoreLocales(defaultValue?: string | null, enabledValue?: string | null): StoreLocales {
  const listed = (enabledValue ?? '').split(',').map(v => v.trim()).filter(usable)
  const defaultLocale = usable(defaultValue) ? defaultValue : DEFAULT_LOCALE
  return { defaultLocale, enabled: LOCALES.filter(l => l === defaultLocale || listed.includes(l)) }
}

// Per store, never shared: the request's tenant, else the slug the middleware forwarded.
async function cacheKey(): Promise<string> {
  const tenant = getCurrentTenant()
  if (tenant) return tenant.tenantId
  try {
    const { headers } = await import('next/headers')
    const slug = (await headers()).get('x-tenant-slug')
    return slug ? `slug:${slug}` : 'platform'
  } catch {
    return 'platform'
  }
}

export async function getStoreLocales(): Promise<StoreLocales> {
  const key = await cacheKey()
  const hit = cache.get(key)
  if (hit && Date.now() < hit.expiresAt) return hit.value
  try {
    const rows = await queryMany<{ key: string; value: string }>(
      `SELECT key, value FROM site_settings WHERE key = ANY($1::text[])`,
      [[STORE_LOCALE_DEFAULT_KEY, STORE_LOCALES_KEY]],
    )
    const values = new Map(rows.map(r => [r.key, r.value]))
    const value = parseStoreLocales(values.get(STORE_LOCALE_DEFAULT_KEY), values.get(STORE_LOCALES_KEY))
    cache.set(key, { value, expiresAt: Date.now() + TTL_MS })
    return value
  } catch {
    return ENGLISH_ONLY
  }
}

/** The caller gates this: an admin action or route with settings:write. */
export async function setStoreLocales(input: { defaultLocale: string; enabled: readonly string[] }): Promise<StoreLocales> {
  const value = parseStoreLocales(input.defaultLocale, input.enabled.join(','))
  await query(
    `INSERT INTO site_settings (key, value, updated_at)
     SELECT k, v, NOW() FROM UNNEST($1::text[], $2::text[]) AS t(k, v)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [[STORE_LOCALE_DEFAULT_KEY, STORE_LOCALES_KEY], [value.defaultLocale, value.enabled.join(',')]],
  )
  invalidateStoreLocales()
  return value
}

export function invalidateStoreLocales(): void {
  cache.clear()
}
