import type { PlannedPage, StudioPlan } from './types'
import { UTILITY_RANK } from './utility'

// What the studio's AI costs, measured on local ai_usage (Opus 5.5 section calls): a build shares its budget between
// pages by these weights, and every call reserves its estimate before it runs (ai.ts), so parallel calls keep the cap.

/** ₹ per US$. */
export const USD_INR = 94
/** Gateway prices, US$ per million tokens in and out. */
export const PRICE_USD_PER_MTOK = { opus: { in: 4, out: 20 }, sonnet: { in: 2, out: 10 } } as const
export type CostModel = keyof typeof PRICE_USD_PER_MTOK

/** One section call on average: ~7.4k tokens in, ~2.9k out (₹8.2 on Opus). */
export const CALL_TOKENS = { in: 7400, out: 2900 } as const
/** Calls a section takes (the first write and its repairs): on average, and in a bad run. */
export const CALLS_PER_SECTION = 1.8
export const CALLS_PER_SECTION_HIGH = 2.2
/** p90 of one Opus section call, ₹. */
export const CALL_P90_INR = 11.3
/** A section call's output cap (generate.ts). */
export const SECTION_MAX_TOKENS = 4500
/** A build's costs outside its pages, ₹: the plan, the product card and the calls before it (brief, directions). */
export const FIXED_INR = { plan: 10, card: 15, preBuild: 25 } as const

const round = (n: number) => Math.round(n * 100) / 100

const inr = (m: CostModel, tokensIn: number, tokensOut: number) =>
  ((tokensIn * PRICE_USD_PER_MTOK[m].in + tokensOut * PRICE_USD_PER_MTOK[m].out) / 1e6) * USD_INR

/** The model a gateway hint is priced as: 'deep' (the default) is Opus; the others as Sonnet, an upper bound for the small ones. */
export const costModelOf = (hint: string | null | undefined): CostModel => (!hint || hint === 'deep' ? 'opus' : 'sonnet')

/** An average section call, ₹. */
export const callInr = (m: CostModel = 'opus') => inr(m, CALL_TOKENS.in, CALL_TOKENS.out)

/** The most one call may cost: its input and every output token it may write. What a call reserves. */
export function callEstimateInr(hint: string | null | undefined, maxTokens: number, tokensIn: number = CALL_TOKENS.in): number {
  return inr(costModelOf(hint), Math.max(0, tokensIn), Math.max(0, maxTokens))
}

/** The smallest budget a section call can start on. */
export const sectionCallInr = (m: CostModel = 'opus') => inr(m, CALL_TOKENS.in, SECTION_MAX_TOKENS)

/** A working page (sign in, account, policies…): written on a smaller model. */
export const isUtilityPage = (p: Pick<PlannedPage, 'key'>) => Object.prototype.hasOwnProperty.call(UTILITY_RANK, p.key)

export const pageModel = (p: Pick<PlannedPage, 'key'>): CostModel => (isUtilityPage(p) ? 'sonnet' : 'opus')

/** Expected ₹ for a page: sections × calls per section × an average call. */
export function pageWeight(page: Pick<PlannedPage, 'key' | 'sections'>, model: CostModel = pageModel(page)): number {
  return page.sections.length * CALLS_PER_SECTION * callInr(model)
}

export interface SiteCostEstimate {
  pages: { key: string; sections: number; model: CostModel; inr: number }[]
  fixedInr: number
  expectedInr: number
  highInr: number
}

/** A whole build's cost: expected, and high (p90 calls, more repairs). Working pages are priced on Sonnet. */
export function estimateSiteCost(plan: Pick<StudioPlan, 'pages'>, opts: { model?: CostModel; utilityModel?: CostModel; card?: boolean } = {}): SiteCostEstimate {
  const pages = plan.pages
    .filter(p => p.enabled)
    .map(p => {
      const model = isUtilityPage(p) ? (opts.utilityModel ?? 'sonnet') : (opts.model ?? 'opus')
      return { key: p.key, sections: p.sections.length, model, inr: round(pageWeight(p, model)) }
    })
  const card = opts.card ?? !plan.pages.some(p => p.page === 'showcase')
  const fixedInr = FIXED_INR.plan + FIXED_INR.preBuild + (card ? FIXED_INR.card : 0)
  const expected = pages.reduce((s, p) => s + p.inr, 0)
  const high = pages.reduce((s, p) => s + p.sections * CALLS_PER_SECTION_HIGH * CALL_P90_INR * (callInr(p.model) / callInr('opus')), 0)
  return { pages, fixedInr, expectedInr: round(fixedInr + expected), highInr: round(fixedInr + high) }
}
