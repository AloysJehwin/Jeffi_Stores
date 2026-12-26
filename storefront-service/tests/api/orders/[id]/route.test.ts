import { describe, it, expect, vi, beforeEach } from 'vitest'
// No store language to lay over content: rows come back as stored, without the locale lookup touching the db mock.
vi.mock('@/lib/i18n/content/overlay', async importOriginal => ({ ...(await importOriginal<object>()), contentLocaleForRequest: async () => null }))

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', async () => {
  const { NextResponse } = await import('next/server')
  const { hasScope } = await vi.importActual<typeof import('@/lib/auth/scopes')>('@/lib/auth/scopes')
  const authenticateAdmin = vi.fn()
  return {
    authenticateAnyUser: vi.fn(),
    authenticateAdmin,
    requireAdminScope: async (_req: unknown, scope: string | null) => {
      const admin = await authenticateAdmin()
      if (!admin) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
      if (scope && !hasScope(admin.role, admin.scopes, scope)) {
        return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 })
      }
      return admin
    },
  }
})
// Jeffi Stores goes through its own plan like any store; the route asks the plan gate for returns.
vi.mock('@/lib/auth/plan-gate', () => ({ currentTenantPlanGate: vi.fn(async () => ({ allowed: true, plan: 'enterprise', upgradeRequired: null })) }))
vi.mock('@/lib/email', () => ({
  sendOrderStatusUpdate: vi.fn().mockResolvedValue(undefined),
  sendPaymentStatusUpdate: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/documents/invoice', () => ({
  generateOrderInvoice: vi.fn().mockResolvedValue(Buffer.from('inv')),
  assignInvoiceNumber: vi.fn().mockResolvedValue('JS/26-27/999'),
}))
vi.mock('@/lib/shipping/delhivery', () => ({
  cancelDelhiveryShipment: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/payments/razorpay', () => ({
  getCentralRazorpay: vi.fn(),
  isRazorpayEnabled: vi.fn().mockReturnValue(false),
}))
vi.mock('@/lib/orders/inventory-deduct', () => ({
  deductOrderStock: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/orders/order-stock', () => ({
  restoreOrderStock: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/shared/notify', async importOriginal => ({ ...(await importOriginal<object>()), notifyOrderShipped: vi.fn(async () => {}) }))
vi.mock('@/lib/shared/activity', () => ({
  logActivity: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/shared/auto-tasks', () => ({
  createAutoTask: vi.fn().mockResolvedValue(undefined),
  completeAutoTask: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/shared/marketing', () => ({
  attributeConversion: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/catalog/site-controls', () => ({
  getFeatureFlags: vi.fn().mockResolvedValue({ inventoryValidationEnabled: true }),
}))
vi.mock('@/lib/vault/links', () => ({
  vaultLibraryUrl: vi.fn(async () => 'https://vault.x/library'),
  vaultItemUrl: vi.fn(async (id: string) => `https://vault.x/item/${id}`),
}))
vi.mock('@/lib/shared/validate', async importOriginal => {
  const actual = await importOriginal<typeof import('@/lib/shared/validate')>()
  return { ...actual }
})

import { GET, PATCH, DELETE } from '@storefront/app/api/(public)/orders/[id]/route'
import * as db from '@/lib/shared/db'
import * as jwt from '@/lib/auth/jwt'
import * as inventoryDeduct from '@/lib/orders/inventory-deduct'
import { invalidateStoreRegionCache } from '@/lib/region/store-region-server'
import { notifyOrderShipped } from '@/lib/shared/notify'

const PARAMS = { params: Promise.resolve({ id: 'order-1' }) }
const USER = { userId: 'user-1', isBusiness: false }
const BIZ_USER = { userId: 'biz-1', isBusiness: true }
const ADMIN = { adminId: 'admin-1', username: 'root', role: 'super_admin', scopes: ['orders:write'] }

function makeReq(method: string, body?: any, headers: Record<string, string> = {}) {
  const init: any = {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
  }
  if (body !== undefined) init.body = JSON.stringify(body)
  return new Request('http://localhost/api/orders/order-1', init)
}

const BASE_ORDER: any = {
  id: 'order-1',
  order_number: 'ORD-1',
  status: 'pending',
  payment_status: 'unpaid',
  total_amount: '500',
  invoice_number: null,
  created_at: '2024-01-01',
  updated_at: '2024-01-01',
  notes: null,
  order_type: 'cart',
  user_id: 'user-1',
  subtotal: '500',
  tax_amount: '50',
  discount_amount: '0',
  business_discount_amount: '0',
  shipping_amount: '0',
  payment_mode: 'manual',
  shipping_address: null,
  estimated_delivery_date: null,
  delivered_at: null,
  original_order_id: null,
  original_order_number: null,
  view_token: null,
  razorpay_qr_image_url: null,
  tracking_url: null,
  awb_number: null,
}

describe('GET /api/orders/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 when unauthenticated', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(null)
    const res = await GET(makeReq('GET') as any, PARAMS)
    expect(res.status).toBe(401)
  })

  it('returns 404 when order not found for regular user', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(null)
    const res = await GET(makeReq('GET') as any, PARAMS)
    expect(res.status).toBe(404)
  })

  it('returns 200 for a regular user order with items', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(BASE_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([
      {
        id: 'item-1',
        product_id: 'p1',
        product_name: 'P',
        product_sku: 'SKU',
        variant_name: null,
        quantity: '1',
        unit_price: '500',
        total_price: '500',
        buy_mode: 'unit',
        buy_unit: null,
        products: { slug: 'p', extra_delivery_days: 0 },
        return_allowed: true,
        return_window_days: '7',
        replacement_allowed: true,
        replacement_window_days: '7',
      },
    ])

    const res = await GET(makeReq('GET') as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.order.id).toBe('order-1')
    expect(body.order.items).toHaveLength(1)
    expect(body.order.items[0].returnAllowed).toBe(true)
  })

  it('gives a shopper of a store in Europe 14 days to return, a business buyer the store’s own', async () => {
    const line = { id: 'item-1', product_id: 'p1', product_name: 'P', quantity: '1', unit_price: '500', total_price: '500', products: { slug: 'p' } }
    const daysFor = async (country: string, user: object) => {
      invalidateStoreRegionCache()
      vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(user as any)
      if (user === BIZ_USER) vi.mocked(db.queryOne).mockResolvedValueOnce({ email: 'b@x.test', phone: null })
      vi.mocked(db.queryOne).mockResolvedValueOnce(BASE_ORDER)
      vi.mocked(db.queryMany).mockImplementation(async (sql: string) => (/FROM order_items oi/.test(sql) ? [line] : /site_settings/.test(sql) ? [{ key: 'store_country', value: country }] : []) as any)
      const { order } = await (await GET(makeReq('GET') as any, PARAMS)).json()
      invalidateStoreRegionCache()
      vi.mocked(db.queryMany).mockReset()
      return order.items[0].returnWindowDays
    }
    expect([await daysFor('DE', USER), await daysFor('DE', BIZ_USER), await daysFor('IN', USER)]).toEqual([14, 7, 7])
  })

  it("shows an order made from a quotation with its goods' GST in the subtotal, also one saved before the subtotal held it", async () => {
    const line = { id: 'item-1', product_id: 'p1', product_name: 'P', quantity: '2', unit_price: '118', total_price: '236', products: { slug: 'p' } }
    const subtotalOf = async (order: object) => {
      vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
      vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE_ORDER, ...order })
      vi.mocked(db.queryMany).mockResolvedValueOnce([line])
      return (await (await GET(makeReq('GET') as any, PARAMS)).json()).order.subtotal
    }
    const quoted = { source: 'business', tax_amount: '36.00', total_amount: '236.00' }
    expect(await subtotalOf({ ...quoted, subtotal: '200.00' })).toBe(236)
    expect(await subtotalOf({ ...quoted, subtotal: '236.00' })).toBe(236)
    // A delivery charge that happens to match the GST, and a sales tax abroad that comes on top, keep their subtotal.
    expect(await subtotalOf({ source: 'online', subtotal: '200.00', tax_amount: '36.00', shipping_amount: '36.00', total_amount: '236.00' })).toBe(200)
    expect(await subtotalOf({ ...quoted, subtotal: '200.00', tax_amount: '14.50', total_amount: '214.50', prices_include_tax: false, tax_lines: [{ rate: 7.25 }] })).toBe(200)
  })

  it('exposes vault links and blocks returns for digital lines', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE_ORDER, status: 'granted' })
    vi.mocked(db.queryMany).mockResolvedValueOnce([
      {
        id: 'item-1',
        product_id: 'p1',
        product_name: 'Ebook',
        quantity: '1',
        unit_price: '500',
        total_price: '500',
        is_digital: true,
        entitlement_status: 'active',
        access_revoked_at: null,
        products: { slug: 'ebook' },
        return_allowed: true,
        return_window_days: '7',
        replacement_allowed: true,
        replacement_window_days: '7',
      },
    ])
    const body = await (await GET(makeReq('GET') as any, PARAMS)).json()
    expect(body.order.isAllDigital).toBe(true)
    expect(body.order.vaultUrl).toBe('https://vault.x/library')
    expect(body.order.items[0]).toMatchObject({
      isDigital: true,
      accessGranted: true,
      vaultUrl: 'https://vault.x/item/p1',
      returnAllowed: false,
      replacementAllowed: false,
    })
  })

  it('takes business branch when x-auth-portal=business header set', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue({ userId: 'biz-1', isBusiness: false } as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ email: 'biz@x.com', phone: '9999' }) // biz user lookup
      .mockResolvedValueOnce({ ...BASE_ORDER, id: 'order-1' }) // biz order query
    vi.mocked(db.queryMany).mockResolvedValueOnce([])
    const res = await GET(makeReq('GET', undefined, { 'x-auth-portal': 'business' }) as any, PARAMS)
    expect(res.status).toBe(200)
  })

  it('takes business branch when isBusiness flag is true', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(BIZ_USER as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({ email: 'a@b.com', phone: null }) // bizUser lookup with null phone
      .mockResolvedValueOnce(BASE_ORDER)
    vi.mocked(db.queryMany).mockResolvedValueOnce([])
    const res = await GET(makeReq('GET') as any, PARAMS)
    expect(res.status).toBe(200)
  })

  it('hands the card a change waiting on an order not paid yet as unpaid, with the total before it', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    const change = { id: 'adj-1', status: 'pending_customer', settlement_type: 'none', net_diff: '-250', old_total: '500.00', new_total: '250.00', razorpay_order_id: null, lines: [] }
    const open = async (order: any) => {
      // The order, no variant change, the change.
      vi.mocked(db.queryOne).mockResolvedValueOnce(order).mockResolvedValueOnce(null).mockResolvedValueOnce({ ...change })
      vi.mocked(db.queryMany).mockResolvedValueOnce([])
      return (await (await GET(makeReq('GET') as any, PARAMS)).json()).order.pendingAdjustment
    }
    expect(await open(BASE_ORDER)).toMatchObject({ old_total: '500.00', new_total: '250.00', unpaid: true })
    expect((await open({ ...BASE_ORDER, payment_status: 'paid' })).unpaid).toBe(false)
  })

  it('handles Date object estimated_delivery_date', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      estimated_delivery_date: new Date('2024-03-15T00:00:00Z'),
    })
    vi.mocked(db.queryMany).mockResolvedValueOnce([])
    const res = await GET(makeReq('GET') as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.order.estimatedDeliveryDate).toBeTruthy()
  })

  it('handles string estimated_delivery_date', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockResolvedValue(USER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      estimated_delivery_date: '2024-03-15T00:00:00Z',
    })
    vi.mocked(db.queryMany).mockResolvedValueOnce([])
    const res = await GET(makeReq('GET') as any, PARAMS)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.order.estimatedDeliveryDate).toBe('2024-03-15')
  })

  it('returns 500 on unexpected error', async () => {
    vi.mocked(jwt.authenticateAnyUser).mockRejectedValue(new Error('boom'))
    const res = await GET(makeReq('GET') as any, PARAMS)
    expect(res.status).toBe(500)
  })
})

describe('PATCH /api/orders/[id]', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 when not admin', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(null)
    const res = await PATCH(makeReq('PATCH', {}) as any, PARAMS)
    expect(res.status).toBe(401)
  })

  it('returns 403 when the admin lacks orders:write', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue({ ...ADMIN, role: 'viewer', scopes: ['orders:read'] } as any)
    const res = await PATCH(makeReq('PATCH', { status: 'confirmed' }) as any, PARAMS)
    expect(res.status).toBe(403)
  })

  const PACKER = { ...ADMIN, role: 'viewer', scopes: ['packing:write'] }

  it('lets a packer (packing:write) move an order to processing or shipped', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(PACKER as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(null)
    const res = await PATCH(makeReq('PATCH', { status: 'processing' }) as any, PARAMS)
    expect(res.status).toBe(404)
    vi.mocked(db.queryOne).mockResolvedValueOnce(null)
    const res2 = await PATCH(makeReq('PATCH', { status: 'shipped' }) as any, PARAMS)
    expect(res2.status).toBe(404)
  })

  it('refuses a packer any other move, a payment change or an override', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(PACKER as any)
    for (const body of [
      { status: 'cancelled' },
      { status: 'processing', payment_status: 'paid' },
      { status: 'processing', override: true, override_reason: 'because of reasons' },
      { payment_status: 'paid' },
    ]) {
      const res = await PATCH(makeReq('PATCH', body) as any, PARAMS)
      expect(res.status).toBe(403)
    }
  })

  it('returns 404 when order missing', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce(null)
    const res = await PATCH(makeReq('PATCH', { status: 'confirmed' }) as any, PARAMS)
    expect(res.status).toBe(404)
  })

  it('rejects modification of terminal orders', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      status: 'cancelled',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    const res = await PATCH(makeReq('PATCH', { status: 'confirmed' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/cannot be modified/i)
  })

  it('lets an order whose return or cancellation was refused take its payment; a refused cancellation goes on to processing only', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as any)
    for (const status of ['return_rejected', 'cancel_rejected']) {
      vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE_ORDER, status, payment_status: 'unpaid', users: { email: 'a@b.com', first_name: 'A', last_name: 'B' } })
      const res = await PATCH(makeReq('PATCH', { status, payment_status: 'paid' }) as any, PARAMS)
      expect(res.status).toBe(200)
    }
    vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE_ORDER, status: 'cancel_rejected', users: { email: 'a@b.com', first_name: 'A', last_name: 'B' } })
    const res = await PATCH(makeReq('PATCH', { status: 'shipped' }) as any, PARAMS)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe("Cannot transition order from 'cancel_rejected' to 'shipped'")
  })

  it('rejects invalid status transition', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      status: 'pending',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    const res = await PATCH(makeReq('PATCH', { status: 'delivered' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/cannot transition/i)
  })

  it('rejects invalid payment_status value', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    const res = await PATCH(makeReq('PATCH', { payment_status: 'garbage' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/invalid payment/i)
  })

  it('rejects revert from paid to pending', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      status: 'confirmed',
      payment_status: 'paid',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    const res = await PATCH(makeReq('PATCH', { payment_status: 'pending' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/paid orders cannot revert/i)
  })

  it('rejects processing when stock is insufficient', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...BASE_ORDER,
        status: 'confirmed',
        users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
      })
      .mockResolvedValueOnce(null) // pending address change
    vi.mocked(db.queryMany).mockResolvedValueOnce([
      {
        product_id: 'p1',
        variant_id: null,
        sub_variant_id: null,
        quantity: '10',
        base_qty: '10',
        buy_unit: null,
        product_name: 'P',
        variant_name: null,
        inventory_quantity: 3,
      },
    ])

    const res = await PATCH(makeReq('PATCH', { status: 'processing' }) as any, PARAMS)
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/insufficient stock/i)
  })

  it('processes shipped status update (adds shipped_at)', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      status: 'processing',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as any)
    const res = await PATCH(makeReq('PATCH', { status: 'shipped' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const called = (vi.mocked(db.query).mock.calls[0]?.[0] || '') as string
    expect(called).toMatch(/shipped_at/i)
  })

  it('names Delhivery in the shipped notice in India only, when staff named no courier', async () => {
    const courierIn = async (country: string) => {
      invalidateStoreRegionCache()
      vi.mocked(notifyOrderShipped).mockClear()
      vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
      vi.mocked(db.queryOne).mockResolvedValueOnce({ ...BASE_ORDER, status: 'processing', users: { email: 'a@b.com', first_name: 'A', last_name: 'B' } })
      vi.mocked(db.queryMany).mockImplementation(async (sql: string) => (/site_settings/.test(sql) ? [{ key: 'store_country', value: country }] : []) as any)
      vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as any)
      await PATCH(makeReq('PATCH', { status: 'shipped' }) as any, PARAMS)
      await vi.waitFor(() => expect(notifyOrderShipped).toHaveBeenCalled())
      invalidateStoreRegionCache()
      vi.mocked(db.queryMany).mockReset()
      return vi.mocked(notifyOrderShipped).mock.calls[0][2]
    }
    expect([await courierIn('IN'), await courierIn('DE')]).toEqual(['Delhivery', null])
  })

  it('processes delivered status (sets delivered_at)', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      status: 'out_for_delivery',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as any)
    const res = await PATCH(makeReq('PATCH', { status: 'delivered' }) as any, PARAMS)
    expect(res.status).toBe(200)
    const called = (vi.mocked(db.query).mock.calls[0]?.[0] || '') as string
    expect(called).toMatch(/delivered_at/)
  })

  it('treats granted as terminal for fulfilment transitions', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      status: 'granted',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    const res = await PATCH(makeReq('PATCH', { status: 'return_requested' }) as any, PARAMS)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/cannot transition/i)
  })

  it('does not allow moving a processing order to granted without an override', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      status: 'processing',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    const res = await PATCH(makeReq('PATCH', { status: 'granted' }) as any, PARAMS)
    expect(res.status).toBe(400)
  })

  it('does NOT auto-refund or create a refund task when cancelling a paid order', async () => {
    const { createAutoTask } = await import('@/lib/shared/auto-tasks')
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      status: 'confirmed',
      payment_status: 'paid',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as any)

    const res = await PATCH(makeReq('PATCH', { status: 'cancelled' }) as any, PARAMS)
    expect(res.status).toBe(200)
    // Allow any fire-and-forget side-effects to settle
    await new Promise(r => setTimeout(r, 10))
    // Refunding is now an explicit admin step via /api/orders/[id]/refund —
    // cancel must NOT create a process_refund task nor flip payment_status.
    expect(vi.mocked(createAutoTask).mock.calls.some(c => (c[0] as any)?.sourceKind === 'process_refund')).toBe(false)
    const sqls = vi.mocked(db.query).mock.calls.map(c => c[0] as string)
    expect(sqls.some(s => /UPDATE orders SET payment_status = 'refunded'/.test(s))).toBe(false)
  })

  it('handles failed payment_status (creates contact_failed_payment task)', async () => {
    const { createAutoTask } = await import('@/lib/shared/auto-tasks')
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as any)

    const res = await PATCH(makeReq('PATCH', { payment_status: 'failed' }) as any, PARAMS)
    expect(res.status).toBe(200)
    await new Promise(r => setTimeout(r, 10))
    expect(vi.mocked(createAutoTask).mock.calls.some(c => (c[0] as any)?.sourceKind === 'contact_failed_payment')).toBe(
      true
    )
  })

  it('completes process_refund auto-task when payment_status → refunded', async () => {
    const { completeAutoTask } = await import('@/lib/shared/auto-tasks')
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne).mockResolvedValueOnce({
      ...BASE_ORDER,
      payment_status: 'paid',
      users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
    })
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as any)

    const res = await PATCH(makeReq('PATCH', { payment_status: 'refunded' }) as any, PARAMS)
    expect(res.status).toBe(200)
    await new Promise(r => setTimeout(r, 10))
    expect(vi.mocked(completeAutoTask).mock.calls.some(c => c[0] === 'process_refund')).toBe(true)
  })

  it('delegates deduction to the shared helper on transition to processing', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    vi.mocked(db.queryOne)
      .mockResolvedValueOnce({
        ...BASE_ORDER,
        status: 'confirmed',
        users: { email: 'a@b.com', first_name: 'A', last_name: 'B' },
      })
      .mockResolvedValueOnce(null) // pending address change
    vi.mocked(db.queryMany).mockResolvedValueOnce([
      {
        product_id: 'p1',
        variant_id: null,
        sub_variant_id: null,
        quantity: '2',
        base_qty: '2',
        buy_unit: null,
        product_name: 'P',
        variant_name: null,
        inventory_quantity: 100,
      },
    ])
    vi.mocked(db.query).mockResolvedValue({ rows: [], rowCount: 0 } as any)
    vi.mocked(db.withTransaction).mockImplementation(async (fn: any) =>
      fn({ query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }) } as any)
    )

    const batch_assignments = [
      {
        order_item_id: '22222222-2222-4222-8222-222222222222',
        batch_id: '11111111-1111-4111-8111-111111111111',
        qty: 2,
      },
    ]
    const serial_assignments = [{ order_item_id: '22222222-2222-4222-8222-222222222222', serial_number: 'SN-1' }]
    const res = await PATCH(
      makeReq('PATCH', { status: 'processing', batch_assignments, serial_assignments }) as any,
      PARAMS
    )
    expect(res.status).toBe(200)
    expect(vi.mocked(db.withTransaction)).toHaveBeenCalled()
    // Deduction is delegated to the shared helper (one -1 ledger row per serial,
    // no double-deduct); picker assignments are forwarded verbatim.
    expect(vi.mocked(inventoryDeduct.deductOrderStock)).toHaveBeenCalledWith(
      'order-1',
      expect.objectContaining({
        batchAssignments: batch_assignments,
        serialAssignments: serial_assignments,
        requireSerialAssignments: true,
      }),
      expect.anything()
    )
  })

  it('returns 500 on unexpected error', async () => {
    vi.mocked(jwt.authenticateAdmin).mockRejectedValue(new Error('boom'))
    const res = await PATCH(makeReq('PATCH', { status: 'confirmed' }) as any, PARAMS)
    expect(res.status).toBe(500)
  })

  it('rejects malformed body via zod (bad uuid in batch_assignments)', async () => {
    vi.mocked(jwt.authenticateAdmin).mockResolvedValue(ADMIN as any)
    // parseBody fails schema before any order lookup
    const res = await PATCH(
      makeReq('PATCH', {
        status: 'processing',
        batch_assignments: [{ order_item_id: 'not-a-uuid', batch_id: 'nope', qty: 1 }],
      }) as any,
      PARAMS
    )
    expect(res.status).toBe(400)
  })
})
