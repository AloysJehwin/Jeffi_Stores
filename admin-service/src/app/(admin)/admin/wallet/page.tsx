import { billingTenantId } from '@/lib/tenancy/tenant-context'
import { getTenantWallet } from '@/lib/payments/wallet'
import { queryMany } from '@/lib/shared/db'
import { normalizeQuery } from '@jeffi/list-filters'
import { requireListAccess } from '@/lib/admin/list-access'
import { listWalletLedger } from '@/lib/admin/wallet-ledger'
import { isListUrl, tabHref } from '@/lib/admin/filter-url'
import { WALLET_ENTITY } from '@/lib/filters/entities/wallet'
import { WALLET_FIELDS } from '@/lib/filters/fields/wallet'
import { ap } from '@/lib/shared/admin-path'
import { getHost } from '@/lib/tenancy/get-host'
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
// An unlimited wallet shows "Unlimited" and still records every charge. Overview: top-up and AI spend; ?tab=list: the ledger.
export default async function WalletPage({ searchParams }: { searchParams: Promise<SP> }) {
  const raw = await searchParams
  const sp = toParams(raw)
  const tab = isListUrl(raw, WALLET_FIELDS) ? 'list' : 'overview'
  const host = await getHost()
  const tabs = { overview: ap('/admin/wallet', host), list: ap(tabHref('/admin/wallet', 'list', sp, WALLET_FIELDS), host) }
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
  const list = tab === 'list'
  const [wallet, ai, upiEnabled, ledger] = await Promise.all([
    getTenantWallet(tenantId, 0).catch(() => null),
    list ? [] : aiSpend(),
    list ? false : walletUpiAvailable().catch(() => false),
    // The ledger's first page renders here, later pages come through loadPage; the overview takes only the totals.
    listWalletLedger(normalizeQuery(WALLET_ENTITY, sp), 1, list ? LEDGER_PAGE_SIZE : 0, sp),
  ])

  return (
    <WalletClient
      initial={wallet}
      tab={tab}
      tabs={tabs}
      aiSpend={ai}
      aiSpendDays={AI_SPEND_DAYS}
      upiEnabled={upiEnabled}
      ledger={{ rows: ledger.rows as LedgerEntry[], total: ledger.total, credit: ledger.credit, debit: ledger.debit, pageSize: LEDGER_PAGE_SIZE }}
      loadPage={list ? loadPage : undefined}
    />
  )
}
