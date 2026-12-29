import 'server-only'
import { aiGatewayHeaders, aiGatewayUrl } from '@/lib/shared/ai-client'

// Stock-photo keys (Pexels, Pixabay) are platform secrets held by the AI gateway, which does the searching. So the
// gateway says which are set and tests them; the app never reads, stores or sends a key.

export const STOCK_KEY_PROVIDERS = ['pexels', 'pixabay'] as const
export type StockKeyProvider = (typeof STOCK_KEY_PROVIDERS)[number]

const LABEL: Record<StockKeyProvider, string> = { pexels: 'Pexels', pixabay: 'Pixabay' }
const ENV_NAME: Record<StockKeyProvider, string> = { pexels: 'PEXELS_API_KEY', pixabay: 'PIXABAY_API_KEY' }

export type StockKeyStatus = { keys: Record<StockKeyProvider, boolean> } | { error: string }

/** Which keys the gateway has, never their values. An error when it can't say (not the same as unset). */
export async function stockKeyStatus(): Promise<StockKeyStatus> {
  try {
    const r = await fetch(`${aiGatewayUrl()}/v1/providers`, { headers: aiGatewayHeaders(), cache: 'no-store', signal: AbortSignal.timeout(5000) })
    if (!r.ok) return { error: `AI gateway answered HTTP ${r.status}` }
    const stock = ((await r.json()) as { stock?: { name?: string; configured?: boolean }[] }).stock
    if (!Array.isArray(stock)) return { error: 'The AI gateway does not report stock libraries; release it first.' }
    const set = (p: StockKeyProvider) => stock.some(s => s?.name === p && !!s.configured)
    return { keys: { pexels: set('pexels'), pixabay: set('pixabay') } }
  } catch {
    return { error: 'The AI gateway did not answer.' }
  }
}

/** One uncached search by the gateway with its key; says whether the library accepted it. */
export async function testStockKey(provider: StockKeyProvider): Promise<{ ok: boolean; message: string }> {
  const name = LABEL[provider]
  const no = (message: string) => ({ ok: false, message })
  try {
    const r = await fetch(`${aiGatewayUrl()}/v1/images/stock/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...aiGatewayHeaders() },
      body: JSON.stringify({ provider }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    if (r.status === 404) return no('The AI gateway cannot test keys yet; release it first.')
    if (!r.ok) return no(`AI gateway answered HTTP ${r.status}`)
    const t = (await r.json()) as { ok?: boolean; configured?: boolean; status?: number }
    if (t.ok) return { ok: true, message: `${name} accepted the key.` }
    if (!t.configured) return no(`${ENV_NAME[provider]} is not set in the AI gateway's secret.`)
    if (t.status === 400 || t.status === 401 || t.status === 403) return no(`${name} rejected the key.`)
    if (t.status === 429) return no(`${name} is rate-limiting this key; try again shortly.`)
    return no(t.status ? `${name} answered ${t.status}.` : `${name} did not answer.`)
  } catch {
    return no('The AI gateway did not answer.')
  }
}
