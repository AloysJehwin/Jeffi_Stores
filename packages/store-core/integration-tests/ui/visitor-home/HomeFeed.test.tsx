import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => <a href={typeof href === 'string' ? href : '#'} {...rest}>{children}</a>,
}))
vi.mock('@/components/visitor/ProductCard', () => ({
  default: ({ id, deferred }: any) => <div data-testid="product" data-id={id} data-deferred={String(!!deferred)} />,
}))
vi.mock('@/components/visitor/SectionCarousel', () => ({
  default: ({ children, ariaLabel, itemClassName }: any) => (
    <div data-testid="carousel" aria-label={ariaLabel} data-item={itemClassName}>
      {children}
    </div>
  ),
}))
vi.mock('@/components/visitor/CategoryIcon', () => ({
  default: ({ iconName }: any) => <i data-testid="icon" data-icon={iconName} />,
}))
vi.mock('@/lib/catalog/product-card-props', () => ({
  cardPropsFor: (rows: any[]) => rows.map(p => ({ id: p.id })),
}))

import FeedRow from '@/components/visitor/home/feed/FeedRow'
import FeedSkeleton from '@/components/visitor/home/feed/FeedSkeleton'
import HomeFeedClient, { FEED_ROOT_MARGIN, type FeedBatch } from '@/components/visitor/home/feed/HomeFeedClient'
import { FEED_SECTION } from '@/components/visitor/home/feed/feed-classes'
import type { FeedShape } from '@/lib/catalog/home-feed-config'

const products = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}` }))
const category = { id: 'c1', name: 'Tools', slug: 'tools', image_url: null, icon_name: 'Wrench', product_count: 9 }

describe('FeedRow', () => {
  it('draws a product rail with its heading, a deferred card per product and a view-all link', () => {
    const { container } = render(<FeedRow row={{ key: 'best', kind: 'best', shape: 'products', products: products(5) }} index={0} gstEnabled={false} />)
    expect(screen.getByRole('heading', { name: 'Best sellers' })).toBeInTheDocument()
    expect(screen.getByText('Popular right now')).toBeInTheDocument()
    const cards = screen.getAllByTestId('product')
    expect(cards).toHaveLength(5)
    expect(cards[0].dataset.deferred).toBe('true')
    expect(screen.getByRole('link', { name: /View All/ })).toHaveAttribute('href', '/products')
    expect(container.querySelector('section')).toHaveAttribute('data-feed-row', 'best')
    expect(container.querySelector('section')!.className).toBe(FEED_SECTION[0])
  })

  it('alternates the background by place, so rows from later loads still take turns', () => {
    const { container } = render(<FeedRow row={{ key: 'new', kind: 'new', shape: 'products', products: products(4) }} index={3} gstEnabled={false} />)
    expect(container.querySelector('section')!.className).toBe(FEED_SECTION[1])
    expect(screen.getByRole('link', { name: /View All/ })).toHaveAttribute('href', '/products?sort=created_at')
  })

  it('names category, price and "because" rows after what they hold', () => {
    const { rerender } = render(<FeedRow row={{ key: 'picks:c1', kind: 'picks', category, shape: 'products', products: products(4) }} index={0} gstEnabled={false} />)
    expect(screen.getByRole('heading', { name: 'Top picks in Tools' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View All/ })).toHaveAttribute('href', '/categories/tools')

    rerender(<FeedRow row={{ key: 'price:499', kind: 'price', band: 499, shape: 'products', products: products(4) }} index={0} gstEnabled={false} />)
    expect(screen.getByRole('heading', { name: /^Under .*499$/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View All/ })).toHaveAttribute('href', '/products?maxPrice=499')

    rerender(
      <FeedRow row={{ key: 'because:x', kind: 'because', seed: { id: 'x', name: 'Drill', slug: 'drill' }, shape: 'products', products: products(4) }} index={0} gstEnabled={false} />
    )
    expect(screen.getByRole('heading', { name: 'Because you viewed Drill' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View All/ })).toHaveAttribute('href', '/products/drill')
  })

  it('gives the recently viewed row no view-all link', () => {
    render(<FeedRow row={{ key: 'recent', kind: 'recent', shape: 'products', products: products(4) }} index={0} gstEnabled={false} />)
    expect(screen.getByRole('heading', { name: 'Recently viewed' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /View All/ })).toBeNull()
  })

  it('draws category tiles with their image or icon', () => {
    const paint = { ...category, id: 'c2', name: 'Paint', slug: 'paint', image_url: 'https://cdn.test/paint.jpg', icon_name: null }
    const { container } = render(<FeedRow row={{ key: 'tiles', kind: 'tiles', shape: 'tiles', categories: [category, paint] }} index={0} gstEnabled={false} />)
    expect(screen.getByRole('heading', { name: 'Shop by category' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Tools/ })).toHaveAttribute('href', '/categories/tools')
    expect(screen.getByRole('link', { name: /Paint/ })).toHaveAttribute('href', '/categories/paint')
    expect(screen.getByTestId('icon')).toHaveAttribute('data-icon', 'Wrench')
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/paint.jpg')
  })

  it('draws a brand strip with logos, initials and item counts', () => {
    const brands = [
      { id: 'b1', name: 'bosch', slug: 'bosch', logo_url: null, product_count: 3 },
      { id: 'b2', name: 'Asian Paints', slug: 'asian-paints', logo_url: 'https://cdn.test/ap.png', product_count: 12 },
    ]
    render(<FeedRow row={{ key: 'brands', kind: 'brands', shape: 'brands', brands }} index={0} gstEnabled={false} />)
    expect(screen.getByRole('heading', { name: 'Shop by brand' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /bosch/ })).toHaveAttribute('href', '/brands/bosch')
    expect(screen.getByText('BO')).toBeInTheDocument()
    expect(screen.getByText('12 items')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View All/ })).toHaveAttribute('href', '/brands')
  })
})

describe('FeedSkeleton', () => {
  it('stands in for a product rail, hidden from assistive tech', () => {
    const { container } = render(<FeedSkeleton shape="products" index={1} />)
    const section = container.querySelector('section')!
    expect(section).toHaveAttribute('aria-hidden', 'true')
    expect(section).toHaveAttribute('data-feed-skeleton', 'products')
    expect(section.className).toBe(FEED_SECTION[1])
  })

  it('draws round marks and a count line for brands', () => {
    const { container } = render(<FeedSkeleton shape="brands" index={0} />)
    expect(container.querySelectorAll('.rounded-full').length).toBeGreaterThan(0)
    const tiles = render(<FeedSkeleton shape="tiles" index={0} />).container
    expect(tiles.querySelector('[data-feed-skeleton="tiles"] .rounded-full')).toBeNull()
  })
})

// An IntersectionObserver the test drives: near() brings the feed's end into range.
type Obs = { cb: IntersectionObserverCallback; els: Element[]; margin?: string }
let observers: Obs[] = []
class FakeObserver {
  o: Obs
  constructor(cb: IntersectionObserverCallback, opts?: IntersectionObserverInit) {
    this.o = { cb, els: [], margin: opts?.rootMargin }
    observers.push(this.o)
  }
  observe(el: Element) {
    this.o.els.push(el)
  }
  disconnect() {
    this.o.els = []
  }
  unobserve() {}
}
const near = (isIntersecting = true) =>
  act(() => {
    for (const o of observers) for (const el of o.els) o.cb([{ isIntersecting, target: el } as any], o as any)
  })

const batch = (n: number, next: unknown, shapes: FeedBatch['shapes'] = ['products']): FeedBatch => ({
  rows: [{ key: `row${n}`, node: <section data-testid="row">row {n}</section> }],
  next,
  shapes,
})

const AUTO = 2
const SETUP = { autoLoads: AUTO, firstShapes: ['products', 'products', 'products'] as FeedShape[] }

describe('HomeFeedClient', () => {
  beforeEach(() => {
    observers = []
    localStorage.clear()
    vi.stubGlobal('IntersectionObserver', FakeObserver)
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      cb()
      return 1
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('shows skeletons first and loads nothing until the end of the page comes near', async () => {
    const load = vi.fn(async () => batch(1, null))
    const { container } = render(<HomeFeedClient load={load} {...SETUP} />)
    expect(container.querySelectorAll('[data-feed-skeleton]')).toHaveLength(3)
    expect(observers[0].margin).toBe(FEED_ROOT_MARGIN)
    await act(async () => {})
    expect(load).not.toHaveBeenCalled()
  })

  it('sends the recently viewed ids first, then the cursor each load hands back', async () => {
    localStorage.setItem('jeffi_recently_viewed', JSON.stringify([{ id: 'r1', name: 'A' }, { id: 'r2' }, { name: 'no id' }]))
    const load = vi.fn().mockResolvedValueOnce(batch(1, { step: 1 })).mockResolvedValueOnce(batch(2, null))
    render(<HomeFeedClient load={load} {...SETUP} />)
    near()
    await waitFor(() => expect(screen.getAllByTestId('row')).toHaveLength(2))
    expect(load.mock.calls[0][0]).toEqual({ recent: ['r1', 'r2'] })
    expect(load.mock.calls[1][0]).toEqual({ step: 1 })
    expect(screen.getByText("You've seen everything for now.")).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Browse all products' })).toHaveAttribute('href', '/products')
    expect(document.querySelector('[data-feed-skeleton]')).toBeNull()
  })

  it('draws the next skeletons in the shapes the server expects', async () => {
    // The second load stays in flight, under the skeletons the first one asked for.
    const load = vi.fn(() => new Promise<FeedBatch>(() => {})).mockResolvedValueOnce(batch(1, { step: 1 }, ['tiles', 'products']))
    const { container } = render(<HomeFeedClient load={load} {...SETUP} />)
    near()
    await waitFor(() => expect(screen.getAllByTestId('row')).toHaveLength(1))
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    const shapes = [...container.querySelectorAll('[data-feed-skeleton]')].map(el => el.getAttribute('data-feed-skeleton'))
    expect(shapes).toEqual(['tiles', 'products'])
  })

  it('stops loading on its own after a few loads and asks, so the footer can be reached', async () => {
    let n = 0
    const load = vi.fn(async () => batch(++n, { step: n }))
    render(<HomeFeedClient load={load} {...SETUP} />)
    near()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Keep exploring' })).toBeInTheDocument())
    expect(load).toHaveBeenCalledTimes(AUTO)
    expect(document.querySelector('[data-feed-skeleton]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Keep exploring' }))
    await waitFor(() => expect(load).toHaveBeenCalledTimes(AUTO + 1))
    await waitFor(() => expect(screen.getAllByTestId('row')).toHaveLength(AUTO + 1))
  })

  it('offers a retry when a load fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const load = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(batch(1, null))
    render(<HomeFeedClient load={load} {...SETUP} />)
    near()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent("Couldn't load more.")
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.getAllByTestId('row')).toHaveLength(1))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('scrolls back to the top', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const load = vi.fn(async () => batch(1, null))
    render(<HomeFeedClient load={load} {...SETUP} />)
    near()
    fireEvent.click(await screen.findByRole('button', { name: 'Back to top' }))
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }))
  })

  it('shows the owner\'s heading and end button, and leaves out what they switched off', async () => {
    const load = vi.fn(async () => batch(1, null))
    render(<HomeFeedClient load={load} {...SETUP} title="Keep browsing" end={{ label: 'See the sale', href: '/sale' }} backToTop={false} />)
    expect(screen.getByRole('heading', { name: 'Keep browsing' })).toBeInTheDocument()
    near()
    expect(await screen.findByRole('link', { name: 'See the sale' })).toHaveAttribute('href', '/sale')
    expect(screen.queryByRole('button', { name: 'Back to top' })).toBeNull()
  })

  it('never asks with loading always on', async () => {
    let n = 0
    const load = vi.fn(async () => batch(++n, n < 5 ? { step: n } : null))
    render(<HomeFeedClient load={load} {...SETUP} autoLoads={null} end={null} />)
    near()
    expect(await screen.findByText("You've seen everything for now.")).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(5)
    expect(screen.queryByRole('link', { name: 'Browse all products' })).toBeNull()
  })
})
