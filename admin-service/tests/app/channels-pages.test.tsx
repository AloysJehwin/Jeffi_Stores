import '../../../infra/shared/store-core/tests/helpers/demo-channel'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({
  session: null as { role: string; scopes: string[] } | null,
  host: 'shop.example.com',
  india: true,
  connected: [] as string[],
  opened: [] as string[],
  noOffers: false,
}))

vi.mock('@/lib/auth/admin-auth', async importOriginal => {
  await import('../../../infra/shared/store-core/tests/helpers/demo-channel')
  return { ...(await importOriginal<object>()), getAdminSession: async () => state.session }
})
vi.mock('@/lib/tenant-registry', async importOriginal => {
  await import('../../../infra/shared/store-core/tests/helpers/demo-channel')
  return { ...(await importOriginal<object>()), listIntegrationCredentials: async () => state.connected.map((provider, i) => ({ id: `c${i}`, provider, status: 'connected' })) }
})
vi.mock('@/lib/integrations/owner', async importOriginal => ({ ...(await importOriginal<object>()), credentialOwnerId: async () => 't1' }))
vi.mock('@/lib/google-ads/notify', async importOriginal => ({
  ...(await importOriginal<object>()),
  readSetting: async () => JSON.stringify(state.opened),
  writeSettings: async (values: Record<string, string>) => {
    state.opened = JSON.parse(values.sales_channels_opened)
  },
}))
vi.mock('@/lib/marketplace/channel-offers', async importOriginal => {
  await import('../../../infra/shared/store-core/tests/helpers/demo-channel')
  const real = await importOriginal<typeof import('@/lib/marketplace/channel-offers')>()
  return { ...real, channelOffers: async (india: boolean, connected?: Set<string>) => (state.noOffers ? [] : real.channelOffers(india, connected)) }
})
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<object>()), getStoreRegion: async () => ({ isIndia: state.india }) }))
vi.mock('@/lib/tenancy/get-host', async importOriginal => ({ ...(await importOriginal<object>()), getHost: async () => state.host }))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<object>()),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

import SalesChannelsPage from '@admin/app/(admin)/admin/channels/page'
import ChannelsLoading from '@admin/app/(admin)/admin/channels/loading'
import ChannelPage from '@admin/app/(admin)/admin/channels/[channel]/page'
import ChannelLoading from '@admin/app/(admin)/admin/channels/[channel]/loading'
import ChannelOffers, { type ChannelOfferRow } from '@/components/admin/marketplace/ChannelOffers'
import { EmptyState } from '@/components/admin/kit'
import ChannelLoadingPage from '@/components/admin/marketplace/ChannelLoadingPage'
import MarketplaceConsole from '@/components/admin/marketplace/MarketplaceConsole'

const lists = async (): Promise<{ title: string; rows: ChannelOfferRow[] }[]> => {
  const page: any = await SalesChannelsPage()
  return page.props.children.filter((c: any) => c?.type === ChannelOffers).map((c: any) => c.props)
}
const rows = async () => (await lists())[0].rows
const row = (all: ChannelOfferRow[], id: string) => all.find(r => r.id === id)!
const open = (channel: string) => ChannelPage({ params: Promise.resolve({ channel }) })

beforeEach(() => {
  state.session = { role: 'admin', scopes: ['orders:read', 'flipkart:read', 'demo:read'] }
  state.host = 'shop.example.com'
  state.india = true
  state.connected = []
  state.opened = []
  state.noOffers = false
})

describe('/admin/channels', () => {
  it('offers every channel of the country, with what it does and what the seller needs', async () => {
    const all = await rows()
    expect(all.map(r => r.id)).toEqual(['amazon', 'myntra', 'ajio', 'flipkart', 'ebay', 'jiomart', 'demo', 'demo_in'])
    expect(row(all, 'amazon').line).toBe('Listing health, Buy Box, fees and margin, and repricing for your Amazon.in listings')
    expect(row(all, 'flipkart')).toMatchObject({ name: 'Flipkart', mark: { letters: 'F', color: '#2874F0' } })
    expect(row(all, 'flipkart').line).toContain('labels and dispatch')
    expect(row(all, 'flipkart').needs).toContain('Seller Hub')
    expect(row(all, 'ajio').needs).toContain('POB ID')
    // A channel without its texts yet shows none rather than a key.
    expect(row(all, 'demo')).toMatchObject({ line: '', needs: '', connected: false })
  })

  it('links only the channels the reader may open, at the root on the admin host', async () => {
    let all = await rows()
    expect([row(all, 'flipkart').href, row(all, 'demo').href, row(all, 'myntra').href]).toEqual(['/admin/flipkart', '/admin/channels/demo', null])
    state.host = 'admin-acme.example.com'
    all = await rows()
    expect([row(all, 'flipkart').href, row(all, 'demo').href]).toEqual(['/flipkart', '/channels/demo'])
  })

  it('shows which are connected, and to a store abroad only what sells there', async () => {
    state.connected = ['flipkart_seller']
    expect(row(await rows(), 'flipkart').connected).toBe(true)
    state.india = false
    expect((await rows()).map(r => r.id)).toEqual(['demo'])
  })

  it('says so where the country of the store is offered no marketplace', async () => {
    state.india = false
    state.noOffers = true
    const page: any = await SalesChannelsPage()
    expect(page.props.children.some((c: any) => c?.type === ChannelOffers)).toBe(false)
    expect(page.props.children.find((c: any) => c?.type === EmptyState).props.title).toBe('No marketplace is offered for stores in your country yet.')
  })

  it('shows the enquiry sites beside the marketplaces in India, with their own words and settings', async () => {
    state.connected = ['indiamart_leads']
    let all = await lists()
    expect(all.map(l => l.title)).toEqual(['Marketplaces', 'Enquiries'])
    expect(all[1].rows.map(r => r.id)).toEqual(['indiamart', 'tradeindia', 'justdial'])
    expect(all[1].rows[0]).toMatchObject({ name: 'IndiaMART', mark: { letters: 'IM', color: null }, connected: true, href: null })
    expect(all[1].rows[0].line).toBe('Enquiries, buy leads and phone calls from your IndiaMART account')
    expect(all[1].rows[2].needs).toContain('JustDial')
    state.session = { role: 'admin', scopes: ['orders:read', 'enquiries:read'] }
    all = await lists()
    expect(all[1].rows[1]).toMatchObject({ connected: false, href: '/admin/enquiries/sources?source=tradeindia' })
    state.india = false
    expect((await lists()).map(l => l.title)).toEqual(['Marketplaces'])
  })

  it('has a loading page in its own words', () => {
    const loading: any = ChannelsLoading()
    expect(loading.props.title).toBe('Add a sales channel')
    expect(loading.props.description).toContain('Every marketplace this store can sell on')
  })
})

describe('/admin/channels/[channel]', () => {
  it('opens the console of a channel without pages of its own and puts it in the menu', async () => {
    const page: any = await open('demo')
    expect(page.props.children.type).toBe(MarketplaceConsole)
    expect(page.props.children.props.channel).toBe('demo')
    expect(state.opened).toEqual(['demo'])
  })

  it('is a 404 for the first four, an unknown name, and a channel the country does not offer', async () => {
    for (const channel of ['flipkart', 'amazon', 'nope']) await expect(open(channel)).rejects.toThrow('NEXT_NOT_FOUND')
    state.india = false
    await expect(open('demo_in')).rejects.toThrow('NEXT_NOT_FOUND')
    expect(state.opened).toEqual([])
  })

  it('loads in the console shape of the channel in the address', () => {
    expect((ChannelLoading() as any).type).toBe(ChannelLoadingPage)
  })
})
