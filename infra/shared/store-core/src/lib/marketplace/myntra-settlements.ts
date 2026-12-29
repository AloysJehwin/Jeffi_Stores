import { redactBuyerPii } from './pii'
import type { SettlementRow } from './adapter'
import { endpointUrl, safeStoreUrl, type ResolvedEndpoints } from './endpoints'
import type { MarketplaceRequest } from './http'
import { str } from './myntra-push'
import { logMyntraReply, objectsWith } from './myntra-raw'
import { mappingErrors, normalizeSettlementRows, savedSettlementMapping, suggestSettlementColumns, type NormalizedLine } from './settlements'
import { parseAmount, parseDate, readSheet } from './sheet'

// V4 Payments. Payment history gives the bank payouts (UTR, date, amount) with no orders; the monthly
// settled reports give the order rows. A payout keeps the bank amount: whatever its report rows do not
// explain is one balancing line. The report files' format and columns are unpublished.

const PAGE_SIZE = 50
const MAX_PAGES = 40
const MAX_REPORT_BYTES = 15 * 1024 * 1024
const REPORTS = ['PG_Forward_Settled', 'PG_Reverse_Settled']

type Read = (req: MarketplaceRequest) => Promise<any>
type Range = { from: string; to: string }

interface Payout {
  utr: string
  amount: number
  paidOn: string | null
  methods: string[]
}

const r2 = (n: number) => Math.round(n * 100) / 100

async function payouts(read: Read, ep: ResolvedEndpoints, range: Range): Promise<Payout[]> {
  const by = new Map<string, Payout>()
  for (const paymentType of ['POSTPAID', 'PREPAID']) {
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await read({ url: endpointUrl(ep, 'settlements', { paymentType, fromDate: range.from, toDate: range.to, page: String(page), pageSize: String(PAGE_SIZE) }) })
      const rows = objectsWith(body, 'utrNumber')
      if (!rows.length) {
        if (page === 0 && objectsWith(body, 'amount').length) logMyntraReply('payment history', 'data.payments[] with utrNumber, paymentDate and amount', body)
        break
      }
      for (const row of rows) {
        const utr = str(row.utrNumber)!.slice(0, 120)
        const amount = parseAmount(row.amount)
        if (amount == null) {
          logMyntraReply('payment history amount', 'a numeric amount in rupees', row)
          continue
        }
        const p = by.get(utr) ?? { utr, amount: 0, paidOn: parseDate(row.paymentDate), methods: [] }
        p.amount = r2(p.amount + amount)
        p.methods.push(paymentType.toLowerCase())
        by.set(utr, p)
      }
      const totalPages = Number(objectsWith(body, 'totalPages')[0]?.totalPages)
      if (Number.isFinite(totalPages) ? page + 1 >= totalPages : rows.length < PAGE_SIZE) break
    }
  }
  return [...by.values()]
}

/** Every (year, month) the range touches. */
export function monthsOf(range: Range): { year: number; month: number }[] {
  const out: { year: number; month: number }[] = []
  let [y, m] = range.from.split('-').map(Number)
  const [toY, toM] = range.to.split('-').map(Number)
  while (y < toY || (y === toY && m <= toM)) {
    out.push({ year: y, month: m })
    if (++m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/** The report link carries its own access: the Myntra token is never sent to it. */
async function download(url: string): Promise<Buffer> {
  if (!safeStoreUrl(url)) throw new Error('the report link is not a public https address')
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60_000) })
  if (!res.ok) throw new Error(`the report link returned HTTP ${res.status}`)
  if (Number(res.headers.get('content-length') ?? 0) > MAX_REPORT_BYTES) throw new Error('the report is larger than 15 MB')
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length > MAX_REPORT_BYTES) throw new Error('the report is larger than 15 MB')
  return buf
}

async function reportLines(read: Read, ep: ResolvedEndpoints, range: Range, refs: Set<string>): Promise<NormalizedLine[]> {
  const saved = await savedSettlementMapping('myntra')
  const out: NormalizedLine[] = []
  for (const { year, month } of monthsOf(range)) {
    for (const reportName of REPORTS) {
      try {
        const body = await read({ url: endpointUrl(ep, 'paymentReports', { reportType: 'MONTHLY_REPORTS' }), method: 'POST', body: { year, month, reportName } })
        const files = objectsWith(body, 'reportPath').map(r => String(r.reportPath))
        if (!files.length && objectsWith(body, 'reportName').length) logMyntraReply('payment report list', 'data[] with a reportPath download link', body)
        for (const url of files) {
          const sheet = readSheet(await download(url))
          const own = saved && !mappingErrors(saved, sheet.headers).length ? saved : suggestSettlementColumns('myntra', sheet.headers)
          const readable = own.settlement_ref && own.order_id && !mappingErrors(own, sheet.headers).length
          logMyntraReply(`${reportName} columns`, 'a UTR, an order id and an amount column', sheet.headers.join(' | '))
          if (!readable) continue
          // Rows without a bank reference we know can't be tied to a payout.
          out.push(...normalizeSettlementRows(sheet, own, () => '').lines.filter(l => refs.has(l.settlementRef)))
        }
      } catch (e) {
        console.error(`[myntra] ${reportName} ${year}-${month} not read:`, e instanceof Error ? e.message : e)
      }
    }
  }
  return out
}

const summary = (p: Payout, net: number, description: string): SettlementRow & { description: string } => ({
  settlementRef: p.utr,
  lineType: 'adjustment',
  gross: 0,
  commission: 0,
  fees: 0,
  taxWithheld: 0,
  net,
  postedOn: p.paidOn,
  description,
  raw: { utrNumber: p.utr, paymentDate: p.paidOn, amount: p.amount, methods: p.methods },
})

export async function myntraSettlements(read: Read, ep: ResolvedEndpoints, range: Range): Promise<SettlementRow[]> {
  const found = await payouts(read, ep, range)
  if (!found.length) return []
  const lines = await reportLines(read, ep, range, new Set(found.map(p => p.utr)))
  return found.flatMap(p => {
    const mine = lines.filter(l => l.settlementRef === p.utr).map(l => ({ ...l, postedOn: l.postedOn ?? p.paidOn, raw: redactBuyerPii(l.raw ?? {}) }))
    const rest = r2(p.amount - mine.reduce((s, l) => s + l.net, 0))
    if (!mine.length) return [summary(p, p.amount, 'Bank payout; Myntra sent no order rows for it')]
    return rest ? [...mine, summary(p, rest, 'Part of the bank payout that the order reports do not list')] : mine
  })
}
