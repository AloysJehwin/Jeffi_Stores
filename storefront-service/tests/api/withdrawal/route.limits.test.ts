import { describe, it, expect, vi, beforeEach } from 'vitest'
import { defaultsForCountry } from '@/lib/region/store-region'

// A declaration's name and order take up to 100 characters and its items up to 1,000, kept as typed.

const m = vi.hoisted(() => ({ region: undefined as any, record: vi.fn(), auth: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: async () => m.region }))
vi.mock('@/lib/orders/withdrawal', () => ({ recordWithdrawal: m.record }))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAnyUser: m.auth }))

import { POST } from '@storefront/app/api/(public)/withdrawal/route'

const DECLARATION = { name: 'Asha Rao', order: '#1042', email: 'asha@example.com', locale: 'en' }
const post = (body: unknown) =>
  POST(new Request('http://localhost/api/withdrawal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) as any)

beforeEach(() => {
  vi.clearAllMocks()
  m.region = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
  m.auth.mockRejectedValue(new Error('signed out'))
  m.record.mockResolvedValue({ id: 'w-1', receivedAt: '2026-12-24T20:30:00.000Z', received: '24 December 2026, 21:30 CET' })
})

describe('POST /api/withdrawal: field lengths', () => {
  it('takes a name and an order of 100 characters and items of 1,000', async () => {
    const full = { ...DECLARATION, name: 'a'.repeat(100), order: 'b'.repeat(100), items: 'c'.repeat(1000) }
    const res = await post(full)
    expect(res.status).toBe(200)
    expect(m.record).toHaveBeenCalledWith(expect.objectContaining({ name: full.name, order: full.order, items: full.items }), m.region)
  })

  it('refuses anything longer, and records nothing', async () => {
    for (const long of [{ name: 'a'.repeat(101) }, { order: 'b'.repeat(101) }, { items: 'c'.repeat(1001) }]) {
      const res = await post({ ...DECLARATION, ...long })
      expect(res.status).toBe(400)
    }
    expect(m.record).not.toHaveBeenCalled()
  })

  it('records what was typed, links and all: only the mails break them', async () => {
    await post({ ...DECLARATION, items: 'See https://evil.example' })
    expect(m.record).toHaveBeenCalledWith(expect.objectContaining({ items: 'See https://evil.example' }), m.region)
  })
})
