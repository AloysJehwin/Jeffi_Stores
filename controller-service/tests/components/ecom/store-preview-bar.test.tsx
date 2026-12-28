import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

// The bar around a store preview: a link to a page the preview has opens it, everything that needs a real store is
// answered on the bar, a visit counts once, and "Remove" asks first.

const h = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }), usePathname: () => '/' }))

import { ConfirmProvider } from '@/contexts/ConfirmContext'
import PreviewBar from '@controller/app/(studio)/ecom/store-preview/[token]/PreviewBar'

const TOKEN = 'AAAAAAAAAAAAAAAAAAAAAA'
const BASE = `/store-preview/${TOKEN}`
const words = {
  about: 'A preview for Made-up Books.', take: 'Make this my store', later: 'Works in the real store.', remove: 'Remove', removeTitle: 'Remove this preview?',
  removeBody: 'We will not contact you again.', keep: 'Keep it', failed: 'That failed.', openMenu: 'Open menu',
}
const menu = [{ path: '/', label: 'Home' }, { path: '/products', label: 'Products' }, { path: '/categories/pens', label: 'Pens' }]
const fetchMock = vi.fn<(...a: any[]) => any>()
const assign = vi.fn()
const replace = vi.fn()
const heart = vi.fn()
const press = vi.fn()

/** The hooks the ready-made designs really draw (tests/app/store-preview-page.test.tsx holds them to it). */
function Design() {
  return (
    <div data-preview-page="">
      <header>
        <a href="/">Made-up Books</a>
        <a href="/cart">Cart</a>
        <button type="button" aria-label="Open menu" />
        <form role="search" aria-label="shop search" onSubmit={() => {}}>
          <input type="search" aria-label="Search" />
        </form>
      </header>
      <div className="ui-card" onPointerDown={press}>
        <a href="/products/leather-journal">Leather Journal</a>
        <button type="button" aria-label="Add to wishlist" onClick={heart} />
      </div>
      <a href="/categories?x=1#top">
        <span>All shelves</span>
      </a>
      <span role="presentation">Add to cart</span>
      <button type="button" role="tab" aria-selected="false" onClick={press}>
        Details
      </button>
      <a href="https://example.com/elsewhere">Elsewhere</a>
      <a href="#story">Our story</a>
      <section id="story" />
      <form aria-label="newsletter" onSubmit={() => {}}>
        <button type="submit">Subscribe</button>
      </form>
    </div>
  )
}

const show = (o: Partial<Parameters<typeof PreviewBar>[0]> = {}) =>
  render(
    <ConfirmProvider>
      <Design />
      <p>
        <a href="https://www.pexels.com/photo/1">Photo credit</a>
      </p>
      <PreviewBar token={TOKEN} name="Made-up Books" lang="en" dir="ltr" words={words} menu={menu} filling={false} {...o} />
    </ConfirmProvider>
  )
const note = () => screen.getByRole('status').textContent
const sent = () => fetchMock.mock.calls.map(c => [c[0], JSON.parse(c[1].body).action])

beforeEach(() => {
  sessionStorage.clear()
  vi.clearAllMocks()
  fetchMock.mockResolvedValue(new Response('{"ok":true}'))
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('location', { origin: 'https://ecom.example', pathname: BASE, search: '', hash: '', href: `https://ecom.example${BASE}`, assign, replace })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('PreviewBar', () => {
  it('says what the page is and leads to the sign-up', () => {
    show()
    expect(note()).toBe('A preview for Made-up Books.')
    expect(screen.getByRole('link', { name: 'Make this my store' }).getAttribute('href')).toBe(`${BASE}/take`)
  })

  it("opens the preview's own pages from the design's links", () => {
    show()
    fireEvent.click(screen.getByText('Made-up Books'))
    fireEvent.click(screen.getByText('Leather Journal'))
    fireEvent.click(screen.getByText('All shelves'))
    expect(assign.mock.calls.map(c => c[0])).toEqual([BASE, `${BASE}/products/leather-journal`, `${BASE}/categories?x=1`])
  })

  it('opens what was searched for', () => {
    show()
    fireEvent.change(screen.getByLabelText('Search'), { target: { value: ' red pen ' } })
    fireEvent.submit(screen.getByRole('search'))
    expect(assign).toHaveBeenCalledWith(`${BASE}/products?search=red%20pen`)
  })

  it('answers everything that needs a real store, and goes nowhere', () => {
    show()
    for (const click of [
      () => fireEvent.click(screen.getByText('Cart')),
      () => fireEvent.click(screen.getByText('Add to cart')),
      () => fireEvent.click(screen.getByLabelText('Add to wishlist')),
      () => fireEvent.click(screen.getByText('Elsewhere')),
      () => fireEvent.submit(screen.getByLabelText('newsletter')),
    ]) {
      cleanup()
      show()
      expect(click()).toBe(false)
      expect(note()).toBe('Works in the real store.')
    }
    expect(heart).not.toHaveBeenCalled()
    expect(assign).not.toHaveBeenCalled()
  })

  it('leaves tabs, the photo credits and a scroll alone, and stops the long press on a card', () => {
    show()
    fireEvent.click(screen.getByRole('tab'))
    expect(press).toHaveBeenCalledTimes(1)
    expect(fireEvent.click(screen.getByText('Photo credit'))).toBe(true)
    const scroll = vi.fn()
    document.getElementById('story')!.scrollIntoView = scroll
    fireEvent.click(screen.getByText('Our story'))
    expect(scroll).toHaveBeenCalled()
    fireEvent.pointerDown(screen.getByText('Leather Journal'), { pointerType: 'touch' })
    expect(press).toHaveBeenCalledTimes(1)
    expect(note()).toBe('A preview for Made-up Books.')
    expect(assign).not.toHaveBeenCalled()
  })

  it("shows the preview's pages behind the design's menu button", async () => {
    show()
    fireEvent.click(screen.getByLabelText('Open menu'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getAllByRole('link').map(a => [a.textContent, a.getAttribute('href')])).toEqual([['Home', BASE], ['Products', `${BASE}/products`], ['Pens', `${BASE}/categories/pens`]])
  })

  it('takes its answer back after a while', () => {
    vi.useFakeTimers()
    show()
    fireEvent.click(screen.getByText('Cart'))
    act(() => void vi.advanceTimersByTime(5000))
    expect(note()).toBe('A preview for Made-up Books.')
  })

  it('counts a visit once, and none of our own', () => {
    show()
    cleanup()
    show()
    expect(sent()).toEqual([[`/api/ecom/store-preview/${TOKEN}`, 'open']])
    cleanup()
    sessionStorage.clear()
    window.location.hash = '#staff'
    const tidy = vi.spyOn(window.history, 'replaceState').mockImplementation(() => {})
    show()
    expect(sent()).toHaveLength(1)
    expect(tidy).toHaveBeenCalledWith(null, '', BASE)
  })

  it('looks for new pictures while they are being found, and stops in the end', () => {
    vi.useFakeTimers()
    show({ filling: true })
    act(() => void vi.advanceTimersByTime(16_000))
    expect(h.refresh).toHaveBeenCalledTimes(2)
    act(() => void vi.advanceTimersByTime(3_600_000))
    expect(h.refresh).toHaveBeenCalledTimes(12)
  })

  it('removes only after a yes, and says so when it fails', async () => {
    show()
    fetchMock.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('We will not contact you again.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(note()).toBe('That failed.'))
    expect(replace).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith(BASE))
    expect(sent()).toEqual([[`/api/ecom/store-preview/${TOKEN}`, 'remove'], [`/api/ecom/store-preview/${TOKEN}`, 'remove']])
  })
})
