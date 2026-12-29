import { describe, it, expect, vi, beforeEach } from 'vitest'

// The whole life of three made-up stores, one in the US, one in Germany and one in India, through the real money rules
// of the bill (planChange, lineMinor, billRefusal) and of the wallet (@jeffi/pricing), to the cent: sign-up, plan, add-on,
// Showcase site, the ₹199 design, top-up, a use, yearly, a failed payment, a refund and the cancel. India's are today's.

vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }))
vi.mock('@/lib/controller-auth/audit', () => ({ controllerAudit: vi.fn(async () => {}) }))
vi.mock('@/lib/payments/wallet', () => ({ setWalletRate: vi.fn(async () => ({ ok: true, moved: 0 })) }))
vi.mock('@/lib/billing/ad-free', () => ({ AD_FREE_PRICE_INR: 500 }))
vi.mock('@/lib/billing/messaging-addon', () => ({ getMessagingAddonPricing: vi.fn(async () => ({ priceInr: 999 })), invalidateMessagingEntitlement: vi.fn() }))
vi.mock('@controller/lib/payments/razorpay-subscriptions', () => ({
  createBillingSubscription: vi.fn(),
  cancelSubscription: vi.fn(),
  getSubscription: vi.fn(),
  centralRazorpayMode: async () => 'test',
}))

import { planChange } from '@controller/lib/billing/subscription'
import { billRefusal, couponsApply, lineMinor, rupeesOf } from '@controller/lib/billing/currency'
import { moneyOf, RUPEES, type StoreMoney } from '@controller/lib/region/country-prices'
import { creditInrFor, debitInrFor, exportValue, minorDigits, ownItemPrice, shownMinor, storeTermsOf, type CountryPriceRule, type TermsSet, type WalletRate } from '@jeffi/pricing'
import type { BillingLine } from '@controller/lib/billing/lines'
import { NOW, T, iso, line, sub } from './fixtures'

type Rule = CountryPriceRule & { id: string }
// Made-up versions: dollars at 0.012 a rupee with 10% on top, prices ending in 9; euros at 0.0108 with 5%, to the cent.
const US: Rule = {
  id: 'set-us', country: 'US', currency: 'USD', rate: 0.012, rateAsOf: '2026-12-28', factor: 1.1, rounding: 'nine', planPrices: {},
  itemPrices: { messaging: 9.99, showcase_site: 4.99, showcase_redesign: 2.49 },
}
const DE: Rule = {
  id: 'set-de', country: 'DE', currency: 'EUR', rate: 0.0108, rateAsOf: '2026-12-28', factor: 1.05, rounding: 'cents', planPrices: {},
  itemPrices: { messaging: 8.99, showcase_site: 4.49, showcase_redesign: 2.29 },
}
const setOf = (r: Rule): TermsSet => ({ id: r.id, country: r.country, currency: r.currency, rate: r.rate, factor: r.factor, rateAsOf: r.rateAsOf })
const terms = (r: Rule | null, o: { switchOn?: boolean; ticked?: string[] } = {}) =>
  storeTermsOf({ india: !r, switchOn: o.switchOn ?? true, ticked: o.ticked ?? ['INR', 'USD', 'EUR'], fixed: null, live: r && setOf(r), subscribed: null })
const storeOf = (r: Rule | null): StoreMoney => ({ terms: terms(r), money: r ? moneyOf(r) : RUPEES })
const r2 = (n: number) => Math.round(n * 100) / 100

/** The life, step by step, with every amount it charges, shows or books. */
function life(r: Rule | null) {
  const m = storeOf(r)
  const cur = m.terms.currency
  const unit = 10 ** minorDigits(cur)
  const w: WalletRate | null = m.terms.perInr ? { currency: cur, perInr: m.terms.perInr } : null
  const paying = (amountPaise: number) => sub({ amountPaise, currency: cur, inrRate: m.terms.inrRate })
  const active = (o: Partial<BillingLine>) => line({ currency: cur, subscriptionId: 'bs-cur', ...o })

  // Sign-up: the three states (switch off; on but the currency not ticked; on and ticked).
  const states = [terms(r, { switchOn: false }), terms(r, { ticked: ['INR'] }), m.terms].map(t => `${t.pay} ${t.currency}`)

  // Plan: ₹3,499 a month on the Indian list, the store's first bill.
  const planMinor = lineMinor(m, 'store_plan', 3499)
  const first = planChange(T, [], null, { add: [{ kind: 'store_plan', amountPaise: planMinor }], currency: cur, immediate: true }, NOW)
  let lines = [active({ kind: 'store_plan', amountPaise: planMinor })]
  let current = paying(planMinor)

  // Add-on halfway through the month (15 of 30 days left): the difference for the rest of it now.
  const addonMinor = lineMinor(m, 'messaging_addon', 999)
  const addon = planChange(T, lines, current, { add: [{ kind: 'messaging_addon', ref: 'both', amountPaise: addonMinor }], currency: cur }, NOW)
  const addonRefused = billRefusal(T, addon, m, current)?.name ?? null
  lines = [...lines, active({ kind: 'messaging_addon', ref: 'both', amountPaise: addonMinor })]
  current = paying(addon.cyclePaise)
  // An ad-free month bought earlier in rupees can't join the bill unless the bill is in rupees.
  const rupeeLine = line({ kind: 'ad_free', amountPaise: 50000, currency: 'INR', status: 'awaiting_payment', subscriptionId: 'bs-cur' })
  const mixed = billRefusal(T, planChange(T, [...lines, rupeeLine], current, { currency: cur }, NOW), m, current)?.name ?? null

  // Showcase: the store's included site costs nothing; a second one is charged.
  const siteMinor = lineMinor(m, 'showcase_site', 200)
  const included = planChange(T, lines, current, { add: [{ kind: 'showcase_site', ref: 'site-1', amountPaise: siteMinor }], currency: cur }, NOW)
  lines = [...lines, active({ kind: 'showcase_site', ref: 'site-1', amountPaise: siteMinor })]
  const second = planChange(T, lines, current, { add: [{ kind: 'showcase_site', ref: 'site-2', amountPaise: siteMinor }], currency: cur }, NOW)
  lines = [...lines, active({ kind: 'showcase_site', ref: 'site-2', amountPaise: siteMinor, createdAt: iso(NOW) })]
  current = paying(second.cyclePaise)

  // The wallet: rupees inside, the store's currency outside. A top-up of 10 (₹1,000 in India), the ₹199 design at the
  // country's own price, a use priced in rupees (₹20), then the design refunded.
  let balance = 0
  const shown = () => (w ? shownMinor(balance, w) : Math.round(balance * 100))
  const topMinor = w ? 10 * unit : 100000
  const topInr = w ? creditInrFor(balance, topMinor, w) : topMinor / 100
  balance = r2(balance + topInr)
  const topup = { inr: topInr, shown: shown() }
  const designMinor = r ? Math.round(ownItemPrice(r, 'showcase_redesign')! * unit) : 19900
  const designInr = w ? debitInrFor(balance, designMinor, w) : designMinor / 100
  balance = r2(balance - designInr)
  const design = { minor: designMinor, inr: designInr, shown: shown() }
  const before = shown()
  balance = r2(balance - 20)
  const use = { taken: before - shown(), shown: shown() }
  const backInr = w ? creditInrFor(balance, designMinor, w) : designMinor / 100
  balance = r2(balance + backInr)
  const refund = { inr: backInr, shown: shown() }

  // Yearly: ten months for twelve, from the cycle end.
  const yearly = planChange(T, lines, current, { interval: 'yearly', currency: cur }, NOW)
  current = { ...paying(yearly.cyclePaise), interval: 'yearly' }

  // The yearly charge fails and the subscription halts: paying again is the same amount in the same currency.
  const again = planChange(T, lines, { ...current, status: 'halted' }, { currency: cur }, NOW)

  // Cancel: everything off at the cycle end, nothing charged or refunded for it.
  const cancel = planChange(T, lines, current, { remove: lines.map(l => ({ kind: l.kind, ref: l.ref })), currency: cur }, NOW)

  return {
    states,
    plan: { kind: first.kind, cycle: first.cyclePaise, currency: first.added[0]?.currency },
    addon: { kind: addon.kind, upfront: addon.upfrontPaise, cycle: addon.cyclePaise, refused: addonRefused, mixed },
    includedSite: { upfront: included.upfrontPaise, cycle: included.cyclePaise, free: included.free.length },
    secondSite: { kind: second.kind, upfront: second.upfrontPaise, cycle: second.cyclePaise },
    freeStaysFree: lineMinor(m, 'showcase_site', 0),
    topup,
    design,
    use,
    refund,
    yearly: { kind: yearly.kind, upfront: yearly.upfrontPaise, cycle: yearly.cyclePaise },
    failed: { kind: again.kind, cycle: again.cyclePaise, currency: again.after.find(l => l.kind === 'store_plan')?.currency },
    cancel: { kind: cancel.kind, upfront: cancel.upfrontPaise, cycle: cancel.cyclePaise },
    // The yearly invoice: abroad an export invoice in the currency with its rupee value at the bill's rate; reports count the same.
    invoice: exportValue(yearly.cyclePaise, cur, m.terms.inrRate),
    reportInr: rupeesOf(yearly.cyclePaise, cur, m.terms.inrRate),
    // The second site's upfront refunded, in the currency paid, as reports count it.
    refundReportInr: rupeesOf(second.upfrontPaise, cur, m.terms.inrRate),
    coupons: couponsApply(cur),
  }
}

describe('the whole life of a store, to the cent', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('in the US: dollars everywhere, never added to rupees', () => {
    expect(life(US)).toEqual({
      states: ['ask INR', 'card INR', 'card USD'],
      // ₹3,499 × 0.0132 = $46.19, made a price ending in 9: $49.00.
      plan: { kind: 'new', cycle: 4900, currency: 'USD' },
      // $9.99 own add-on price, half a month now: $5.00 (499.5 cents rounded); then $58.99 a month.
      addon: { kind: 'increase', upfront: 500, cycle: 5899, refused: null, mixed: 'MixedCurrency' },
      includedSite: { upfront: 0, cycle: 5899, free: 1 },
      // $4.99 own site price: $2.50 now, $63.98 a month.
      secondSite: { kind: 'increase', upfront: 250, cycle: 6398 },
      freeStaysFree: 0,
      // $10 is ₹757.58 inside; $2.49 off, a ₹20 use shows as 26 cents, the $2.49 back.
      topup: { inr: 757.58, shown: 1000 },
      design: { minor: 249, inr: 188.64, shown: 751 },
      use: { taken: 26, shown: 725 },
      refund: { inr: 188.94, shown: 974 },
      yearly: { kind: 'increase', upfront: 0, cycle: 63980 },
      failed: { kind: 'new', cycle: 63980, currency: 'USD' },
      cancel: { kind: 'cancel', upfront: 0, cycle: 0 },
      // $639.80 at ₹83.33 a dollar (1 / 0.012).
      invoice: { amount: 639.8, inr: 53316.67 },
      reportInr: 53316.67,
      refundReportInr: 208.33,
      coupons: false,
    })
  })

  it('in Germany: euros everywhere, to the cent', () => {
    expect(life(DE)).toEqual({
      states: ['ask INR', 'card INR', 'card EUR'],
      // ₹3,499 × 0.01134 = €39.67866, up to the cent: €39.68.
      plan: { kind: 'new', cycle: 3968, currency: 'EUR' },
      addon: { kind: 'increase', upfront: 450, cycle: 4867, refused: null, mixed: 'MixedCurrency' },
      includedSite: { upfront: 0, cycle: 4867, free: 1 },
      secondSite: { kind: 'increase', upfront: 225, cycle: 5316 },
      freeStaysFree: 0,
      // €10 is ₹881.83 inside; €2.29 off, a ₹20 use shows as 23 cents, the €2.29 back.
      topup: { inr: 881.83, shown: 1000 },
      design: { minor: 229, inr: 201.94, shown: 771 },
      use: { taken: 23, shown: 748 },
      refund: { inr: 201.66, shown: 977 },
      yearly: { kind: 'increase', upfront: 0, cycle: 53160 },
      failed: { kind: 'new', cycle: 53160, currency: 'EUR' },
      cancel: { kind: 'cancel', upfront: 0, cycle: 0 },
      // €531.60 at ₹92.59 a euro (1 / 0.0108).
      invoice: { amount: 531.6, inr: 49222.22 },
      reportInr: 49222.22,
      refundReportInr: 208.33,
      coupons: false,
    })
  })

  it("in India: today's rupees, unchanged", () => {
    expect(life(null)).toEqual({
      states: ['india INR', 'india INR', 'india INR'],
      plan: { kind: 'new', cycle: 349900, currency: 'INR' },
      addon: { kind: 'increase', upfront: 49950, cycle: 449800, refused: null, mixed: null },
      includedSite: { upfront: 0, cycle: 449800, free: 1 },
      secondSite: { kind: 'increase', upfront: 10000, cycle: 469800 },
      freeStaysFree: 0,
      topup: { inr: 1000, shown: 100000 },
      design: { minor: 19900, inr: 199, shown: 80100 },
      use: { taken: 2000, shown: 78100 },
      refund: { inr: 199, shown: 98000 },
      yearly: { kind: 'increase', upfront: 0, cycle: 4698000 },
      failed: { kind: 'new', cycle: 4698000, currency: 'INR' },
      cancel: { kind: 'cancel', upfront: 0, cycle: 0 },
      invoice: { amount: 46980, inr: 46980 },
      reportInr: 46980,
      refundReportInr: 100,
      coupons: true,
    })
  })
})
