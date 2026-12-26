import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// Quote requests in the store's currency and time zone; an Indian store's list reads as before.
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: store.region }) }))
vi.mock('next/link', () => ({
  default: ({ href, children, ...r }: any) => (
    <a href={href} {...r}>
      {children}
    </a>
  ),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
// One user object: a new one on every render would load the list again and again.
const auth = vi.hoisted(() => ({ user: { isBusiness: true, approvalStatus: 'approved' }, isLoading: false }))
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }))
vi.mock('@/components/business/AccountSidebar', () => ({ BusinessAccountNavBar: () => null }))
vi.mock('@/components/business/AccountMobileHeader', () => ({ default: () => null }))
vi.mock('@business/app/(business)/business/quotes/QuotesSkeletons', () => ({ QuotesListSkeleton: () => null, QuoteCardsSkeleton: () => null }))

import BusinessQuotesClient from '@business/app/(business)/business/quotes/BusinessQuotesClient'

// 20:00 UTC is already the next day in India and still the same day in Berlin.
const rfq = {
  id: 'r1',
  rfq_number: 'RFQ-0001',
  status: 'pending',
  notes: null,
  item_count: 2,
  converted_quotation_id: null,
  quote_number: null,
  quotation_view_token: null,
  quotation_total: null,
  requested_total: '5000.50',
  created_at: '2026-03-05T20:00:00Z',
  order_id: null,
  invoice_view_token: null,
  invoice_number: null,
  payment_status: null,
  order_status: null,
  invoice_total: null,
}

describe('BusinessQuotesClient by store region', () => {
  beforeEach(() => {
    store.region = INDIA_REGION
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ rfqs: [rfq], total: 1 }))))
  })

  it('keeps rupees and the Indian date for an Indian store', async () => {
    render(<BusinessQuotesClient />)
    await screen.findByRole('link', { name: 'RFQ-0001' })
    expect(screen.getByText('₹5,000.50')).toBeInTheDocument()
    expect(screen.getByText(/6 Mar 2026/)).toBeInTheDocument()
  })

  it("uses euros and Berlin's date for a German store", async () => {
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    render(<BusinessQuotesClient />)
    await screen.findByRole('link', { name: 'RFQ-0001' })
    expect(screen.getByText('€5,000.50')).toBeInTheDocument()
    expect(screen.getByText(/5 Mar 2026/)).toBeInTheDocument()
  })
})
