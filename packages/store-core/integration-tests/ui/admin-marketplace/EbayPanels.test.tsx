import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent, waitFor } from '@testing-library/react'
import { EbayCancel, EbayLimit, EbayListingPrices, EbayRefunds, EbaySitePricing } from '@/components/admin/marketplace/EbayPanels'
import { renderAs, res, routeFetch, bodyOf, callsTo } from './marketplace-kit'

vi.mock('@/contexts/ToastContext', () => ({ useToastOptional: () => ({ showToast: vi.fn() }), useToast: () => ({ showToast: vi.fn() }) }))

const settings = {
  storeCurrency: 'INR',
  sites: [{ site: 'EBAY_US', name: 'eBay United States', currency: 'USD', rule: { percent: 10, ending: '.99' }, typedRate: { rate: 84, on: '2026-12-20' }, rate: 85.1 }],
}

describe('eBay panels', () => {
  it("keeps a site's rule and typed rate, and a typed price beside the rule's", async () => {
    const fetch = routeFetch([
      [/view=settings/, res(settings)],
      [/view=prices&site=EBAY_US/, res({ currency: 'USD', rows: [{ ourSku: 'TS-L', name: 'Tee · L', rulePrice: 12.99, typedPrice: null, why: null }] })],
      [/console$/, res({ ok: true })],
    ])
    renderAs(<EbaySitePricing />)
    expect(await screen.findByText('Typed on 2026-12-20')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Add (%)'), { target: { value: '15' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(bodyOf(fetch, /console$/)).toEqual({ action: 'site', site: 'EBAY_US', percent: 15, ending: '.99', typedRate: 84 }))

    renderAs(<EbayListingPrices channel="ebay" />)
    expect(await screen.findByText('By the rule: 12.99 USD')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Typed price (USD)'), { target: { value: '14.5' } })
    fireEvent.click(screen.getAllByRole('button', { name: 'Save' }).at(-1)!)
    await waitFor(() => expect(bodyOf(fetch, /console$/, 1)).toEqual({ action: 'price', site: 'EBAY_US', ourSku: 'TS-L', price: 14.5 }))
  })

  it('asks before a refund, naming the sum in both currencies, and sends that very sum', async () => {
    const fetch = routeFetch([
      [/view=returns/, res({ rows: [{ returnId: '5000012345', orderNumber: 'ORD-1', status: 'initiated' }] })],
      [/view=refund/, res({ quote: { currency: 'USD', amount: 20, withheld: 0 }, store: { amount: 1700, currency: 'INR' } })],
      [/console$/, res({ ok: true })],
    ])
    renderAs(<EbayRefunds channel="ebay" />)
    const pick = await screen.findByLabelText('Return')
    fireEvent.click(pick)
    fireEvent.click(await screen.findByText('5000012345 · ORD-1'))
    fireEvent.click(screen.getByRole('button', { name: 'Refund…' }))
    expect(await screen.findByText(/The buyer gets 20.00 USD back \(about 1700.00 INR\)/)).toBeInTheDocument()
    expect(callsTo(fetch, /console$/)).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: 'Send refund' }))
    await waitFor(() => expect(bodyOf(fetch, /console$/)).toEqual({ action: 'refund', returnId: '5000012345', confirmedAmount: 20, withholdPercent: 0 }))
  })

  it('shows nothing to change for a reader, and the selling limit to everyone', async () => {
    routeFetch([
      [/view=orders/, res({ rows: [{ externalOrderId: '12-34567-89012', orderNumber: 'ORD-2' }] })],
      [/view=limit/, res({ limit: { quantity: 100, amount: 5000, currency: 'USD' }, used: { quantity: 40, amount: 1200 }, left: { quantity: 60, amount: 3800, reached: false } })],
    ])
    renderAs(<EbayCancel channel="ebay" />, 'reader')
    renderAs(<EbayLimit channel="ebay" />, 'reader')
    expect(await screen.findByText('of 100')).toBeInTheDocument()
    expect(screen.getByText('3800.00')).toBeInTheDocument()
    expect(screen.queryByText('Cancel an eBay order')).toBeNull()
  })
})
