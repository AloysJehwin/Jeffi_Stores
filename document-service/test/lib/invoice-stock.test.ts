import { describe, it, expect, vi, beforeEach } from 'vitest'

// On a database: infra/shared/store-core/integration-tests/api-db/ship-from-confirmed.test.ts and stock-correction.test.ts.

const flags = vi.hoisted(() => ({ inventoryValidationEnabled: true }))
vi.mock('../../src/lib/site-controls', () => ({ getFeatureFlags: vi.fn(async () => ({ ...flags })) }))
vi.mock('@jeffi/tenancy', () => ({ withTransaction: vi.fn() }))
vi.mock('../../src/lib/inventory-deduct', async orig => ({
  ...(await orig<typeof import('../../src/lib/inventory-deduct')>()),
  checkLineStock: vi.fn(async () => []),
  deductOrderStock: vi.fn(),
  readAvailableStock: vi.fn(async () => 7),
}))

import { withTransaction } from '@jeffi/tenancy'
import { availableToInvoice, takeMissingStock } from '../../src/lib/invoice-stock'
import { checkLineStock, deductOrderStock, InsufficientStockError } from '../../src/lib/inventory-deduct'

// An order and the lines its goods never left for.
function order(o: { status?: string; source?: string | null } | null, lines: { serialized: boolean }[] = [{ serialized: false }]) {
  const query = vi.fn(async (sql: string) => ({
    rows: sql.includes('FROM orders WHERE id = $1 FOR UPDATE') ? (o ? [{ status: 'processing', source: 'offline', ...o }] : []) : lines,
  }))
  const client = { query }
  vi.mocked(withTransaction).mockImplementation(async (fn: any) => fn(client))
  return client
}

beforeEach(() => {
  vi.clearAllMocks()
  flags.inventoryValidationEnabled = true
})

describe('takeMissingStock', () => {
  it('takes the goods of an order on processing that never left, as shipping it does', async () => {
    const client = order({})
    expect(await takeMissingStock('o1')).toBeNull()
    expect(deductOrderStock).toHaveBeenCalledExactlyOnceWith('o1', {}, client)
    expect(client.query.mock.calls[1][0]).toContain("it.transaction_type = 'sale'")
  })

  it('leaves alone a store without stock, an order not on processing and a marketplace order', async () => {
    flags.inventoryValidationEnabled = false
    expect(await takeMissingStock('o1')).toBeNull()
    expect(withTransaction).not.toHaveBeenCalled()
    flags.inventoryValidationEnabled = true
    for (const o of [null, { status: 'confirmed' }, { status: 'shipped' }, { source: 'amazon' }, { source: 'ajio' }]) {
      order(o)
      expect(await takeMissingStock('o1')).toBeNull()
    }
    expect(checkLineStock).not.toHaveBeenCalled()
    expect(deductOrderStock).not.toHaveBeenCalled()
  })

  it('refuses serial numbers nobody picked and stock that is not there, in the store’s words', async () => {
    order({}, [{ serialized: false }, { serialized: true }])
    expect(await takeMissingStock('o1')).toBe(
      'This order has products with serial numbers that never left the stock. Set it back to “Confirmed” with “Override status”, then to “Processing”, and pick the numbers that leave.'
    )
    order({})
    vi.mocked(checkLineStock).mockResolvedValueOnce([
      { label: 'Bolt', unit: 'box', factor: 12, required_base: 24, available_base: 23, short_base: 1 },
      { label: 'Nut', unit: null, factor: 1, required_base: 5, available_base: 0, short_base: 5 },
    ])
    expect(await takeMissingStock('o1')).toBe('There is not enough stock for this order: Bolt (23/24), Nut (0/5). Add the stock first, then ship the order.')
    expect(deductOrderStock).not.toHaveBeenCalled()
  })

  it('says so when the stock runs out while it is taken, and lets any other error through', async () => {
    order({})
    vi.mocked(deductOrderStock).mockRejectedValueOnce(new InsufficientStockError('Insufficient stock for "Bolt" — available: 1, required: 2', 'Sorry'))
    expect(await takeMissingStock('o1')).toBe(
      'There is not enough stock for this order: Insufficient stock for "Bolt" — available: 1, required: 2. Add the stock first, then ship the order.'
    )
    vi.mocked(deductOrderStock).mockRejectedValueOnce(new Error('db down'))
    await expect(takeMissingStock('o1')).rejects.toThrow('db down')
  })
})

describe('availableToInvoice', () => {
  it('adds what the invoice already holds of the grain to what is on hand, never less than that', async () => {
    const held = (h: string | null) => ({ query: vi.fn(async () => ({ rows: [{ held: h }] })) })
    const c = held('3')
    expect(await availableToInvoice(c, 'o1', { product_id: 'p1', variant_id: 'v1' })).toBe(10)
    expect(c.query.mock.calls[0][1]).toEqual(['o1', 'p1', 'v1', null])
    expect(await availableToInvoice(held('-2'), 'o1', { product_id: 'p1' })).toBe(7)
    expect(await availableToInvoice(held(null), 'o1', { product_id: 'p1' })).toBe(7)
  })
})
