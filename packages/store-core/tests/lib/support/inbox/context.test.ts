import { describe, it, expect, vi, beforeEach } from 'vitest'

const { queryOne, queryMany } = vi.hoisted(() => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne, queryMany }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/shared/customer-links', () => ({ documentUrl: vi.fn().mockResolvedValue('https://quotation.example/tok') }))
vi.mock('@/lib/payments/razorpay', () => ({ isRazorpayEnabled: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/integrations/resolve', () => ({ resolveRazorpayCreds: vi.fn().mockResolvedValue({ key_id: 'k', key_secret: 's' }) }))
vi.mock('@/lib/payments/upi/creds', () => ({
  upiAvailable: vi.fn().mockResolvedValue(true),
  resolveUpiProvider: vi.fn().mockResolvedValue({ provider: 'upg', vpa: 'shop@upi' }),
  merchantUpiVpa: vi.fn().mockResolvedValue('shop@upi'),
}))
vi.mock('@/lib/shared/messaging', () => ({ getWhatsAppProvider: vi.fn().mockResolvedValue({ name: 'twilio' }) }))

import { buildOpsContext } from '@/lib/support/inbox/context'

const session: any = { id: 's1', user_id: null, channel: 'whatsapp', contact_phone: '+919876543210', wa_audience: 'customer', wa_provider: null, wa_window_expires_at: null, ai_summary: null, created_at: '2026-12-01T00:00:00Z' }

const user = { id: 'u1', first_name: 'Asha', last_name: 'Rao', email: 'wa-919876543210@customers.invalid', phone: '+919876543210', created_at: '2026-01-01T00:00:00Z', gst_number: null, approval_status: null }

function db(opts: { orders?: any[]; matched?: boolean } = {}) {
  queryOne.mockImplementation(async (sql: string) => {
    if (sql.includes('SELECT u.id FROM users u')) return opts.matched === false ? null : { id: 'u1' }
    if (sql.includes('LEFT JOIN business_profiles')) return user
    return null
  })
  queryMany.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM orders o')) return opts.orders ?? []
    return []
  })
}

const order = (o: any) => ({ id: 'o1', order_number: 'JS-1', status: 'confirmed', payment_status: 'unpaid', total: 1000, paid: 0, created_at: '2026-11-30T00:00:00Z', invoice_number: null, items: 'Drill bit', ...o })

describe('buildOpsContext', () => {
  beforeEach(() => {
    queryOne.mockReset()
    queryMany.mockReset()
  })

  it('matches the account on the chat phone and hides a placeholder e-mail', async () => {
    db()
    const c = await buildOpsContext(session)
    expect(c.matchedBy).toBe('phone')
    expect(c.customer).toMatchObject({ id: 'u1', name: 'Asha Rao', email: null, business: false })
    expect(c.provider).toBe('twilio')
    expect(c.capabilities).toEqual({ paymentLink: true, upiQr: true, documentTemplates: false })
  })

  it('has no customer when nobody matches', async () => {
    db({ matched: false })
    const c = await buildOpsContext(session)
    expect(c.customer).toBeNull()
    expect(c.matchedBy).toBeNull()
  })

  it('uses the signed-in account when the chat has one', async () => {
    db()
    const c = await buildOpsContext({ ...session, user_id: 'u1' })
    expect(c.matchedBy).toBe('account')
  })

  it('computes what is still due on unpaid, live orders only', async () => {
    db({
      orders: [
        order({ id: 'o1', total: 1000, paid: 400 }),
        order({ id: 'o2', order_number: 'JS-2', payment_status: 'paid', total: 500, paid: 500 }),
        order({ id: 'o3', order_number: 'JS-3', status: 'cancelled', total: 700 }),
        order({ id: 'o4', order_number: 'JS-4', total: 250 }),
      ],
    })
    const c = await buildOpsContext(session)
    expect(c.orders.map(o => o.due)).toEqual([600, 0, 0, 250])
    expect(c.dues).toEqual({ total: 850, orders: 2 })
  })

  it('reports the WhatsApp window from the session', async () => {
    db()
    const open = await buildOpsContext({ ...session, wa_window_expires_at: new Date(Date.now() + 3600_000).toISOString() })
    expect(open.window.open).toBe(true)
    const closed = await buildOpsContext({ ...session, wa_window_expires_at: new Date(Date.now() - 3600_000).toISOString() })
    expect(closed.window.open).toBe(false)
  })

  it('only Meta numbers can send document templates', async () => {
    db()
    const c = await buildOpsContext({ ...session, wa_provider: 'meta' })
    expect(c.capabilities.documentTemplates).toBe(true)
  })
})
