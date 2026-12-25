import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { INDIA_REGION, parseStoreRegion } from '@/lib/region/store-region'

// Settings → Numbers: an Indian store reads who sends what; one abroad only its own numbers and whom they reach.
const m = vi.hoisted(() => ({ region: vi.fn(), senders: vi.fn(), whatsapp: '' }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.region }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ billingTenantId: async () => 't-1' }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => 'admin.shop.example' }))
vi.mock('@/lib/catalog/site-controls', () => ({ getSiteControls: async () => ({ identity: { phone: '', whatsapp: m.whatsapp } }) }))
vi.mock('@/lib/shared/messaging', () => ({ platformDefaultSenders: async () => null }))
vi.mock('@/lib/messaging/tenant-senders', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/messaging/tenant-senders')>()),
  listTenantSenders: m.senders,
}))
vi.mock('@/components/admin/kit/actions', () => ({ CopyValue: () => null }))

import NumbersPanel from '@admin/app/(admin)/admin/settings/_components/NumbersPanel'

const SMS = { channel: 'sms', audience: 'customer', provider: 'aws', sender: 'WERKMEISTER', status: 'active', meta: { countries: 'DE,AT' } }
const draw = async () => {
  cleanup()
  render(await NumbersPanel({}))
}

beforeEach(() => {
  m.whatsapp = '491701234567'
  m.senders.mockResolvedValue([])
  m.region.mockResolvedValue(parseStoreRegion({ store_country: 'DE', store_currency: 'EUR' }))
})

describe('Settings → Numbers', () => {
  it('a store abroad without a number reads why, not whom staff codes come from', async () => {
    await draw()
    expect(screen.getByText(/reach Indian numbers only/)).toBeTruthy()
    expect(screen.queryByText('Your staff')).toBeNull()
    expect(screen.queryByText(/not linked here/)).toBeNull()
    expect(screen.getByText(/packing slips and your legal pages/)).toBeTruthy()
  })

  it('a store abroad with an SMS sender reads which countries it serves', async () => {
    m.senders.mockResolvedValue([SMS])
    await draw()
    expect(screen.getByText('WERKMEISTER')).toBeTruthy()
    expect(screen.getByText('Order updates to customers in Germany and Austria who choose SMS')).toBeTruthy()
    expect(screen.queryByText('Your staff')).toBeNull()
  })

  it('an Indian store reads every group as before', async () => {
    m.region.mockResolvedValue(INDIA_REGION)
    m.senders.mockResolvedValue([{ ...SMS, sender: 'JEFFIS', meta: {} }])
    await draw()
    for (const group of ['Customers', 'Your staff', 'WhatsApp inbox']) expect(screen.getByText(group)).toBeTruthy()
    expect(screen.getByText('Order updates, sign-in codes and campaigns sent by SMS')).toBeTruthy()
    expect(screen.getByText(/not linked here/)).toBeTruthy()
  })
})
