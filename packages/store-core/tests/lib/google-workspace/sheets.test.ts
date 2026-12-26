import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ExportDocument } from '@/lib/export/render/common'
import { INDIA_REGION, type StoreRegion } from '@/lib/region/store-region'

const api = vi.hoisted(() => ({ gjson: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(async () => ({ rows: [] })), queryOne: vi.fn(async () => null) }))
vi.mock('@/lib/google-workspace/connection', () => ({ workspaceToken: vi.fn(async () => 'tok') }))
vi.mock('@/lib/google-workspace/client', () => ({ gjson: api.gjson, jsonInit: (method: string, body: unknown) => ({ method, body }) }))

import { exportToSheet } from '@/lib/google-workspace/sheets'

const JAPAN = { ...INDIA_REGION, country: 'JP', currency: 'JPY', timeZone: 'Asia/Tokyo', isIndia: false } as StoreRegion

const doc = (region: StoreRegion) =>
  ({
    title: 'Orders',
    format: 'xlsx',
    region,
    branding: { header: false, summary: false },
    brand: null,
    period: null,
    generatedAt: new Date('2026-07-01T00:00:00Z'),
    generatedBy: 'Asha',
    filters: [],
    truncated: null,
    sections: [
      {
        key: 'orders',
        columns: [
          { key: 'placed', label: 'Placed', type: 'datetime' },
          { key: 'total', label: 'Total', type: 'money' },
        ],
        rows: (async function* () {
          yield [{ placed: '2026-07-01T10:00:00Z', total: 1200 }]
        })(),
        totals: null,
      },
    ],
  }) as unknown as ExportDocument

async function run(region: StoreRegion) {
  await exportToSheet({ exportKey: 'orders', mode: 'new', adminId: 'a1', build: async () => ({ doc: doc(region), rows: () => 1 }) })
  const bodies = api.gjson.mock.calls.map(c => (c[2] as { body?: any } | undefined)?.body)
  const values = bodies.find(b => b?.data)!.data[0].values
  const formats = bodies.find(b => b?.requests)!.requests.filter((r: any) => r.repeatCell?.cell.userEnteredFormat.numberFormat)
  return { row: values[1], patterns: formats.map((r: any) => r.repeatCell.cell.userEnteredFormat.numberFormat.pattern) }
}

const serial = (utc: number) => utc / 86_400_000 + 25_569

beforeEach(() => {
  api.gjson.mockReset()
  api.gjson.mockResolvedValue({ spreadsheetId: 's1' })
})

describe('exportToSheet cells', () => {
  it("writes times on the store's clock and money in its currency's decimals", async () => {
    const { row, patterns } = await run(JAPAN)
    expect(row).toEqual([serial(Date.UTC(2026, 6, 1, 19)), 1200])
    expect(patterns).toEqual(['dd-mmm-yyyy hh:mm', '#,##0'])
  })

  it('leaves no bare point: a column of whole numbers has no decimals, any other shows two', async () => {
    const hsn = { ...doc(INDIA_REGION), sections: [{
      key: 'hsn',
      columns: [{ key: 'qty', label: 'Quantity', type: 'number' }, { key: 'rate', label: 'Rate', type: 'percent' }, { key: 'weight', label: 'Weight', type: 'number' }, { key: 'share', label: 'Share', type: 'percent' }],
      rows: (async function* () {
        yield [{ qty: 7, rate: 18, weight: 7, share: 2.5 }]
        yield [{ qty: '212', rate: null, weight: '1234.5', share: 18 }]
      })(),
      totals: null,
    }] } as unknown as ExportDocument
    await exportToSheet({ exportKey: 'hsn', mode: 'new', adminId: 'a1', build: async () => ({ doc: hsn, rows: () => 2 }) })
    const bodies = api.gjson.mock.calls.map(c => (c[2] as { body?: any } | undefined)?.body)
    expect(bodies.find(b => b?.data)!.data[0].values.slice(1)).toEqual([[7, 18, 7, 2.5], [212, '', 1234.5, 18]])
    const formats = bodies.find(b => b?.requests)!.requests.map((r: any) => r.repeatCell?.cell.userEnteredFormat.numberFormat?.pattern).filter(Boolean)
    expect(formats).toEqual(['#,##0', '0"%"', '#,##0.00', '0.00"%"'])
  })

  it("keeps India's clock and two decimals for an Indian store", async () => {
    const { row, patterns } = await run(INDIA_REGION)
    expect(row).toEqual([serial(Date.UTC(2026, 6, 1, 15, 30)), 1200])
    expect(patterns).toEqual(['dd-mmm-yyyy hh:mm', '#,##0.00'])
  })
})
