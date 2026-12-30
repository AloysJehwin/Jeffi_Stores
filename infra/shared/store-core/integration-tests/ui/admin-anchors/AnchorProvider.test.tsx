import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

vi.mock('next/navigation', () => ({ usePathname: () => window.location.pathname }))

import AnchorProvider from '@/components/admin/anchors/AnchorProvider'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import type { AdminSearchEntry } from '@/lib/admin/search/types'

const PAGE = '/admin/settings/site-controls'
const section: AdminSearchEntry = { id: 'component:s', kind: 'component', label: 'Orders', href: `${PAGE}?tab=orders#c=site-controls-orders`, parent: 'Site controls › Orders', anchor: 'site-controls-orders' }
const field: AdminSearchEntry = {
  id: 'component:f',
  kind: 'component',
  label: 'Maximum products in cart',
  href: `${PAGE}?tab=orders#c=orders-max-cart-products`,
  parent: 'Site controls › Orders › Orders',
  anchor: 'orders-max-cart-products',
  section: 'site-controls-orders',
}

function page() {
  return (
    <AnchorProvider endpoint="/api/admin/search/anchors">
      <section data-anchor="section">
        <h2>
          Orders
          <AnchorLink label="Orders" />
        </h2>
        <div data-anchor="field">
          <label>
            <span>Maximum products in cart</span>
            <span>Blank = no limit</span>
          </label>
          <input />
        </div>
      </section>
    </AnchorProvider>
  )
}

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ entries: [section, field] }) })
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  Element.prototype.scrollIntoView = vi.fn()
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState(null, '', '/')
})

describe('AnchorProvider', () => {
  it('rings and announces the component a link names', async () => {
    window.history.replaceState(null, '', `${PAGE}?tab=orders#c=orders-max-cart-products`)
    const { container } = render(page())
    const host = container.querySelector('[data-anchor="field"]') as HTMLElement
    await waitFor(() => expect(host.hasAttribute('data-anchor-hit')).toBe(true))
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/search/anchors?l=en', expect.anything())
    // jsdom garbles a shorthand holding var(); browsers read '2px solid var(--accent-500, …)'.
    expect(host.style.outline).toContain('--accent-500')
    expect(host.style.outlineOffset).toBe('6px')
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    // The announcement lands 50ms after the ring.
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Showing Maximum products in cart'))
  })

  it('follows a link fired from the search on the page shown now', async () => {
    window.history.replaceState(null, '', `${PAGE}?tab=orders`)
    const { container } = render(page())
    window.dispatchEvent(new CustomEvent('anchor:go', { detail: { href: section.href } }))
    const host = container.querySelector('[data-anchor="section"]') as HTMLElement
    await waitFor(() => expect(host.hasAttribute('data-anchor-hit')).toBe(true))
  })
})

describe('AnchorLink', () => {
  it('copies the section link and rings it', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    window.history.replaceState(null, '', `${PAGE}?tab=orders`)
    render(page())
    window.dispatchEvent(new CustomEvent('anchor:go', { detail: { href: section.href } }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Showing Orders'))
    const link = screen.getByRole('link', { name: 'Copy link to Orders' })
    expect(link).toHaveAttribute('href', `${PAGE}?tab=orders#c=site-controls-orders`)
    fireEvent.click(link)
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}${PAGE}?tab=orders#c=site-controls-orders`)
    expect(window.location.hash).toBe('#c=site-controls-orders')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Link copied'))
  })

  it('renders nothing outside the shells', () => {
    const { container } = render(
      <h2>
        Orders
        <AnchorLink label="Orders" />
      </h2>
    )
    expect(container.querySelector('a')).toBeNull()
  })
})
