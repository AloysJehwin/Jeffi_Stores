import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn() }))

import { queryMany } from '@/lib/shared/db'
import { pickList } from '@/lib/packing/queue'

const row = (bin: string | null, sku: string) => ({ product_id: `p-${sku}`, variant_id: null, name: sku, sku, qty: 2, orders: ['ORD-1'], bin })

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
