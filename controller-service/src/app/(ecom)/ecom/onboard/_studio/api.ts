import type { StudioProduct, StudioSession } from '@controller/lib/site-studio/sessions'
import type { StudioAllowance } from '@controller/lib/site-studio/allowance'
import type { DesignQuote } from '@controller/lib/site-studio/design-payment'
import type { StudioStoreContext } from '@controller/lib/site-studio/context'
import type { ClientSite } from '@controller/lib/showcase-builder/site'
import type { DesignDirection, StudioAnswers, StudioBrief, StudioPlan } from '@/lib/site/studio/types'

// The wizard's side of /api/ecom/onboard/studio/*.

export interface PageOutline {
  sections: { id: string; label: string }[]
  /** Changed by hand in the visual editor. */
  edited?: boolean
}

export type { DesignQuote }

export type SessionView = Omit<StudioSession, 'catalog' | 'owner_id' | 'brief' | 'plan' | 'directions' | 'direction' | 'answers' | 'pages' | 'design_payments'> & {
  hasCatalog: boolean
  /** The sample products have photos (the photo step can fail while the image service is down). */
  hasPictures?: boolean
  /** Sample products still without a photo (the step stopped early: a failure, or the budget ran out). */
  missingPictures?: number
  pages: Record<string, PageOutline>
  answers: Partial<StudioAnswers>
  brief: StudioBrief | null
  plan: StudioPlan | null
  directions: DesignDirection[]
  direction: DesignDirection | null
}

export interface StudioView {
  session: SessionView | null
  allowance: StudioAllowance
  store?: StudioStoreContext
  /** A Showcase's studio: its site (the Details step's draft, or the live one). */
  site?: ClientSite | null
  /** False while Claude is unreachable: the wizard then carries on without the studio. */
  ai?: { available: boolean }
  /** A store's site design, paid for in Your site: its price, and how the owner pays (the studio's load only). */
  quote?: DesignQuote
}

export class StudioError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    /** The error's other fields (a paid generation's price, a wallet's top-up link). */
    public data?: Record<string, unknown>
  ) {
    super(message)
  }
}

const BASE = '/api/ecom/onboard/studio'

// What a response with no error of its own throws; pages show these two in the owner's language (studioErrorText).
export const LOAD_FAILED = 'Could not load the studio'
export const TRY_AGAIN = 'Something went wrong. Try again.'

// i18n-keys: controller.ecom.studio.errors.*
/** An error message to show: the fallbacks above translated, the server's own as written. */
export function studioErrorText(t: (key: any) => string, message: string): string {
  if (message === LOAD_FAILED) return t('studio.errors.load')
  if (message === TRY_AGAIN) return t('studio.errors.generic')
  return message
}

/**
 * Which of the owner's studios this page works on: a Showcase's on its builder and editor pages (/onboard/showcase,
 * /dashboard/showcase/…), else the store's. Every call below says so (`?product=showcase&site=`), so they never mix.
 */
export function studioProduct(): StudioProduct {
  return typeof window !== 'undefined' && /\/(onboard|dashboard)\/showcase(\/|$)/.test(window.location.pathname) ? 'showcase' : 'store'
}

/**
 * The Showcase site this page designs: /dashboard/showcase/[siteId]/…, else `?site=` (the builder puts it in the URL
 * once a new site's draft is saved). Null on a new site's first steps and for the store's studio.
 */
export function studioSite(): string | null {
  if (typeof window === 'undefined') return null
  const m = /\/dashboard\/showcase\/([0-9a-f-]{36})(\/|$)/i.exec(window.location.pathname)
  return m?.[1] ?? new URLSearchParams(window.location.search).get('site')
}

/** A studio API URL (`path` under /api/ecom/onboard/studio) for this page's studio. */
export function studioUrl(path = '', params: Record<string, string> = {}): string {
  const q = new URLSearchParams(params)
  if (studioProduct() === 'showcase') {
    q.set('product', 'showcase')
    const site = studioSite()
    if (site) q.set('site', site)
  }
  const qs = q.toString()
  return `${BASE}${path ? `/${path}` : ''}${qs ? `?${qs}` : ''}`
}

export const AI_UNAVAILABLE = 'ai_unavailable'
export const WALLET_LOW = 'wallet_low'
export const PRICE_CHANGED = 'price_changed'
/** The store's site design isn't paid for yet (402). */
export const PAY_FIRST = 'pay_first'

/** The server said Claude is unreachable, so studio AI is off for now. */
export const isAiDown = (e: unknown) => e instanceof StudioError && e.code === AI_UNAVAILABLE

/** A paid generation the wallet can't cover (402); `topUpUrl` says where to add money, when there is a wallet. */
export const isWalletLow = (e: unknown): e is StudioError => e instanceof StudioError && e.code === WALLET_LOW

/** The price this page showed is out of date (a Showcase's free design was used meanwhile): load it again and ask. */
export const isPriceChanged = (e: unknown) => e instanceof StudioError && e.code === PRICE_CHANGED

export const isPayFirst = (e: unknown) => e instanceof StudioError && e.code === PAY_FIRST

export async function studioGet(opts: { fresh?: boolean; setup?: boolean } = {}): Promise<StudioView> {
  const res = await fetch(studioUrl('', { ...(opts.fresh ? { fresh: '1' } : {}), ...(opts.setup ? { setup: '1' } : {}) }), { cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new StudioError(data.error || LOAD_FAILED, res.status, data.code, data)
  return data as StudioView
}

export async function studioPost<T = StudioView>(path: string, body: object = {}): Promise<T> {
  const res = await fetch(studioUrl(path), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new StudioError(data.error || TRY_AGAIN, res.status, data.code, data)
  return data as T
}

/** POSTs and reads the text/event-stream answer, calling onEvent for each event; resolves when the stream ends. */
export async function studioStream(path: string, body: object, onEvent: (event: string, data: any) => void, signal?: AbortSignal): Promise<void> {
  const res = await fetch(studioUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok || !res.body || !(res.headers.get('content-type') || '').includes('text/event-stream')) {
    const data = await res.json().catch(() => ({}))
    throw new StudioError(data.error || TRY_AGAIN, res.status, data.code, data)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (value) buf += decoder.decode(value, { stream: true })
    let at: number
    while ((at = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, at)
      buf = buf.slice(at + 2)
      let event = 'message'
      const lines: string[] = []
      for (const line of chunk.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) lines.push(line.slice(5).trimStart())
      }
      if (!lines.length) continue
      try {
        onEvent(event, JSON.parse(lines.join('\n')))
      } catch {}
    }
    if (done) break
  }
}

/** The preview route for a page key (`store:home` → /home, `business:catalog` → /business:catalog); `extra` adds to the query (a theme to try). */
export function previewSrc(sessionId: string, key: string, device: 'desktop' | 'phone', version = 0, extra: Record<string, string> = {}) {
  const seg = key.startsWith('store:') ? key.slice(6) : key
  const q = new URLSearchParams({ surface: device === 'phone' ? 'web_mobile' : 'web', preview: '1', v: String(version), ...extra })
  return `/onboard/studio/preview/${sessionId}/${encodeURIComponent(seg)}?${q}`
}
