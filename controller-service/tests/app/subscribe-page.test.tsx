import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const st = vi.hoisted(() => ({ rate: null as { currency: string; perInr: number } | null }))

vi.mock('@controller/lib/ecom/owner-context', () => ({ loadOwnerContext: async () => ({ tenant: { id: 't-1', slug: 'atelier' } }) }))
vi.mock('@controller/lib/region/tenant-region', () => ({ readTenantRegion: async () => ({ isIndia: false }) }))
vi.mock('@controller/lib/billing/lines', () => ({ MANDATE_LIMIT_PAISE: 1500000, sameLine: () => true, upiNeedsApproval: () => false }))
vi.mock('@controller/lib/billing/migrate', () => ({
  migrationQuote: async () => ({
    quote: { interval: 'monthly', currency: 'EUR', cyclePaise: 4299, monthlyPaise: 4299, upfrontPaise: 0, startAt: null, lines: [{ kind: 'store_plan', ref: 'grow', label: 'Grow', amountPaise: 4299 }] },
    creditInr: 1000,
    deadline: null,
    legacy: [{ kind: 'store_plan', ref: 'grow' }],
  }),
}))
// Made-up: a rupee is a cent.
vi.mock('@controller/lib/billing/wallet-currency', () => ({
  ownerWallet: async () => ({ rate: st.rate }),
  shownInr: (inr: number, r: { perInr: number } | null) => (r ? Math.round(inr * r.perInr * 100) / 100 : inr),
}))
vi.mock('@controller/app/(ecom)/ecom/dashboard/billing/subscribe/SubscribeClient', () => ({ default: () => null }))
vi.mock('@controller/app/(ecom)/ecom/dashboard/wallet/Rise', () => ({ default: ({ children }: { children: React.ReactNode }) => <li>{children}</li> }))

import SubscribePage from '@controller/app/(ecom)/ecom/dashboard/billing/subscribe/page'

const html = async () => renderToStaticMarkup(await SubscribePage({ searchParams: Promise.resolve({}) }))

describe('dashboard/billing/subscribe', () => {
  it("names the wallet credit in the wallet's own currency, beside a bill in it", async () => {
    st.rate = { currency: 'EUR', perInr: 0.01 }
    const page = await html()
    expect(page).toContain('€10.00')
    expect(page).not.toContain('₹1,000')
  })

  it('names it in rupees for a wallet in rupees', async () => {
    st.rate = null
    expect(await html()).toContain('₹1,000')
  })
})
