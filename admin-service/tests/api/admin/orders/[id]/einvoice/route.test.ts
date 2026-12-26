import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('@/lib/marketplace/order-guard', async orig => ({ ...(await orig<typeof import('@/lib/marketplace/order-guard')>()), marketplaceRefusalFor: vi.fn(async () => null) }))

vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shipping/einvoice', () => ({ generateIRN: vi.fn(), cancelIRN: vi.fn() }))
vi.mock('@/lib/shipping/gst-api-creds', () => ({
  GstApiNotConnectedError: class GstApiNotConnectedError extends Error {
    constructor(
      public provider: string,
      message = 'connect GST'
    ) {
      super(message)
    }
  },
}))

import { POST, DELETE } from '@admin/app/api/(admin)/admin/orders/[id]/einvoice/route'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope } from '@/lib/auth/scopes'
import { queryOne, queryMany } from '@/lib/shared/db'
import { generateIRN, cancelIRN } from '@/lib/shipping/einvoice'
import { GstApiNotConnectedError } from '@/lib/shipping/gst-api-creds'

const admin = { adminId: 'a1', username: 'admin', role: 'admin', scopes: [] }
const ctx = { params: Promise.resolve({ id: 'o1' }) }
const post = () => POST(new NextRequest('http://localhost/x', { method: 'POST' }), ctx)
const del = (body?: unknown) =>
  DELETE(new NextRequest('http://localhost/x', { method: 'DELETE', body: body ? JSON.stringify(body) : undefined }), ctx)

const order = {
  invoice_number: 'INV-1',
  invoice_date: '2025-03-04T00:00:00Z',
  created_at: '2025-03-04T00:00:00Z',
  total_amount: '118',
  taxable_amount: '100',
  cgst_amount: '9',
  sgst_amount: '9',
  igst_amount: '0',
  full_name: 'Buyer',
}

describe('einvoice route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue(admin)
    vi.mocked(hasScope).mockReturnValue(true)
  })

  describe('POST', () => {
    it('returns 401 / 403 on auth failure', async () => {
      vi.mocked(authenticateAdmin).mockResolvedValue(null)
      expect((await post()).status).toBe(401)
      vi.mocked(authenticateAdmin).mockResolvedValue(admin)
      vi.mocked(hasScope).mockReturnValue(false)
      expect((await post()).status).toBe(403)
      expect(generateIRN).not.toHaveBeenCalled()
    })

    it('returns 404 for an unknown order and 422 without an invoice', async () => {
      vi.mocked(queryOne).mockResolvedValueOnce(null)
      expect((await post()).status).toBe(404)
      vi.mocked(queryOne).mockResolvedValueOnce({ ...order, invoice_number: null })
      expect((await post()).status).toBe(422)
    })

    it('returns 409 when the IRN already exists', async () => {
      vi.mocked(queryOne).mockResolvedValueOnce({ ...order, irn: 'IRN1', irn_status: 'generated' })
      const res = await post()
      expect(res.status).toBe(409)
      expect((await res.json()).irn).toBe('IRN1')
    })

    it('generates the IRN from the order lines and stores it', async () => {
      vi.mocked(queryOne).mockResolvedValueOnce(order).mockResolvedValueOnce(null)
      vi.mocked(queryMany)
        .mockResolvedValueOnce([
          { product_name: 'P', quantity: 2, unit_price: '50', total_price: '100', taxable_amount: '100', cgst_amount: '9', sgst_amount: '9', igst_amount: '0', gst_rate: '18', hsn_code: '1234' },
        ])
        .mockResolvedValueOnce([{ key: 'business_gstin', value: '33AAAAA' }])
      vi.mocked(generateIRN).mockResolvedValue({ irn: 'IRN9', ackNo: '55', ackDt: 'd', signedQRCode: 'qr', status: 'generated' } as never)
      const res = await post()
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ success: true, irn: 'IRN9', configured: true })
      const payload = vi.mocked(generateIRN).mock.calls[0][0]
      expect(payload).toMatchObject({ invoiceNumber: 'INV-1', invoiceDate: '04/03/2025', supplyType: 'B2C', sellerGstin: '33AAAAA', totalInvVal: 118 })
      expect(payload.items[0]).toMatchObject({ hsnCode: '1234', qty: 2, totalItemVal: 118 })
      expect(payload).not.toHaveProperty('consignee')
      const upd = vi.mocked(queryOne).mock.calls[1]
      expect(upd[0]).toMatch(/UPDATE orders SET/)
      expect((upd[1] as unknown[])[0]).toBe('IRN9')
      expect((upd[1] as unknown[])[5]).toBe('o1')
    })

    it('sends CGST and SGST of a line alike when its tax has an odd paisa', async () => {
      const line = (taxable: string, cgst: string, sgst: string, igst = '0') => ({ product_name: 'P', quantity: 1, unit_price: taxable, total_price: taxable, taxable_amount: taxable, cgst_amount: cgst, sgst_amount: sgst, igst_amount: igst, gst_rate: '18' })
      vi.mocked(queryOne).mockResolvedValueOnce({ ...order, taxable_amount: '199.67', cgst_amount: '17.98', sgst_amount: '17.96', total_amount: '235.61' }).mockResolvedValueOnce(null)
      vi.mocked(queryMany).mockResolvedValueOnce([line('100', '9', '9'), line('99.67', '8.98', '8.96'), line('50.06', '4.51', '4.50')]).mockResolvedValueOnce([])
      vi.mocked(generateIRN).mockResolvedValue({ irn: 'IRN9', status: 'generated' } as never)
      expect((await post()).status).toBe(200)
      const { items, cgstVal, sgstVal } = vi.mocked(generateIRN).mock.calls[0][0]
      expect(items.map(i => [i.cgstAmt, i.sgstAmt, i.totalItemVal])).toEqual([[9, 9, 118], [8.97, 8.97, 117.61], [4.51, 4.51, 59.08]])
      expect([cgstVal, sgstVal]).toEqual([22.48, 22.48])
    })

    it.each([
      ['its name', { state: 'Karnataka', postal_code: '560001' }, '29'],
      ['the PIN, when the name is not in the list', { state: 'Tamilnadu', postal_code: '605001' }, '34'],
      ["the store's own, when neither says", { state: null, postal_code: null }, '33'],
    ])("names the buyer's state by %s", async (_by, address, code) => {
      vi.mocked(queryOne).mockResolvedValueOnce({ ...order, ...address }).mockResolvedValueOnce(null)
      vi.mocked(queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([{ key: 'business_state_code', value: '33' }])
      vi.mocked(generateIRN).mockResolvedValue({ irn: 'IRN9', status: 'generated' } as never)
      expect((await post()).status).toBe(200)
      expect(vi.mocked(generateIRN).mock.calls[0][0]).toMatchObject({ buyerStateCode: code, buyerPos: code })
    })

    // A store in Karnataka sends goods to Mysuru for a buyer in Chennai.
    const APART = {
      ...order, full_name: 'Ravi Kumar', address_line1: '4 Lake View Road', city: 'Mysuru', state: 'Karnataka', postal_code: '570001',
      address_phone: '9000000001',
      billing_address: { full_name: 'Asha Traders', address_line1: '4 Mount Road', city: 'Chennai', state: 'Tamil Nadu', postal_code: '600002', phone: '9000000002' },
    }
    it.each([
      ['with a GSTIN, in its state', '33AAAPS1234S1ZH', '33'],
      ['without one, where the goods go', null, '29'],
    ])('names a buyer billed apart, %s, and the consignee apart', async (_how, gstin, pos) => {
      vi.mocked(queryOne).mockResolvedValueOnce({ ...APART, buyer_gstin: gstin }).mockResolvedValueOnce(null)
      vi.mocked(queryMany).mockResolvedValueOnce([]).mockResolvedValueOnce([{ key: 'business_state_code', value: '29' }])
      vi.mocked(generateIRN).mockResolvedValue({ irn: 'IRN9', status: 'generated' } as never)
      expect((await post()).status).toBe(200)
      expect(vi.mocked(generateIRN).mock.calls[0][0]).toMatchObject({
        buyerLegalName: 'Asha Traders', buyerAddress1: '4 Mount Road', buyerCity: 'Chennai', buyerStateCode: '33', buyerPincode: 600002, buyerPos: pos,
        consignee: { legalName: 'Ravi Kumar', address1: '4 Lake View Road', city: 'Mysuru', pincode: 570001, stateCode: '29' },
      })
    })

    it('returns 422 with code when the GST API is not connected', async () => {
      vi.mocked(queryOne).mockResolvedValueOnce(order)
      vi.mocked(queryMany).mockResolvedValue([])
      vi.mocked(generateIRN).mockRejectedValue(new GstApiNotConnectedError('einvoice', 'connect GST'))
      const res = await post()
      expect(res.status).toBe(422)
      expect(await res.json()).toEqual({ error: 'connect GST', code: 'not_connected' })
    })

    it('returns 500 on any other failure', async () => {
      vi.mocked(queryOne).mockRejectedValue(new Error('db'))
      expect((await post()).status).toBe(500)
    })
  })

  describe('DELETE', () => {
    it('returns 401 / 403 on auth failure', async () => {
      vi.mocked(authenticateAdmin).mockResolvedValue(null)
      expect((await del()).status).toBe(401)
      vi.mocked(authenticateAdmin).mockResolvedValue(admin)
      vi.mocked(hasScope).mockReturnValue(false)
      expect((await del()).status).toBe(403)
    })

    it('returns 404, 422 and 409 for missing order, no IRN and already cancelled', async () => {
      vi.mocked(queryOne).mockResolvedValueOnce(null)
      expect((await del()).status).toBe(404)
      vi.mocked(queryOne).mockResolvedValueOnce({ irn: null })
      expect((await del()).status).toBe(422)
      vi.mocked(queryOne).mockResolvedValueOnce({ irn: 'I', irn_status: 'cancelled' })
      expect((await del()).status).toBe(409)
      expect(cancelIRN).not.toHaveBeenCalled()
    })

    it('cancels a real IRN with the given reason and marks the order', async () => {
      vi.mocked(queryOne).mockResolvedValue({ irn: 'IRN1', irn_status: 'generated' })
      const res = await del({ reason: 2, remark: 'dup' })
      expect(res.status).toBe(200)
      expect(cancelIRN).toHaveBeenCalledWith('IRN1', 2, 'dup')
      expect(vi.mocked(queryOne).mock.calls[1][0]).toMatch(/irn_status = 'cancelled'/)
    })

    it('skips the API for a stub IRN and defaults the reason', async () => {
      vi.mocked(queryOne).mockResolvedValue({ irn: 'STUB-1', irn_status: 'generated' })
      expect((await del()).status).toBe(200)
      expect(cancelIRN).not.toHaveBeenCalled()
    })

    it('returns 500 when cancellation fails', async () => {
      vi.mocked(queryOne).mockResolvedValue({ irn: 'IRN1', irn_status: 'generated' })
      vi.mocked(cancelIRN).mockRejectedValue(new Error('gst'))
      expect((await del()).status).toBe(500)
    })
  })
})
