import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'

// The installed React has no `use`; the page reads its route params with it, so give it a pass-through.
vi.mock('react', async () => {
  const actual = await vi.importActual<any>('react')
  return { ...actual, use: (v: any) => v }
})
const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ flags: {}, region: store.region }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/business/AccountSidebar', () => ({ BusinessAccountNavBar: () => null }))
vi.mock('@/components/business/AccountMobileHeader', () => ({ default: () => null }))
vi.mock('@business/app/(business)/business/quotes/QuotesSkeletons', () => ({ QuoteDetailSkeleton: () => null }))
vi.mock('@/components/shared/TranslatableText', () => ({ default: ({ text }: any) => <span>{text}</span> }))

import BusinessRFQDetail from '@business/app/(business)/business/quotes/[id]/page'

const item = {
  id: 'i1', description: 'Speaker', quantity: 20, unit: 'unit', requested_price: 1699.5, notes: null, product_id: 'p1', variant_id: null, product_slug: 'speaker',
  category_id: null, catalog_price: 1899, catalog_mrp: null, variant_price: null, quoted_rate: null, quoted_discount_pct: null, quoted_gst_rate: null,
}
const load = (items: any[], status: string, order: any = null) =>
  vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(url.includes('/messages')
    ? { messages: [] }
    : { rfq: { id: 'r1', rfq_number: 'RFQ/2026/DEC/1', status, notes: null, admin_note: null, created_at: '2026-12-25T10:00:00Z' }, items, order, discountMap: {} }))))
const mount = () => render(<BusinessRFQDetail params={{ id: 'r1' } as any} />)
const lineTotal = async () => (await screen.findByText('Line Total')).nextElementSibling?.textContent

describe("a business buyer's quote request", () => {
  beforeEach(() => {
    store.region = INDIA_REGION
  })

  it('adds a line up at the list price until the quotation is out, then at the quoted one', async () => {
    load([item], 'pending')
    const { unmount } = mount()
    expect(await lineTotal()).toBe('₹37,980.00')
    unmount()
    load([{ ...item, quoted_rate: '1440.25', quoted_discount_pct: '0', quoted_gst_rate: '18' }], 'converted')
    mount()
    expect(await lineTotal()).toBe('₹33,989.90')
  })

  it("shows the quotation's own line: a hundred at an agreed 811.11 come to 81,111.00, not the rate's 81,111.01, with their percentage off", async () => {
    load([{ ...item, quantity: 100, quoted_rate: '687.3814', quoted_discount_pct: '0.00', quoted_gst_rate: '18', quoted_amount: '68738.1356', quoted_quantity: '100.000' }], 'converted')
    mount()
    expect(await lineTotal()).toBe('₹81,111.00')
    expect(screen.getByText('Target: ₹81,111.00')).toBeInTheDocument()
    expect(screen.getByText('Total Target Value').nextElementSibling?.textContent).toBe('₹81,111.00')
    // Against the list price of 1,899.00, as the offer said before the quotation.
    expect(screen.getByText('57% off')).toBeInTheDocument()
  })

  it("keeps the cents of the order's total abroad, whole rupees in India", async () => {
    const order = { id: 'o1', order_number: 'ORD-1', payment_status: 'pending', payment_mode: null, razorpay_qr_image_url: null, total_amount: 990.5, invoice_number: null, status: 'confirmed', view_token: null }
    load([item], 'converted', order)
    const { unmount } = mount()
    expect(await screen.findByText('₹991')).toBeInTheDocument()
    unmount()
    store.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
    load([item], 'converted', order)
    mount()
    expect(await screen.findByText('€990.50')).toBeInTheDocument()
  })
})
