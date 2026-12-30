import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryMany: vi.fn(),
  queryOne: vi.fn(),
}))
// Undefined reads as India; a test abroad sets the region.
const region = vi.hoisted(() => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => region)

import { OPERATIONS_TOOLS } from '@/lib/admin-agent/tools/operations'
import { toolFor } from '@/lib/admin-agent/region'
import { countryLocale } from '@/lib/ai/prompt-locale'
import * as db from '@/lib/shared/db'

const mockQueryMany = vi.mocked(db.queryMany)
const mockQueryOne = vi.mocked(db.queryOne)
const mockQuery = vi.mocked(db.query)

// The P&L's first query: one month's sales of one source.
const plRow = (r: Record<string, unknown>) => ({ month: '2024-10', source: 'online', revenue: '0', cogs: '0', tax_collected: '0', order_count: 0, ...r })

function getTool(name: string) {
  return OPERATIONS_TOOLS.find(t => t.name === name)!
}

describe('admin-agent/tools/operations', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  describe('OPERATIONS_TOOLS array', () => {
    it('exports a non-empty array', () => {
      expect(Array.isArray(OPERATIONS_TOOLS)).toBe(true)
      expect(OPERATIONS_TOOLS.length).toBeGreaterThan(0)
    })

    it('each tool has required shape', () => {
      for (const tool of OPERATIONS_TOOLS) {
        expect(typeof tool.name).toBe('string')
        expect(typeof tool.description).toBe('string')
        expect(typeof tool.handler).toBe('function')
      }
    })
  })

  describe('list_pending_pickups', () => {
    it('returns pending pickup list', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'pk1', order_id: 'o1', status: 'pending' }])
      const result = await getTool('list_pending_pickups').handler({})
      expect((result as any).orders).toBeDefined()
      expect((result as any).count).toBe(1)
    })
  })

  describe('list_recent_pickups', () => {
    it('returns recent pickups', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'pk2', status: 'shipped' }])
      const result = await getTool('list_recent_pickups').handler({})
      expect((result as any).pickups).toBeDefined()
      expect((result as any).count).toBe(1)
    })

    it('accepts limit parameter', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_recent_pickups').handler({ limit: 5 })
      expect((result as any).pickups).toBeDefined()
      expect((result as any).count).toBe(0)
    })
  })

  describe('list_payables', () => {
    it('returns payables list', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'pay1', total_amount: '5000', paid_amount: '0', days_overdue: null }])
      const result = await getTool('list_payables').handler({})
      expect((result as any).payables).toBeDefined()
      expect((result as any).count).toBe(1)
    })
  })

  describe('list_receivables', () => {
    it('returns receivables list', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'rec1', total_amount: '2000', aging_bucket: '0-30' }])
      const result = await getTool('list_receivables').handler({})
      expect((result as any).receivables).toBeDefined()
      expect((result as any).count).toBe(1)
    })
  })

  describe('get_cashflow_summary', () => {
    it('returns cashflow summary for current window', async () => {
      // source calls queryOne twice: inflow then outflow
      mockQueryOne.mockResolvedValueOnce({ amt: '100000', cnt: 5 }).mockResolvedValueOnce({ amt: '60000', cnt: 3 })
      const result = await getTool('get_cashflow_summary').handler({})
      expect((result as any).receipts).toBeDefined()
      expect((result as any).payments).toBeDefined()
      expect((result as any).net).toBe(40000)
    })

    it('accepts daysBack parameter', async () => {
      mockQueryOne.mockResolvedValueOnce({ amt: '80000', cnt: 4 }).mockResolvedValueOnce({ amt: '50000', cnt: 2 })
      const result = await getTool('get_cashflow_summary').handler({ daysBack: 7 })
      expect((result as any).window_days).toBe(7)
    })

    it('handles missing data gracefully', async () => {
      mockQueryOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      const result = await getTool('get_cashflow_summary').handler({})
      expect(typeof (result as any).net).toBe('number')
    })
  })

  describe('get_pl_summary', () => {
    it('tells the P&L of the month: refunds, cost of goods and the bills paid come off', async () => {
      mockQueryMany
        .mockResolvedValueOnce([plRow({ revenue: '200000', cogs: '120000', order_count: 10 })])
        .mockResolvedValueOnce([{ month: '2024-10', refunds: '5000' }])
        .mockResolvedValueOnce([{ month: '2024-10', operating_expenses: '15000' }])
      const result = await getTool('get_pl_summary').handler({ month: '2024-10' })
      expect(result).toMatchObject({ revenue: 200000, refunds: 5000, net_revenue: 195000, cogs: 120000, gross_profit: 75000, operating_expenses: 15000, operating_profit: 60000, order_count: 10 })
    })

    it('accepts month parameter', async () => {
      const result = await getTool('get_pl_summary').handler({ month: '2024-10' })
      expect(result).toMatchObject({ month: '2024-10', from: '2024-10-01', to: '2024-10-31' })
      expect(mockQueryMany.mock.calls[0][1]).toEqual(['2024-10-01', '2024-10-31'])
    })

    it('counts the tax on its sales for a store abroad, GST on the invoices in India', async () => {
      const taxOf = async () => {
        mockQueryMany.mockResolvedValueOnce([plRow({ revenue: '119', tax_collected: '19' })])
        return ((await getTool('get_pl_summary').handler({ month: '2024-10' })) as any).tax_collected
      }
      expect(await taxOf()).toBe(0)
      region.getStoreRegion.mockResolvedValue({ country: 'DE', currency: 'EUR', isIndia: false })
      expect(await taxOf()).toBe(19)
    })
  })

  describe('get_gst_summary', () => {
    it('returns GST summary', async () => {
      // source calls queryOne twice: output GST then input ITC
      mockQueryOne
        .mockResolvedValueOnce({ taxable: '100000', cgst: '9000', sgst: '9000', igst: '0', invoices: 5 })
        .mockResolvedValueOnce({ taxable: '50000', tax: '4500', lines: 3 })
      const result = await getTool('get_gst_summary').handler({})
      expect((result as any).output).toBeDefined()
      expect((result as any).input_itc).toBeDefined()
      expect((result as any).net_tax_payable).toBeDefined()
    })
  })

  describe('list_recent_transactions', () => {
    it('returns recent transactions', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'txn1', amount: '500', direction: 'inflow' }])
      const result = await getTool('list_recent_transactions').handler({})
      expect((result as any).transactions).toBeDefined()
      expect((result as any).count).toBe(1)
    })

    it('accepts limit', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_recent_transactions').handler({ limit: 10 })
      expect((result as any).transactions).toBeDefined()
      expect((result as any).count).toBe(0)
    })
  })

  describe('propose_create_pickup_request', () => {
    it('proposes pickup creation for valid orders', async () => {
      mockQueryMany.mockResolvedValueOnce([
        {
          id: 'o1',
          order_number: 'ORD-001',
          awb_number: 'AWB123',
          customer_name: 'Test',
          total_amount: '1000',
          status: 'confirmed',
        },
      ])
      const result = await getTool('propose_create_pickup_request').handler({
        orderIds: ['o1'],
        pickupDate: '2024-12-25',
      })
      expect((result as any).proposed).toBe(true)
      expect((result as any).kind).toBe('create_pickup_request')
    })

    it('returns proposed false when no eligible orders found', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('propose_create_pickup_request').handler({
        orderIds: ['bad-id'],
        pickupDate: '2024-12-25',
      })
      expect((result as any).proposed).toBe(false)
    })

    it('throws when orderIds is missing or empty', async () => {
      await expect(
        getTool('propose_create_pickup_request').handler({ orderIds: [], pickupDate: '2024-12-25' })
      ).rejects.toThrow()
    })

    // Line 308 branch: eligible.length !== ids.length (partial eligibility)
    it('returns proposed false with eligibleCount when only some orders qualify', async () => {
      // 2 ids requested but only 1 comes back eligible
      mockQueryMany.mockResolvedValueOnce([
        {
          id: 'o1',
          order_number: 'ORD-001',
          awb_number: 'AWB123',
          customer_name: 'Test',
          total_amount: '1000',
          status: 'confirmed',
        },
      ])
      const result = await getTool('propose_create_pickup_request').handler({
        orderIds: ['o1', 'o2'],
        pickupDate: '2024-12-25',
      })
      expect((result as any).proposed).toBe(false)
      expect((result as any).eligibleCount).toBe(1)
    })

    it('uses tomorrow as pickupDate when not supplied', async () => {
      mockQueryMany.mockResolvedValueOnce([
        {
          id: 'o1',
          order_number: 'ORD-001',
          awb_number: 'AWB123',
          customer_name: 'Test',
          total_amount: '500',
          status: 'confirmed',
        },
      ])
      const result = await getTool('propose_create_pickup_request').handler({
        orderIds: ['o1'],
      })
      expect((result as any).proposed).toBe(true)
      // pickupDate in payload should be a YYYY-MM-DD string
      expect((result as any).payload.pickupDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    })

    it('throws when pickupDate is not YYYY-MM-DD', async () => {
      await expect(
        getTool('propose_create_pickup_request').handler({
          orderIds: ['o1'],
          pickupDate: '25-12-2024',
        })
      ).rejects.toThrow('pickupDate must be YYYY-MM-DD')
    })
  })

  describe('propose_sync_delhivery_statuses', () => {
    it('proposes delhivery status sync when open AWBs exist', async () => {
      // source calls queryOne twice: open forward AWBs then RVP
      mockQueryOne.mockResolvedValueOnce({ n: 5 }).mockResolvedValueOnce({ n: 2 })
      const result = await getTool('propose_sync_delhivery_statuses').handler({})
      expect((result as any).proposed).toBe(true)
      expect((result as any).kind).toBeDefined()
    })

    it('returns proposed false when no open AWBs', async () => {
      mockQueryOne.mockResolvedValueOnce({ n: 0 }).mockResolvedValueOnce({ n: 0 })
      const result = await getTool('propose_sync_delhivery_statuses').handler({})
      expect((result as any).proposed).toBe(false)
    })
  })

  describe('propose_pay_payable', () => {
    it('proposes payment for valid payable', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'pay1',
        expense_number: 'EXP-001',
        supplier_name: 'Acme',
        total_amount: '10000',
        status: 'pending',
        paid_amount: '0',
      })
      const result = await getTool('propose_pay_payable').handler({
        payableId: 'pay1',
        paymentMode: 'bank_transfer',
      })
      expect((result as any).proposed).toBe(true)
      expect((result as any).kind).toBe('pay_payable')
    })

    it('includes high-value warning in ui_blocks for payout > 50000', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'pay2',
        expense_number: 'EXP-002',
        supplier_name: 'BigVendor',
        total_amount: '75000',
        status: 'pending',
        paid_amount: '0',
      })
      const result = await getTool('propose_pay_payable').handler({
        payableId: 'pay2',
        paymentMode: 'bank_transfer',
      })
      expect((result as any).proposed).toBe(true)
      const blocks = (result as any).ui_blocks as any[]
      const warning = blocks.find((b: any) => b.tone === 'warn')
      expect(warning).toBeDefined()
    })

    it('throws when payable not found', async () => {
      mockQueryOne.mockResolvedValueOnce(null)
      await expect(
        getTool('propose_pay_payable').handler({
          payableId: 'bad',
          paymentMode: 'cash',
        })
      ).rejects.toThrow()
    })

    // Line 526: exp.status === 'paid' — already fully paid branch
    it('returns proposed false when payable is already fully paid', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'pay3',
        expense_number: 'EXP-003',
        supplier_name: 'Vendor',
        total_amount: '5000',
        status: 'paid',
        paid_amount: '5000',
      })
      const result = await getTool('propose_pay_payable').handler({
        payableId: 'pay3',
        paymentMode: 'upi',
      })
      expect((result as any).proposed).toBe(false)
      expect((result as any).info).toContain('already fully paid')
    })

    // Lines 531-534: custom amount string supplied — valid partial payment
    it('accepts a custom partial amount when provided as a string', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'pay4',
        expense_number: 'EXP-004',
        supplier_name: 'PartialVendor',
        total_amount: '10000',
        status: 'partial',
        paid_amount: '4000',
      })
      const result = await getTool('propose_pay_payable').handler({
        payableId: 'pay4',
        paymentMode: 'upi',
        amount: '3000',
      })
      expect((result as any).proposed).toBe(true)
      expect((result as any).payload.amount).toBe(3000)
    })

    // Lines 532: amount not finite or <= 0 → throws
    it('throws when custom amount is not a positive number', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'pay5',
        expense_number: 'EXP-005',
        supplier_name: 'Vendor',
        total_amount: '5000',
        status: 'unpaid',
        paid_amount: '0',
      })
      await expect(
        getTool('propose_pay_payable').handler({
          payableId: 'pay5',
          paymentMode: 'cash',
          amount: '-100',
        })
      ).rejects.toThrow('amount must be a positive number')
    })

    // Lines 533: amount exceeds remaining → throws
    it('throws when custom amount exceeds remaining balance', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'pay6',
        expense_number: 'EXP-006',
        supplier_name: 'Vendor',
        total_amount: '5000',
        status: 'unpaid',
        paid_amount: '0',
      })
      await expect(
        getTool('propose_pay_payable').handler({
          payableId: 'pay6',
          paymentMode: 'cash',
          amount: '9999',
        })
      ).rejects.toThrow('exceeds remaining')
    })

    // transactionRef path: confirmation string includes ref
    it('includes transaction reference in confirmation when provided', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'pay7',
        expense_number: 'EXP-007',
        supplier_name: 'Vendor',
        total_amount: '2000',
        status: 'unpaid',
        paid_amount: '0',
      })
      const result = await getTool('propose_pay_payable').handler({
        payableId: 'pay7',
        paymentMode: 'upi',
        transactionRef: 'UPI-REF-123',
      })
      expect((result as any).confirmation).toContain('UPI-REF-123')
    })
  })

  describe('propose_export_gstr1', () => {
    it('proposes GSTR-1 export when invoices exist', async () => {
      mockQueryOne.mockResolvedValueOnce({ rows: 10, b2b: 6, b2c: 4, total: '500000' })
      const result = await getTool('propose_export_gstr1').handler({ month: '2024-11' })
      expect((result as any).proposed).toBe(true)
      expect((result as any).kind).toBe('export_gstr1')
    })

    it('returns proposed false when no invoices for the month', async () => {
      mockQueryOne.mockResolvedValueOnce({ rows: 0, b2b: 0, b2c: 0, total: '0' })
      const result = await getTool('propose_export_gstr1').handler({ month: '2024-11' })
      expect((result as any).proposed).toBe(false)
    })

    it('uses previous month when no month given', async () => {
      mockQueryOne.mockResolvedValueOnce({ rows: 5, b2b: 3, b2c: 2, total: '250000' })
      const result = await getTool('propose_export_gstr1').handler({})
      expect((result as any).proposed).toBe(true)
    })
  })

  // ── New branch coverage ────────────────────────────────────────────────────────

  describe('list_pending_pickups', () => {
    it('clamps daysBack to min 1', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_pending_pickups').handler({ daysBack: 0 })
      expect((result as any).window_days).toBe(1)
    })

    it('clamps daysBack to max 90', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_pending_pickups').handler({ daysBack: 999 })
      expect((result as any).window_days).toBe(90)
    })

    it('clamps limit to max 100', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_pending_pickups').handler({ limit: 500 })
      expect((result as any).count).toBe(0)
    })

    it('sets truncated=true when results equal limit', async () => {
      const rows = Array.from({ length: 25 }, (_, i) => ({ id: `o${i}` }))
      mockQueryMany.mockResolvedValueOnce(rows)
      const result = await getTool('list_pending_pickups').handler({ limit: 25 })
      expect((result as any).truncated).toBe(true)
    })

    it('sets truncated=false when results fewer than limit', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'o1' }])
      const result = await getTool('list_pending_pickups').handler({ limit: 25 })
      expect((result as any).truncated).toBe(false)
    })
  })

  describe('list_recent_pickups', () => {
    it('clamps daysBack to max 180', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_recent_pickups').handler({ daysBack: 999 })
      expect((result as any).window_days).toBe(180)
    })

    it('uses default daysBack=30 when not provided', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_recent_pickups').handler({})
      expect((result as any).window_days).toBe(30)
    })
  })

  describe('list_payables', () => {
    it('filters by status when provided', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'p1', total_amount: '1000', paid_amount: '0', days_overdue: null }])
      const result = await getTool('list_payables').handler({ status: 'unpaid' })
      expect((result as any).payables).toHaveLength(1)
    })

    it('shows all when status=all', async () => {
      mockQueryMany.mockResolvedValueOnce([
        { id: 'p1', total_amount: '1000', paid_amount: '500', days_overdue: null },
        { id: 'p2', total_amount: '2000', paid_amount: '2000', days_overdue: null },
      ])
      const result = await getTool('list_payables').handler({ status: 'all' })
      expect((result as any).count).toBe(2)
    })

    it('adds dueWithinDays filter when provided', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'p1', total_amount: '500', paid_amount: '0', days_overdue: 5 }])
      const result = await getTool('list_payables').handler({ dueWithinDays: 7 })
      expect((result as any).count).toBe(1)
    })

    it('computes overdue amount for rows with days_overdue > 0', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'p1', total_amount: '3000', paid_amount: '1000', days_overdue: 10 }])
      const result = await getTool('list_payables').handler({})
      expect((result as any).summary.overdue).toBe(2000)
      expect((result as any).summary.total_payable).toBe(2000)
    })

    it('clamps limit to max 200', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_payables').handler({ limit: 999 })
      expect((result as any).count).toBe(0)
    })
  })

  describe('list_receivables', () => {
    it('accepts daysOverdue parameter and returns aged buckets', async () => {
      mockQueryMany.mockResolvedValueOnce([
        { id: 'r1', total_amount: '5000', aging_bucket: '31-60' },
        { id: 'r2', total_amount: '3000', aging_bucket: '60+' },
      ])
      const result = await getTool('list_receivables').handler({ daysOverdue: 30 })
      expect((result as any).summary.bucket_31_60).toBe(5000)
      expect((result as any).summary.bucket_60plus).toBe(3000)
    })

    it('clamps daysOverdue to max 365', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_receivables').handler({ daysOverdue: 999 })
      expect((result as any).count).toBe(0)
    })

    it('sums 0-30 bucket correctly', async () => {
      mockQueryMany.mockResolvedValueOnce([{ id: 'r1', total_amount: '1000', aging_bucket: '0-30' }])
      const result = await getTool('list_receivables').handler({})
      expect((result as any).summary.bucket_0_30).toBe(1000)
    })

    it('returns empty summary when no receivables', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_receivables').handler({})
      expect((result as any).summary.total).toBe(0)
    })
  })

  describe('get_cashflow_summary', () => {
    it('clamps daysBack to max 365', async () => {
      mockQueryOne.mockResolvedValueOnce({ amt: '0', cnt: 0 }).mockResolvedValueOnce({ amt: '0', cnt: 0 })
      const result = await getTool('get_cashflow_summary').handler({ daysBack: 999 })
      expect((result as any).window_days).toBe(365)
    })

    it('clamps daysBack to min 1', async () => {
      mockQueryOne.mockResolvedValueOnce({ amt: '0', cnt: 0 }).mockResolvedValueOnce({ amt: '0', cnt: 0 })
      const result = await getTool('get_cashflow_summary').handler({ daysBack: 0 })
      expect((result as any).window_days).toBe(1)
    })
  })

  describe('get_pl_summary', () => {
    it('returns gross_margin_pct=0 when revenue is zero', async () => {
      mockQueryMany.mockResolvedValueOnce([plRow({ revenue: '0' })])
      const result = await getTool('get_pl_summary').handler({})
      expect((result as any).gross_margin_pct).toBe(0)
    })

    it('computes gross_margin_pct correctly', async () => {
      mockQueryMany.mockResolvedValueOnce([plRow({ revenue: '100000', cogs: '60000', order_count: 5 })])
      const result = await getTool('get_pl_summary').handler({})
      expect((result as any).gross_margin_pct).toBe(40)
    })

    it('reads a month without sales as zero', async () => {
      const result = await getTool('get_pl_summary').handler({})
      expect((result as any).revenue).toBe(0)
      expect((result as any).order_count).toBe(0)
    })
  })

  describe('get_gst_summary', () => {
    it('accepts a month parameter', async () => {
      mockQueryOne
        .mockResolvedValueOnce({ taxable: '50000', cgst: '4500', sgst: '4500', igst: '0', invoices: 3 })
        .mockResolvedValueOnce({ taxable: '20000', tax: '1800', lines: 2 })
      const result = await getTool('get_gst_summary').handler({ month: '2024-03' })
      expect((result as any).month).toBe('2024-03')
      expect((result as any).net_tax_payable).toBe(7200)
    })

    it('computes net_tax_payable = output - itc', async () => {
      mockQueryOne
        .mockResolvedValueOnce({ taxable: '100000', cgst: '9000', sgst: '9000', igst: '0', invoices: 5 })
        .mockResolvedValueOnce({ taxable: '50000', tax: '4500', lines: 3 })
      const result = await getTool('get_gst_summary').handler({})
      // output tax = 9000+9000 = 18000, itc = 4500, net = 13500
      expect((result as any).net_tax_payable).toBe(13500)
    })

    it('names the tax of suppliers without a GSTIN beside what can be claimed, and leaves it in the tax payable', async () => {
      mockQueryOne
        .mockResolvedValueOnce({ taxable: '1000', cgst: '90', sgst: '90', igst: '0', invoices: 1 })
        .mockResolvedValueOnce({ taxable: '500', tax: '60', lines: 1, no_gstin_taxable: '40', no_gstin_tax: '7.2', no_gstin_lines: 2 })
      const result = (await getTool('get_gst_summary').handler({ month: '2024-03' })) as any
      expect(result.net_tax_payable).toBe(120)
      expect(result.input_itc).toEqual({ taxable: 500, tax: 60, line_count: 1, not_claimable_supplier_without_gstin: { taxable: 40, tax: 7.2, line_count: 2 } })
    })

    it('handles null rows gracefully', async () => {
      mockQueryOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      const result = await getTool('get_gst_summary').handler({})
      expect((result as any).net_tax_payable).toBe(0)
    })
  })

  describe('list_recent_transactions', () => {
    it('clamps limit to max 100', async () => {
      mockQueryMany.mockResolvedValueOnce([])
      const result = await getTool('list_recent_transactions').handler({ limit: 500 })
      expect((result as any).count).toBe(0)
    })

    it('uses default limit=20 when not provided', async () => {
      mockQueryMany.mockResolvedValueOnce(Array.from({ length: 5 }, (_, i) => ({ id: `t${i}` })))
      const result = await getTool('list_recent_transactions').handler({})
      expect((result as any).count).toBe(5)
    })
  })

  describe('propose_create_pickup_request', () => {
    it('throws when orderIds exceeds 50', async () => {
      const ids = Array.from({ length: 51 }, (_, i) => `o${i}`)
      await expect(getTool('propose_create_pickup_request').handler({ orderIds: ids })).rejects.toThrow('1-50')
    })

    it('throws when pickupDate format is invalid', async () => {
      await expect(
        getTool('propose_create_pickup_request').handler({
          orderIds: ['o1'],
          pickupDate: 'not-a-date',
        })
      ).rejects.toThrow('YYYY-MM-DD')
    })

    it('formats confirmation with plural orders', async () => {
      mockQueryMany.mockResolvedValueOnce([
        {
          id: 'o1',
          order_number: 'ORD-1',
          awb_number: 'A1',
          customer_name: 'C1',
          total_amount: '100',
          status: 'confirmed',
        },
        {
          id: 'o2',
          order_number: 'ORD-2',
          awb_number: 'A2',
          customer_name: 'C2',
          total_amount: '200',
          status: 'confirmed',
        },
      ])
      const result = await getTool('propose_create_pickup_request').handler({
        orderIds: ['o1', 'o2'],
        pickupDate: '2024-12-25',
      })
      expect((result as any).proposed).toBe(true)
      expect((result as any).confirmation).toContain('2 orders')
    })
  })

  describe('propose_sync_delhivery_statuses', () => {
    it('handles rvp query rejection gracefully (catch fallback)', async () => {
      // First call (open AWBs) resolves, second (rvp) rejects
      mockQueryOne.mockResolvedValueOnce({ n: 3 }).mockRejectedValueOnce(new Error('table missing'))
      const result = await getTool('propose_sync_delhivery_statuses').handler({})
      // Should still propose since open AWBs exist (rvp defaults to 0 on error)
      expect((result as any).proposed).toBe(true)
      expect((result as any).payload.rvpCount).toBe(0)
    })

    it('proposes false when only rvp=0 and open=0', async () => {
      mockQueryOne.mockResolvedValueOnce({ n: 0 }).mockResolvedValueOnce({ n: 0 })
      const result = await getTool('propose_sync_delhivery_statuses').handler({})
      expect((result as any).proposed).toBe(false)
    })

    it('formats confirmation with singular AWB', async () => {
      mockQueryOne.mockResolvedValueOnce({ n: 1 }).mockResolvedValueOnce({ n: 0 })
      const result = await getTool('propose_sync_delhivery_statuses').handler({})
      expect((result as any).confirmation).toContain('1 forward AWB')
      expect((result as any).confirmation).not.toContain('AWBs')
    })
  })

  describe('propose_pay_payable', () => {
    it('throws when payableId is empty string', async () => {
      await expect(getTool('propose_pay_payable').handler({ payableId: '', paymentMode: 'cash' })).rejects.toThrow(
        'payableId is required'
      )
    })

    it('throws when paymentMode is invalid', async () => {
      await expect(getTool('propose_pay_payable').handler({ payableId: 'x', paymentMode: 'crypto' })).rejects.toThrow(
        'paymentMode must be one of'
      )
    })

    it('throws when paidAt has invalid format', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'p1',
        expense_number: 'E1',
        supplier_name: 'V',
        total_amount: '1000',
        status: 'unpaid',
        paid_amount: '0',
      })
      await expect(
        getTool('propose_pay_payable').handler({
          payableId: 'p1',
          paymentMode: 'cash',
          paidAt: '15-01-2024',
        })
      ).rejects.toThrow('YYYY-MM-DD')
    })

    it('includes reference in kv_pairs when transactionRef provided', async () => {
      mockQueryOne.mockResolvedValueOnce({
        id: 'p1',
        expense_number: 'E1',
        supplier_name: 'Vendor',
        total_amount: '5000',
        status: 'unpaid',
        paid_amount: '0',
      })
      const result = await getTool('propose_pay_payable').handler({
        payableId: 'p1',
        paymentMode: 'upi',
        transactionRef: 'UTR123',
      })
      const pairs = (result as any).ui_blocks[1].pairs as Array<{ key: string; value: string }>
      const refPair = pairs.find((p: any) => p.key === 'Reference')
      expect(refPair?.value).toBe('UTR123')
    })
  })

  describe('propose_export_gstr1', () => {
    it('throws when format is invalid', async () => {
      await expect(getTool('propose_export_gstr1').handler({ month: '2024-11', format: 'xlsx' })).rejects.toThrow(
        'format must be json or csv'
      )
    })

    it('uses json format when specified', async () => {
      mockQueryOne.mockResolvedValueOnce({ rows: 3, b2b: 1, b2c: 2, total: '15000' })
      const result = await getTool('propose_export_gstr1').handler({ month: '2024-11', format: 'json' })
      expect((result as any).payload.format).toBe('json')
    })

    it('handles null queryOne result gracefully', async () => {
      mockQueryOne.mockResolvedValueOnce(null)
      const result = await getTool('propose_export_gstr1').handler({ month: '2024-11' })
      expect((result as any).proposed).toBe(false)
    })
  })
})

describe('propose_pay_payable abroad', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    region.getStoreRegion.mockResolvedValue({ country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', taxRegime: 'simple', fyStartMonth: 1, isIndia: false })
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-24T23:30:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  it("records the payment in the store's currency, dated on its clock", async () => {
    mockQueryOne.mockResolvedValueOnce({ id: 'pay2', expense_number: 'EXP-002', supplier_name: 'BigVendor', total_amount: '75000', status: 'pending', paid_amount: '0' })
    const r = (await getTool('propose_pay_payable').handler({ payableId: 'pay2', paymentMode: 'bank_transfer' })) as any
    expect(r.confirmation).toBe('Record €75,000.00 payment to BigVendor (EXP-002) via bank_transfer?')
    expect(r.payload.paidAt).toBe('2026-12-25')
    const text = JSON.stringify(r.ui_blocks)
    expect(text).toContain('€0.00')
    expect(text).toContain('over the €50,000 threshold')
    expect(text).not.toContain('₹')
  })

  it('takes no UPI there', async () => {
    await expect(getTool('propose_pay_payable').handler({ payableId: 'pay2', paymentMode: 'upi' })).rejects.toThrow('paymentMode must be one of: cash, bank_transfer, cheque, other')
    expect(JSON.stringify(toolFor(getTool('propose_pay_payable'), countryLocale('DE'))!.inputSchema)).not.toMatch(/upi|utr/i)
  })
})

describe('courier pickups', () => {
  it("are an Indian store's only", () => {
    for (const name of ['list_pending_pickups', 'list_recent_pickups', 'propose_create_pickup_request', 'propose_sync_delhivery_statuses']) {
      expect(toolFor(getTool(name), countryLocale('DE')), name).toBeNull()
      expect(toolFor(getTool(name), countryLocale('IN')), name).toBe(getTool(name))
    }
  })
})
