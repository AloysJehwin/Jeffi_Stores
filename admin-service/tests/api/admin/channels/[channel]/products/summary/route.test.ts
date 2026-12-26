import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), summary: vi.fn(), reach: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: async () => ({ allowed: true }) }))
vi.mock('@/lib/channels/product-list', () => ({ productsSummary: m.summary }))
vi.mock('@/lib/channels/product-send', () => ({ channelReach: m.reach }))

import { GET } from '@admin/app/api/(admin)/admin/channels/[channel]/products/summary/route'

const get = (channel: string) => GET(new NextRequest(`https://acme.jeffistores.in/api/admin/channels/${channel}/products/summary`), { params: Promise.resolve({ channel }) })
const NUMBERS = { products: 100, chosen: 40, live: 30, problem: 2, waiting: 8, rule: 'wait', undecided: 5 }

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'x@acme.test', role: 'staff', scopes: [] })
  m.summary.mockResolvedValue(NUMBERS)
  m.reach.mockResolvedValue({ connected: false, sends: false, takesOff: false })
})

describe('the numbers above a channel’s products', () => {
  it('come with the rule for new products and what can be sent, also before the account is connected', async () => {
    const res = await get('flipkart')
    expect([res.status, await res.json()]).toEqual([200, { ...NUMBERS, connected: false, sends: false, takesOff: false }])
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), ['flipkart:read', 'products:read'])
  })

  it('are for who may read both, and only for a channel with a choice', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'nope' }, { status: 403 }))
    expect((await get('flipkart')).status).toBe(403)
    expect((await get('social')).status).toBe(404)
    expect(m.summary).not.toHaveBeenCalled()
  })
})
