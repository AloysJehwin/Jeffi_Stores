import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn() }))

import { queryMany } from '@/lib/shared/db'
import { packQueue, pickList } from '@/lib/packing/queue'

const row = (bin: string | null, sku: string) => ({ product_id: `p-${sku}`, variant_id: null, name: sku, sku, qty: 2, orders: ['ORD-1'], bin })

describe('packQueue', () => {
  it('marks what goes out unpaid, cash on delivery apart', async () => {
    const order = (payment_mode: string, payment_status: string | null) => ({ id: `${payment_mode} ${payment_status}`, payment_mode, payment_status, lines: 1, units: '1', age_min: '5' })
    vi.mocked(queryMany).mockResolvedValue([
      order('manual', 'unpaid'),
      order('credit', null),
      order('cod', 'cod_pending'),
      order('cod', 'unpaid'),
      order('cod', 'cod_collected'),
      order('razorpay', 'paid'),
      order('bank_transfer', 'paid'),
    ])
    const marks = (await packQueue('w1')).map(r => [r.id, r.unpaid ? 'unpaid' : r.isCod ? 'cod' : ''])
    expect(marks).toEqual([
      ['manual unpaid', 'unpaid'],
      ['credit null', 'unpaid'],
      ['cod cod_pending', 'cod'],
      ['cod unpaid', 'cod'],
      ['cod cod_collected', ''],
      ['razorpay paid', ''],
      ['bank_transfer paid', ''],
    ])
  })
})

describe('pickList', () => {
  it('groups the units by bin in walk order, those without one last', async () => {
    vi.mocked(queryMany).mockResolvedValue([row(null, 'x'), row('B-02', 'y'), row('A-01', 'z'), row('B-02', 'w')])
    const bins = await pickList('w1')
    expect(bins.map(b => [b.bin, b.items.map(i => i.sku)])).toEqual([
      ['A-01', ['z']],
      ['B-02', ['y', 'w']],
      ['', ['x']],
    ])
  })

  it('names the bin a deducted order was taken from before the fullest one', async () => {
    vi.mocked(queryMany).mockResolvedValue([])
    await pickList('w1')
    const sql = String(vi.mocked(queryMany).mock.lastCall![0])
    const log = sql.indexOf('FROM shelf_stock_transactions t')
    expect(log).toBeGreaterThan(-1)
    expect(sql.indexOf('FROM shelf_stock ss')).toBeGreaterThan(log)
  })
})
