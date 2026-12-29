import '../../helpers/demo-channel'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const state = vi.hoisted(() => ({ settings: new Map<string, string>(), providers: [] as string[], india: true, writes: 0 }))

vi.mock('@/lib/google-ads/notify', async importOriginal => ({
  ...(await importOriginal<object>()),
  readSetting: async (key: string) => state.settings.get(key) ?? null,
  writeSettings: async (values: Record<string, string>) => {
    state.writes++
    for (const [k, v] of Object.entries(values)) state.settings.set(k, v)
  },
}))
vi.mock('@/lib/tenant-registry', async importOriginal => {
  await import('../../helpers/demo-channel')
  return {
    ...(await importOriginal<object>()),
    listIntegrationCredentials: async () => state.providers.map((p, i) => ({ id: `c${i}`, provider: p.replace(/!$/, ''), status: p.endsWith('!') ? 'error' : 'connected' })),
  }
})
vi.mock('@/lib/integrations/owner', async importOriginal => ({ ...(await importOriginal<object>()), credentialOwnerId: async () => 't1' }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<object>()), getStoreRegion: async () => ({ isIndia: state.india }) }))

import { channelOffers, connectedProviders, menuChannels, openedChannels, pageChannel, rememberOpened } from '@/lib/marketplace/channel-offers'

beforeEach(() => {
  state.settings.clear()
  state.providers = []
  state.india = true
  state.writes = 0
})

describe('the channels a store can add', () => {
  it('offers every channel of its country, the first four in the menu already', async () => {
    const offers = await channelOffers(true)
    expect(offers.map(o => o.spec.id)).toEqual(['amazon', 'myntra', 'ajio', 'flipkart', 'ebay', 'jiomart', 'demo', 'demo_in'])
    expect(offers.filter(o => o.listed).map(o => o.spec.id)).toEqual(['amazon', 'myntra', 'ajio', 'flipkart'])
    expect(offers.every(o => !o.connected)).toBe(true)
  })

  it('offers a store abroad only what sells there', async () => {
    expect((await channelOffers(false)).map(o => o.spec.id)).toEqual(['demo'])
  })

  it('marks a channel connected by its own credentials, not by a failed connection', async () => {
    state.providers = ['demo_seller', 'flipkart_seller', 'myntra_seller!']
    const offers = await channelOffers(true)
    expect(offers.filter(o => o.connected).map(o => o.spec.id)).toEqual(['flipkart', 'demo'])
    expect([...(await connectedProviders())]).toEqual(['demo_seller', 'flipkart_seller'])
    // A page that read the connections already passes them on.
    expect((await channelOffers(true, new Set(['ajio_seller']))).filter(o => o.connected).map(o => o.spec.id)).toEqual(['ajio'])
  })
})

describe('the menu', () => {
  it('lists a newer channel once connected or opened, never one nobody uses', async () => {
    expect(await menuChannels(true)).toEqual([])
    state.providers = ['demo_in_seller']
    expect((await menuChannels(true)).map(c => c.id)).toEqual(['demo_in'])
    await rememberOpened('demo')
    expect((await menuChannels(true)).map(c => c.id)).toEqual(['demo', 'demo_in'])
  })

  it('leaves out an opened channel the country does not offer', async () => {
    await rememberOpened('demo_in')
    expect(await menuChannels(false)).toEqual([])
  })

  it('remembers an opened channel once, and reads a damaged setting as none', async () => {
    await rememberOpened('demo')
    await rememberOpened('demo')
    expect(await openedChannels()).toEqual(['demo'])
    expect(state.writes).toBe(1)
    state.settings.set('sales_channels_opened', '{oops')
    expect(await openedChannels()).toEqual([])
    state.settings.set('sales_channels_opened', JSON.stringify(['demo', 7]))
    expect(await openedChannels()).toEqual(['demo'])
  })
})

describe('the page of a channel without pages of its own', () => {
  it('serves a channel of the store country only', async () => {
    expect((await pageChannel('demo'))?.name).toBe('Demo Market')
    expect((await pageChannel('demo_in'))?.name).toBe('Demo Bazaar')
    state.india = false
    expect(await pageChannel('demo_in')).toBeNull()
    expect((await pageChannel('demo'))?.id).toBe('demo')
  })

  it('leaves the first four and unknown names to a 404', async () => {
    for (const id of ['flipkart', 'amazon', 'nope']) expect(await pageChannel(id)).toBeNull()
  })
})
