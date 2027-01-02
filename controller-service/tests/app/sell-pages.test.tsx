import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('not found') }, usePathname: () => '/sell' }))
vi.mock('@controller/lib/ecom/seo', () => ({ ecomMetadata: (m: unknown) => m, faqLd: () => ({}) }))
vi.mock('@controller/app/(ecom)/ecom/_sections/plan-facts', () => ({
  loadPlanFacts: async () => ({ plans: [], matrix: {}, fromInr: 499 }),
  plansLine: () => 'Plans from Rs 499',
}))
vi.mock('@controller/app/(ecom)/ecom/apps/_demos', async importOriginal => ({
  ...await importOriginal<typeof import('@controller/app/(ecom)/ecom/apps/_demos')>(),
  default: ({ slug, channel }: { slug: string; channel?: string }) => <p>{`demo ${slug}${channel ? ` of ${channel}` : ''}`}</p>,
}))

import SellPage, { generateMetadata as hubMeta } from '@controller/app/(ecom)/ecom/sell/page'
import SellDetailPage, { generateMetadata } from '@controller/app/(ecom)/ecom/sell/[page]/page'
import { ChannelMark, Channels, Hero, Points, Section, SellEnd, Topics } from '@controller/app/(ecom)/ecom/sell/parts'
import { SELL_CHANNELS, SELL_PATHS, SELL_TOPICS, sellChannel, sellChannelList } from '@controller/app/(ecom)/ecom/sell/pages'
import MarketplacesDemo from '@controller/app/(ecom)/ecom/apps/_demos/MarketplacesDemo'
import ProfitDemo from '@controller/app/(ecom)/ecom/apps/_demos/ProfitDemo'
import { salesChannels } from '@/lib/marketplace/channels'
import { hasDemo } from '@controller/app/(ecom)/ecom/apps/_demos'

const of = (page: string) => ({ params: Promise.resolve({ page }) })
const links = () => screen.getAllByRole('link').map(a => a.getAttribute('href'))

describe('ecom /sell', () => {
  it('has a page for every marketplace the admin sells on', () => {
    expect([...SELL_CHANNELS].sort()).toEqual(salesChannels().map(c => c.id).sort())
    expect(SELL_PATHS).toHaveLength(1 + SELL_CHANNELS.length + SELL_TOPICS.length)
    expect(new Set(SELL_PATHS).size).toBe(SELL_PATHS.length)
    expect(sellChannelList().map(c => c.name)).toEqual(['Amazon', 'Flipkart', 'Myntra', 'AJIO', 'JioMart', 'eBay'])
    expect(SELL_TOPICS.every(s => hasDemo(s.demo))).toBe(true)
  })

  it('names itself in search, each page in its own words', async () => {
    expect(await hubMeta()).toMatchObject({ path: '/sell' })
    expect(await generateMetadata(of('ajio'))).toMatchObject({ path: '/sell/ajio', title: 'Sell on AJIO: AJIO without typing anything twice' })
    expect(await generateMetadata(of('stock'))).toMatchObject({ path: '/sell/stock', title: 'One stock: Sell the last piece once, not three times' })
  })

  it('answers every address, and nothing else', async () => {
    expect(await SellPage()).toBeTruthy()
    for (const p of SELL_PATHS.slice(1)) expect(await SellDetailPage(of(p.slice('/sell/'.length)))).toBeTruthy()
    await expect(SellDetailPage(of('etsy'))).rejects.toThrow('not found')
    expect(sellChannel('google')).toBeNull()
  })

  it('opens with the way to start and the walkthrough', async () => {
    render(await Hero({ crumb: 'Myntra', mark: <ChannelMark letters="M" color="#000" />, title: 'Sell on Myntra', headline: 'Fashion', intro: 'Every size', demo: 'marketplaces', channel: 'Myntra' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain('Sell on Myntra')
    expect(links()).toEqual(['/sell', '/signup', '/sell'])
    expect(screen.getByText('demo marketplaces of Myntra')).toBeTruthy()
  })

  it('shows the marketplace of the page first, and what a sale leaves', () => {
    const { container, unmount } = render(<MarketplacesDemo channel="eBay" />)
    const text = container.textContent ?? ''
    for (const c of sellChannelList()) expect(text).toContain(c.name)
    expect(text.indexOf('eBay')).toBeLessThan(text.indexOf('Amazon'))
    unmount()
    const ajio = render(<MarketplacesDemo channel="AJIO" />)
    expect(screen.getAllByText('Live')).toHaveLength(1)
    ajio.unmount()
    render(<ProfitDemo />)
    expect(screen.getByText('Cost price')).toBeTruthy()
    expect(screen.getByText('Profit per unit')).toBeTruthy()
  })

  it('leads from one marketplace to the others, and from one topic to the others', async () => {
    const { unmount } = render(<Section title="Also sell on">{await Channels({ without: 'ebay' })}</Section>)
    expect(links()).toEqual(['/sell/amazon', '/sell/flipkart', '/sell/myntra', '/sell/ajio', '/sell/jiomart', '/sell'])
    unmount()
    render(await Topics({ without: 'stock' }))
    expect(links()).toEqual(['/sell/orders', '/sell/listings', '/sell/profit'])
  })

  it('lists what the seller gets, answers their questions and ends with the sign-up', async () => {
    render(<Points items={['Orders come in by themselves']} />)
    expect(screen.getByText('Orders come in by themselves')).toBeTruthy()
    render(await SellEnd({ title: 'Sell everywhere from one place' }))
    expect(screen.getByRole('button', { name: 'Do I need my own seller accounts?' })).toBeTruthy()
    expect(links()).toEqual(['/signup', '/pricing'])
  })
})
