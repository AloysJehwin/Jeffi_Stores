import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))

vi.mock('@/lib/auth/jwt', () => ({
  authenticateAdmin: vi.fn(),
}))

import { GET } from '@admin/app/api/(admin)/admin/gst/gstr3b/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryOne, queryMany } from '@/lib/shared/db'

const mockAuth = vi.mocked(authenticateAdmin)
const mockQueryOne = vi.mocked(queryOne)
const mockQueryMany = vi.mocked(queryMany)

const superAdmin = {
  adminId: 'a1',
  username: 'admin',
  role: 'administrator',
  scopes: [],
}
const regularAdmin = {
  adminId: 'a2',
  username: 'staff',
  role: 'admin',
  scopes: ['gst'],
}

function makeReq(params: Record<string, string> = {}) {
  const url = new URL('http://localhost/api/admin/gst/gstr3b')
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return new NextRequest(url.toString())
}

const outwardRow = {
  total_taxable: '10000',
  total_cgst: '900',
  total_sgst: '900',
  total_igst: '0',
  invoice_count: 5,
}

const byRateRows = [
  { gst_rate: '18', is_igst: false, buyer_gstin: null, taxable: '10000', cgst: '900', sgst: '900', igst: '0' },
]

const settingsRows = [
  { key: 'business_gstin', value: '22AAAAA0000A1Z5' },
  { key: 'business_legal_name', value: 'Test Corp' },
]

beforeEach(() => {
  vi.clearAllMocks()
})

describe('GET /api/admin/gst/gstr3b', () => {
  it('returns 401 when unauthenticated', async () => {
    mockAuth.mockResolvedValue(null)
    const res = await GET(makeReq({ from: '2024-01-01', to: '2024-01-31' }))
    expect(res.status).toBe(401)
  })

  it('returns 403 when admin lacks gst:read scope', async () => {
    mockAuth.mockResolvedValue(regularAdmin)
    const res = await GET(makeReq({ from: '2024-01-01', to: '2024-01-31' }))
    expect(res.status).toBe(403)
  })

  it('returns 400 when from param missing', async () => {
    mockAuth.mockResolvedValue(superAdmin)
    const res = await GET(makeReq({ to: '2024-01-31' }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/from/)
  })

  it('returns 400 when to param missing', async () => {
    mockAuth.mockResolvedValue(superAdmin)
    const res = await GET(makeReq({ from: '2024-01-01' }))
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/to/)
  })

  it('returns 400 when both params missing', async () => {
    mockAuth.mockResolvedValue(superAdmin)
    const res = await GET(makeReq())
    expect(res.status).toBe(400)
  })

  it('returns JSON GSTR-3B on happy path', async () => {
    mockAuth.mockResolvedValue(superAdmin)
    mockQueryOne.mockResolvedValue(outwardRow)
    mockQueryMany
      .mockResolvedValueOnce(byRateRows) // byRate
      .mockResolvedValueOnce(settingsRows) // settings
    const res = await GET(makeReq({ from: '2024-01-01', to: '2024-01-31' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.gstin).toBe('22AAAAA0000A1Z5')
    expect(body.legalName).toBe('Test Corp')
    expect(body.summary.totalInvoices).toBe(5)
    expect(body.table31).toBeDefined()
  })

  it('returns CSV when format=csv', async () => {
    mockAuth.mockResolvedValue(superAdmin)
    mockQueryOne.mockResolvedValue(outwardRow)
    mockQueryMany.mockResolvedValueOnce(byRateRows).mockResolvedValueOnce(settingsRows)
    const res = await GET(makeReq({ from: '2024-01-01', to: '2024-01-31', format: 'csv' }))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('text/csv')
    expect(res.headers.get('Content-Disposition')).toMatch(/GSTR3B/)
  })

  it('writes 3.1(b) and the rates of the exports in a period that has some', async () => {
    const csv = async (outward: object, rates: object[]) => {
      mockAuth.mockResolvedValue(superAdmin)
      mockQueryOne.mockResolvedValue(outward)
      mockQueryMany.mockResolvedValueOnce(rates).mockResolvedValueOnce(settingsRows)
      return (await GET(makeReq({ from: '2024-01-01', to: '2024-01-31', format: 'csv' }))).text()
    }
    expect(await csv(outwardRow, byRateRows)).not.toMatch(/export/i)
    const abroad = { gst_rate: '18', is_igst: true, b2c: true, exported: true, taxable: '2297.71', cgst: '0', sgst: '0', igst: '413.59' }
    const text = await csv({ ...outwardRow, total_taxable: '12297.71', total_igst: '413.59', export_taxable: '2297.71', export_igst: '413.59' }, [...byRateRows, abroad])
    expect(text).toContain('3.1 Outward Supplies\nTaxable Value,Integrated Tax,Central Tax,State/UT Tax,Cess\n10000,0,900,900,0\n')
    expect(text).toContain('3.1(b) Zero Rated Supplies (Exports)\nTaxable Value,Integrated Tax,Cess\n2297.71,413.59,0\n')
    expect(text).toContain('18%,Export,2297.71,0,0,413.59')
    expect(text).toContain('IGST,413.59')
  })

  it('handles null outward row gracefully', async () => {
    mockAuth.mockResolvedValue(superAdmin)
    mockQueryOne.mockResolvedValue(null)
    mockQueryMany.mockResolvedValueOnce([]).mockResolvedValueOnce([])
    const res = await GET(makeReq({ from: '2024-02-01', to: '2024-02-28' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.summary.totalInvoices).toBe(0)
    expect(body.summary.totalTax).toBe(0)
  })

  it('returns 500 on db error', async () => {
    mockAuth.mockResolvedValue(superAdmin)
    mockQueryOne.mockRejectedValue(new Error('db connection failed'))
    const res = await GET(makeReq({ from: '2024-01-01', to: '2024-01-31' }))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toMatch(/db connection failed/)
  })
})
