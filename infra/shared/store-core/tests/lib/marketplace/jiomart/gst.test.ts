import { beforeEach, describe, expect, it, vi } from 'vitest'

// orders and marketplace_orders in memory, enough for the statements gst.ts sends.
const state = vi.hoisted(() => ({
  mo: new Map<string, { order_id: string; status: string }>(),
  orders: new Map<string, { invoice_number: string | null; invoice_date: string | null; admin_notes: string }>(),
}))
const client = vi.hoisted(() => ({
  query: vi.fn(async (sql: string, p: any[]) => {
    if (sql.includes('FROM marketplace_orders')) {
      const r = state.mo.get(p[1])
      return { rows: r ? [r] : [] }
    }
    if (sql.startsWith('SELECT invoice_number FROM orders')) return { rows: [{ invoice_number: state.orders.get(p[0])?.invoice_number ?? null }] }
    if (sql.startsWith('SELECT 1 FROM orders')) return { rows: [...state.orders].some(([id, o]) => o.invoice_number === p[0] && id !== p[1]) ? [{}] : [] }
    if (sql.includes('SET invoice_number')) {
      Object.assign(state.orders.get(p[0])!, { invoice_number: p[1], invoice_date: p[2] })
      return { rowCount: 1 }
    }
    if (sql.includes('admin_notes')) {
      const o = state.orders.get(p[0])!
      if (!o.admin_notes.includes(p[1])) o.admin_notes = [o.admin_notes, p[1]].filter(Boolean).join('\n')
      return { rowCount: 1 }
    }
    throw new Error(`unexpected ${sql}`)
  }),
}))
vi.mock('@/lib/shared/db', () => ({ withTransaction: vi.fn(async (fn: any) => fn(client)), query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
const issue = vi.hoisted(() => vi.fn(async (_db: unknown, orderId: string) => {
  state.orders.get(orderId)!.invoice_number = 'JS/26-27/0042'
  return { invoiceNumber: 'JS/26-27/0042', invoiceDate: '2026-12-26T10:00:00.000Z', financialYear: '26-27', sequence: 42 }
}))
vi.mock('@/lib/orders/issue-invoice', () => ({ issueOrderInvoice: issue }))

import { jiomartInvoiceFor, recordJiomartInvoice } from '@/lib/marketplace/jiomart/gst'

const order = (raw: Record<string, unknown>, id = 'K1') => ({ channel: 'jiomart' as any, externalOrderId: id, raw: { id, ...raw } })

beforeEach(() => {
  state.mo.clear()
  state.orders.clear()
  issue.mockClear()
  for (const id of ['K1', 'K2', 'K3']) {
    state.mo.set(id, { order_id: `o-${id}`, status: 'accepted' })
    state.orders.set(`o-${id}`, { invoice_number: null, invoice_date: null, admin_notes: '' })
  }
})

describe('JioMart: one invoice per order', () => {
  it('takes JioMart’s own sale invoice when the order has none', async () => {
    expect(await recordJiomartInvoice(order({ invoiceNumber: 'JIO-INV-7', invoiceType: 'sale', invoiceDate: '2026-12-20' }))).toEqual({ invoiceNumber: 'JIO-INV-7', issuer: 'jiomart' })
    expect(state.orders.get('o-K1')!.invoice_number).toBe('JIO-INV-7')
  })

  it('never numbers ours on top of theirs, and theirs never replaces ours', async () => {
    await recordJiomartInvoice(order({ invoiceNumber: 'JIO-INV-7', invoiceType: 'sale' }))
    expect(await jiomartInvoiceFor('K1')).toEqual({ number: 'JIO-INV-7', date: null })
    expect(issue).not.toHaveBeenCalled()

    expect(await jiomartInvoiceFor('K2')).toEqual({ number: 'JS/26-27/0042', date: '2026-12-26T10:00:00.000Z' })
    expect(await jiomartInvoiceFor('K2')).toEqual({ number: 'JS/26-27/0042', date: null })
    expect(issue).toHaveBeenCalledTimes(1)
    const r = await recordJiomartInvoice(order({ invoiceNumber: 'JS/26-27/0042', invoiceType: 'sale' }, 'K2'))
    expect(r).toEqual({ invoiceNumber: 'JS/26-27/0042', issuer: 'jiomart' })
    const other = await recordJiomartInvoice(order({ invoiceNumber: 'JIO-INV-8', invoiceType: 'sale' }, 'K2'))
    expect(other).toEqual({ invoiceNumber: 'JS/26-27/0042', issuer: 'store' })
    expect(state.orders.get('o-K2')!.admin_notes).toBe('JioMart shows invoice JIO-INV-8; this order keeps JS/26-27/0042, so it is counted once.')
  })

  it('does not put one invoice number on two orders', async () => {
    await recordJiomartInvoice(order({ invoiceNumber: 'JIO-INV-7', invoiceType: 'sale' }))
    expect(await recordJiomartInvoice(order({ invoiceNumber: 'JIO-INV-7', invoiceType: 'sale' }, 'K3'))).toEqual({ invoiceNumber: null, issuer: null })
    expect(state.orders.get('o-K3')!.invoice_number).toBeNull()
  })

  it('notes a JioMart credit note once and leaves the invoice as it is', async () => {
    state.orders.get('o-K1')!.invoice_number = 'JIO-INV-7'
    await recordJiomartInvoice(order({ invoiceNumber: 'JIO-CN-7', invoiceType: 'return' }))
    await recordJiomartInvoice(order({ invoiceNumber: 'JIO-CN-7', invoiceType: 'return' }))
    expect(state.orders.get('o-K1')).toMatchObject({ invoice_number: 'JIO-INV-7', admin_notes: 'JioMart credit note JIO-CN-7 for the goods that came back.' })
  })

  it('leaves other channels and cancelled orders alone', async () => {
    expect(await recordJiomartInvoice({ ...order({ invoiceNumber: 'X' }), channel: 'flipkart' })).toBeNull()
    state.mo.set('K3', { order_id: 'o-K3', status: 'cancelled' })
    expect(await jiomartInvoiceFor('K3')).toBeNull()
  })
})
