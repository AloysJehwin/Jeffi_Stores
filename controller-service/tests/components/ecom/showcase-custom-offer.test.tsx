import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { priceText } from '@controller/lib/showcase-custom/price-text'
import type { CustomView, Price } from '@controller/lib/showcase-custom/types'

// The custom design where a site's designs are chosen and on its page: nothing while the switch is off (the route
// answers 404), before there is a site, or with no design and no price in the wallet's currency; else the offer with
// its price in that currency, or where the site's design stands.

import CustomDesignOffer from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/CustomDesignOffer'

const P = (amount: number, currency = 'INR'): Price => ({ amount, currency })
const view = (o: Partial<CustomView>): CustomView => ({
  id: 'd1', stage: 'wishes', working: false, wishes: { text: '', looks: [], colours: [], likes: [], must: '', mustNot: '', photos: [] },
  price: P(199), paid: null, refunded: false, openings: [], chosen: null, changesLeft: 1, changes: [], live: null, look: null, code: null,
  createdAt: '2026-12-29T09:00:00.000Z', readyAt: null, ...o,
})
const answer = (body: object, status = 200) => ({ ok: status < 400, status, json: async () => body })

let fetchMock: ReturnType<typeof vi.fn>
beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => vi.unstubAllGlobals())

describe('CustomDesignOffer', () => {
  it('shows nothing while the switch is off, and asks nothing before there is a site', async () => {
    fetchMock.mockResolvedValue(answer({ error: 'Not available.', code: 'off' }, 404))
    const { container, rerender } = render(<CustomDesignOffer siteId="s1" tenantSlug="werkbank" />)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/ecom/showcase/s1/custom?tenant=werkbank', { cache: 'no-store' }))
    await new Promise(r => setTimeout(r, 0))
    expect(container.innerHTML).toBe('')
    fetchMock.mockClear()
    rerender(<CustomDesignOffer siteId={null} />)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(container.innerHTML).toBe('')
  })

  it('offers the design with its price in the wallet\'s currency, leading to its page', async () => {
    fetchMock.mockResolvedValue(answer({ design: null, price: P(25, 'EUR') }))
    render(<CustomDesignOffer siteId="s1" tenantSlug="werkbank" />)
    expect(await screen.findByText(`Tell us what you want, choose between two openings, and we make the whole page for you. ${priceText(P(25, 'EUR'), 'en')} once.`)).toBeTruthy()
    expect(screen.getByText('A design made only for you')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Tell us what you want/ }).getAttribute('href')).toBe('/dashboard/showcase/s1/custom?tenant=werkbank')
  })

  it.each([
    [view({ stage: 'wishes' }), 'You started on your wishes. Finish them to see the price and start.'],
    [view({ stage: 'building', working: true }), 'Your design is being made.'],
    [view({ stage: 'choose' }), 'Two openings are ready. Choose the one you like.'],
    [view({ stage: 'ready' }), 'Your new design is ready to look at.'],
    [view({ stage: 'taken', live: 'new' }), 'Your site shows your own design.'],
    [view({ stage: 'taken', live: 'old' }), 'Your own design is ready to use again.'],
    [view({ stage: 'taken', live: 'other' }), 'Your own design is ready to use again.'],
  ])('says where a design stands (%#)', async (design, text) => {
    fetchMock.mockResolvedValue(answer({ design, price: P(199) }))
    render(<CustomDesignOffer siteId="s1" />)
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Open/ }).getAttribute('href')).toBe('/dashboard/showcase/s1/custom')
  })

  it('a failed design offers a new one and says the last was paid back', async () => {
    fetchMock.mockResolvedValue(answer({ design: view({ stage: 'failed', paid: P(199), refunded: true }), price: P(199) }))
    render(<CustomDesignOffer siteId="s1" tenantSlug="werkbank" />)
    expect(await screen.findByText(new RegExp(`We could not make your last design\\. The ${priceText(P(199), 'en')} you paid is back in your wallet\\.`))).toBeTruthy()
    expect(screen.getByRole('link', { name: /Tell us what you want/ })).toBeTruthy()
  })

  it('shows nothing with no design and nothing to order in the wallet\'s currency', async () => {
    fetchMock.mockResolvedValue(answer({ design: null, price: null }))
    const { container } = render(<CustomDesignOffer siteId="s1" tenantSlug="werkbank" />)
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect(container.innerHTML).toBe('')
  })
})
