import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  PLATFORM_PROVIDERS, PRICE_ROUNDINGS, PROPOSAL_RATES_AS_OF, PROPOSED_SETS, SHOWCASE_ITEMS, SHOWCASE_MONTHLY_ITEMS, SHOWCASE_PRICES_INR, bookItem,
} from '@jeffi/pricing'
import { parseBody } from '@/lib/shared/validate'
import { billedCurrencies, exportLuts, lutYearNow } from '@controller/lib/region/billing-settings'
import { intlBillingEnabled } from '@controller/lib/region/intl-billing'
import { PRICED_COUNTRIES, countrySets, saveDraft, storesPerSet } from '@controller/lib/region/country-prices'
import { countryPricesGate } from '@controller/lib/region/country-prices-access'
import { planPricesFor } from '@controller/lib/region/plan-prices'

export const dynamic = 'force-dynamic'

// Console → Pricing → Countries: each country's prices abroad. GET: every version, the stores on each, India's plan totals
// and Showcase prices (what a country's prices are made from), the providers, the switch, the currencies charged, the
// export invoices' LUT of each financial year and whether the caller decides them (the founder). PUT: save a country's draft.

export async function GET(request: NextRequest) {
  const caller = await countryPricesGate(request, 'read')
  if (caller instanceof Response) return caller
  const [sets, stores, enabled, india, billed, luts] = await Promise.all([
    countrySets(), storesPerSet(), intlBillingEnabled(), planPricesFor('IN', { fresh: true }), billedCurrencies(), exportLuts(),
  ])
  const lutYear = lutYearNow()
  return NextResponse.json({
    enabled,
    billed,
    canDecide: caller.founder,
    lut: luts[lutYear] ? { number: luts[lutYear], year: lutYear } : null,
    luts,
    lutYear,
    providers: PLATFORM_PROVIDERS,
    countries: PRICED_COUNTRIES,
    proposal: { asOf: PROPOSAL_RATES_AS_OF, sets: PROPOSED_SETS },
    sets,
    stores,
    plans: india.plans.map(p => ({ slug: p.slug, name: p.name, sizes: p.sizes.map(s => ({ size: s.size, monthInr: s.month.total })) })),
    items: SHOWCASE_ITEMS.map(id => ({ id, inr: bookItem(india, id)?.amount ?? SHOWCASE_PRICES_INR[id], monthly: SHOWCASE_MONTHLY_ITEMS.includes(id) })),
  })
}

const Body = z.object({
  country: z.string().trim().length(2),
  currency: z.string().trim().length(3),
  rate: z.number().positive().max(1000),
  rateAsOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rateSource: z.string().trim().max(64).nullable().optional(),
  factor: z.number().min(0.5).max(5),
  rounding: z.enum(PRICE_ROUNDINGS),
  planPrices: z.record(z.string().max(40), z.record(z.string().max(20), z.number().positive().max(1_000_000))).optional(),
  itemPrices: z.record(z.string().max(40), z.number().positive().max(1_000_000)).optional(),
  note: z.string().trim().max(500).nullable().optional(),
  // The open draft the editor started from, or null for none: a draft saved since answers 409.
  updatedAt: z.string().datetime({ offset: true }).nullable(),
})

export async function PUT(request: NextRequest) {
  const caller = await countryPricesGate(request, 'write')
  if (caller instanceof Response) return caller
  const parsed = parseBody(Body, await request.json().catch(() => null))
  if (!parsed.ok) return parsed.response
  const result = await saveDraft(parsed.data, caller.actor)
  return result.ok ? NextResponse.json(result) : NextResponse.json(result, { status: result.error === 'changed' ? 409 : 400 })
}
