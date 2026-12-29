import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => () => Promise.resolve(true) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn<(...a: any[]) => any>() }),
  usePathname: () => '/admin/ecom/t1/billing',
  useSearchParams: () => new URLSearchParams(),
}))

import { TransactionsTable, LedgerTable, WalletTable, BillingChargesTable, BillingLinesTable } from '@controller/components/admin/ecom/detail/BillingTables'
import type { LedgerEntry, TenantTransaction } from '@/lib/tenant-registry/tenants'
import type { WalletLedgerEntry } from '@/lib/payments/wallet'
import type { TenantBillingCharge } from '@controller/lib/overviews/ecom-billing'
import type { OverviewLine } from '@controller/lib/billing/overview'

const paging = { page: 1, pageSize: 20, param: 'tp' }

describe('TransactionsTable (render + branches)', () => {
  it('renders the empty message', () => {
    render(<TransactionsTable rows={[]} total={0} paging={paging} />)
    expect(screen.getByText('No transactions yet.')).toBeInTheDocument()
  })

  it('renders a transaction row with its order and mode', () => {
    const rows = [
      { id: 'tx1', order_ref: 'ORD-9', gross_amount: '1000', tenant_share: '900', platform_commission: '80', gateway_fee: '20', is_cod: true, status: 'captured', occurred_at: '2026-11-20T00:00:00Z' },
    ] as unknown as TenantTransaction[]
    render(<TransactionsTable rows={rows} total={1} paging={paging} />)
    expect(screen.getAllByText('ORD-9').length).toBeGreaterThan(0)
    expect(screen.getAllByText('COD').length).toBeGreaterThan(0)
  })
})

describe('LedgerTable (render + branches + balance)', () => {
  it('renders the empty message and the balance footer', () => {
    render(<LedgerTable rows={[]} total={0} balance={1250} paging={{ ...paging, param: 'lp' }} />)
    expect(screen.getByText('No ledger entries yet.')).toBeInTheDocument()
    expect(screen.getByText('Balance')).toBeInTheDocument()
    expect(screen.getByText('₹1,250.00')).toBeInTheDocument()
  })

  it('labels a known entry type and shows a signed amount', () => {
    const rows = [
      { id: 'l1', entry_type: 'commission', note: 'n', amount: '-50', occurred_at: '2026-11-20T00:00:00Z' },
    ] as unknown as LedgerEntry[]
    render(<LedgerTable rows={rows} total={1} balance={0} paging={{ ...paging, param: 'lp' }} />)
    expect(screen.getAllByText('Platform commission').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/−₹50/).length).toBeGreaterThan(0)
  })
})

describe('WalletTable (render + branches)', () => {
  it('renders the empty message', () => {
    render(<WalletTable rows={[]} paging={{ ...paging, param: 'wp' }} hasNext={false} />)
    expect(screen.getByText('No wallet movements yet.')).toBeInTheDocument()
  })

  it('labels a wallet category from the map', () => {
    const rows = [
      { category: 'goodwill_credit', entry_type: 'credit', amount: '200', occurred_at: '2026-11-20T00:00:00Z', order_ref: null, awb: null, note: 'Goodwill' },
    ] as unknown as WalletLedgerEntry[]
    render(<WalletTable rows={rows} paging={{ ...paging, param: 'wp' }} hasNext={false} />)
    expect(screen.getAllByText('Platform credit').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/\+₹200/).length).toBeGreaterThan(0)
  })
})

describe('subscription charges and lines in their currency', () => {
  const charge = (o: Partial<TenantBillingCharge> = {}): TenantBillingCharge => ({
    id: 'c1', paymentId: 'pay_1', invoiceId: null, razorpaySubscriptionId: 'sub_1', interval: 'monthly', amountPaise: 349900, refundedPaise: 0,
    lines: [{ kind: 'store_plan', label: 'Store plan', amountPaise: 349900 }], periodStart: null, periodEnd: null, chargedAt: '2026-12-20T10:00:00Z', ...o,
  })

  it('shows a rupee charge as before', () => {
    render(<BillingChargesTable rows={[charge()]} total={1} paging={{ ...paging, param: 'cp' }} />)
    expect(screen.getAllByText('₹3,499.00').length).toBeGreaterThan(0)
  })

  it('shows a charge in dollars in dollars, with its refund', () => {
    render(<BillingChargesTable rows={[charge({ currency: 'USD', amountPaise: 4698, refundedPaise: 499 })]} total={1} paging={{ ...paging, param: 'cp' }} />)
    expect(screen.getAllByText('$46.98').length).toBeGreaterThan(0)
    expect(screen.getAllByText(/\$4\.99/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/₹/)).toBeNull()
  })

  it("shows a line's monthly price in its currency", () => {
    const line = { id: 'l1', kind: 'store_plan', ref: '', label: 'Store plan', status: 'active', currency: 'EUR', amountPaise: 4299, nextAmountPaise: null, changesAt: null, trialEndsAt: null, endsAt: null, graceUntil: null } as OverviewLine
    render(<BillingLinesTable rows={[line]} />)
    expect(screen.getAllByText(/€42\.99/).length).toBeGreaterThan(0)
  })
})
