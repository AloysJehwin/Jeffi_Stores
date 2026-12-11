import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { getTenantWallet } from '@/lib/payments/wallet'
import { queryMany } from '@/lib/shared/db'
import { normalizeQuery } from '@jeffi/list-filters'
import { requireListAccess } from '@/lib/admin/list-access'
import { listWalletLedger } from '@/lib/admin/wallet-ledger'
import { WALLET_ENTITY } from '@/lib/filters/entities/wallet'
import WalletClient, { type AiSpendRow, type LedgerEntry } from './WalletClient'
import { walletUpiAvailable } from '@/lib/payments/upi/creds'
import { platformBrandName } from '@/lib/catalog/brand'

const AI_SPEND_DAYS = 30
const LEDGER_PAGE_SIZE = 50

type SP = Record<string, string | string[] | undefined>
const toParams = (sp: SP) => {
  const u = new URLSearchParams()
  for (const [k, v] of Object.entries(sp)) for (const x of Array.isArray(v) ? v : v == null ? [] : [v]) u.append(k, x)
  return u
}

// AI charged to this store's wallet by feature (ai_usage, written by lib/ai/billing). Calls the platform paid for (a free
// first site build: wallet_ref platform:<label>) keep their list price for the platform's books; here they are free.
async function aiSpend(): Promise<AiSpendRow[]> {
  const rows = await queryMany<{ feature: string; free: boolean; calls: string; spent: string; unpaid: string }>(
    `SELECT feature, COALESCE(wallet_ref, '') LIKE 'platform:%' AS free, COUNT(*) AS calls,
       COALESCE(SUM(price_inr) FILTER (WHERE status IN ('ok', 'pending') AND COALESCE(wallet_ref, '') NOT LIKE 'platform:%'), 0) AS spent,
       COUNT(*) FILTER (WHERE status = 'unpaid') AS unpaid
     FROM ai_usage WHERE created_at >= now() - ($1 || ' days')::interval
     GROUP BY 1, 2 ORDER BY 4 DESC, 3 DESC`,
    [String(AI_SPEND_DAYS)]
  ).catch(() => [])
  const paidBy = platformBrandName()
  return rows.map(r => ({ feature: r.feature, calls: Number(r.calls), spent: Number(r.spent), unpaid: Number(r.unpaid), ...(r.free ? { paidBy } : {}) }))
}

export const dynamic = 'force-dynamic'
export const revalidate = 0

// Every tenant, Jeffi Stores included: the wallet pays for platform Delhivery shipping, messaging and AI usage.
// An unlimited wallet shows "Unlimited" and still records every charge.
export default async function WalletPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = toParams(await searchParams)
  const tenantId = await billingTenantId()
  // An inline action's closure is serialized into the page: capture the query string, never a function or URLSearchParams.
  const query = sp.toString()
  async function loadPage(p: number) {
    'use server'
    await requireListAccess('/admin/wallet')
    const params = new URLSearchParams(query)
    const res = await listWalletLedger(normalizeQuery(WALLET_ENTITY, params), p, LEDGER_PAGE_SIZE, params)
    return { rows: res.rows as LedgerEntry[], total: res.total }
  }
  const [wallet, ai, upiEnabled, ledger] = await Promise.all([
    // Balance only; the ledger's first page renders here, later pages come through loadPage.
    getTenantWallet(tenantId, 0).catch(() => null),
    aiSpend(),
    walletUpiAvailable().catch(() => false),
    listWalletLedger(normalizeQuery(WALLET_ENTITY, sp), 1, LEDGER_PAGE_SIZE, sp),
  ])

  return (
    <WalletClient
      initial={wallet}
      aiSpend={ai}
      aiSpendDays={AI_SPEND_DAYS}
      upiEnabled={upiEnabled}
      ledger={{ rows: ledger.rows as LedgerEntry[], total: ledger.total, credit: ledger.credit, debit: ledger.debit, pageSize: LEDGER_PAGE_SIZE }}
      loadPage={loadPage}
    />
  )
}
