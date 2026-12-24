import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryOne: vi.fn(),
  getStoreRegion: vi.fn(),
  chatPhone: vi.fn(),
  findUserByPhone: vi.fn(),
  updateSession: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryOne: m.queryOne, queryMany: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: m.getStoreRegion }))
vi.mock('@/lib/support/inbox/common', () => ({ chatPhone: m.chatPhone }))
vi.mock('@/lib/support/inbox/context', () => ({ findUserByPhone: m.findUserByPhone }))
vi.mock('@/lib/support/sessions', () => ({ updateSession: m.updateSession }))
vi.mock('@/lib/shared/whatsapp', async () => {
  const { toE164 } = await import('@/lib/shared/phone')
  return { normalizeWhatsAppPhone: (p: string | null | undefined, country = 'IN') => toE164(p, country) }
})

import { linkOrCreateCustomer } from '@/lib/support/inbox/customer'
import { InboxError } from '@/lib/support/inbox/errors'
import { INDIA_REGION } from '@jeffi/i18n'

const GERMANY = { ...INDIA_REGION, country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'eu_vat', fyStartMonth: 1, isIndia: false }
const session = { id: 's1', user_id: null } as any
const inserted = () => m.queryOne.mock.calls.find(c => String(c[0]).includes('INSERT INTO users'))!

beforeEach(() => {
  vi.clearAllMocks()
  m.findUserByPhone.mockResolvedValue(null)
  m.queryOne.mockImplementation(async (sql: string) => (String(sql).includes('INSERT INTO users') ? { id: 'u-new' } : null))
})

describe('linkOrCreateCustomer', () => {
  it("keeps India's code as the fallback for a number it can't read", async () => {
    m.getStoreRegion.mockResolvedValue(INDIA_REGION)
    m.chatPhone.mockResolvedValue('009876543210')
    expect(await linkOrCreateCustomer(session, { name: 'Ravi Kumar' })).toBe('u-new')
    expect(inserted()[1]).toEqual(['wa-919876543210@customers.invalid', '+919876543210', 'Ravi', 'Kumar'])
  })

  it("saves a number abroad in E.164 from the store's country", async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.chatPhone.mockResolvedValue('0151 12345678')
    await linkOrCreateCustomer(session, { name: 'Jonas' })
    expect(inserted()[1]).toEqual(['wa-4915112345678@customers.invalid', '+4915112345678', 'Jonas', null])
  })

  it("refuses a number abroad it can't read instead of giving it India's code", async () => {
    m.getStoreRegion.mockResolvedValue(GERMANY)
    m.chatPhone.mockResolvedValue('+12345678901234567')
    const err = await linkOrCreateCustomer(session, { name: 'Jonas' }).catch(e => e)
    expect(err).toBeInstanceOf(InboxError)
    expect(err.message).toBe("This chat's phone number can't be read")
    expect(inserted()).toBeUndefined()
  })
})
