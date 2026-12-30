import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn(), result: vi.fn() }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => toast }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import SupportOpsPanel from '@/components/admin/support/SupportOpsPanel'
import { OpsApiProvider, WHATSAPP_API } from '@/components/admin/support/ops-api'
import type { OpsContext } from '@/lib/support/inbox-types'
import type { SupportSession } from '@/lib/support/types'

const CTX: OpsContext = {
  customer: { id: 'c-1', name: 'Asha Verma', phone: '+919876543210', email: 'asha@example.com', business: false, gstin: null, since: '2025-03-01T00:00:00Z' },
  matchedBy: 'phone',
  orders: [{ id: 'o-1', number: '1001', status: 'pending', paymentStatus: null, total: 1500, due: 500, placedAt: '2026-01-02T00:00:00Z', items: 'Brass hook x4', invoiceNumber: null }],
  quotations: [],
  payments: [],
  dues: { total: 500, orders: 1 },
  window: { open: true, expiresAt: null },
  provider: 'meta',
  capabilities: { paymentLink: true, upiQr: false, documentTemplates: true },
  summary: null,
}
const session = { id: 's-1', channel: 'whatsapp' } as unknown as SupportSession

const fetchMock = vi.fn()
const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
beforeEach(() => {
  region = undefined
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith('/context')) return json(CTX)
    if (url.endsWith('/ai')) return json({ insights: [], summary: null })
    if (url.endsWith('/notes')) return json({ notes: [] })
    return json({})
  })
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  fetchMock.mockReset()
  vi.clearAllMocks()
})

describe('SupportOpsPanel', () => {
  it('renders the customer, dues and orders from the context fetch', async () => {
    render(<SupportOpsPanel sessionId="s-1" session={session} subscribe={() => () => {}} />)
    expect(await screen.findByText('Asha Verma')).toBeTruthy()
    expect(screen.getByText('₹500 due across 1 order')).toBeTruthy()
    expect(screen.getByText('#1001')).toBeTruthy()
    expect(screen.getByText('Brass hook x4')).toBeTruthy()
    expect(screen.getByText('Payment link')).toBeTruthy()
    expect(screen.queryByText('UPI QR')).toBeNull()
    expect(screen.getByText(/Nothing read yet/)).toBeTruthy()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/support/sessions/s-1/context')
  })

  it("shows a business buyer's number as a GSTIN in India and as a tax ID abroad", async () => {
    const business = (gstin: string) =>
      fetchMock.mockImplementation((url: string) => json(url.endsWith('/context') ? { ...CTX, customer: { ...CTX.customer, business: true, gstin } } : {}))
    business('29ABCDE1234F1Z5')
    render(<SupportOpsPanel sessionId="s-1" session={session} subscribe={() => () => {}} />)
    expect(await screen.findByText('GSTIN 29ABCDE1234F1Z5')).toBeTruthy()
    cleanup()
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }
    business('DE123456789')
    render(<SupportOpsPanel sessionId="s-1" session={session} subscribe={() => () => {}} />)
    expect(await screen.findByText('Tax ID DE123456789')).toBeTruthy()
  })

  it('calls the WhatsApp page API under the provider', async () => {
    render(
      <OpsApiProvider value={WHATSAPP_API}>
        <SupportOpsPanel sessionId="s-1" session={session} subscribe={() => () => {}} />
      </OpsApiProvider>
    )
    expect(await screen.findByText('Asha Verma')).toBeTruthy()
    expect(fetchMock.mock.calls[0][0]).toBe('/api/admin/whatsapp/chats/s-1/context')
  })

  it('asks before sending a product, at the price the message will say', async () => {
    const box = { productId: 'p1', variantId: null, name: 'Nails', sku: null, price: 23.6, asked: { price: 236, varies: false, pack: 'box' }, mrp: null, stockStatus: 'In Stock', stockQty: null, unit: null, imageUrl: null, url: null, score: 1 }
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation((url: string) => (url.includes('/products?q=') ? json({ products: [box] }) : base(url)))
    render(<SupportOpsPanel sessionId="s-1" session={session} subscribe={() => () => {}} />)
    const search = await screen.findByLabelText('Search products to send')
    fireEvent.focus(search)
    fireEvent.change(search, { target: { value: 'nails' } })
    fireEvent.click(await screen.findByText('₹236 / box'))
    expect(await screen.findByText(/Nails.*₹236 \/ box/)).toBeTruthy()
  })

  it('shows the context error with a retry', async () => {
    fetchMock.mockImplementation((url: string) => (url.endsWith('/context') ? json({ error: 'Boom' }, 500) : json({})))
    render(<SupportOpsPanel sessionId="s-1" session={session} subscribe={() => () => {}} />)
    expect(await screen.findByText('Boom')).toBeTruthy()
    expect(screen.getByText('Try again')).toBeTruthy()
  })

  it('adds a note pushed over the live stream', async () => {
    let listener: (e: any) => void = () => {}
    render(<SupportOpsPanel sessionId="s-1" session={session} subscribe={fn => ((listener = fn), () => {})} />)
    await screen.findByText('Asha Verma')
    listener({ kind: 'note', note: { id: 'n-1', sessionId: 's-1', adminId: 'a-1', adminName: 'Priya', body: 'Call back at 5', createdAt: '2026-01-03T10:00:00Z' } })
    await waitFor(() => expect(screen.getByText('Call back at 5')).toBeTruthy())
  })
})
