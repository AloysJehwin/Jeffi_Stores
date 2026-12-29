import { inrField, listedPrice, type PriceView } from '@controller/lib/showcase/price-view'
import type { StudioProduct, StudioSession } from './sessions'

// What the platform pays for in the studio (AI_SITE_STUDIO_PLAN.md §1): one full-site generation per owner, up
// to SITE_STUDIO_BUDGET_INR of AI spend across all its requests (a store's is paid for in Your site, at half its regular
// price, and built at once: ./design-payment.ts; owners told before that it was free have it built once their plan is paid:
// ./setup.ts), design help capped per day, and one free correction
// a week once the site is built, then each charged to the AI wallet (./corrections.ts). That is the store's free full
// generation once installed; another waits until the store is live (Site Builder's "Build my whole site with AI",
// charged to the AI wallet: lib/site/site-generation.ts).

/** Free AI corrections per owner per week, across their studios: a section changed, a page designed again (COST). */
export const CORRECTIONS_FREE_PER_WEEK = 1
/** The week they are counted in, in SQL: its Monday, IST (site_studio_corrections.day). */
export const CORRECTIONS_WEEK_SQL = `date_trunc('week', now() AT TIME ZONE 'Asia/Kolkata')::date`
/** India's price of each correction past the week's free one, charged to the AI wallet (₹; the price list's
 *  studio_change, which has the other countries'). One correction is usually one Opus section call: ₹8.5 median, ₹12
 *  p90, ₹14 for the largest section (2026-11-17 studio calls at ₹94/$); ₹20 is that largest × 1.4 (PUBLIC_MARGIN), so a
 *  repair round still stays at or above cost. */
export const CORRECTION_PRICE_INR = 20

/** Design help before the build (AI hints, a fresh set of directions), per session per day. */
export const HELP_PER_DAY = Number(process.env.SITE_STUDIO_TWEAKS_PER_DAY || 30)
/** Weight: corrections (tweak, regenerate) against CORRECTIONS_FREE_PER_WEEK, help (help, directions) against HELP_PER_DAY. */
export const COST = { tweak: 1, regenerate: 5, help: 1, directions: 2 } as const
/** Platform-funded budgets (₹) for one call outside the full build: a brief, hint, direction or tweak; a page rebuilt. */
export const BUDGET_INR = { small: 25, page: 60 } as const
/** The free generation's cap (the same setting lib/site/studio reads). */
export const FREE_CAP_INR = () => Number(process.env.SITE_STUDIO_BUDGET_INR || process.env.SITE_BUILD_BUDGET_INR || 1000)

/** A Showcase's free generation is one page: ₹150 of provider cost (SHOWCASE_STUDIO_BUDGET_INR), enough for a full page on Opus. */
export const SHOWCASE_FREE_CAP_INR = () => Number(process.env.SHOWCASE_STUDIO_BUDGET_INR || 150)
export const freeCapInr = (product?: StudioProduct | null) => (product === 'showcase' ? SHOWCASE_FREE_CAP_INR() : FREE_CAP_INR())
/** What a studio's AI may spend in all: the generation's cap, on top of what the free help before it cost when the design was paid for. */
export const studioCapInr = (s: { product?: StudioProduct | null; design_payments?: StudioSession['design_payments'] } | null | undefined) =>
  freeCapInr(s?.product) + Number((s?.design_payments ?? []).find(p => p.kind === 'ai' && p.payment)?.spent ?? 0)

export const AFTER_LIVE = 'Your first full generation was free. Another is available from Site Builder after your store is live, charged to your AI wallet.'

export const AFTER_PAYMENT = 'Your design is saved. Once your plan is paid, the AI builds it, free.'

/** AFTER_LIVE for a store whose design was paid for. */
export const AFTER_LIVE_PAID = 'Your paid AI design has been used. Another full generation is available from Site Builder after your store is live, charged to your AI wallet.'

export const PAY_FIRST = 'Pay for your site design first: the AI starts building it as soon as you do.'

export type DesignKind = 'ai' | 'theme'
export interface DesignPrice {
  /** What it is worth. */
  listInr: number
  /** What the owner pays, GST included in India, as in the plan's price (./design-payment.ts). */
  priceInr: number
}
/** A store's site design, paid for in Your site (2026-12-25): half its regular price, a welcome gift to new stores. The AI's
 *  design costs ₹550–850 of AI; a ready-made theme uses none and is priced as a finished site. Both pairs are the
 *  founder's to confirm. */
export const DESIGN_PRICES: Record<DesignKind, DesignPrice> = {
  ai: { listInr: 2000, priceInr: 1000 },
  theme: { listInr: 1000, priceInr: 500 },
}

export interface StudioAllowance {
  /** available: never used · resume: claimed but not finished, budget left · used: done or spent (the next one is after go-live) */
  free: 'available' | 'resume' | 'used'
  /** 'used' only because another of the owner's sites was never paid for (a draft or an unpaid trial). */
  freeBlocked?: boolean
  /** A store's free generation not begun, promised before payment moved into Your site: the store's setup starts it
   *  once the plan is paid (./setup.ts). */
  afterPayment?: boolean
  /** A store's generation not begun and not paid for: Your site takes the payment first (./design-payment.ts). */
  payFirst?: boolean
  /** What the store's site design was paid for (ai covers a ready-made theme too). */
  designPaid?: DesignKind
  /** Design help left today (HELP_PER_DAY). */
  helpLeft: number
  /** Free corrections left this week; past them each costs correctionPrice from the AI wallet. */
  correctionsLeft: number
  correctionsPerWeek: number
  /** In rupees: India's price where the wallet pays in another currency. What is shown and sent back is correctionPrice. */
  correctionPriceInr: number
  correctionPrice?: PriceView
  /** How many corrections a section change and a page designed again count as. */
  correctionUnits: { tweak: number; page: number }
  /** A Showcase whose free generation is used: each redesign costs this, flat, from the workspace's wallet (priceInr as
   *  correctionPriceInr). */
  paid?: { priceInr: number; price?: PriceView }
}

/** What the wallet that pays is charged for an AI change and a redesign (./prices.ts). */
export interface StudioPrices {
  change: PriceView
  redesign: PriceView
}

const listed = (): StudioPrices => ({ change: listedPrice('studio_change'), redesign: listedPrice('showcase_redesign') })

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)

/** What a store's studio was paid for, if anything. */
export const designPaid = (s: Partial<Pick<StudioSession, 'design_paid_at' | 'design_kind'>> | null | undefined): DesignKind | undefined =>
  s?.design_paid_at ? (s.design_kind === 'theme' ? 'theme' : 'ai') : undefined

export function allowanceOf(
  s:
    | (Pick<StudioSession, 'free_used_at' | 'generated_at' | 'tweaks_today' | 'tweaks_day' | 'spent_inr' | 'corrections_week' | 'free_blocked'> &
        Partial<Pick<StudioSession, 'design_paid_at' | 'design_kind' | 'design_payments' | 'free_promised_at'>> & { product?: StudioProduct })
    | null,
  prices: StudioPrices = listed()
): StudioAllowance {
  const used = s?.tweaks_day === today() ? s.tweaks_today : 0
  const free = !s?.free_used_at ? (s?.free_blocked ? 'used' : 'available') : s.generated_at || Number(s.spent_inr || 0) >= studioCapInr(s) ? 'used' : 'resume'
  const store = s?.product === 'store'
  const paid = designPaid(s)
  const promised = !!s?.free_promised_at && !paid
  return {
    free,
    ...(s?.free_blocked && !s.free_used_at ? { freeBlocked: true } : {}),
    ...(store && !s.free_used_at && promised ? { afterPayment: true } : {}),
    ...(store && !s.free_used_at && !promised && paid !== 'ai' ? { payFirst: true } : {}),
    ...(store && paid ? { designPaid: paid } : {}),
    helpLeft: Math.max(0, HELP_PER_DAY - used),
    correctionsLeft: Math.max(0, CORRECTIONS_FREE_PER_WEEK - Number(s?.corrections_week ?? 0)),
    correctionsPerWeek: CORRECTIONS_FREE_PER_WEEK,
    correctionPriceInr: inrField('studio_change', prices.change),
    correctionPrice: prices.change,
    correctionUnits: { tweak: COST.tweak, page: COST.regenerate },
    ...(s?.product === 'showcase' && free === 'used' ? { paid: { priceInr: inrField('showcase_redesign', prices.redesign), price: prices.redesign } } : {}),
  }
}
