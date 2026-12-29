import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const { mockMany } = vi.hoisted(() => ({ mockMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: mockMany }))

import { loadPickupLists } from '@/lib/shipping/delhivery-pickups'

beforeEach(() => {
  vi.clearAllMocks()
  mockMany.mockResolvedValue([])
})

describe('loadPickupLists', () => {
  it('without a carrier keeps both lists unscoped', async () => {
    await loadPickupLists()
    for (const [sql] of mockMany.mock.calls) expect(sql).not.toMatch(/COALESCE\((o\.shipping_provider|provider)/)
  })

  it('scopes orders and pickup history to one carrier, NULL counting as Delhivery', async () => {
    await loadPickupLists('shiprocket')
    const sqls = mockMany.mock.calls.map(c => c[0] as string)
    expect(sqls.some(s => /COALESCE\(o\.shipping_provider, 'delhivery'\) = \$/.test(s))).toBe(true)
    expect(sqls.some(s => /COALESCE\(provider, 'delhivery'\) = \$/.test(s))).toBe(true)
    expect(mockMany.mock.calls.every(c => (c[1] as unknown[]).includes('shiprocket'))).toBe(true)
  })
})
