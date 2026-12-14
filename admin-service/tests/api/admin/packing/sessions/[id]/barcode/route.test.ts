import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const m = vi.hoisted(() => ({ requireAdminScope: vi.fn(), saveScannedBarcode: vi.fn(), audit: vi.fn() }))
vi.mock('@/lib/auth/jwt', () => ({ requireAdminScope: m.requireAdminScope }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: m.audit }))
vi.mock('@/lib/gtin-sync/scan', () => ({ saveScannedBarcode: m.saveScannedBarcode }))

import { POST } from '@admin/app/api/(admin)/admin/packing/sessions/[id]/barcode/route'
import { BarcodeError } from '@/lib/gtin-sync/types'

const S = '11111111-1111-4111-8111-111111111111'
const I = '22222222-2222-4222-8222-222222222222'
const post = (body: unknown) => POST(new NextRequest(`https://acme.jeffistores.in/api/admin/packing/sessions/${S}/barcode`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id: S }) })

beforeEach(() => {
  vi.clearAllMocks()
  m.requireAdminScope.mockResolvedValue({ adminId: 'a1', email: 'o@x.test' })
})

describe('packing session barcode route', () => {
  it('saves the scanned code to the line and logs it', async () => {
    m.saveScannedBarcode.mockResolvedValue({ level: 'variant', unitId: 'v1' })
    expect((await post({ code: '4006381333931', itemId: I })).status).toBe(200)
    expect(m.requireAdminScope).toHaveBeenCalledWith(expect.anything(), 'packing:write')
    expect(m.saveScannedBarcode).toHaveBeenCalledWith(S, I, '4006381333931', 'o@x.test')
    expect(m.audit).toHaveBeenCalled()
  })
  it('needs packing:write', async () => {
    m.requireAdminScope.mockResolvedValue(NextResponse.json({ error: 'no' }, { status: 403 }))
    expect((await post({ code: '4006381333931', itemId: I })).status).toBe(403)
    expect(m.saveScannedBarcode).not.toHaveBeenCalled()
  })
  it('validates the body and passes the rule errors on (a unit that has a barcode is not overwritten)', async () => {
    expect((await post({ code: '4006381333931' })).status).toBe(400)
    m.saveScannedBarcode.mockRejectedValue(new BarcodeError('That unit already has a barcode.', 409))
    expect((await post({ code: '4006381333931', itemId: I })).status).toBe(409)
  })
})
