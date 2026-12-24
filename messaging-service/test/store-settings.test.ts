import { describe, it, expect, vi } from 'vitest'

vi.mock('../src/db.js', () => ({ db: { query: vi.fn() }, q: vi.fn(), one: vi.fn() }))
vi.mock('../src/pools.js', () => ({ poolsForTenant: vi.fn().mockRejectedValue(new Error('no store')) }))
vi.mock('../src/templates-v2.js', () => ({ PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@jeffi/wallet', () => ({ debit: vi.fn(), trueUp: vi.fn() }))
vi.mock('../src/providers/email.js', () => ({ sendEmail: vi.fn() }))
vi.mock('../src/providers/twilio.js', () => ({ sendSms: vi.fn(), sendWhatsApp: vi.fn(), normalizePhone: (s: string) => s }))
vi.mock('../src/providers/policy.js', () => ({ messagingProvider: vi.fn() }))

import { db } from '../src/db'
import { poolsForTenant } from '../src/pools'
import { storeSettings } from '../src/store-settings'
import { assertChannelOn } from '../src/send'

// A tenant with its own store DB, whose site_settings hold these rows.
const ownStore = (settings: Record<string, string>) => {
  const store = { query: vi.fn(async () => ({ rows: Object.entries(settings).map(([key, value]) => ({ key, value })) })) }
  vi.mocked(poolsForTenant).mockResolvedValueOnce({ pool: store, pools: { tenant: store, platform: db } } as any)
  return store
}
const GERMANY = { store_country: 'DE', store_currency: 'EUR', store_time_zone: 'Europe/Berlin' }
const future = new Date(Date.now() + 86_400_000)

describe('storeSettings', () => {
  it('turns SMS and WhatsApp off for a store abroad; an Indian store keeps its own switches', async () => {
    ownStore({ ...GERMANY, feature_sms_enabled: 'true' })
    const de = await storeSettings('t-settings-de')
    expect(de.region).toMatchObject({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false })
    expect([...de.off].sort()).toEqual(['sms', 'whatsapp'])

    ownStore({ store_country: 'IN', feature_whatsapp_enabled: 'false' })
    const india = await storeSettings('t-settings-in')
    expect(india.region).toMatchObject({ country: 'IN', currency: 'INR', timeZone: 'Asia/Kolkata', isIndia: true })
    expect([...india.off]).toEqual(['whatsapp'])
  })

  it('reads India with every channel on without its own store DB, or when the read gives no rows', async () => {
    vi.mocked(db.query).mockClear()
    vi.mocked(poolsForTenant).mockResolvedValueOnce({ pool: db, pools: { tenant: db, platform: db } } as any)
    const shared = await storeSettings('t-settings-shared')
    expect(shared.region.isIndia).toBe(true)
    expect(shared.off.size).toBe(0)
    expect(db.query).not.toHaveBeenCalled()

    const store = { query: vi.fn(async () => ({})) }
    vi.mocked(poolsForTenant).mockResolvedValueOnce({ pool: store, pools: { tenant: store, platform: db } } as any)
    const empty = await storeSettings('t-settings-empty')
    expect(empty.region.isIndia).toBe(true)
    expect(empty.off.size).toBe(0)
  })

  it('reads the store once per 30 seconds', async () => {
    const store = ownStore(GERMANY)
    await storeSettings('t-settings-cached')
    await storeSettings('t-settings-cached')
    expect(store.query).toHaveBeenCalledTimes(1)
  })
})

describe('assertChannelOn for a store abroad', () => {
  it('refuses SMS and WhatsApp outside India, in the API space too, and lets email through', async () => {
    ownStore(GERMANY)
    await expect(assertChannelOn('t-assert-de', 'sms')).rejects.toMatchObject({ status: 409, code: 'channel_disabled' })
    await expect(assertChannelOn('t-assert-de', 'whatsapp', 'api')).rejects.toMatchObject({ status: 409, code: 'channel_disabled' })
    await expect(assertChannelOn('t-assert-de', 'email')).resolves.toBeUndefined()

    ownStore({ store_country: 'IN' })
    vi.mocked(db.query).mockResolvedValueOnce({ rows: [{ messaging_addon: 'both', messaging_addon_until: future, senders: ['sms', 'whatsapp'] }] } as any)
    await expect(assertChannelOn('t-assert-in', 'sms')).resolves.toBeUndefined()
  })
})
