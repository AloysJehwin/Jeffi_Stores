import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const loadFeedPage = vi.hoisted(() => vi.fn())
vi.mock('@/lib/catalog/home-feed', async importOriginal => ({ ...(await importOriginal<object>()), loadFeedPage }))
vi.mock('@/lib/region/store-region-server', async () => ({ getStoreRegion: async () => (await import('@/lib/region/store-region')).INDIA_REGION }))
vi.mock('@/components/visitor/home/feed/FeedRow', () => ({ default: ({ row, index }: any) => <div data-testid="row" data-index={index}>{row.key}</div> }))
const client = vi.hoisted(() => vi.fn())
vi.mock('@/components/visitor/home/feed/HomeFeedClient', () => ({ default: (p: any) => (client(p), null) }))

import { FeedPreview, HomeFeed, feedBatch } from '@/components/visitor/home/feed/feed-batch'
import { homeFeedConfig } from '@/lib/catalog/home-feed-config'

const settings = (config: Record<string, unknown> = {}, title: string | null = 'Keep browsing') =>
  ({ config: homeFeedConfig({ config }), title, endLabel: 'See the sale', endHref: '/sale', blockId: 'home_feed' }) as any

beforeEach(() => {
  vi.clearAllMocks()
  loadFeedPage.mockResolvedValue({ rows: [{ key: 'best', kind: 'best' }, { key: 'tiles', kind: 'tiles' }], next: { drawn: 5 }, shapes: ['products'], gstEnabled: true })
})

describe('feedBatch', () => {
  it('keys rows by position, so a feed that starts over can draw one again', async () => {
    const config = homeFeedConfig(null)
    const batch = await feedBatch({ drawn: 3 }, config)
    expect(batch.rows.map(r => r.key)).toEqual(['3:best', '4:tiles'])
    expect(batch.next).toEqual({ drawn: 5 })
    expect(loadFeedPage).toHaveBeenCalledWith({ drawn: 3 }, config)
  })
})

describe('HomeFeed', () => {
  it('hands the owner\'s settings to the loader', () => {
    const load = vi.fn()
    render(<HomeFeed settings={settings({ loading: 'button', rowsPerLoad: 2 })} load={load} />)
    expect(client.mock.calls[0][0]).toMatchObject({ load, autoLoads: 1, firstShapes: ['products', 'products'], title: 'Keep browsing', end: { label: 'See the sale', href: '/sale' }, backToTop: true })
    render(<HomeFeed settings={settings({ browseAll: false, backToTop: false })} load={load} />)
    expect(client.mock.calls[1][0]).toMatchObject({ end: null, backToTop: false })
  })
})

describe('FeedPreview', () => {
  it('draws the first rows as the block the canvas selects, with a note that more follow', async () => {
    const { container } = render(await FeedPreview({ settings: settings() }))
    expect(container.querySelector('[data-block-id="home_feed"]')).not.toBeNull()
    expect(screen.getByRole('heading', { name: 'Keep browsing' })).toBeInTheDocument()
    expect(screen.getAllByTestId('row')).toHaveLength(2)
    expect(container.querySelector('p')).not.toBeNull()
  })

  it('draws nothing when no row has products', async () => {
    loadFeedPage.mockResolvedValue({ rows: [], next: null, shapes: [], gstEnabled: true })
    expect(await FeedPreview({ settings: settings() })).toBeNull()
  })
})
