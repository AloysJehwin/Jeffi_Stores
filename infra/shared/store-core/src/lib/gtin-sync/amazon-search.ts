import { searchCatalogItems } from '@/lib/amazon/client'
import type { SearchParams } from './match'

// Amazon's catalogue search for the sync: about 2 requests a second, 429 backed off (read-only).

const GAP_MS = 500
const MAX_RETRIES = 3
let last = 0

export async function amazonSearch(p: SearchParams): Promise<any[]> {
  for (let attempt = 0; ; attempt++) {
    const wait = last + GAP_MS - Date.now()
    if (wait > 0) await new Promise(r => setTimeout(r, wait))
    last = Date.now()
    try {
      const res = await searchCatalogItems({ ...p, includedData: 'identifiers,summaries,attributes,images' })
      return res.items ?? []
    } catch (err: any) {
      if (err?.status !== 429 || attempt >= MAX_RETRIES) throw err
      const ms = (Number(err?.retryAfter) || 0) * 1000 || 1000 * Math.pow(2, attempt + 1)
      await new Promise(r => setTimeout(r, ms))
    }
  }
}
