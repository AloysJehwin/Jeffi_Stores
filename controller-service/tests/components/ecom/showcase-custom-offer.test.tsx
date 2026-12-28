import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { formatPlatformMoney } from '@/hooks/usePlatformMoney'
import type { CustomView } from '@controller/lib/showcase-custom/types'

// The custom design where a site's designs are chosen and on its page: nothing while the switch is off (the route
// answers 404) or before there is a site; else the offer with its price, or where the site's design stands.

import CustomDesignOffer from '@controller/app/(ecom)/ecom/dashboard/showcase/[siteId]/custom/CustomDesignOffer'

const rs = (n: number) => formatPlatformMoney(n, { fractionDigits: 0, locale: 'en' })
const view = (o: Partial<CustomView>): CustomView => ({
  id: 'd1', stage: 'wishes', working: false, wishes: { text: '', looks: [], colours: [], likes: [], must: '', mustNot: '', photos: [] },
  priceInr: 199, paidInr: 0, refunded: false, openings: [], chosen: null, changesLeft: 1, changes: [], live: null, look: null, code: null,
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

  it('offers the design with its price, leading to its page', async () => {
    fetchMock.mockResolvedValue(answer({ design: null, priceInr: 199 }))
    render(<CustomDesignOffer siteId="s1" tenantSlug="werkbank" />)
    expect(await screen.findByText(`Tell us what you want, choose between two openings, and we make the whole page for you. ${rs(199)} once.`)).toBeTruthy()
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
  ])('says where a design stands (%#)', async (design, text) => {
    fetchMock.mockResolvedValue(answer({ design, priceInr: 199 }))
    render(<CustomDesignOffer siteId="s1" />)
    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Open/ }).getAttribute('href')).toBe('/dashboard/showcase/s1/custom')
  })

  it('a failed design offers a new one and says the last was paid back', async () => {
    fetchMock.mockResolvedValue(answer({ design: view({ stage: 'failed', paidInr: 199, refunded: true }), priceInr: 199 }))
    render(<CustomDesignOffer siteId="s1" tenantSlug="werkbank" />)
    expect(await screen.findByText(/We could not make your last design\. The .+ you paid is back in your wallet\./)).toBeTruthy()
    expect(screen.getByRole('link', { name: /Tell us what you want/ })).toBeTruthy()
  })
})
