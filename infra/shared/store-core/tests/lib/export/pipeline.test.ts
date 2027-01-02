import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import * as XLSX from 'xlsx'

vi.mock('@/lib/tenancy/tenant-context', () => ({
  resolveTenant: vi.fn(async () => null),
  runWithTenantContext: vi.fn((_t: unknown, fn: () => unknown) => fn()),
}))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: vi.fn(async () => {}) }))
vi.mock('@/lib/shipping/aggregators/ship24-account', () => ({ withReturnLegs: async (r: unknown) => r }))
vi.mock('@/lib/export/presets', () => ({
  listPresets: vi.fn(async () => ({ presets: [], last: null })),
  savePreset: vi.fn(async () => null),
}))
vi.mock('@/lib/export/branding', () => ({
  loadBrand: vi.fn(async () => ({ name: 'Test Store', legalName: 'Test Traders', gstin: '22AAAAA0000A1Z5', address: 'Station Road, Raipur', phone: '', email: '', logo: null })),
  adminDisplayName: vi.fn(async () => 'Asha Admin'),
}))
const reports = vi.hoisted(() => ({ pl: vi.fn(), cashflow: vi.fn(), receivables: vi.fn(), overview: vi.fn(), payables: vi.fn(), itc: vi.fn(), ai: vi.fn() }))
vi.mock('@/lib/payments/financial', async importOriginal => ({ ...(await importOriginal<any>()), getPLReport: reports.pl }))
vi.mock('@/lib/finance/cashflow', async importOriginal => ({ ...(await importOriginal<any>()), getCashflowOverview: reports.cashflow }))
vi.mock('@/lib/finance/receivables', async importOriginal => ({ ...(await importOriginal<any>()), getReceivablesOverview: reports.receivables }))
vi.mock('@/lib/finance/overview', async importOriginal => ({ ...(await importOriginal<any>()), getFinanceOverview: reports.overview }))
vi.mock('@/lib/finance/payables', async importOriginal => ({ ...(await importOriginal<any>()), getPayablesOverview: reports.payables }))
vi.mock('@/lib/finance/ai-costs', async importOriginal => ({ ...(await importOriginal<any>()), getAiCosts: reports.ai }))
vi.mock('@/lib/gst/returns', async importOriginal => ({ ...(await importOriginal<any>()), loadItcRows: reports.itc }))
const store = vi.hoisted(() => ({ region: null as unknown }))
vi.mock('@/lib/region/store-region-server', async importOriginal => ({ ...(await importOriginal<any>()), getStoreRegion: vi.fn(async () => store.region) }))

import { batches, defineExport, type ExportDefinition, type ExportRunContext } from '@/lib/export/define'
import { ExportError, countExport, exportSchema, runExport } from '@/lib/export/pipeline'
import { DEFAULT_BRANDING, defaultColumns, describeFilterValues, narrowed, sanitizeOptions, type ExportOptions, type FilterValues } from '@/lib/export/types'
import { columnGroups } from '@/lib/export/render/common'
import { Totals, csvText, displayText, toDate, xlsxNumFmt, xlsxValue } from '@/lib/export/format'
import { regionColumns, regionLabel } from '@/lib/export/region'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { logAdminAudit } from '@/lib/shared/admin-audit'
import { listPresets, savePreset } from '@/lib/export/presets'

const admin = { adminId: 'a1', role: 'administrator', scopes: [] } as any
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }
const BERLIN = { currency: 'EUR', timeZone: 'Europe/Berlin' }

const ROWS = [
  { id: 'r1', no: 'INV-1', date: '2026-11-01', channel: 'online', amount: '100.50' },
  { id: 'r2', no: 'INV-2', date: '2026-11-02', channel: 'cash', amount: 200 },
  { id: 'r3', no: 'INV-3', date: '2026-11-03', channel: 'online', amount: '=1+1' },
]

const CHANNELS = { key: 'channel', label: 'Channels', kind: 'multi' as const, options: [{ value: 'online', label: 'Online' }, { value: 'cash', label: 'Cash sale' }] }

const def = defineExport({
  key: 'test.sales',
  title: 'Sales',
  noun: 'Sales',
  scope: 'orders:read',
  columns: [
    { key: 'channel', label: 'Channel' },
    { key: 'no', label: 'Invoice No', id: true },
    { key: 'date', label: 'Date', type: 'date', id: true },
    { key: 'amount', label: 'Amount', type: 'money', total: 'sum' },
    { key: 'id', label: 'Id', optional: true },
  ],
  filters: [CHANNELS],
  scopes: ['filtered', 'selected', 'all'],
  dateRange: true,
  count: async ctx => ROWS.filter(r => !narrowed(CHANNELS, ctx.filters) || narrowed(CHANNELS, ctx.filters)!.includes(r.channel)).length,
  sections: async ctx => {
    const picked = narrowed(CHANNELS, ctx.filters)
    const rows = ROWS.filter(r => (!picked || picked.includes(r.channel)) && (!ctx.ids || ctx.ids.includes(r.id)))
    return [{ key: 'sales', rows: batches(rows, 2) }]
  },
})

const opts = (patch: Partial<ExportOptions> = {}): ExportOptions => ({
  format: 'csv',
  scope: 'filtered',
  columns: ['no', 'date', 'channel', 'amount'],
  filters: { channel: ['online', 'cash'] },
  branding: { ...DEFAULT_BRANDING },
  ...patch,
})

async function bytes(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  return Buffer.from(await new Response(stream).arrayBuffer())
}

beforeEach(() => {
  vi.clearAllMocks()
  store.region = INDIA_REGION
})

describe('export contract', () => {
  it('orders identifying columns first and leaves optional ones out', () => {
    expect(defaultColumns(def.columns)).toEqual(['no', 'date', 'channel', 'amount'])
  })

  it('sanitizes a request against the schema', () => {
    const s = { columns: def.columns, filters: [CHANNELS], scopes: def.scopes!, formats: ['csv', 'xlsx'] as const, dateRange: { label: 'Range' } }
    const o = sanitizeOptions({ ...s, formats: [...s.formats] }, {
      format: 'pptx' as any,
      scope: 'page' as any,
      columns: ['amount', 'nope', 'no', 'amount'],
      filters: { channel: ['cash', 'evil'], other: true } as any,
      range: { from: '2026-11-01', to: 'bad' },
      branding: { logo: false } as any,
    })
    expect(o.format).toBe('xlsx')
    expect(o.scope).toBe('filtered')
    expect(o.columns).toEqual(['amount', 'no'])
    expect(o.filters).toEqual({ channel: ['cash'] })
    expect(o.range).toEqual({ from: '2026-11-01' })
    expect(o.branding.logo).toBe(false)
    expect(o.branding.header).toBe(true)
  })

  it('describes only narrowed filters', () => {
    expect(describeFilterValues([CHANNELS], { channel: ['online', 'cash'] })).toEqual([])
    expect(describeFilterValues([CHANNELS], { channel: ['online'] })).toEqual(['Channels: Online'])
    expect(narrowed(CHANNELS, { channel: ['online', 'cash'] })).toBeNull()
  })
})

describe('cell formatting', () => {
  it('reads zone-less wall-clock text as IST', () => {
    expect(toDate('2026-11-27 10:30')!.toISOString()).toBe('2026-11-27T05:00:00.000Z')
    expect(csvText('2026-11-27 10:30', 'datetime')).toBe('2026-11-27 10:30')
  })

  it('formats money for files and for display', () => {
    expect(csvText('1234.5', 'money')).toBe('1234.50')
    expect(displayText(1234567.5, 'money')).toBe('₹12,34,567.50')
    expect(csvText(true, 'bool')).toBe('Yes')
  })

  it('totals only declared columns', () => {
    const t = new Totals([{ key: 'a', label: 'A', total: 'sum' }, { key: 'b', label: 'B' }, { key: 'c', label: 'C', total: 'count' }])
    t.add({ a: '1.105', b: 5, c: 'x' })
    t.add({ a: 2, b: 5, c: '' })
    expect(t.result()).toEqual({ a: 3.11, c: 1 })
  })
})

describe('runExport', () => {
  it('streams CSV with a header block, neutralised cells and a totals row', async () => {
    const out = await runExport(def, admin, { options: opts() })
    expect(out.contentType).toContain('text/csv')
    expect(out.filename).toMatch(/^Test\.sales_\d{4}-\d{2}-\d{2}\.csv$/)
    const text = (await bytes(out.body)).toString('utf8')
    expect(text.startsWith('﻿Store,Test Store (Test Traders)\r\n')).toBe(true)
    expect(text).toContain('GSTIN,22AAAAA0000A1Z5')
    expect(text).toContain('Generated by,Asha Admin')
    expect(text).toContain('Invoice No,Date,Channel,Amount\r\n')
    expect(text).toContain("INV-3,2026-11-03,online,'=1+1")
    expect(text).toContain('Total,,,300.50')
    await vi.waitFor(() => expect(logAdminAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'export', entityType: 'test.sales' })))
    expect(savePreset).toHaveBeenCalledWith('a1', 'test.sales', '', expect.objectContaining({ format: 'csv' }))
  })

  it('recomputes totals when a filter option is unticked', async () => {
    const out = await runExport(def, admin, { options: opts({ filters: { channel: ['cash'] } }) })
    const text = (await bytes(out.body)).toString('utf8')
    expect(text).toContain('Filters,Channels: Cash sale')
    expect(text).not.toContain('INV-1')
    expect(text).toContain('Total,,,200.00')
    expect(await countExport(def, admin, { options: opts({ filters: { channel: ['cash'] } }) })).toBe(1)
  })

  it('honours the branding switches', async () => {
    const out = await runExport(def, admin, { options: opts({ branding: { ...DEFAULT_BRANDING, header: false, summary: false } }) })
    const text = (await bytes(out.body)).toString('utf8')
    expect(text.startsWith('﻿Invoice No,Date')).toBe(true)
    expect(text).not.toContain('Total')
  })

  it('exports only the selected ids, and refuses an empty selection', async () => {
    await expect(runExport(def, admin, { options: opts({ scope: 'selected' }), context: { selectedIds: [] } })).rejects.toBeInstanceOf(ExportError)
    const out = await runExport(def, admin, { options: opts({ scope: 'selected' }), context: { selectedIds: ['r2'] } })
    const text = (await bytes(out.body)).toString('utf8')
    expect(text).toContain('Filters,Scope: Selected rows (1)')
    expect(text).toContain('INV-2')
    expect(text).not.toContain('INV-1')
  })

  it('writes a typed Excel workbook with the header block and totals', async () => {
    const out = await runExport(def, admin, { options: opts({ format: 'xlsx' }) })
    const buf = await bytes(out.body)
    const ExcelJS = (await import('exceljs')).default
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf as any)
    const ws = wb.worksheets[0]
    expect(ws.name).toBe('Sales')
    expect(ws.getCell('A1').value).toBe('Store')
    const values = Array.from(ws.getSheetValues(), r => (Array.isArray(r) ? r.slice(1) : []))
    const head = values.findIndex(r => r[0] === 'Invoice No')
    expect(head).toBeGreaterThan(1)
    expect(values[head + 1][3]).toBe(100.5)
    expect(values[head + 4][0]).toBe('Total')
    expect(values[head + 4][3]).toBe(300.5)
  }, 20_000)

  it('writes a quantity or a rate in Excel with the decimals it has, and no bare point', async () => {
    const hsn = defineExport({
      ...def,
      columns: [
        { key: 'no', label: 'HSN', id: true },
        { key: 'qty', label: 'Quantity', type: 'number', total: 'sum' },
        { key: 'rate', label: 'Rate', type: 'percent', total: 'avg' },
        { key: 'count', label: 'Invoices', type: 'int' },
        { key: 'amount', label: 'Amount', type: 'money' },
      ],
      count: async () => 4,
      sections: async () => [
        {
          key: 's',
          rows: batches([
            { no: 'A', qty: 7, rate: '18', count: 3, amount: 212 },
            { no: 'B', qty: 1234.5, rate: 2.5, count: 1, amount: 0.5 },
            { no: 'C', qty: '-3', rate: 0.25, count: 0, amount: null },
            { no: 'D', qty: 1, rate: 8.995, count: null, amount: 1 },
          ], 2),
          summary: [{ label: 'Units', value: 212, type: 'number' as const }, { label: 'Share', value: 12.5, type: 'percent' as const }],
        },
      ],
    })
    const out = await runExport(hsn, admin, { options: opts({ format: 'xlsx', columns: ['no', 'qty', 'rate', 'count', 'amount'], filters: {}, branding: { ...DEFAULT_BRANDING, header: false } }) })
    const ws = Object.values(XLSX.read(await bytes(out.body), { type: 'buffer', cellNF: true }).Sheets)[0]
    const shown = (cells: string[]) => cells.map(c => ws[c]?.w ?? null)
    expect(shown(['B2', 'C2', 'D2', 'E2'])).toEqual(['7', '18%', '3', '212.00'])
    expect(shown(['C3', 'D3', 'E3'])).toEqual(['2.5%', '1', '0.50'])
    // This reader writes no "#,##0.##"; Excel shows 1,234.5 and 1,239.5.
    expect([ws.B3, ws.B6].map(c => [c.v, c.z])).toEqual([[1234.5, '#,##0.##'], [1239.5, '#,##0.##']])
    expect(shown(['B4', 'C4', 'D4', 'E4'])).toEqual(['-3', '0.25%', '0', null])
    expect(shown(['B5', 'C5'])).toEqual(['1', '9%'])
    expect(shown(['A6', 'C6'])).toEqual(['Total', '7.44%'])
    expect(shown(['A8', 'B8', 'A9', 'B9'])).toEqual(['Units', '212', 'Share', '12.5%'])
    expect(['B2', 'C2', 'B3', 'C3', 'B6', 'B8'].map(c => ws[c].t)).toEqual(Array(6).fill('n'))
    expect([ws.B2.v, ws.C2.v, ws.C5.v]).toEqual([7, 18, 8.995])
  }, 20_000)

  it('renders PDF and PowerPoint documents', async () => {
    const pdf = await bytes((await runExport(def, admin, { options: opts({ format: 'pdf' }) })).body)
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
    const pptx = await bytes((await runExport(def, admin, { options: opts({ format: 'pptx' }) })).body)
    expect(pptx.subarray(0, 2).toString()).toBe('PK')
  }, 30_000)

  it("prints a section's note under its table in every format, with the key figures or without them", async () => {
    const NOTE = `The input tax stands in the ledger. ${'Check it with the supplier. '.repeat(4)}End.`
    const noted = defineExport({ ...def, sections: async ctx => (await def.sections(ctx)).map(s => ({ ...s, note: NOTE })) })
    for (const summary of [true, false]) {
      const file = async (format: 'csv' | 'xlsx' | 'pdf' | 'pptx') => bytes((await runExport(noted, admin, { options: opts({ format, branding: { ...DEFAULT_BRANDING, summary } }) })).body)
      expect((await file('csv')).toString('utf8').trimEnd().split('\r\n').slice(-2)).toEqual(['', NOTE])
      const sheet = Object.values(XLSX.read(await file('xlsx'), { type: 'buffer' }).Sheets)[0]
      expect(sheet[`A${XLSX.utils.decode_range(sheet['!ref']!).e.r + 1}`].v).toBe(NOTE)
      expect((await file('pdf')).toString('latin1').match(/\/Type \/Page\b(?!s)/g)).toHaveLength(1)
      // On the slide of the table, not on the summary.
      const deck = XLSX.CFB.read(await file('pptx'), { type: 'buffer' })
      const slides = (deck.FullPaths as string[]).flatMap((path, i) => (/ppt\/slides\/slide\d+\.xml$/.test(path) ? [Buffer.from(deck.FileIndex[i].content as Uint8Array).toString('utf8')] : []))
      expect(slides.filter(s => s.includes(NOTE)).map(s => s.includes('Invoice No'))).toEqual([true])
    }
  }, 30_000)

  it('pulls streamed rows inside the request tenant', async () => {
    const tc = await import('@/lib/tenancy/tenant-context')
    let current: string | null = null
    vi.mocked(tc.resolveTenant).mockResolvedValueOnce({ tenantId: 't-store' } as any)
    vi.mocked(tc.runWithTenantContext).mockImplementation(async (t: any, fn: () => Promise<any>) => {
      const prev = current
      current = t.tenantId
      try {
        return await fn()
      } finally {
        current = prev
      }
    })
    const seen: (string | null)[] = []
    const tenantDef = defineExport({
      ...def,
      sections: async () => [{ key: 's', rows: (async function* () { seen.push(current); yield [ROWS[0]]; seen.push(current); yield [ROWS[1]] })() }],
    })
    const out = await runExport(tenantDef, admin, { options: opts() })
    await bytes(out.body)
    expect(seen).toEqual(['t-store', 't-store'])
    vi.mocked(tc.runWithTenantContext).mockImplementation(((_t: unknown, fn: () => unknown) => fn()) as any)
  })

  it('exports an insights series the page sends, with its own columns and no DB read', async () => {
    const { INSIGHTS_EXPORT } = await import('@/lib/export/definitions/insights')
    const query = 'title=Returns&series=req:Requested|ok:Approved&from=2026-01-05&to=2026-01-18&today=2026-01-06&filter=Refunds'
    const s = await exportSchema(INSIGHTS_EXPORT, admin, new URLSearchParams(query))
    expect(s.title).toBe('Returns — daily')
    expect(s.columns.map(c => c.label)).toEqual(['Date', 'Requested', 'Approved', 'Total'])
    const days = [
      { date: '2026-01-05', values: [2, 1] },
      { date: '2026-01-06', values: [3, 0] },
      { date: '2026-01-07', values: [0, 0] },
      { date: '<script>', values: [9, 9] },
      { nested: { deep: true } },
    ]
    const out = await runExport(INSIGHTS_EXPORT, admin, { options: { ...opts(), columns: s.defaults.columns }, context: { query, rows: days } })
    const text = (await bytes(out.body)).toString('utf8')
    expect(out.filename).toMatch(/^Returns-2026-01-05_2026-01-18_[\d-]{10}\.csv$/)
    expect(text).toContain('Filters,View: Refunds')
    expect(text).toContain('Date,Requested,Approved,Total\r\n2026-01-05,2,1,3\r\n2026-01-06,3,0,3\r\nTotal,5,1,6')
    expect(text).not.toContain('2026-01-07')
    expect(text).not.toContain('script')
  })

  it('builds the dialog schema with defaults', async () => {
    const s = await exportSchema(def, admin, new URLSearchParams())
    expect(s.defaults.columns).toEqual(['no', 'date', 'channel', 'amount'])
    expect(s.defaults.format).toBe('xlsx')
    expect(s.filters[0].key).toBe('channel')
    expect(s.dateRange).toEqual({ label: 'Date range' })
  })
})

describe('a store outside India', () => {
  it('reads and writes cells in the store currency and zone, summer time included', () => {
    expect(toDate('2026-11-27 10:30', 'Europe/Berlin')!.toISOString()).toBe('2026-11-27T09:30:00.000Z')
    expect(toDate('2026-07-01 10:30:15', 'Europe/Berlin')!.toISOString()).toBe('2026-07-01T08:30:15.000Z')
    expect(toDate('2026-07-01 10:30:60', 'Europe/Berlin')).toBeNull()
    expect(toDate('2026-07-01 10:30:60')).toBeNull()
    expect(csvText('2026-07-01T08:30:00Z', 'datetime', BERLIN)).toBe('2026-07-01 10:30')
    expect(csvText('2026-07-01T08:30:00Z', 'datetime')).toBe('2026-07-01 14:00')
    expect(xlsxValue('2026-07-01 10:30', 'datetime', BERLIN)).toEqual(new Date('2026-07-01T10:30:00.000Z'))
    expect(displayText(1234.5, 'money', BERLIN)).toBe('€1,234.50')
    expect(displayText(12.5, 'money', { currency: 'CHF', timeZone: 'Europe/Zurich' })).toBe('CHF 12.50')
    expect(csvText('1234.4', 'money', { currency: 'JPY', timeZone: 'Asia/Tokyo' })).toBe('1234')
    expect(xlsxNumFmt('money', { currency: 'JPY', timeZone: 'Asia/Tokyo' })).toBe('#,##0')
    expect(xlsxNumFmt('money')).toBe('#,##0.00')
  })

  it("prints what Jeffi charges in rupees, whatever the store's currency", async () => {
    const TOKYO = { currency: 'JPY', timeZone: 'Asia/Tokyo' }
    expect(displayText(1250, 'charge', BERLIN)).toBe('₹1,250.00')
    expect(displayText(1250, 'charge')).toBe(displayText(1250, 'money'))
    expect(csvText('1250.5', 'charge', TOKYO)).toBe('1250.50')
    expect(xlsxNumFmt('charge')).toBe('#,##0.00')
    expect(xlsxNumFmt('charge', TOKYO)).toBe('"₹"#,##0.00')

    store.region = GERMANY
    const charged = defineExport({
      ...def,
      columns: def.columns.map(c => (c.key === 'amount' ? { ...c, type: 'charge' as const } : c)),
      sections: async () => [{ key: 'sales', rows: batches(ROWS, 2), summary: [{ label: 'Charged to wallet', value: 300.5, type: 'charge' as const }] }],
    })
    const text = (await bytes((await runExport(charged, admin, { options: opts() })).body)).toString('utf8')
    expect(text).toContain('INV-2,2026-11-02,cash,200.00,INR\r\n')
    expect(text).toContain('Total,,,300.50,INR')
    expect(text).toContain('Charged to wallet,300.50,INR')
    expect(text).not.toContain('EUR')
  })

  it('marks the AI, messaging and wallet amounts as such', async () => {
    const { AI_COSTS_EXPORT, MESSAGING_SPEND_EXPORT } = await import('@/lib/export/definitions/financial')
    const { ENTITY_OVERRIDES } = await import('@/lib/export/definitions/entities')
    const { entityColumns } = await import('@/lib/export/entity')
    const { WALLET_ENTITY } = await import('@/lib/filters/entities/wallet')
    const types = [AI_COSTS_EXPORT.columns, MESSAGING_SPEND_EXPORT.columns, entityColumns(WALLET_ENTITY, ENTITY_OVERRIDES.wallet)].flat().map(c => c.type)
    expect(types.filter(t => t === 'charge')).toHaveLength(3)
    expect(types).not.toContain('money')
  }, 20_000)

  it('drops Indian tax columns and puts the rest in the store words', () => {
    const cols = [
      { key: 'no', label: 'Invoice no.' },
      { key: 'gstin', label: 'Buyer GSTIN' },
      { key: 'taxable', label: 'Taxable ₹', type: 'money' as const },
      { key: 'cgst', label: 'CGST ₹', type: 'money' as const },
      { key: 'gst', label: 'GST %', type: 'percent' as const },
      { key: 'hsn', label: 'HSN code' },
      { key: 'price', label: 'Price', type: 'money' as const },
      { key: 'price_ex', label: 'Price (ex-GST)', type: 'money' as const },
      { key: 'value', label: 'Stock value (ex-GST)', type: 'money' as const },
      { key: 'mrp', label: 'MRP', type: 'money' as const },
      { key: 'pin', label: 'Pincode' },
      { key: 'awb', label: 'AWB' },
      { key: 'pickup', label: 'Pickup AWB' },
      { key: 'added', label: 'Added (IST)', type: 'datetime' as const },
      { key: 'subtotal', label: 'Subtotal ₹', type: 'money' as const },
    ]
    expect(regionColumns(cols, INDIA_REGION)).toBe(cols)
    expect(regionColumns(cols, GERMANY).map(c => c.label)).toEqual([
      'Invoice no.', 'Buyer tax ID', 'Price', 'Stock value at price', 'List price', 'Postal code', 'Tracking number', 'Pickup tracking number', 'Added (Berlin time)', 'Subtotal €',
    ])
    expect(regionColumns(cols, GERMANY).find(c => c.label === 'Price')?.key).toBe('price')
    expect(regionLabel('Amount (INR)', GERMANY)).toBe('Amount (INR)')
    // One that charges its own tax keeps the taxable value, in the words of its papers.
    expect(regionColumns(cols, { ...GERMANY, taxRegime: 'simple' }).map(c => c.label).slice(0, 4)).toEqual(['Invoice no.', 'Buyer tax ID', 'Net amount €', 'Price'])
    // The valuation leaves that tax out of the prices that hold it, and says so.
    expect(regionLabel('Stock value (ex-GST)', { ...GERMANY, taxRegime: 'simple', pricesIncludeTax: true })).toBe('Stock value at price (excl. tax)')
    expect(regionLabel('Stock value (ex-GST)', { ...GERMANY, taxRegime: 'simple', pricesIncludeTax: false })).toBe('Stock value at price')
  })

  it('exports in euros and Berlin time, with a currency column', async () => {
    store.region = GERMANY
    const out = await runExport(def, admin, { options: opts() })
    const text = (await bytes(out.body)).toString('utf8')
    expect(text).toContain('Tax ID,22AAAAA0000A1Z5')
    expect(text).not.toContain('GSTIN')
    expect(text).toMatch(/Generated,"\d{2} \w{3} \d{4}, \d{2}:\d{2} (CET|CEST)"/)
    expect(text).toContain('Invoice No,Date,Channel,Amount,Currency\r\n')
    expect(text).toContain('INV-2,2026-11-02,cash,200.00,EUR\r\n')
    expect(text).toContain('Total,,,300.50,EUR')
  })

  it('keeps an Indian file without the currency column', async () => {
    const text = (await bytes((await runExport(def, admin, { options: opts() })).body)).toString('utf8')
    expect(text).toMatch(/Generated,"\d{2} \w{3} \d{4}, \d{2}:\d{2} [ap]m IST"/)
    expect(text).not.toContain('Currency')
    expect(text).toContain('INV-2,2026-11-02,cash,200.00\r\n')
  })

  it('leaves Indian tax columns out of the schema and relabels the rest', async () => {
    store.region = GERMANY
    const taxed = defineExport({ ...def, columns: [...def.columns, { key: 'cgst', label: 'CGST', type: 'money' }, { key: 'added', label: 'Added (IST)', type: 'datetime' }] })
    const s = await exportSchema(taxed, admin, new URLSearchParams())
    expect(s.columns.map(c => c.key)).not.toContain('cgst')
    expect(s.columns.find(c => c.key === 'added')?.label).toBe('Added (Berlin time)')
  })

  it('leaves the payments and marketplaces of India out of the choices, ticked or not', async () => {
    store.region = GERMANY
    const filters = [
      { key: 'methods', label: 'Payment methods', kind: 'multi' as const, options: [{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'cod', label: 'Cash on delivery' }] },
      { key: 'channels', label: 'Sales channels', kind: 'multi' as const, options: [{ value: 'website', label: 'Website' }, { value: 'amazon', label: 'Amazon' }], default: ['website', 'amazon'] },
    ]
    const sold = defineExport({ ...def, filters, columns: [...def.columns, { key: 'supplier_ifsc', label: 'IFSC' }, { key: 'order', label: 'Marketplace order ID' }] })
    const s = await exportSchema(sold, admin, new URLSearchParams())
    expect(s.filters.map(f => f.options?.map(o => o.value))).toEqual([['cash'], ['website']])
    expect(s.defaults.filters).toMatchObject({ methods: ['cash'], channels: ['website'] })
    expect(s.columns.map(c => c.key)).toEqual(def.columns.map(c => c.key))
    store.region = INDIA_REGION
    expect((await exportSchema(sold, admin, new URLSearchParams())).filters.map(f => f.options?.length)).toEqual([3, 2])
  })

  it('ticks everything again in a last-used choice from before it kept what was on offer', async () => {
    const sources = ['online', 'offline', 'amazon'].map(value => ({ value, label: value }))
    const gst = defineExport({ ...def, filters: [{ key: 'sources', label: 'Revenue sources', kind: 'multi', options: sources }, { key: 'nil', label: 'Nil rated', kind: 'toggle' }] })
    const load = async (offered?: Record<string, string[]>) => {
      vi.mocked(listPresets).mockResolvedValueOnce({ presets: [], last: { ...opts(), filters: { sources: ['offline'], nil: true }, offered } })
      return (await exportSchema(gst, admin, new URLSearchParams())).last!.filters
    }
    expect(await load()).toEqual({ sources: ['online', 'offline', 'amazon'], nil: true })
    expect(await load({ sources: ['online', 'offline'] })).toEqual({ sources: ['offline', 'amazon'], nil: true })
  })

  it('takes a choice with everything on offer ticked for no filter, in the file and in the count', async () => {
    const choice = (key: string, ...values: string[]) => ({ key, label: key, kind: 'multi' as const, options: values.map(value => ({ value, label: value })) })
    const filters = [choice('source', 'online', 'offline', 'amazon'), choice('shipment_status', 'delivered', 'rto_delivered')]
    const placed = [
      { id: 'o1', no: 'ORD-1', source: 'online', shipment_status: 'delivered' },
      { id: 'o2', no: 'ORD-2', source: 'offline', shipment_status: null },
      { id: 'o3', no: 'ORD-3', source: 'amazon', shipment_status: 'rto_delivered' },
    ]
    const kept = (ctx: ExportRunContext) => {
      const [source, status] = filters.map(f => narrowed(f, ctx.filters))
      return placed.filter(o => (!source || source.includes(o.source)) && (!status || (!!o.shipment_status && status.includes(o.shipment_status))))
    }
    const orders = defineExport({ ...def, key: 'test.orders', filters, count: async ctx => kept(ctx).length, sections: async ctx => [{ key: 'orders', rows: kept(ctx) }] })
    const run = async (source: string[], shipment_status: string[]) => {
      const options = opts({ columns: ['no'], filters: { source, shipment_status } })
      const text = (await bytes((await runExport(orders, admin, { options })).body)).toString('utf8')
      return { rows: text.match(/ORD-\d/g), count: await countExport(orders, admin, { options }), note: text.match(/Filters,(.*)\r/)?.[1] }
    }

    store.region = GERMANY
    expect((await exportSchema(orders, admin, new URLSearchParams())).defaults.filters).toEqual({ source: ['online', 'offline'], shipment_status: ['delivered'] })
    expect(await run(['online', 'offline'], ['delivered'])).toEqual({ rows: ['ORD-1', 'ORD-2', 'ORD-3'], count: 3, note: 'None' })
    expect(await run(['offline'], ['delivered'])).toEqual({ rows: ['ORD-2'], count: 1, note: 'source: offline' })
    expect(await run(['online', 'offline'], [])).toEqual({ rows: null, count: 0, note: 'shipment_status: none' })

    store.region = INDIA_REGION
    expect(await run(['online', 'offline', 'amazon'], ['delivered', 'rto_delivered'])).toEqual({ rows: ['ORD-1', 'ORD-2', 'ORD-3'], count: 3, note: 'None' })
    expect(await run(['online', 'offline'], ['delivered'])).toMatchObject({ rows: ['ORD-1'], count: 1 })
  })

  it('says tax for GST under a choice', async () => {
    const helped = defineExport({ ...def, filters: [{ ...CHANNELS, help: 'COGS, GST and order counts stay as on the page.' }] })
    const help = async () => (await exportSchema(helped, admin, new URLSearchParams())).filters[0].help
    expect(await help()).toBe('COGS, GST and order counts stay as on the page.')
    store.region = GERMANY
    expect(await help()).toBe('COGS, tax and order counts stay as on the page.')
  })

  it('refuses an export only an Indian store has', async () => {
    store.region = GERMANY
    const gst = defineExport({ ...def, key: 'test.gst', scope: 'gst:read' })
    await expect(exportSchema(gst, admin, new URLSearchParams())).rejects.toMatchObject({ status: 403 })
    await expect(runExport(defineExport({ ...def, indiaOnly: true }), admin, { options: opts() })).rejects.toBeInstanceOf(ExportError)
    store.region = INDIA_REGION
    await expect(exportSchema(gst, admin, new URLSearchParams())).resolves.toMatchObject({ key: 'test.gst' })
  })

  it("names the file by the store's own day", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-24T20:00:00Z'))
    try {
      expect((await runExport(def, admin, { options: opts() })).filename).toBe('Test.sales_2026-12-25.csv')
      store.region = GERMANY
      expect((await runExport(def, admin, { options: opts() })).filename).toBe('Test.sales_2026-12-24.csv')
    } finally {
      vi.useRealTimers()
    }
  })

  it('a table with more columns than a page holds goes on over the next, its identifying column again in front', async () => {
    const cols = ['no', 'b', 'c', 'd', 'e'].map(key => ({ key, label: key, id: key === 'no' }))
    expect(columnGroups(cols, [10, 10, 10, 10, 10], 50)).toEqual([[0, 1, 2, 3, 4]])
    expect(columnGroups(cols, [10, 10, 10, 10, 10], 30)).toEqual([[0, 1, 2], [0, 3, 4]])

    const wide = Array.from({ length: 24 }, (_, i) => ({ key: `c${i}`, label: `Amount ${i}`, type: 'money' as const }))
    const list = defineExport({ ...def, columns: [def.columns[1], ...wide], sections: async () => [{ key: 'sales', rows: batches([{ no: 'INV-1', ...Object.fromEntries(wide.map(c => [c.key, 1234567.89])) }]) }] })
    const pages = async (columns: string[]) => {
      const out = await bytes((await runExport(list, admin, { options: opts({ format: 'pdf', columns }) })).body)
      return out.toString('latin1').match(/\/Type \/Page\b(?!s)/g)!.length
    }
    expect(await pages(['no', 'c0', 'c1', 'c2'])).toBe(1)
    expect(await pages(['no', ...wide.map(c => c.key)])).toBe(2)
  }, 20_000)

  it('leaves neither a heading nor the closing sums of a PDF alone on a page', async () => {
    const { pdfText } = await import('@/lib/admin-agent/pdf')
    const rows = (name: string, n: number) => batches(Array.from({ length: n }, (_, i) => ({ no: `${name}${i + 1};`, amount: 1 })))
    /** What stands on each page when `first` rows come before a table of `second` rows, two sums and a note. */
    const pages = async (first: number, second: number) => {
      const list = defineExport({
        ...def,
        sections: async () => [
          { key: 'a', title: 'Heading A', rows: rows('A', first) },
          { key: 'b', title: 'Heading B', rows: rows('B', second), summary: [{ label: 'Sum one', value: 1, type: 'int' }, { label: 'Sum two', value: 2, type: 'int' }], note: 'Note below. '.repeat(50) },
        ],
      })
      const { text } = await pdfText(await bytes((await runExport(list, admin, { options: opts({ format: 'pdf', columns: ['no', 'amount'] }) })).body))
      return text.split(/Page \d+ of \d+/).slice(0, -1).map(t => ({
        rows: (t.match(/B\d+;/g) ?? []).map(r => parseInt(r.slice(1), 10)),
        heading: t.includes('Heading B'),
        closing: ['Sum one', 'Sum two', 'Note below'].filter(s => t.includes(s)).length,
      }))
    }
    const all = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
    for (const first of [24, 28, 31, 33, 35, 37]) {
      // A short table stays whole, with its heading and its sums.
      const short = await pages(first, 5)
      expect(short.filter(p => p.rows.length || p.heading || p.closing)).toEqual([{ rows: all(5), heading: true, closing: 3 }])
      const long = await pages(first, 14)
      expect(long.flatMap(p => p.rows)).toEqual(all(14))
      expect(long.find(p => p.heading)!.rows.slice(0, 3)).toEqual([1, 2, 3])
      expect(long.at(-1)!.closing).toBe(3)
      expect(long.at(-1)!.rows.slice(-2)).toEqual([13, 14])
    }
  }, 60_000)

  it('renders a PDF in euros', async () => {
    store.region = GERMANY
    const pdf = await bytes((await runExport(def, admin, { options: opts({ format: 'pdf' }) })).body)
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
  }, 20_000)
})

describe('the finance exports of a store abroad', () => {
  const load = () => import('@/lib/export/definitions/financial')
  const file = async (d: ExportDefinition, columns: string[], filters: FilterValues) =>
    (await bytes((await runExport(d, admin, { options: opts({ columns, filters }) })).body)).toString('utf8')

  // Christmas Eve in Berlin, already the 25th in India.
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-24T20:00:00Z'), toFake: ['Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("counts the P&L by the store's own year, and every source in it until one is unticked", async () => {
    const { PL_EXPORT } = await load()
    // 250 came in over the marketplaces, which a store abroad is not offered as a choice.
    const revenue = { revenue: 1000, revenue_online: 600, revenue_business: 0, revenue_cash_sale: 0, revenue_marketplace: 250, revenue_offline: 150 }
    reports.pl.mockResolvedValue({ monthly: [{ month: '2026-11', ...revenue, refunds: 100, net_revenue: 900, cogs: 400, gross_profit: 500, gross_margin_pct: 55.56, operating_expenses: 50, operating_profit: 450, tax_collected: 0, order_count: 4 }] })
    const pl = (...sources: string[]) => file(PL_EXPORT, ['month', 'revenue', 'net_revenue'], { sources })

    store.region = GERMANY
    const all = await pl('online', 'business', 'cash_sale', 'offline')
    expect(all).toContain('Nov 2026,1000.00,900.00,EUR\r\n')
    expect(all).toContain('Filters,None\r\n')
    expect(all).toContain('Period,1 Jan 2026 – 24 Dec 2026\r\n')
    expect(reports.pl).toHaveBeenLastCalledWith('2026-01-01', '2026-12-24', { gst: false })
    expect(await pl('online')).toContain('Nov 2026,600.00,500.00,EUR\r\n')

    // A store that charges its own tax has its column too.
    const tax = () => file(PL_EXPORT, ['month', 'tax_collected'], { sources: ['online'] })
    expect(await tax()).not.toMatch(/collected/)
    store.region = { ...GERMANY, taxRegime: 'simple' }
    expect(await tax()).toContain('Month,Tax collected')

    store.region = INDIA_REGION
    expect(await tax()).toContain('Month,GST collected')
    const india = await pl('online', 'business', 'cash_sale', 'marketplace', 'offline')
    expect(india).toContain('Nov 2026,1000.00,900.00\r\n')
    expect(india).toContain('Period,1 Apr 2026 – 25 Dec 2026\r\n')
    expect(reports.pl).toHaveBeenLastCalledWith('2026-04-01', '2026-12-25', { gst: true })
    expect(await pl('online', 'business', 'cash_sale', 'offline')).toContain('Nov 2026,750.00,650.00\r\n')
  }, 20_000)

  it("counts the cashflow by the store's own year", async () => {
    const { CASHFLOW_EXPORT } = await load()
    reports.cashflow.mockResolvedValue({ monthly: [], by_dim: [], by_dim2: [], current: { cash_in: 0, cash_out: 0, opening_balance: 0 } })
    const sources = ['online', 'business', 'cash_sale', 'offline']
    store.region = GERMANY
    await file(CASHFLOW_EXPORT, ['month', 'net'], { sources })
    expect(reports.cashflow).toHaveBeenLastCalledWith({ from: '2026-01-01', to: '2026-12-24' })
    store.region = INDIA_REGION
    await file(CASHFLOW_EXPORT, ['month', 'net'], { sources })
    expect(reports.cashflow).toHaveBeenLastCalledWith({ from: '2026-04-01', to: '2026-12-25' })
  }, 20_000)

  it('starts the months of the cashflow at the opening balance, also with a source left out', async () => {
    const { CASHFLOW_EXPORT } = await load()
    store.region = INDIA_REGION
    const month = (m: string, online: number, offline: number, out: number, balance: number) =>
      ({ month: m, cash_in: online + offline, cash_in_online: online, cash_in_business: 0, cash_in_cash_sale: 0, cash_in_offline: offline, po_payments: out, refunds_out: 0, cash_out: out, net: online + offline - out, running_balance: balance })
    reports.cashflow.mockResolvedValue({
      monthly: [month('2026-11', 100, 50, 30, 1120), month('2026-12', 10, 0, 200, 930)],
      by_dim: [{ key: 'online', label: 'Online', amount: 110 }, { key: 'offline', label: 'Offline', amount: 50 }], by_dim2: [],
      current: { cash_in: 160, cash_out: 230, opening_balance: 1000 },
    })
    const all = await file(CASHFLOW_EXPORT, ['month', 'running_balance'], { sources: ['online', 'business', 'cash_sale', 'offline'] })
    expect(all).toContain('Dec 2026,930.00\r\n')
    const online = await file(CASHFLOW_EXPORT, ['month', 'running_balance'], { sources: ['online'] })
    expect(online).toContain('Nov 2026,1070.00\r\n')
    expect(online).toContain('Dec 2026,880.00\r\n')
    expect(online).toContain('Closing balance,880.00\r\n')
  }, 20_000)

  it("counts the receivables of the store's own last 30 days, on its own clock", async () => {
    const { RECEIVABLES_EXPORT } = await load()
    reports.receivables.mockResolvedValue({ open_invoices: [], top_debtors: [], by_aging: [], current: { outstanding: 0, invoice_count: 0, avg_days: 0 } })
    const filters = { aging: ['d0_30', 'd31_60', 'd60_plus'], status: ['unpaid', 'partial'] }
    store.region = GERMANY
    await file(RECEIVABLES_EXPORT, ['invoice_number', 'total_amount'], filters)
    expect(reports.receivables).toHaveBeenLastCalledWith({ from: '2026-11-25', to: '2026-12-24' })
    store.region = INDIA_REGION
    await file(RECEIVABLES_EXPORT, ['invoice_number', 'total_amount'], filters)
    expect(reports.receivables).toHaveBeenLastCalledWith({ from: '2026-11-26', to: '2026-12-25' })
  }, 20_000)

  it('names every AI provider and offers it as a filter', async () => {
    const { AI_COSTS_EXPORT } = await load()
    const row = (key: string) => ({ key, calls: 1, price_inr: 2, failed: 0 })
    reports.ai.mockResolvedValue({ by_feature: [], by_provider: ['azure', 'sarvam', 'platform', 'auto'].map(row), by_capability: [], top_refs: [], current: { calls: 4, price_inr: 8, failed: 0, unpaid: 0 } })
    expect(await file(AI_COSTS_EXPORT, ['label'], { providers: ['azure', 'sarvam', 'platform', 'auto'] })).toContain('Azure,1,2.00,0\r\nSarvam,1,2.00,0\r\nFixed price,1,2.00,0\r\nUnknown,1,2.00,0\r\n')
  }, 20_000)

  it("writes a supplier bill's and a purchase order's status in words", async () => {
    const { PAYABLES_EXPORT } = await load()
    const bill = (expense_number: string, status: string) => ({ expense_number, supplier_name: 'Acme', due_date: null, status, total_amount: 100, paid_amount: 40, days_overdue: 0 })
    reports.payables.mockResolvedValue({ top: [bill('EXP-1', 'partial'), bill('EXP-2', 'unpaid')], by_dim: [], by_dim2: [], current: {} })
    store.region = GERMANY
    const bills = await file(PAYABLES_EXPORT, ['expense_number', 'status'], { status: ['unpaid', 'partial'] })
    expect(bills).toContain('EXP-1,Partially paid\r\n')
    expect(bills).toContain('EXP-2,Unpaid\r\n')

    const { ITC_EXPORT } = await import('@/lib/export/definitions/gst')
    store.region = INDIA_REGION
    const line = { po_id: 'p1', po_number: 'PO-1', supplier_name: 'Acme', supplier_gstin: null, taxable_amount: 10, tax_amount: 1.8, po_status: 'partial' }
    reports.itc.mockResolvedValue([line, { ...line, po_id: 'p2', po_number: 'PO-2', po_status: 'received' }])
    const ledger = await file(ITC_EXPORT, ['po_number', 'po_status'], {})
    expect(ledger).toContain('PO-1,Partial\r\n')
    expect(ledger).toContain('PO-2,Received\r\n')
  }, 20_000)

  it('gives the overview its last 30 days, whole with its key figures until something is unticked', async () => {
    const { OVERVIEW_EXPORT } = await load()
    reports.overview.mockResolvedValue({
      current: { revenue: 500, net_sales: 480, gross_profit: 200, inflow: 500, outflow: 120, net_cash: 380, refunds_issued: 20 },
      by_method: [{ key: 'card', amount: 400, count: 4 }, { key: 'bank_transfer', amount: 75, count: 1 }, { key: 'gift_card', amount: 25, count: 1 }],
      by_channel: [{ key: 'website', amount: 300, count: 3 }, { key: 'amazon', amount: 200, count: 2 }],
    })
    const overview = (channels: string[], methods: string[]) => file(OVERVIEW_EXPORT, ['label', 'amount'], { channels, methods })

    store.region = GERMANY
    const ways = ['bank_transfer', 'manual_method', 'cash', 'cheque', 'card', 'online', 'credit', 'wallet', 'unknown']
    const all = await overview(['website', 'store', 'b2b'], ways)
    expect(reports.overview).toHaveBeenLastCalledWith({ from: '2026-11-25', to: '2026-12-24' }, expect.anything())
    expect(all).toContain('Amazon,200.00')
    expect(all).toContain('Revenue,500.00,EUR')
    // Every way of paying by its name, a transfer not under cash.
    expect(all).toContain('Payment method,Inflow')
    expect(all).toContain('Card,400.00,EUR\r\nBank transfer,75.00,EUR\r\nGift Card,25.00,EUR\r\n')
    const website = await overview(['website'], ways)
    expect(website).toContain('Website,300.00')
    expect(website).not.toContain('Amazon')
    expect(website).not.toContain('Revenue,')

    store.region = INDIA_REGION
    expect(await overview(['website', 'amazon', 'myntra', 'ajio', 'flipkart', 'store', 'b2b'], [...ways, 'cod', 'marketplace', 'upi'])).toContain('Revenue,500.00')
    expect(reports.overview).toHaveBeenLastCalledWith({ from: '2026-11-26', to: '2026-12-25' }, expect.anything())
    const transfers = await overview(['website', 'store', 'b2b'], ['bank_transfer'])
    expect(transfers).not.toContain('Amazon')
    expect(transfers).toContain('Bank transfer,75.00')
    expect(transfers).not.toContain('Card,')
  }, 20_000)

  it('has no payouts of the Indian marketplaces', async () => {
    const { MARKETPLACE_SETTLEMENTS_EXPORT } = await load()
    await expect(exportSchema(MARKETPLACE_SETTLEMENTS_EXPORT, admin, new URLSearchParams())).resolves.toMatchObject({ title: 'Marketplace settlements' })
    store.region = GERMANY
    await expect(exportSchema(MARKETPLACE_SETTLEMENTS_EXPORT, admin, new URLSearchParams())).rejects.toMatchObject({ status: 403 })
  }, 20_000)
})
