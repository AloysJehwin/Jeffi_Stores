import type { CustomView, Price } from '@controller/lib/showcase-custom/types'

// The custom design route's answers, as the owner's pages read them. `design` is missing when the route said nothing
// about it (not signed in, no such site): the page keeps what it shows.

export type CustomAction = 'start' | 'wishes' | 'confirm' | 'choose' | 'changes' | 'use' | 'back' | 'drop'

export interface CustomAnswer {
  ok: boolean
  status: number
  design?: CustomView | null
  /** What it costs now, in the wallet's currency; null where there is no price in it yet. */
  price?: Price | null
  code?: string
  /** wallet_low: what the wallet holds and what it is short of, in its own currency. */
  balance?: Price
  needed?: Price
  topUpUrl?: string | null
}

export const customUrl = (siteId: string, tenantSlug: string) => `/api/ecom/showcase/${siteId}/custom?tenant=${encodeURIComponent(tenantSlug)}`

/** The owner's preview of the design, one of its openings or the page it replaces (`old`); `frame` for the small
 * copy on the owner's page (no banner). `preview` lets the portal's own page frame it. */
export function customPreviewUrl(siteId: string, tenantSlug: string, which: { opening?: number; old?: boolean } = {}, frame = false): string {
  const part = which.opening != null ? `&opening=${which.opening}` : which.old ? '&old=1' : ''
  return `/dashboard/showcase/${siteId}/revision?design=custom${part}&preview=1${frame ? '&frame=1' : ''}&tenant=${encodeURIComponent(tenantSlug)}`
}

async function read(res: Response | null): Promise<CustomAnswer> {
  if (!res) return { ok: false, status: 0, code: 'network' }
  const data = await res.json().catch(() => ({}))
  return { ...data, ok: res.ok, status: res.status }
}

export const readCustom = (url: string) => fetch(url, { cache: 'no-store' }).catch(() => null).then(read)

export const sendCustom = (url: string, action: CustomAction, body: Record<string, unknown> = {}) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }) })
    .catch(() => null)
    .then(read)
