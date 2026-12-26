import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(() => true) }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/orders/adjustments', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/orders/adjustments')>()),
  createAdjustment: vi.fn(),
  previewAdjustment: vi.fn(),
}))
vi.mock('@/lib/shared/notify', () => ({ notifyVariantChangeRequested: vi.fn(async () => {}) }))
vi.mock('@/lib/email/lifecycle', () => ({ sendOrderAdjustmentEmail: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/customer-links', () => ({ orderUrlById: vi.fn(async () => 'https://shop.test/account/orders/o1') }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn(async () => {}) }))
vi.mock('@/lib/replies/context', () => ({ openReplyContextSafe: vi.fn(async () => null) }))
vi.mock('@/lib/marketplace/order-guard', () => ({ marketplaceRefusalFor: vi.fn(async () => null) }))

import { POST } from '@admin/app/api/(admin)/admin/orders/[id]/adjustments/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryOne } from '@/lib/shared/db'
import { createAdjustment } from '@/lib/orders/adjustments'
import { sendOrderAdjustmentEmail } from '@/lib/email/lifecycle'

const LINE = '11111111-1111-4111-8111-111111111111'
const preview = {
  lines: [{ action: 'quantity', old: { name: 'Bolt', quantity: 2, unit: null }, new: { productName: 'Bolt', quantity: 1, unit: null } }],
  oldTotal: 944, newTotal: 472, netDiff: -472, settlementType: 'none', unpaid: true,
}
const order = { order_number: 'ORD-9', user_id: null, customer_email: 'asha@example.com', customer_name: 'Asha', user_email: null, currency: 'INR' }
const propose = () =>
  POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify({ lines: [{ orderItemId: LINE, action: 'quantity', quantity: 1 }] }) }), {
    params: Promise.resolve({ id: 'o1' }),
  })

describe('POST /api/admin/orders/[id]/adjustments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'admin', scopes: [] } as any)
    vi.mocked(createAdjustment).mockResolvedValue({ id: 'adj1', preview } as any)
  })

  it('mails a customer without an account what they pay instead, with no link to a page they cannot open', async () => {
    vi.mocked(queryOne).mockResolvedValue(order)
    expect((await propose()).status).toBe(200)
    expect(sendOrderAdjustmentEmail).toHaveBeenCalledWith(expect.objectContaining({ customerEmail: 'asha@example.com', oldTotal: 944, newTotal: 472, unpaid: true, guest: true }))
  })

  it('mails a customer with an account a link to their order', async () => {
    vi.mocked(queryOne).mockResolvedValue({ ...order, user_id: 'u1', user_email: 'asha@example.com', first_name: 'Asha' })
    await propose()
    expect(sendOrderAdjustmentEmail).toHaveBeenCalledWith(expect.objectContaining({ guest: false, unpaid: true }))
  })
})
