import { describe, it, expect, vi, beforeEach } from 'vitest'

// One fake order row, so a second event sees what the first one wrote.
const s = vi.hoisted(() => ({
  mo: { id: 'mo1', order_id: 'o1', status: 'packed' },
  invoice: null as string | null,
  notes: '',
  sql: [] as string[],
}))
const client = {
  query: vi.fn(async (sql: string, params: unknown[] = []) => {
    s.sql.push(sql)
    if (sql.includes('FROM marketplace_orders')) return { rows: [s.mo] }
    if (sql.includes('SELECT invoice_number FROM orders')) return { rows: [{ invoice_number: s.invoice }] }
    if (sql.includes('admin_notes = concat_ws')) {
      const note = String(params[1])
      if (s.notes.includes(note)) return { rows: [], rowCount: 0 }
      s.notes += note
      return { rows: [], rowCount: 1 }
    }
    if (sql.includes('SET invoice_number')) s.invoice = String(params[1])
    return { rows: [] }
  }),
}
const notify = vi.hoisted(() => vi.fn())
vi.mock('@/lib/shared/db', () => ({ withTransaction: (fn: (c: unknown) => unknown) => fn(client) }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: notify }))

import { flagAjioCreditNote, recordPurchaseOrder } from '@/lib/marketplace/purchase-order'

const po = { number: 'PO-42', date: '2026-11-07T00:00:00.000Z', amount: 980.5, buyerGstin: '27AABCR1718E1ZL', buyerName: 'Reliance Retail Ltd' }
const outcome = { marketplaceOrderId: 'mo1', orderId: 'o1', orderNumber: 'AJI-1', created: false, applied: true, status: 'cancelled' as const, stock: 'restore' as const, stockState: 'restored' as const }

beforeEach(() => {
  vi.clearAllMocks()
  s.mo = { id: 'mo1', order_id: 'o1', status: 'packed' }
  s.invoice = null
  s.notes = ''
  s.sql = []
})

describe('recordPurchaseOrder', () => {
  it('stores the PO and never numbers an invoice of ours', async () => {
    expect(await recordPurchaseOrder({ channel: 'ajio', externalOrderId: 'FN-555', po })).toEqual({ invoiceNumber: null })
    expect(s.sql.some(q => q.includes('po_number'))).toBe(true)
    expect(s.sql.some(q => q.includes('buyer_gstin'))).toBe(true)
    expect(s.sql.some(q => q.includes('SET invoice_number'))).toBe(false)
  })

  it("puts AJIO's invoice number on the order once", async () => {
    const order = { channel: 'ajio' as const, externalOrderId: 'FN-555', po, raw: { supplierInvoiceNumber: 'AJ/26/0007' } }
    expect(await recordPurchaseOrder(order)).toEqual({ invoiceNumber: 'AJ/26/0007' })
    expect(await recordPurchaseOrder(order)).toEqual({ invoiceNumber: 'AJ/26/0007' })
    expect(s.sql.filter(q => q.includes('SET invoice_number'))).toHaveLength(1)
  })

  it('stores the PO but nothing else for a cancelled order', async () => {
    s.mo.status = 'cancelled'
    expect(await recordPurchaseOrder({ channel: 'ajio', externalOrderId: 'FN-555', po })).toBeNull()
    expect(s.sql.some(q => q.includes('po_number'))).toBe(true)
    expect(s.sql.some(q => q.includes('buyer_gstin'))).toBe(false)
  })

  it('ignores Myntra and orders with neither a PO nor an invoice number', async () => {
    expect(await recordPurchaseOrder({ channel: 'myntra', externalOrderId: 'MR-1', po })).toBeNull()
    expect(await recordPurchaseOrder({ channel: 'ajio', externalOrderId: 'FN-1', po: null })).toBeNull()
    expect(client.query).not.toHaveBeenCalled()
  })
})

describe('flagAjioCreditNote', () => {
  it('asks for a credit note once when an invoiced order is cancelled', async () => {
    s.invoice = 'AJ/26/0007'
    await flagAjioCreditNote({ channel: 'ajio', lines: [] }, outcome)
    await flagAjioCreditNote({ channel: 'ajio', lines: [] }, outcome)
    expect(notify).toHaveBeenCalledTimes(1)
    expect(s.notes).toContain('AJIO cancelled this order after invoice AJ/26/0007')
  })

  it('asks for the same credit note when an invoiced JioMart order is returned', async () => {
    s.invoice = 'JS/26-27/0042'
    await flagAjioCreditNote({ channel: 'jiomart', lines: [] }, { ...outcome, status: 'returned' })
    expect(notify).toHaveBeenCalledTimes(1)
    expect(s.notes).toContain('JioMart (Reliance) reported a return on this order after invoice JS/26-27/0042')
  })

  it('says nothing for an order without an invoice', async () => {
    await flagAjioCreditNote({ channel: 'ajio', lines: [] }, outcome)
    expect(notify).not.toHaveBeenCalled()
  })
})
