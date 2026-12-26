import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
// Jeffi Stores (the flagship) with no saved keys: its env keys apply.
vi.mock('@/lib/tenancy/tenant-context', () => ({
  billingTenantId: async () => '00000000-0000-0000-0000-000000000000',
  FLAGSHIP_TENANT_ID: '00000000-0000-0000-0000-000000000000',
}))
vi.mock('@/lib/tenant-registry', () => ({ getIntegrationCredential: async () => null }))

global.fetch = vi.fn()

import { generateIRN, cancelIRN, isEInvoiceConfigured, __resetTokenCacheForTests } from '@/lib/shipping/einvoice'
import type { EInvoicePayload } from '@/lib/shipping/einvoice'
import { einvoiceLine, einvoiceTotals } from '@/lib/shipping/einvoice-sums'
import type { GstItem } from '@/lib/gst/returns'
import { portalErrors, type SentInvoice } from '../helpers/einvoice-rules'

const MOCK_PAYLOAD: EInvoicePayload = {
  invoiceNumber: 'INV-2024-001',
  invoiceDate: '01/01/2024',
  supplyType: 'B2B',
  sellerGstin: '22AAAAA0000A1Z5',
  sellerLegalName: 'Seller Corp',
  sellerAddress1: '123 Seller Street',
  sellerCity: 'Raipur',
  sellerStateCode: '22',
  sellerPincode: 492001,
  buyerGstin: '22BBBBB0000B1Z5',
  buyerLegalName: 'Buyer Corp',
  buyerAddress1: '456 Buyer Street',
  buyerCity: 'Mumbai',
  buyerStateCode: '27',
  buyerPincode: 400001,
  buyerPos: '27',
  items: [
    {
      slNo: '1',
      productDesc: 'Bolt M8',
      isService: 'N',
      hsnCode: '7318',
      qty: 100,
      unit: 'NOS',
      unitPrice: 10,
      totalAmount: 1000,
      assAmt: 1000,
      gstRate: 18,
      igstAmt: 0,
      cgstAmt: 90,
      sgstAmt: 90,
      totalItemVal: 1180,
    },
  ],
  assVal: 1000,
  cgstVal: 90,
  sgstVal: 90,
  igstVal: 0,
  totalInvVal: 1180,
}

function setEnvVars() {
  process.env.EINVOICE_CLIENT_ID = 'client-id'
  process.env.EINVOICE_CLIENT_SECRET = 'client-secret'
  process.env.EINVOICE_USERNAME = 'user'
  process.env.EINVOICE_PASSWORD = 'pass'
  process.env.EINVOICE_GSTIN = '22AAAAA0000A1Z5'
}

function clearEnvVars() {
  delete process.env.EINVOICE_CLIENT_ID
  delete process.env.EINVOICE_CLIENT_SECRET
  delete process.env.EINVOICE_USERNAME
  delete process.env.EINVOICE_PASSWORD
  delete process.env.EINVOICE_GSTIN
}

// Helper: mock a successful auth response followed by a generate/cancel response
function mockAuthThen(...responses: any[]) {
  const mockFetch = vi.mocked(global.fetch)
  // Always prepend a fresh auth call so the module fetches a new token
  // (force-expire by using a past time — we can't reset the module cache directly)
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ Data: { AuthToken: `token-${Date.now()}` } }),
  } as Response)
  for (const r of responses) {
    mockFetch.mockResolvedValueOnce(r as Response)
  }
}

describe('isEInvoiceConfigured', () => {
  afterEach(() => clearEnvVars())

  it('returns false when env vars are absent', () => {
    clearEnvVars()
    expect(isEInvoiceConfigured()).toBe(false)
  })

  it('returns true when all env vars are set', () => {
    setEnvVars()
    expect(isEInvoiceConfigured()).toBe(true)
  })

  it('returns false when only some env vars are set', () => {
    clearEnvVars()
    process.env.EINVOICE_CLIENT_ID = 'id'
    expect(isEInvoiceConfigured()).toBe(false)
  })
})

describe('generateIRN', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetTokenCacheForTests()
  })

  afterEach(() => clearEnvVars())

  it('returns a stub result when not configured', async () => {
    clearEnvVars()
    const result = await generateIRN(MOCK_PAYLOAD)
    expect(result.status).toBe('stub')
    expect(result.irn).toContain('STUB-')
    expect(result.ackNo).toContain('STUB-ACK-')
  })

  it('stub irn contains the invoice number', async () => {
    clearEnvVars()
    const result = await generateIRN(MOCK_PAYLOAD)
    expect(result.irn).toContain('INV-2024-001')
  })

  it('calls auth endpoint when configured and returns generated IRN', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    // Auth call
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        Data: { AuthToken: 'test-token' },
      }),
    } as Response)
    // IRN call
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        Data: {
          Irn: 'test-irn-123',
          AckNo: 'ack-001',
          AckDt: '01/01/2024',
          SignedQRCode: 'qr-code',
        },
      }),
    } as Response)

    const result = await generateIRN(MOCK_PAYLOAD)
    expect(result.irn).toBe('test-irn-123')
    expect(result.ackNo).toBe('ack-001')
    expect(result.status).toBe('generated')
  })

  it('throws when auth fails', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    mockFetch.mockResolvedValueOnce({
      ok: false,
      statusText: 'Unauthorized',
      json: async () => ({ message: 'Invalid credentials' }),
    } as Response)

    await expect(generateIRN(MOCK_PAYLOAD)).rejects.toThrow('IRP auth failed')
  })

  it('throws when IRN generation response is not ok', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    // Auth succeeds
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: { AuthToken: 'tok' } }),
    } as Response)
    // IRN fails
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ message: 'duplicate invoice' }),
    } as Response)

    await expect(generateIRN(MOCK_PAYLOAD)).rejects.toThrow('IRN generation failed')
  })
})

describe('cancelIRN', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetTokenCacheForTests()
  })

  afterEach(() => clearEnvVars())

  it('throws when not configured', async () => {
    clearEnvVars()
    await expect(cancelIRN('irn-001', 1, 'test')).rejects.toThrow('e-Invoice credentials not configured')
  })

  it('calls cancel endpoint with correct payload', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    // Auth
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: { AuthToken: 'tok' } }),
    } as Response)
    // Cancel succeeds
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({}),
    } as Response)

    await cancelIRN('irn-001', 1, 'Data entry error')

    const cancelCall = mockFetch.mock.calls[1]
    const body = JSON.parse(cancelCall[1]!.body as string)
    expect(body.Irn).toBe('irn-001')
    expect(body.CnlRsn).toBe(1)
    expect(body.CnlRem).toBe('Data entry error')
  })

  it('throws when cancel API fails', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    // Auth
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: { AuthToken: 'tok' } }),
    } as Response)
    // Cancel failure
    mockFetch.mockResolvedValueOnce({
      ok: false,
      statusText: 'Bad Request',
      json: async () => ({ message: 'IRN already cancelled' }),
    } as Response)

    await expect(cancelIRN('irn-001', 2, 'test')).rejects.toThrow('IRN cancellation failed')
  })
})

// ---------------------------------------------------------------------------
// Token cache — hit path
// ---------------------------------------------------------------------------

describe('token cache re-use', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetTokenCacheForTests()
  })

  afterEach(() => clearEnvVars())

  it('reuses a cached token and does not call auth a second time', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)

    // First generateIRN: auth + invoice
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: { AuthToken: 'cached-token' } }),
    } as Response)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        Data: { Irn: 'irn-1', AckNo: 'ack-1', AckDt: '01/01/2024', SignedQRCode: 'qr' },
      }),
    } as Response)

    await generateIRN(MOCK_PAYLOAD)

    // Second generateIRN: should reuse the token (no second auth call)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        Data: { Irn: 'irn-2', AckNo: 'ack-2', AckDt: '01/01/2024', SignedQRCode: 'qr2' },
      }),
    } as Response)

    const result = await generateIRN(MOCK_PAYLOAD)
    expect(result.irn).toBe('irn-2')
    // Only 3 total fetch calls (auth + irn + irn) — no second auth
    expect(mockFetch).toHaveBeenCalledTimes(3)
  })
})

// ---------------------------------------------------------------------------
// generateIRN — additional error branches
// ---------------------------------------------------------------------------

describe('generateIRN – additional branches', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetTokenCacheForTests()
  })

  afterEach(() => clearEnvVars())

  it('throws with data.error when IRN response has error object', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: { AuthToken: 'tok' } }),
    } as Response)
    mockFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: { code: 'DUPLICATE', desc: 'Duplicate IRN' } }),
    } as Response)

    await expect(generateIRN(MOCK_PAYLOAD)).rejects.toThrow('IRN generation failed')
  })

  it('throws when res.ok but Data is missing', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: { AuthToken: 'tok' } }),
    } as Response)
    // res.ok=true but no Data field
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Status: 0, message: 'no data' }),
    } as Response)

    await expect(generateIRN(MOCK_PAYLOAD)).rejects.toThrow('IRN generation failed')
  })

  it('auth fails when AuthToken is missing from Data', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: {} }), // AuthToken missing
    } as Response)

    await expect(generateIRN(MOCK_PAYLOAD)).rejects.toThrow('IRP auth failed')
  })

  it('uses URP when buyerGstin is empty string', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: { AuthToken: 'tok' } }),
    } as Response)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        Data: { Irn: 'irn-x', AckNo: 'ack-x', AckDt: '01/01/2024', SignedQRCode: '' },
      }),
    } as Response)

    const payloadNoGstin: EInvoicePayload = { ...MOCK_PAYLOAD, buyerGstin: '' }
    await generateIRN(payloadNoGstin)

    const invoiceCall = mockFetch.mock.calls[1]
    const body = JSON.parse(invoiceCall[1]!.body as string)
    expect(body.BuyerDtls.Gstin).toBe('URP')
  })

  it('sends where the goods go as ShipDtls only for a consignee apart from the buyer', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    const ok = (Data: object) => ({ ok: true, json: async () => ({ Data }) }) as Response
    const irn = { Irn: 'irn-x', AckNo: 'ack-x', AckDt: '01/01/2024', SignedQRCode: '' }
    mockFetch.mockResolvedValueOnce(ok({ AuthToken: 'tok' })).mockResolvedValueOnce(ok(irn))
    await generateIRN(MOCK_PAYLOAD)
    expect(JSON.parse(mockFetch.mock.calls[1][1]!.body as string)).not.toHaveProperty('ShipDtls')
    mockFetch.mockResolvedValueOnce(ok(irn))
    await generateIRN({ ...MOCK_PAYLOAD, consignee: { legalName: 'Ravi Kumar', address1: '4 Lake View Road', city: 'Mysuru', pincode: 570001, stateCode: '29' } })
    const body = JSON.parse(mockFetch.mock.calls.at(-1)![1]!.body as string)
    expect(body.ShipDtls).toEqual({ LglNm: 'Ravi Kumar', TrdNm: 'Ravi Kumar', Addr1: '4 Lake View Road', Loc: 'Mysuru', Pin: 570001, Stcd: '29' })
  })

  it('sends an export with the country it goes to, and its shipping bill once there is one', async () => {
    setEnvVars()
    const mockFetch = vi.mocked(global.fetch)
    const ok = (Data: object) => ({ ok: true, json: async () => ({ Data }) }) as Response
    const irn = { Irn: 'irn-x', AckNo: 'ack-x', AckDt: '01/01/2024', SignedQRCode: '' }
    const abroad: EInvoicePayload = { ...MOCK_PAYLOAD, supplyType: 'EXPWP', buyerGstin: '', buyerStateCode: '96', buyerPos: '96', buyerPincode: 999999 }
    const sent = () => JSON.parse(mockFetch.mock.lastCall![1]!.body as string)
    mockFetch.mockResolvedValueOnce(ok({ AuthToken: 'tok' })).mockResolvedValueOnce(ok(irn))
    await generateIRN({ ...abroad, exported: { country: 'US', shippingBillNo: '1234567', shippingBillDate: '06/03/2025', portCode: 'INMAA1', currency: 'USD' } })
    expect(sent()).toMatchObject({ TranDtls: { SupTyp: 'EXPWP' }, BuyerDtls: { Gstin: 'URP', Pos: '96', Stcd: '96', Pin: 999999 } })
    expect(sent().ExpDtls).toEqual({ CntCode: 'US', ShipBNo: '1234567', ShipBDt: '06/03/2025', Port: 'INMAA1', ForCur: 'USD' })
    mockFetch.mockResolvedValueOnce(ok(irn))
    await generateIRN({ ...abroad, supplyType: 'EXPWOP', exported: { country: 'DE', shippingBillNo: null } })
    expect(sent().TranDtls.SupTyp).toBe('EXPWOP')
    expect(sent().ExpDtls).toEqual({ CntCode: 'DE' })
    mockFetch.mockResolvedValueOnce(ok(irn))
    await generateIRN(MOCK_PAYLOAD)
    expect(sent()).not.toHaveProperty('ExpDtls')
  })

  it('uses EINVOICE_BASE_URL when set', async () => {
    setEnvVars()
    process.env.EINVOICE_BASE_URL = 'https://custom-irp.example.com'
    const mockFetch = vi.mocked(global.fetch)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ Data: { AuthToken: 'tok' } }),
    } as Response)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        Data: { Irn: 'irn-y', AckNo: 'ack-y', AckDt: '01/01/2024', SignedQRCode: '' },
      }),
    } as Response)

    await generateIRN(MOCK_PAYLOAD)

    const authCall = mockFetch.mock.calls[0]
    expect(authCall[0] as string).toContain('https://custom-irp.example.com')
    delete process.env.EINVOICE_BASE_URL
  })
})

// The orders themselves: admin-service/integration-tests/api-db/einvoice-sums.test.ts.
describe('what the portal adds up', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    __resetTokenCacheForTests()
    setEnvVars()
  })
  afterEach(clearEnvVars)

  const LINE = { product_name: 'Washer', hsn_code: '7318', uqc: 'NOS', gst_rate: '18', quantity: '1', taxable_amount: '1000.00', cgst_amount: '90.00', sgst_amount: '90.00', igst_amount: '0.00', total_price: '1180.00' }
  const sent = async (lines: Partial<GstItem>[], total: number, charges = 0, discounts = 0): Promise<SentInvoice> => {
    const ok = (Data: object) => ({ ok: true, json: async () => ({ Data }) }) as Response
    vi.mocked(global.fetch).mockResolvedValueOnce(ok({ AuthToken: 'tok' })).mockResolvedValueOnce(ok({ Irn: 'i', AckNo: 'a', AckDt: 'd', SignedQRCode: '' }))
    const items = lines.map((l, k) => einvoiceLine({ ...LINE, ...l }, k))
    await generateIRN({ ...MOCK_PAYLOAD, buyerPos: '22', items, ...einvoiceTotals(items, { total, charges, discounts }) })
    return JSON.parse(vi.mocked(global.fetch).mock.lastCall![1]!.body as string)
  }

  it('a price of three places over ten thousand pieces: rounded up, less the difference', async () => {
    const b = await sent([{ quantity: '10000', taxable_amount: '706.78', cgst_amount: '63.61', sgst_amount: '63.61', total_price: '834.00' }], 834)
    expect(b.ItemList[0]).toMatchObject({ Qty: 10000, UnitPrice: 0.071, TotAmt: 710, Discount: 3.22, AssAmt: 706.78 })
    expect(portalErrors(b)).toEqual([])
  })

  it('goods by the metre in their own unit, a digital product and a SAC as services', async () => {
    const b = await sent([{ uqc: 'mtr', quantity: '2.500', pieces: '2.500' }, { service: true, hsn_code: '4901' }, { uqc: 'NA', hsn_code: '998719' }], 3540)
    expect(b.ItemList.map(i => [i.Qty, i.Unit, i.UnitPrice, i.IsServc])).toEqual([[2.5, 'MTR', 400, 'N'], [1, 'OTH', 1000, 'Y'], [1, 'OTH', 1000, 'Y']])
    expect(portalErrors(b)).toEqual([])
  })

  it.each([
    ['delivery and a coupon by their names', 1130, 50, 100, { OthChrg: 50, Discount: 100, RndOffAmt: 0 }],
    ['paise as rounding', 1179.6, 0, 0, { OthChrg: 0, Discount: 0, RndOffAmt: -0.4 }],
    ['more, which the order does not name, as another charge', 1250.5, 50, 0, { OthChrg: 70.5, Discount: 0, RndOffAmt: 0 }],
    ['less, as a discount', 1000, 0, 80, { OthChrg: 0, Discount: 180, RndOffAmt: 0 }],
  ])('tells what lies between the lines and the total: %s', async (_what, total, charges, discounts, told) => {
    const b = await sent([{}], total, charges, discounts)
    expect(b.ValDtls).toMatchObject({ AssVal: 1000, CgstVal: 90, SgstVal: 90, TotInvVal: total, ...told })
    expect(portalErrors(b)).toEqual([])
  })

  it.each([
    ['2192 line 1', (b: SentInvoice) => (b.ItemList[0].UnitPrice = 1180)],
    ['2193 line 1', (b: SentInvoice) => (b.ItemList[0].TotAmt = 1000.5)],
    ['2194 line 1', (b: SentInvoice) => (b.ItemList[0].OthChrg = 2)],
    ['2227 line 1', (b: SentInvoice) => (b.ItemList[0].SgstAmt = 90.01)],
    ['2234 line 1', (b: SentInvoice) => (b.ItemList[0].GstRt = 28)],
    ['2235 line 1', (b: SentInvoice) => (b.BuyerDtls.Pos = '27')],
    ['2182', (b: SentInvoice) => (b.ValDtls.AssVal = 1180)],
    ['2184', (b: SentInvoice) => (b.ValDtls.CgstVal = 90.01)],
    ['2189', (b: SentInvoice) => (b.ValDtls.TotInvVal = 1182)],
  ])('is checked here as there: %s', async (code, spoil) => {
    const b = await sent([{}], 1180)
    expect(portalErrors(b)).toEqual([])
    spoil(b)
    expect(portalErrors(b)).toContain(code)
  })
})
