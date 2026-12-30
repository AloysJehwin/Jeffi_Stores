import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn(async () => ({ isIndia: false })) }))

import { queryMany } from '@/lib/shared/db'
import { getChangeLog } from '@/lib/admin/change-log'
import { showValue } from '@/lib/admin/change-log-format'

// One save of an order change: the totals put the tax to zero, then the tax is worked out again. The trigger's rows share
// the transaction's time, so either may come first.
const AT = new Date('2026-12-26T10:00:00Z')
const row = (id: string, diff: Record<string, { from: unknown; to: unknown }>) => ({
  id, admin_id: 'a1', action: 'update', entity_type: 'orders', entity_id: 'o1', summary: 'Order updated', diff,
  metadata: { auto: true }, ip: null, created_at: AT, at_raw: '2026-12-26 10:00:00+00', admin_name: 'Staff', customer_name: null,
})
const zeroed = row('00000000-0000-4000-8000-000000000001', { tax_amount: { from: 248.49, to: 0 }, total_amount: { from: 2442.9, to: 1889.7 } })
const retaxed = row('00000000-0000-4000-8000-000000000002', { tax_amount: { from: 0, to: 214.73 }, notes: { from: '', to: null } })

async function changes(rows: unknown[]) {
  vi.mocked(queryMany).mockResolvedValueOnce(rows as never)
  const { items } = await getChangeLog('order', 'o1')
  return items.flatMap(i => i.parts.flatMap(p => p.changes)).map(c => [c.field, c.from, c.to])
}

describe('the change log of one save', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps the first "from" and the last "to" of a field two updates touched, whichever row is read first', async () => {
    for (const rows of [[zeroed, retaxed], [retaxed, zeroed]]) {
      const got = await changes(rows)
      expect(got).toContainEqual(['tax_amount', 248.49, 214.73])
      expect(got).toContainEqual(['total_amount', 2442.9, 1889.7])
    }
  })

  it('drops a field that ends as it began', async () => {
    const back = row('00000000-0000-4000-8000-000000000003', { tax_amount: { from: 0, to: 248.49 } })
    for (const rows of [[zeroed, back], [back, zeroed]]) expect((await changes(rows)).map(c => c[0])).toEqual(['total_amount'])
  })

  it('shows amounts with their decimals, in the store currency', () => {
    expect(showValue('orders', 'total_amount', 2442.9, undefined, { currency: 'EUR' })).toEqual({ kind: 'text', text: '€2,442.90' })
    expect(showValue('orders', 'tax_amount', 0, undefined, { currency: 'EUR' })).toEqual({ kind: 'text', text: '€0.00' })
    expect(showValue('orders', 'total_amount', '1499', undefined, {})).toEqual({ kind: 'text', text: '₹1,499.00' })
    expect(showValue('orders', 'total_amount', 1500, undefined, { currency: 'JPY' })).toEqual({ kind: 'text', text: '¥1,500' })
  })
})
