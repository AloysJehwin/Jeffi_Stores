import type { SettlementRow } from '../adapter'
import { EbayError, type EbayClient } from './client'

// Payouts and fees from eBay's Finances API into the store's settlements, the way Flipkart's go. Each
// payout is one settlement; its transactions are the lines. The currency stays as eBay paid it (for an
// Indian seller US dollars into Payoneer); eBay's own conversion is kept beside it. Tax eBay collected
// itself is never part of the gross: gross = net + fees + tax withheld.

type Obj = Record<string, any>
const arr = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [])
const cents = (v: unknown) => Math.round(Number((v as Obj)?.value ?? v ?? 0) * 100)

const COMMISSION = new Set(['FINAL_VALUE_FEE', 'FINAL_VALUE_FEE_FIXED_PER_ORDER', 'FINAL_VALUE_SHIPPING_FEE'])
const WITHHELD = new Set(['TAX_DEDUCTION_AT_SOURCE', 'INCOME_TAX_WITHHOLDING'])

const LINE_TYPE: Record<string, SettlementRow['lineType']> = {
  SALE: 'sale',
  REFUND: 'refund',
  CREDIT: 'adjustment',
  DISPUTE: 'adjustment',
  ADJUSTMENT: 'adjustment',
  NON_SALE_CHARGE: 'fee',
  SHIPPING_LABEL: 'fee',
  TRANSFER: 'other',
  WITHDRAWAL: 'other',
}

export interface EbayPayout {
  payoutId: string
  status: string
  amount: number
  currency: string
  date: string | null
  transactionCount: number
  bankReference: string | null
  /** Payoneer or bank, last digits only as eBay shows them. */
  instrument: string | null
}

export type EbaySettlementRow = SettlementRow & {
  currency: string
  /** What eBay converted from, when the sale was in another currency. */
  convertedFrom: { value: number; currency: string; rate: number } | null
  feeLines: { type: string; amount: number }[]
}

export function parsePayout(p: Obj): EbayPayout {
  return {
    payoutId: String(p.payoutId ?? ''),
    status: String(p.payoutStatus ?? ''),
    amount: cents(p.amount) / 100,
    currency: String(p.amount?.currency ?? ''),
    date: p.payoutDate ?? null,
    transactionCount: Number(p.transactionCount) || 0,
    bankReference: p.bankReference ?? null,
    instrument: p.payoutInstrument ? [p.payoutInstrument.instrumentType, p.payoutInstrument.accountLastFourDigits].filter(Boolean).join(' ') || null : null,
  }
}

/** One transaction as a settlement line; DEBIT entries count against the store. */
export function transactionRow(t: Obj, payoutId: string): EbaySettlementRow {
  const sign = String(t.bookingEntry ?? 'CREDIT') === 'DEBIT' ? -1 : 1
  const fees = [...arr(t.orderLineItems).flatMap(li => arr(li.marketplaceFees)), ...(t.feeType ? [{ feeType: t.feeType, amount: t.amount }] : [])]
  let commission = 0
  let other = 0
  let withheld = 0
  // A NON_SALE_CHARGE is itself the fee: its amount is the line.
  const standalone = String(t.transactionType) === 'NON_SALE_CHARGE'
  // A refund gives its fees back: they lower the fees, not add to them.
  const feeSign = String(t.transactionType) === 'REFUND' ? -1 : 1
  if (!standalone)
    for (const f of fees) {
      const c = feeSign * cents(f.amount)
      if (COMMISSION.has(String(f.feeType))) commission += c
      else if (WITHHELD.has(String(f.feeType))) withheld += c
      else other += c
    }
  const net = sign * cents(t.amount)
  const lineType = LINE_TYPE[String(t.transactionType)] ?? 'other'
  // Tax deducted at source charged on its own is tax withheld, not a fee.
  const standaloneTax = standalone && WITHHELD.has(String(t.feeType))
  const feeSum = Math.abs(commission + other + withheld)
  const amount = t.amount ?? {}
  return {
    settlementRef: payoutId,
    externalOrderId: t.orderId ?? null,
    externalLineId: arr(t.orderLineItems)[0]?.lineItemId ?? null,
    lineType: standaloneTax ? 'tax' : standalone ? 'fee' : lineType,
    gross: (standalone ? 0 : net + sign * feeSum) / 100,
    commission: commission / 100,
    fees: (standalone ? (standaloneTax ? 0 : Math.abs(net)) : other) / 100,
    taxWithheld: (standaloneTax ? Math.abs(net) : withheld) / 100,
    net: net / 100,
    postedOn: t.transactionDate ?? null,
    currency: String(amount.currency ?? ''),
    convertedFrom: amount.convertedFromCurrency ? { value: cents(amount.convertedFromValue) / 100, currency: String(amount.convertedFromCurrency), rate: Number(amount.exchangeRate) || 0 } : null,
    feeLines: fees.map(f => ({ type: String(f.feeType ?? ''), amount: cents(f.amount) / 100 })),
    raw: { transactionId: t.transactionId ?? null, transactionType: t.transactionType ?? null, bookingEntry: t.bookingEntry ?? null },
  }
}

const PAGE = 200

/** A day's start (or end) in the store's time zone, as eBay wants it: a full UTC time. Full times pass through. */
export function dayBoundUtc(day: string, timeZone: string, end = false): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return new Date(day).toISOString()
  const wall = Date.parse(`${day}T${end ? '23:59:59.999' : '00:00:00.000'}Z`)
  // The zone's offset at that moment, read back from how the zone writes it.
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(wall)).map(p => [p.type, p.value]))
  const asZone = Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`)
  return new Date(wall - (asZone - Math.floor(wall / 1000) * 1000)).toISOString()
}

/** Only a payout that reached the seller counts as settled; failed, reversed or on the way are left out. */
export const paidOut = (p: EbayPayout) => p.status === 'SUCCEEDED'

export function ebayMoney(client: EbayClient, site: string) {
  const get = (path: string, query: Record<string, string | number>) => client.json({ api: 'finances', path: `/sell/finances/v1${path}`, query, site })
  return {
    async payouts(range: { from: string; to: string }): Promise<EbayPayout[]> {
      const out: EbayPayout[] = []
      for (let offset = 0; offset < 50 * PAGE; offset += PAGE) {
        const r = await get('/payout', { filter: `payoutDate:[${range.from}..${range.to}]`, limit: PAGE, offset })
        const list = arr(r?.payouts)
        out.push(...list.map(parsePayout))
        if (list.length < PAGE) break
      }
      return out
    },
    async transactions(payoutId: string): Promise<EbaySettlementRow[]> {
      const out: EbaySettlementRow[] = []
      for (let offset = 0; offset < 20 * 1000; offset += 1000) {
        const r = await get('/transaction', { filter: `payoutId:{${payoutId}}`, limit: 1000, offset })
        const list = arr(r?.transactions)
        out.push(...list.map(t => transactionRow(t, payoutId)))
        if (list.length < 1000) break
      }
      return out
    },
    /** Money waiting at eBay: available, on hold, processing. */
    async funds(): Promise<{ available: number; onHold: number; processing: number; total: number; currency: string }> {
      const r = await get('/seller_funds_summary', {})
      return { available: cents(r?.availableFunds) / 100, onHold: cents(r?.fundsOnHold) / 100, processing: cents(r?.processingFunds) / 100, total: cents(r?.totalFunds) / 100, currency: String(r?.totalFunds?.currency ?? '') }
    },
  }
}

/** The lines of a payout must add up to what was paid; a gap is said, not hidden. */
export function payoutGap(p: EbayPayout, rows: EbaySettlementRow[]): number {
  return (Math.round(p.amount * 100) - rows.reduce((s, r) => s + Math.round(r.net * 100), 0)) / 100
}

/** eBay wants signed money calls from sellers registered in the UK or EU; that signing is not built. */
export function assertNoSigningNeeded(country: string | null): void {
  const EU_UK = ['GB', 'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE']
  if (country && EU_UK.includes(country))
    throw new EbayError('eBay asks sellers registered in the UK or the EU to sign every payout and refund call. That is not built yet, so payouts are not read for this account.', 0)
}
