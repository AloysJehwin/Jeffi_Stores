import { describe, it, expect, vi, beforeEach } from 'vitest'

const shared = vi.hoisted(() => ({ callInternalApi: vi.fn() }))
vi.mock('@/lib/admin-agent/actions/shared', () => shared)
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/activity', () => ({ logActivity: vi.fn() }))
vi.mock('@/lib/orders/placement', () => ({ stockFollowsInventory: vi.fn(async () => false) }))
vi.mock('@/lib/catalog/product-attribute-filters', () => ({ buildAttributeFilterClauses: () => ({ conditions: [], params: [] }) }))
vi.mock('@/lib/catalog/search', () => ({ buildProductSearchClause: () => ({ clause: 'TRUE', params: [] }) }))

import { bulkUpdateProducts, rollbackBulkUpdate } from '@/lib/admin-agent/actions/controls'
import { bulkCustomerAction } from '@/lib/admin-agent/actions/customers'
import { markOrderShipped, refundOrder } from '@/lib/admin-agent/actions/orders'
import { TOOL_SCOPES } from '@/lib/admin-agent/permissions'

const act = (kind: string, payload: unknown) => ({ id: 'a1', admin_id: 'ad1', conversation_id: 'c1', kind, payload }) as any
const P1 = '11111111-1111-4111-8111-111111111111'

beforeEach(() => vi.clearAllMocks())

describe('bulkUpdateProducts with the extra operations', () => {
  it('sends a stock sync through the Controls endpoint, so it is logged and can be rolled back', async () => {
    shared.callInternalApi.mockResolvedValueOnce({ ok: true, status: 200, data: { success: true, log_id: 'log-1', status: 'queued', total: 1 } })
    const value = { enabled: true, products: 'computed', variants: 'computed', subs: 'computed' }
    const r = await bulkUpdateProducts(act('bulk_update_products', { operation: 'set_stock_sync', value, productIds: [P1], inheritToVariants: true }), 'cookie')
    expect(shared.callInternalApi).toHaveBeenCalledWith('cookie', 'POST', '/api/admin/controls', {
      operation: 'set_stock_sync',
      value,
      product_ids: [P1],
      inherit_to_variants: true,
    })
    expect(r.error).toBeNull()
    expect(r.result).toMatchObject({ logId: 'log-1', status: 'queued', productCount: 1, href: '/admin/controls' })
    expect(r.result.summary).toBe('set_stock_sync started on 1 product. It runs in the background; Controls → History shows its progress and can roll it back.')
  })

  it('passes the refusal of a busy Controls on', async () => {
    shared.callInternalApi.mockResolvedValueOnce({ ok: false, status: 409, data: { error: 'Another Controls change is still running.', code: 'busy' } })
    const r = await bulkUpdateProducts(act('bulk_update_products', { operation: 'set_moq', value: '2', productIds: [P1] }), 'c')
    expect(r.error).toBe('Another Controls change is still running.')
  })

  it('lets a clearable field be cleared with a blank value, but not a plain one', async () => {
    shared.callInternalApi.mockResolvedValue({ ok: true, status: 200, data: { updated: 1, log_id: 'l' } })
    expect((await bulkUpdateProducts(act('bulk_update_products', { operation: 'set_moq', value: '', productIds: [P1] }), 'c')).error).toBeNull()
    expect((await bulkUpdateProducts(act('bulk_update_products', { operation: 'set_grade', value: '', productIds: [P1] }), 'c')).error).toBe('value missing')
  })

  it('still refuses an unknown operation', async () => {
    const r = await bulkUpdateProducts(act('bulk_update_products', { operation: 'drop_table', value: 'x', productIds: [P1] }), 'c')
    expect(r.error).toBe('Unsupported Controls operation')
  })
})

describe('rollbackBulkUpdate', () => {
  const LOG = '22222222-2222-4222-8222-222222222222'

  it('starts the rollback through the Controls endpoint and points to History', async () => {
    shared.callInternalApi.mockResolvedValueOnce({ ok: true, status: 200, data: { success: true, log_id: 'r-1', rollback_of: LOG, status: 'queued', total: 3 } })
    const r = await rollbackBulkUpdate(act('rollback_bulk_update', { logId: LOG, operationLabel: 'Set Discount %', valueLabel: '10%', productCount: 3 }), 'cookie')
    expect(shared.callInternalApi).toHaveBeenCalledWith('cookie', 'POST', '/api/admin/controls/rollback', { log_id: LOG })
    expect(r.result).toMatchObject({ logId: LOG, rollbackLogId: 'r-1', status: 'queued', href: '/admin/controls' })
    expect(r.result.summary).toBe('Rollback of "Set Discount %: 10%" started. It runs in the background; Controls → History shows its progress.')
  })

  it('refuses a bad log id and a rollback too big for the assistant', async () => {
    expect((await rollbackBulkUpdate(act('rollback_bulk_update', { logId: 'x' }), 'c')).error).toBe('logId missing')
    expect((await rollbackBulkUpdate(act('rollback_bulk_update', { logId: LOG, productCount: 500 }), 'c')).error).toMatch(/^More than 200 products/)
    expect(shared.callInternalApi).not.toHaveBeenCalled()
  })
})

describe('bulkCustomerAction', () => {
  it('posts to the customers list bulk endpoint', async () => {
    shared.callInternalApi.mockResolvedValueOnce({ ok: true, status: 200, data: { success: true, updated: 2 } })
    const r = await bulkCustomerAction(act('bulk_customer_action', { action: 'add_tag', label: 'Add tag "vip"', ids: ['a', 'b'], tag: 'vip' }), 'cookie')
    expect(shared.callInternalApi).toHaveBeenCalledWith('cookie', 'POST', '/api/admin/customers/bulk', { ids: ['a', 'b'], action: 'add_tag', tag: 'vip', reason: undefined })
    expect(r.result).toMatchObject({ updated: 2 })
  })

  it('passes the endpoint error back and refuses bad payloads', async () => {
    shared.callInternalApi.mockResolvedValueOnce({ ok: false, status: 403, data: { error: 'Forbidden' } })
    expect((await bulkCustomerAction(act('bulk_customer_action', { action: 'flag', ids: ['a'] }), 'c')).error).toBe('Forbidden')
    expect((await bulkCustomerAction(act('bulk_customer_action', { action: 'erase', ids: ['a'] }), 'c')).error).toBe('Unsupported customer action')
    expect((await bulkCustomerAction(act('bulk_customer_action', { action: 'flag', ids: [] }), 'c')).error).toBe('Invalid customer list')
  })

  it('needs customers:write, for the tool and for the approved action', () => {
    expect(TOOL_SCOPES.propose_bulk_customer_action).toBe('customers:write')
  })
})

describe('order actions of a store outside India', () => {
  beforeEach(() => void shared.callInternalApi.mockResolvedValue({ ok: true, status: 200, data: {} }))

  it("saves the store's own carrier as the order page does, then the status", async () => {
    const trackingUrl = 'https://carrier.test/0034'
    const r = await markOrderShipped(act('mark_order_shipped', { orderId: 'o1', awbNumber: '0034', carrier: 'DHL Paket', trackingUrl }), 'c')
    expect(shared.callInternalApi.mock.calls.map(call => call.slice(1))).toEqual([
      ['PUT', '/api/admin/orders/o1/manual-tracking', { carrier: 'DHL Paket', trackingNumber: '0034', trackingUrl }],
      ['PATCH', '/api/orders/o1', { status: 'shipped' }],
    ])
    expect(r.result).toMatchObject({ status: 'shipped', carrier: 'DHL Paket', tracking_number: '0034' })
  })

  it("asks for a refund through the store's own gateway, not to record one", async () => {
    await refundOrder(act('refund_order', { orderId: 'o1', method: 'stripe', amount: 5, reason: 'Broken' }), 'c')
    expect(shared.callInternalApi).toHaveBeenCalledWith('c', 'POST', '/api/orders/o1/refund', { reason: 'Broken' })
  })
})
