import 'server-only'

// Stock-photo keys (Pexels, Pixabay) are platform secrets: the AI gateway searches with its own PEXELS_API_KEY /
// PIXABAY_API_KEY. Nothing is entered, stored or sent from the app; the controller only sees which are set and tests them.

export const STOCK_KEY_PROVIDERS = ['pexels', 'pixabay'] as const
export type StockKeyProvider = (typeof STOCK_KEY_PROVIDERS)[number]

const ENV_NAME: Record<StockKeyProvider, string> = { pexels: 'PEXELS_API_KEY', pixabay: 'PIXABAY_API_KEY' }
const secret = (provider: StockKeyProvider) => process.env[ENV_NAME[provider]]?.trim() || ''

/** Which keys are set, never their values. */
export function stockKeyStatus(): Record<StockKeyProvider, boolean> {
  return { pexels: !!secret('pexels'), pixabay: !!secret('pixabay') }
}

/** One cheap search with the key in the secrets; says whether the provider accepted it. */
export async function testStockKey(provider: StockKeyProvider): Promise<{ ok: boolean; message: string }> {
  const name = provider === 'pexels' ? 'Pexels' : 'Pixabay'
  const key = secret(provider)
  if (!key) return { ok: false, message: `${ENV_NAME[provider]} is not set in the platform secrets.` }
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
