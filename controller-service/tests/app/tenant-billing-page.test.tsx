import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const store = vi.hoisted(() => ({ tenant: {} as Record<string, unknown> }))

vi.mock('@/lib/controller-auth/page', () => ({ controllerPageArea: vi.fn(async () => ({})) }))
vi.mock('@/lib/tenant-registry', () => ({
  controlPlanePool: () => ({ query: async () => ({ rows: [] }) }),
  getTenantBilling: async () => ({ transactions: [], transactionCount: 0, ledger: [], ledgerCount: 0, balance: 0, totals: { gross: 0, tenantShare: 0, commission: 0, fees: 0, codGross: 0 } }),
  getTenantUpiId: async () => null,
}))
vi.mock('@/lib/payments/wallet', () => ({ getTenantWallet: async () => ({ ledger: [], balance: 5, minBalance: 0, unlimited: false }) }))
vi.mock('@controller/lib/billing/overview', () => ({ billingOverview: async () => ({ lines: [], legacy: 0, monthlyPaise: 0 }) }))
vi.mock('@controller/lib/billing/subscription', () => ({ currentSubscription: async () => null, pendingReplacement: async () => null }))
vi.mock('@controller/lib/overviews/ecom-billing', () => ({ getTenantBillingCharges: async () => ({ rows: [], total: 0 }) }))
vi.mock('@/lib/integrations/resolve', () => ({
  hasOwnDelhiveryToken: async () => false,
  hasOwnShiprocketAuth: async () => false,
  storedPhonePeCreds: async () => null,
  storedRazorpayKeys: async () => null,
}))
vi.mock('@controller/lib/ecom/detail', () => ({
  DETAIL_PAGE_SIZE: 10,
  pageParam: () => 1,
  loadTenantDetail: async () => ({ t: store.tenant, cost: { priceMonth: 2000, priceHour: 9 }, row: null, isStore: true }),
}))
vi.mock('@controller/components/admin/ecom/TenantObjectHeader', () => ({ default: () => null }))
vi.mock('@controller/components/admin/ecom/detail/BillingTables', () => ({
  BillingChargesTable: () => null,
  BillingLinesTable: () => null,
  LedgerTable: () => null,
  SubscriptionBadge: () => null,
  TransactionsTable: () => null,
  WalletTable: () => null,
}))
vi.mock('@controller/components/admin/ecom/detail/AccountModeToggle', () => ({ default: () => 'Razorpay switch' }))
vi.mock('@controller/components/admin/ecom/detail/DeliveryModeToggle', () => ({ default: () => 'Delivery switch' }))
vi.mock('@controller/components/admin/ecom/detail/UpiModeToggle', () => ({ default: () => 'UPI switch' }))
vi.mock('@controller/components/admin/ecom/detail/ReconcileButton', () => ({ default: () => null }))
vi.mock('@controller/components/admin/ecom/detail/PayoutSetupButton', () => ({ default: () => 'Payout set-up' }))
vi.mock('@controller/components/admin/ecom/detail/UnlimitedWalletToggle', () => ({ default: () => null }))
vi.mock('@controller/components/admin/ecom/detail/WalletCredit', () => ({ default: () => null }))

import Page from '@controller/app/(controller)/controller/billing/[id]/page'

const words = async (tenant: Record<string, unknown>) => {
  store.tenant = { id: 't-1', slug: 'store', plan: 'basic', ...tenant }
  return renderToStaticMarkup(await Page({ params: Promise.resolve({ id: 't-1' }), searchParams: Promise.resolve({}) }))
}

const INDIA_ONLY = ['Razorpay switch', 'UPI switch', 'Delivery switch', 'Linked account', 'Ships on', 'Shipping wallet']

describe('controller/billing/[id]', () => {
  it('shows an Indian store its payment and courier accounts', async () => {
    const html = await words({ country: 'IN', currency: 'INR' })
    for (const w of INDIA_ONLY) expect(html).toContain(w)
  })

  it('leaves them out for a store abroad', async () => {
    const html = await words({ country: 'DE', currency: 'EUR' })
    for (const w of INDIA_ONLY) expect(html).not.toContain(w)
    expect(html).toContain('Wallet')
    expect(html).toContain('€0.00')
  })
})
