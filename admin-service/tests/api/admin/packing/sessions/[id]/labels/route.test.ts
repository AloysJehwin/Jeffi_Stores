import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: vi.fn() }))
vi.mock('@/lib/packing/sessions', () => ({ loadBench: vi.fn() }))
vi.mock('@/lib/documents/label-pdf', () => ({ generateItemLabelPDF: vi.fn(async () => Buffer.from('%PDF')) }))
import { GET } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/labels/route'
import { requireAdminScope } from '@/lib/auth/jwt'
import { loadBench } from '@/lib/packing/sessions'
import { generateItemLabelPDF } from '@/lib/documents/label-pdf'
import { PackingError } from '@/lib/packing/types'

const auth = vi.mocked(requireAdminScope)
const pdf = vi.mocked(generateItemLabelPDF)
const deny = (status: number) => NextResponse.json({ error: 'no' }, { status })
const req = (qs: string) => new NextRequest(`http://localhost/api/admin/packing/sessions/s1/labels?${qs}`)
const ctx = { params: Promise.resolve({ id: 's1' }) }
const item = (id: string, qty: number, unit: string | null = 'pc', unitFactor: number | null = null) => ({ id, name: `Bolt ${id}`, sku: `B-${id}`, variantName: null, qty, unit, unitFactor })

beforeEach(() => {
  vi.clearAllMocks()
  auth.mockResolvedValue({ adminId: 'a1' } as any)
  vi.mocked(loadBench).mockResolvedValue({ order: { orderNumber: 'ORD-7' }, items: [item('i1', 10), item('i2', 2, 'set', 10)] } as any)
})

describe('GET /api/admin/packing/sessions/[id]/labels', () => {
  it('is refused without a session (401) or the packing:read scope (403)', async () => {
    auth.mockResolvedValueOnce(deny(401))
    expect((await GET(req('size=30x50'), ctx)).status).toBe(401)
    auth.mockResolvedValueOnce(deny(403))
    expect((await GET(req('size=30x50'), ctx)).status).toBe(403)
    expect(auth).toHaveBeenCalledWith(expect.anything(), 'packing:read')
  })

  it('needs a label size other than the shelf card', async () => {
    expect((await GET(req('size=nope'), ctx)).status).toBe(400)
    expect((await GET(req('size=shelf-card'), ctx)).status).toBe(400)
    expect(pdf).not.toHaveBeenCalled()
  })

  it('prints one label per line with the quantity in the selling unit', async () => {
    const res = await GET(req('size=30x50'), ctx)
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('application/pdf')
    expect(res.headers.get('Content-Disposition')).toMatch(/^inline; filename="Labels_ORD-7_[\d-]{10}\.pdf"/)
    const [lines, sheet, size] = pdf.mock.calls[0]
    expect(sheet).toBe(false)
    expect(size).toBe('30x50')
    expect(lines.map(l => l.quantity)).toEqual(['10 PCS', '2 SET'])
    expect(lines[1].conversion).toBe('1 SET = 10 PCS (20 PCS)')
    expect(lines[0].orderNumber).toBe('ORD-7')
  })

  it('prints one per unit for the ticked lines, on A4 sheets, as a download', async () => {
    const res = await GET(req('size=40x60&mode=unit&sheet=1&items=i2&download=1'), ctx)
    expect(res.headers.get('Content-Disposition')).toMatch(/^attachment;/)
    const [lines, sheet] = pdf.mock.calls[0]
    expect(sheet).toBe(true)
    expect(lines.map(l => l.unitOf)).toEqual(['1/2', '2/2'])
    expect(lines.every(l => l.quantity === '1 SET')).toBe(true)
  })

  it('says so when no line is left to label, and maps packing errors', async () => {
    expect((await GET(req('size=30x50&items=zzz'), ctx)).status).toBe(400)
    vi.mocked(loadBench).mockRejectedValueOnce(new PackingError('Session not found', 404))
    expect((await GET(req('size=30x50'), ctx)).status).toBe(404)
  })
})
