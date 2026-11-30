import 'server-only'
import { PLATFORM_TENANT_ID } from '@/lib/import/jobs'
import { decryptToken, encryptToken } from '@/lib/crypto/token-cipher'
import { deleteIntegrationCredential, getIntegrationCredential, saveIntegrationCredential } from '@/lib/tenant-registry'

// Stock-photo keys (Pexels, Pixabay): a service integration the flagship administrator enters in the admin panel,
// stored encrypted as the platform's `stock_images` credential. Every store's stock search sends them with each
// /v1/images/stock request, where they win; a library with no key here falls back to the gateway's own key
// (PIXABAY_API_KEY / PEXELS_API_KEY in its secret).

export const STOCK_KEY_PROVIDERS = ['pexels', 'pixabay'] as const
export type StockKeyProvider = (typeof STOCK_KEY_PROVIDERS)[number]
export type StockKeys = Partial<Record<StockKeyProvider, string>>

const PROVIDER = 'stock_images'
const TTL_MS = 60_000
let cache: { at: number; keys: StockKeys } | null = null

export const isStockKeyProvider = (v: unknown): v is StockKeyProvider => STOCK_KEY_PROVIDERS.includes(v as StockKeyProvider)

async function readKeys(): Promise<StockKeys> {
  const row = await getIntegrationCredential(PLATFORM_TENANT_ID, PROVIDER)
  if (!row?.config_enc) return {}
  const raw = JSON.parse(decryptToken(row.config_enc)) as Record<string, unknown>
  const out: StockKeys = {}
  for (const p of STOCK_KEY_PROVIDERS) if (typeof raw[p] === 'string' && raw[p]) out[p] = raw[p] as string
  return out
}

/** The stored keys, cached for a minute. {} when none are set or they can't be read. */
export async function getStockKeys(): Promise<StockKeys> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.keys
  const keys = await readKeys().catch(() => ({}))
  cache = { at: Date.now(), keys }
  return keys
}

/** Which keys are set, never their values. */
export async function stockKeyStatus(): Promise<Record<StockKeyProvider, boolean>> {
  const keys = await readKeys().catch(() => ({}) as StockKeys)
  return { pexels: !!keys.pexels, pixabay: !!keys.pixabay }
}

/** Sets or replaces one key, keeping the other. */
export async function saveStockKey(provider: StockKeyProvider, key: string, by: string | null): Promise<void> {
  const keys = { ...(await readKeys()), [provider]: key }
  await saveIntegrationCredential({
    tenantId: PLATFORM_TENANT_ID,
    provider: PROVIDER,
    label: 'Stock images',
    configEnc: encryptToken(JSON.stringify(keys)),
    meta: { set: STOCK_KEY_PROVIDERS.filter(p => keys[p]), updated_at: new Date().toISOString(), updated_by: by },
  })
  cache = null
}

/** Removes one key; the row goes when none is left. */
export async function removeStockKey(provider: StockKeyProvider, by: string | null): Promise<void> {
  const keys = await readKeys()
  delete keys[provider]
  if (!STOCK_KEY_PROVIDERS.some(p => keys[p])) await deleteIntegrationCredential(PLATFORM_TENANT_ID, PROVIDER)
  else
    await saveIntegrationCredential({
      tenantId: PLATFORM_TENANT_ID,
      provider: PROVIDER,
      label: 'Stock images',
      configEnc: encryptToken(JSON.stringify(keys)),
      meta: { set: STOCK_KEY_PROVIDERS.filter(p => keys[p]), updated_at: new Date().toISOString(), updated_by: by },
    })
  cache = null
}

/** One cheap search with the key; says whether the provider accepted it. */
export async function testStockKey(provider: StockKeyProvider, key: string): Promise<{ ok: boolean; message: string }> {
  const name = provider === 'pexels' ? 'Pexels' : 'Pixabay'
  const url =
    provider === 'pexels'
      ? 'https://api.pexels.com/v1/search?query=tea&per_page=1'
      : `https://pixabay.com/api/?${new URLSearchParams({ key, q: 'tea', per_page: '3' })}`
  try {
    const r = await fetch(url, {
      headers: provider === 'pexels' ? { Authorization: key } : {},
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(8000),
    })
    if (r.ok) return { ok: true, message: `${name} accepted the key.` }
    if (r.status === 400 || r.status === 401 || r.status === 403) return { ok: false, message: `${name} rejected the key.` }
    if (r.status === 429) return { ok: false, message: `${name} is rate-limiting this key; try again shortly.` }
    return { ok: false, message: `${name} answered ${r.status}.` }
  } catch {
    return { ok: false, message: `${name} did not answer.` }
  }
}

/** Request headers carrying the keys to the gateway's stock search. */
export async function stockKeyHeaders(): Promise<Record<string, string>> {
  const keys = await getStockKeys()
  const h: Record<string, string> = {}
  for (const p of STOCK_KEY_PROVIDERS) if (keys[p]) h[`x-stock-key-${p}`] = keys[p]!
  return h
}

/** Test seam: forget the cached keys. */
export function resetStockKeysCache(): void {
  cache = null
}
