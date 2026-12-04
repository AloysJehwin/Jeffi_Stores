import { createHash } from 'crypto'
import { queryMany } from '@/lib/shared/db'
import { resolveAmazonCreds } from '@/lib/integrations/resolve'
import { spApiRequest } from './client'

// Finances API 2024-06-19 transactions (fees and tax withheld per order, deferred or released) and the
// v0 payout groups (open balance, past transfers). The settlement ledger stays with the V2 settlement
// report: nothing here writes to it, or order totals would be counted twice.

type Db = { query: (s: string, p?: any[]) => Promise<any> }

const TRANSACTIONS = '/finances/2024-06-19/transactions'
const GROUPS = '/finances/v0/financialEventGroups'
const DAY = 86_400_000
const FIRST_DAYS = 30
const REREAD_DAYS = 14
const MAX_DAYS = 179 // a window over 180 days returns nothing, without an error
const GROUP_DAYS = 90
const BURST = 10
const PAGE_PAUSE_MS = 2100 // 0.5 requests a second once the burst is spent
const MAX_PAGES = 500
const RETRIES = 3

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const r2 = (v: number) => Math.round(v * 100) / 100
const amt = (m: any) => Number(m?.currencyAmount ?? m?.CurrencyAmount ?? m?.amount ?? 0) || 0
const listOf = (b: any): any[] => (Array.isArray(b) ? b : Array.isArray(b?.breakdowns) ? b.breakdowns : [])

async function get(path: string, query: Record<string, string | undefined>): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await spApiRequest('GET', path, { query })
    } catch (e: any) {
      if (e?.status !== 429 || attempt >= RETRIES) throw e
      await sleep((Number(e.retryAfter) || 0) * 1000 || 2000 * 2 ** attempt)
    }
  }
}

type Bucket = 'sales' | 'fees' | 'taxWithheld' | 'other'

// breakdownType is open-ended, so it is matched by words rather than a list of values.
const KINDS: [Bucket, RegExp][] = [
  ['taxWithheld', /\b(tcs|tds)(?![a-z])|withh|at source/],
  ['fees', /fees?(?![a-z])|commission|expense/],
  ['sales', /\bsales?\b|product charge|princip(al|le)|our price|refund/],
]

const words = (s: string) =>
  s
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')

/** The nearest name decides: "Expenses > Commission > Tax" is a fee, "Sales > Tax" is sales. */
function bucketOf(path: string[]): Bucket {
  for (let i = path.length - 1; i >= 0; i--) {
    const name = words(path[i])
    const hit = KINDS.find(([, re]) => re.test(name))
    if (hit) return hit[0]
  }
  return 'other'
}

/** Counts leaves only, as a parent's amount is the sum of its children. */
function walk(node: any, parents: string[], sums: Record<Bucket, number>): number {
  const path = [...parents, String(node?.breakdownType ?? '')]
  const children = listOf(node?.breakdowns)
  const own = amt(node?.breakdownAmount)
  if (!children.length) {
    sums[bucketOf(path)] += own
    return own
  }
  const covered = children.reduce((s, c) => s + walk(c, path, sums), 0)
  if (!node?.breakdownAmount) return covered
  sums[bucketOf(path)] += own - covered
  return own
}

const related = (t: any, name: string): string | null =>
  (t?.relatedIdentifiers ?? []).find((r: any) => r?.relatedIdentifierName === name)?.relatedIdentifierValue ?? null

export function mapTransaction(t: any) {
  // Item breakdowns repeat the transaction's, so they are read only when it has none.
  const own = listOf(t?.breakdowns)
  const roots = own.length ? own : (t?.items ?? []).flatMap((i: any) => listOf(i?.breakdowns))
  const sums: Record<Bucket, number> = { sales: 0, fees: 0, taxWithheld: 0, other: 0 }
  const covered = roots.reduce((s: number, b: any) => s + walk(b, [], sums), 0)
  const total = r2(t?.totalAmount ? amt(t.totalAmount) : covered)
  const sales = r2(sums.sales)
  const fees = r2(sums.fees)
  const taxWithheld = r2(sums.taxWithheld)
  const orderId = related(t, 'ORDER_ID')
  const type = t?.transactionType ?? null
  const description = t?.description ?? null
  const postedAt = t?.postedDate ?? null
  return {
    transactionId: String(t?.transactionId || `x-${createHash('sha1').update(JSON.stringify([type, orderId, postedAt, total, description])).digest('hex')}`),
    orderId,
    type,
    status: t?.transactionStatus ? String(t.transactionStatus).toUpperCase() : null,
    description,
    postedAt,
    total,
    currency: t?.totalAmount?.currencyCode ?? 'INR',
    sales,
    fees,
    taxWithheld,
    other: r2(total - sales - fees - taxWithheld),
    deferredTransactionId: related(t, 'DEFERRED_TRANSACTION_ID'),
    releaseTransactionId: related(t, 'RELEASE_TRANSACTION_ID'),
    breakdowns: roots,
  }
}

/** From where to read: 30 days at first, then the recent days again, back to the oldest amount still
 * deferred (its status changes later) and to the last stored one if runs were missed. */
async function windowStart(db: Db, now: Date): Promise<Date> {
  const floor = now.getTime() - MAX_DAYS * DAY
  const res = await db.query(
    `SELECT (SELECT max(posted_at) FROM amazon_finance_transactions) AS newest,
            (SELECT min(t.posted_at) FROM amazon_finance_transactions t
              WHERE t.transaction_status = 'DEFERRED' AND t.posted_at > $1
                AND NOT EXISTS (SELECT 1 FROM amazon_finance_transactions r WHERE r.deferred_transaction_id = t.transaction_id AND r.transaction_id <> t.transaction_id)) AS deferred`,
    [new Date(floor).toISOString()]
  )
  const { newest, deferred } = res?.rows?.[0] ?? {}
  if (!newest) return new Date(now.getTime() - FIRST_DAYS * DAY)
  const from = [now.getTime() - REREAD_DAYS * DAY, new Date(newest).getTime() - 2 * DAY]
  if (deferred) from.push(new Date(deferred).getTime() - DAY)
  return new Date(Math.max(floor, Math.min(...from)))
}

async function readTransactions(from: Date, now: Date): Promise<any[]> {
  const creds = await resolveAmazonCreds()
  const query = {
    postedAfter: from.toISOString(),
    // Amazon rejects a bound within two minutes of the request.
    postedBefore: new Date(now.getTime() - 3 * 60_000).toISOString(),
    marketplaceId: creds.marketplaceId,
  }
  const out: any[] = []
  let nextToken: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    if (page >= BURST) await sleep(PAGE_PAUSE_MS)
    const res = await get(TRANSACTIONS, { ...query, nextToken })
    const body = res?.payload ?? res
    // A page may be empty and still carry a next token.
    out.push(...(body?.transactions ?? []))
    nextToken = body?.nextToken
    if (!nextToken) return out
  }
  throw new Error('Amazon returned too many pages of transactions')
}

async function saveTransactions(db: Db, rows: ReturnType<typeof mapTransaction>[]) {
  // All or nothing: a half-written read would move the window past what is missing.
  await db.query('BEGIN')
  try {
    for (const t of rows) {
      await db.query(
        `INSERT INTO amazon_finance_transactions (transaction_id, amazon_order_id, transaction_type, transaction_status, description, posted_at,
           total_amount, currency, sales, fees, tax_withheld, other, deferred_transaction_id, release_transaction_id, breakdowns, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,now())
         ON CONFLICT (transaction_id) DO UPDATE SET amazon_order_id=EXCLUDED.amazon_order_id, transaction_type=EXCLUDED.transaction_type,
           transaction_status=EXCLUDED.transaction_status, description=EXCLUDED.description, posted_at=EXCLUDED.posted_at,
           total_amount=EXCLUDED.total_amount, currency=EXCLUDED.currency, sales=EXCLUDED.sales, fees=EXCLUDED.fees,
           tax_withheld=EXCLUDED.tax_withheld, other=EXCLUDED.other, deferred_transaction_id=EXCLUDED.deferred_transaction_id,
           release_transaction_id=EXCLUDED.release_transaction_id, breakdowns=EXCLUDED.breakdowns, updated_at=now()`,
        [t.transactionId, t.orderId, t.type, t.status, t.description, t.postedAt, t.total, t.currency, t.sales, t.fees, t.taxWithheld, t.other,
          t.deferredTransactionId, t.releaseTransactionId, JSON.stringify(t.breakdowns)]
      )
    }
    await db.query('COMMIT')
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    throw e
  }
}

async function readGroups(now: Date): Promise<any[]> {
  const query = { FinancialEventGroupStartedAfter: new Date(now.getTime() - GROUP_DAYS * DAY).toISOString(), MaxResultsPerPage: '100' }
  const out: any[] = []
  let NextToken: string | undefined
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await get(GROUPS, { ...query, NextToken })
    const body = res?.payload ?? res
    out.push(...(body?.FinancialEventGroupList ?? []))
    NextToken = body?.NextToken
    if (!NextToken) return out
  }
  throw new Error('Amazon returned too many pages of payouts')
}

async function saveGroups(db: Db, groups: any[]) {
  const ids: string[] = []
  for (const g of groups) {
    if (!g?.FinancialEventGroupId) continue
    ids.push(String(g.FinancialEventGroupId))
    const money = (m: any) => (m ? amt(m) : null)
    await db.query(
      `INSERT INTO amazon_finance_event_groups (group_id, processing_status, fund_transfer_status, original_total, beginning_balance, currency,
         group_start, group_end, fund_transfer_date, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
       ON CONFLICT (group_id) DO UPDATE SET processing_status=EXCLUDED.processing_status, fund_transfer_status=EXCLUDED.fund_transfer_status,
         original_total=EXCLUDED.original_total, beginning_balance=EXCLUDED.beginning_balance, currency=EXCLUDED.currency,
         group_start=EXCLUDED.group_start, group_end=EXCLUDED.group_end, fund_transfer_date=EXCLUDED.fund_transfer_date, updated_at=now()`,
      [String(g.FinancialEventGroupId), g.ProcessingStatus ?? null, g.FundTransferStatus ?? null, money(g.OriginalTotal), money(g.BeginningBalance),
        g.OriginalTotal?.CurrencyCode ?? 'INR', g.FinancialEventGroupStart ?? null, g.FinancialEventGroupEnd ?? null, g.FundTransferDate ?? null]
    )
  }
  // An open group Amazon no longer lists would otherwise count towards the open balance for ever.
  if (ids.length) await db.query(`DELETE FROM amazon_finance_event_groups WHERE processing_status = 'Open' AND group_id <> ALL($1::text[])`, [ids])
}

/** Returns the number of transactions stored. The caller holds the job lock. */
export async function syncAmazonFinances(db: Db, now: Date): Promise<number> {
  const rows = (await readTransactions(await windowStart(db, now), now)).map(mapTransaction)
  await saveTransactions(db, rows)
  await saveGroups(db, await readGroups(now))
  return rows.length
}

/** Sales tab: recent orders' fees and the payout groups. */
export async function loadAmazonFinances() {
  const [orders, groups] = await Promise.all([
    // A deferred row with a released twin is left out so the order is not counted twice.
    queryMany<any>(
      `SELECT t.amazon_order_id, max(t.posted_at) AS posted_at, sum(t.sales) AS sales, sum(t.fees) AS fees, sum(t.tax_withheld) AS tax_withheld,
              sum(t.other) AS other, sum(t.total_amount) AS net,
              count(*) FILTER (WHERE t.transaction_status = 'DEFERRED') AS deferred_count, count(*) AS transaction_count
         FROM amazon_finance_transactions t
        WHERE t.amazon_order_id IS NOT NULL
          AND NOT (COALESCE(t.transaction_status, '') IN ('DEFERRED', 'DEFERRED_RELEASED') AND (
                EXISTS (SELECT 1 FROM amazon_finance_transactions r WHERE r.deferred_transaction_id = t.transaction_id AND r.transaction_id <> t.transaction_id)
             OR EXISTS (SELECT 1 FROM amazon_finance_transactions r WHERE r.transaction_id = t.release_transaction_id AND r.transaction_id <> t.transaction_id)))
        GROUP BY t.amazon_order_id ORDER BY max(t.posted_at) DESC NULLS LAST LIMIT 200`
    ),
    queryMany<any>(`SELECT * FROM amazon_finance_event_groups ORDER BY (processing_status = 'Open') DESC, group_start DESC NULLS LAST LIMIT 24`),
  ])
  return { orders, groups }
}
