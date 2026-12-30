import 'server-only'
import { ecomOrigin } from '@/lib/google-ads/ecom-presets'
import { tradeFromWords } from '@controller/lib/outreach/shops/trade-words'
import { productLines } from './catalog'
import { OWN_PRODUCTS_MAX, previewPath, type PreviewProduct, type PreviewState } from './model'
import { PreviewError, makePreview, previewFor, type PreviewFault } from './store'

// A preview for whoever talks with a shop: a workflow step or a call agent's tool hands over words as they were typed or
// said, and gets plain values back. Sending the link is theirs: only after a yes, infra/docs/STORE_PREVIEWS.md.

export interface ShopWords {
  name: string
  /** "Textile shop", "kirana store": the trade is read from it, else from what they sell. */
  category?: string | null
  city?: string | null
  /** ISO code, India when left out. */
  country?: string | null
  language?: string | null
  colours?: string | null
  /** What people buy most from them, in their words, one each; "Cotton saree 899" has a price. */
  sells?: string[]
  /** The shop's list and its id there (refusal.ts). With it, later words add to earlier ones on the same link. */
  source?: string | null
  sourceRef?: string | null
}

export type PreviewMade =
  | { ok: true; url: string; token: string; ownProducts: number; expiresAt: string }
  /** trade: nobody can tell what they sell, so ask. removed: they said no. */
  | { ok: false; error: PreviewFault | 'trade' }

const capital = (s: string) => s.charAt(0).toLocaleUpperCase() + s.slice(1)
const sameThing = (a: PreviewProduct, b: PreviewProduct) => {
  const [x, y] = [a, b].map(p => p.name.toLowerCase().replace(/s\b/g, ''))
  return x === y
}

/** What was told before, then the new; a product told again is meant anew and keeps a price it had. */
const withMore = (before: PreviewProduct[], now: PreviewProduct[]): PreviewProduct[] => [
  ...before.map(b => {
    const again = now.find(n => sameThing(n, b))
    return again ? { ...b, ...again, price: again.price ?? b.price } : b
  }),
  ...now.filter(n => !before.some(b => sameThing(n, b))),
]

export async function previewFromWords(w: ShopWords, actor: string): Promise<PreviewMade> {
  const sells = (w.sells ?? []).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const before = w.source && w.sourceRef ? (await previewFor(w.source, w.sourceRef))?.made : null
  const trade = tradeFromWords(w.category) ?? before?.trade ?? tradeFromWords(...sells, w.name)
  if (!trade) return { ok: false, error: 'trade' }
  const products = withMore(before?.products ?? [], productLines(sells.map(capital).join('\n')))
  // The design stays while only products are added; new colours choose again.
  const theme = !w.colours && trade === before?.trade ? before.theme : null
  try {
    const p = await makePreview(
      {
        name: w.name, trade, products, theme, city: w.city || before?.city, country: w.country || before?.country || 'IN', language: w.language || before?.language,
        colours: w.colours || before?.colours, logo: before?.logo, source: w.source, sourceRef: w.sourceRef,
      },
      actor
    )
    return { ok: true, url: `${ecomOrigin()}${previewPath(p.token)}`, token: p.token, ownProducts: Math.min(products.length, OWN_PRODUCTS_MAX), expiresAt: p.expiresAt }
  } catch (e) {
    if (e instanceof PreviewError) return { ok: false, error: e.code }
    throw e
  }
}

/** At most this many messages after the link: the caller announces "once or twice this week". */
export const REMINDERS_MAX = 2
const DAY_MS = 86_400_000

export type ReminderKind = 'not_opened' | 'opened' | 'last'

/** What a shop hears next about its preview, and from when on; null once it took it, removed it or heard enough, or the link ended. */
export function nextReminder(p: { state: PreviewState; expiresAt: string; sentAt: string; reminders: number }): { kind: ReminderKind; at: string } | null {
  if ((p.state !== 'made' && p.state !== 'opened') || p.reminders >= REMINDERS_MAX) return null
  const [kind, days]: [ReminderKind, number] = p.reminders > 0 ? ['last', 7] : p.state === 'opened' ? ['opened', 3] : ['not_opened', 1]
  const at = Date.parse(p.sentAt) + days * DAY_MS
  return at < Date.parse(p.expiresAt) ? { kind, at: new Date(at).toISOString() } : null
}

export type PreviewStanding =
  | { state: 'none' }
  | { state: PreviewState; url: string | null; opened: number; expiresAt: string; reminder: { kind: ReminderKind; at: string } | null }

/** Where the shop's preview stands, with the next message when the link went out at `sentAt` and `reminders` followed. */
export async function previewStanding(o: { source: string; sourceRef: string; sentAt?: string | null; reminders?: number }): Promise<PreviewStanding> {
  const p = await previewFor(o.source, o.sourceRef)
  if (!p) return { state: 'none' }
  const reminder = o.sentAt ? nextReminder({ state: p.state, expiresAt: p.expiresAt, sentAt: o.sentAt, reminders: o.reminders ?? 0 }) : null
  return { state: p.state, url: p.token ? `${ecomOrigin()}${previewPath(p.token)}` : null, opened: p.opened, expiresAt: p.expiresAt, reminder }
}
