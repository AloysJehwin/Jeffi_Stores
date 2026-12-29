import 'server-only'
import { priceChanged, type Money } from '@jeffi/pricing'
import { generateImage } from '@/lib/ai/media'
import { PaidGenerationError, runPaidGeneration } from '@/lib/ai/paid-generation'
import { copyStock, findStock, type StockHit } from '@/lib/ai/stock'
import type { StockCredit, StockSource } from '@/lib/ai/stock-credits'
import { walletCanPay } from '@/lib/payments/wallet'
import { SIZE } from '@/lib/site/studio/element-ai'
import type { PictureShape } from '@/lib/showcase/spots'
import type { ShowcaseSiteRow } from '@/lib/showcase/store'
import { ensureShowcaseWorkspace, welcomeCreditDue } from '@/lib/showcase/workspace'
import { SIGNUP_CREDIT_INR } from '@/lib/tenant-registry/tenants'
import { itemPriceFor } from '@controller/lib/region/item-price'
import { showcaseWalletTenant } from '@controller/lib/showcase/billing'
import { balanceFields, chargedFields, listedPrice, priceFields, seenPrice, walletFields, type Charged, type PriceView } from '@controller/lib/showcase/price-view'
import { requestLocale } from '@controller/lib/showcase/request-locale'
import { holdCharge, walletCharge } from '@controller/lib/showcase/wallet-price'
import { WALLET_URL } from './build'

// Pictures for a Showcase from its editor: free photos from the stock libraries (searched through the AI gateway, the
// chosen one copied to our bucket with its credit) and one made by AI for a flat price from the site's wallet.

const LIBRARIES: StockSource[] = ['pexels', 'pixabay']

/** One photo in the results; `id` is what picking it sends back. */
export interface PhotoHit {
  id: string
  thumb: string
  width: number
  height: number
  alt: string
  by: string
  source: StockSource
  pageUrl: string
}

/** The owner's words as a search: letters and digits, up to 8 words. */
export const photoQuery = (v: unknown): string =>
  typeof v === 'string' ? v.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 8).join(' ').slice(0, 100) : ''

const idOf = (h: Pick<StockHit, 'provider' | 'id'>) => `${h.provider}:${h.id}`

function thumbOf(h: StockHit): string {
  if (h.thumbUrl && /^https:\/\//.test(h.thumbUrl)) return h.thumbUrl
  if (h.provider !== 'pexels') return h.url
  const u = new URL(h.url)
  u.searchParams.set('w', '480')
  return u.toString()
}

/** Both libraries' hits, taken in turn; null when neither could be searched. */
export async function searchPhotos(query: string, shape: PictureShape): Promise<PhotoHit[] | null> {
  const found = await Promise.all(LIBRARIES.map(l => findStock(query, shape, l)))
  if (found.every(f => f === null)) return null
  const lists = found.map(f => f ?? [])
  const out: StockHit[] = []
  for (let i = 0; i < Math.max(...lists.map(l => l.length)); i++) for (const l of lists) if (l[i]) out.push(l[i])
  return out.map(h => ({ id: idOf(h), thumb: thumbOf(h), width: h.width, height: h.height, alt: h.alt, by: h.photographer, source: h.provider, pageUrl: h.pageUrl }))
}

/**
 * The photo chosen from a search, copied to our bucket. It is found again in the same search (which the gateway
 * remembers for a day), so no address from the browser is ever fetched. Null when it is not there any more.
 */
export async function pickPhoto(query: string, shape: PictureShape, id: string): Promise<{ url: string; alt: string; credit: StockCredit } | null> {
  const library = LIBRARIES.find(l => id.startsWith(`${l}:`))
  const hit = library ? (await findStock(query, shape, library))?.find(h => idOf(h) === id) : undefined
  if (!hit) return null
  const pic = await copyStock(hit, { skipGallery: true })
  return { url: pic.url, alt: pic.alt, credit: pic.credit }
}

const priceNow = (tenantId: string | null) => itemPriceFor('showcase_picture', { tenantId }).catch(() => null)

export interface PicturePrice {
  /** In rupees; absent for a price in another currency, as is balanceInr. */
  priceInr?: number
  price: PriceView
  topUpUrl: string
  /** Absent while the wallet can't be read. */
  balanceInr?: number
  balance?: PriceView
  canPay?: boolean
}

/** What a made picture costs and whether the site's wallet covers it. */
export async function picturePrice(site: ShowcaseSiteRow): Promise<PicturePrice> {
  const locale = await requestLocale()
  const priced = (m: Money): PicturePrice => ({ ...priceFields(m, locale), topUpUrl: WALLET_URL })
  const listed = listedPrice('showcase_picture')
  let tenantId = await showcaseWalletTenant(site).catch(() => undefined)
  if (tenantId === undefined) return priced(listed)
  if (!tenantId) {
    // An owner who never had a workspace gets one, with the welcome credit, when the first picture is paid for. Any
    // other owner's site gets its business's workspace now, without a credit, so its wallet can be topped up.
    if (await welcomeCreditDue(site.ownerId).catch(() => false)) return { ...priced(listed), ...balanceFields(SIGNUP_CREDIT_INR, null, locale), canPay: SIGNUP_CREDIT_INR >= listed.amount }
    tenantId = await ensureShowcaseWorkspace(site).catch(() => null)
    if (!tenantId) return priced(listed)
  }
  const price = await priceNow(tenantId)
  if (!price) return priced(listed)
  const charge = await walletCharge(tenantId, price)
  const w = charge.ok ? await walletCanPay(tenantId, charge.inr).catch(() => null) : null
  if (!charge.ok || !w) return priced(price)
  return { ...priced(price), canPay: w.ok, ...(w.unlimited ? {} : balanceFields(w.balance, charge.rate, locale)) }
}

export type PictureRefusal = { ok: false; status: number; code: 'price_changed' | 'wallet_low' | 'wallet_unavailable' | 'words' | 'failed'; extra: Record<string, unknown> }
export type MadePicture = ({ ok: true; url: string; alt: string } & Charged) | PictureRefusal

// More than one standard picture costs at any provider; the price above covers the usual ones at the AI margin.
const BUDGET_INR = 20

const promptFor = (site: ShowcaseSiteRow, words: string) => {
  const trade = (site.business.profession || '').trim().slice(0, 80)
  return `${words}${trade ? `. For a ${trade} business in India` : '. For a small business in India'}. Photographic, natural light, no text, no logos, no watermarks.`
}

/** A picture made from the owner's words, charged only when it is ready. `seen` is the price they saw: { amount, currency }, or rupees as a number. */
export async function makePicture(site: ShowcaseSiteRow, words: string, shape: PictureShape, seen: unknown): Promise<MadePicture> {
  const locale = await requestLocale()
  const known = await showcaseWalletTenant(site)
  const price = await priceNow(known)
  const extra = { ...(price ? priceFields(price, locale) : {}), topUpUrl: WALLET_URL }
  const unavailable: PictureRefusal = { ok: false, status: 503, code: 'wallet_unavailable', extra }
  if (!price) return unavailable
  if (priceChanged(seenPrice(seen), price)) return { ok: false, status: 409, code: 'price_changed', extra }
  const tenantId = known ?? (await ensureShowcaseWorkspace(site).catch(() => null))
  if (!tenantId) return unavailable
  const charge = await walletCharge(tenantId, price)
  const w = charge.ok ? await walletCanPay(tenantId, charge.inr).catch(() => null) : null
  if (!charge.ok || !w) return unavailable
  if (!w.ok) return { ok: false, status: 402, code: 'wallet_low', extra: { ...extra, ...walletFields(w, charge.rate, locale) } }
  if (!(await holdCharge(tenantId, charge))) return unavailable
  const run = `${site.id}:${Date.now().toString(36)}`
  const [width, height] = SIZE[shape]
  try {
    const { result, chargedInr } = await runPaidGeneration(
      { tenantId, capInr: charge.inr, flat: { budgetInr: BUDGET_INR }, ref: `showpic:${run}`, label: `Showcase picture for site-${site.slug}`.slice(0, 80), feature: 'showcase_picture' },
      async () => {
        const made = await generateImage({
          prompt: promptFor(site, words),
          negativePrompt: 'text, letters, watermark, logo, distorted hands',
          width,
          height,
          feature: 'homepage_image',
          quality: 'standard',
          ref: `showpic:${run}`,
          skipGallery: true,
        })
        const url = made.images[0]?.url
        if (!url) throw new Error('no picture came back')
        return url
      }
    )
    return { ok: true, url: result, alt: words.slice(0, 120), ...chargedFields(price, chargedInr, locale) }
  } catch (err) {
    if (err instanceof PaidGenerationError) return { ok: false, status: err.status, code: err.code === 'wallet_low' ? 'wallet_low' : 'failed', extra: { ...extra, ...walletFields({ balance: err.balanceInr, shortInr: err.neededInr }, charge.rate, locale) } }
    console.error('[showcase] picture not made:', (err as Error).message?.slice(0, 300))
    // A provider that refuses the words answers 400; anything else is ours.
    return (err as { status?: number }).status === 400 ? { ok: false, status: 422, code: 'words', extra } : { ok: false, status: 502, code: 'failed', extra }
  }
}
