import 'server-only'
import { queryMany, resolveRequestTenant } from '@/lib/shared/db'
import { controlPlanePool } from '@/lib/tenant-registry'
import { platformBrandName } from '@/lib/catalog/brand'
import type { BankCandidate, BankLinkTarget } from './types'
import { int } from './normalize'
import { candidate, esc, IST, type SourceFilter } from './candidate'

// Route payouts, wallet top-ups and platform charges live in the control plane: read for the resolved
// store only, with what its own bank lines already link to each.

/** Store id for the control-plane sources; none outside a store request. */
async function storeTenantId(): Promise<string | null> {
  const t = await resolveRequestTenant().catch(() => null)
  return t?.tenantId ?? null
}

async function linkedFor(type: BankLinkTarget, ids: string[]): Promise<Map<string, number>> {
  if (!ids.length) return new Map()
  const rows = await queryMany<{ record_id: string; s: string }>(
    `SELECT record_id, SUM(amount_paise)::bigint AS s FROM bank_matches WHERE record_type = $1 AND record_id = ANY($2::text[]) GROUP BY record_id`,
    [type, ids]
  )
  return new Map(rows.map(r => [r.record_id, int(r.s)]))
}

interface CpRow {
  id: string
  date: string
  paise: string
  utr: string | null
  ref: string | null
}

// Control-plane sources: (type, query, how its rows become candidates). $1 is always the store's tenant id.
const CP: Array<{ type: BankLinkTarget; sql: string; text: string[]; dateCol: string; amount: string; map: (r: CpRow, paise: number, rem: number) => BankCandidate }> = [
  {
    type: 'route_payout',
    sql: `SELECT id, (settled_at AT TIME ZONE ${IST})::date::text AS date, ROUND(amount * 100)::bigint AS paise, utr, NULL::text AS ref
            FROM linked_account_settlements WHERE tenant_id = $1 AND amount > 0 AND COALESCE(status, '') <> 'failed' AND settled_at IS NOT NULL`,
    text: ['id', 'utr'],
    dateCol: 'settled_at',
    amount: 'amount',
    map: (r, paise, rem) =>
      candidate('route_payout', r, paise, rem, { utr: r.utr, refs: [r.id], brand: 'razorpay', method: 'neft', windowAfter: 4 }),
  },
  {
    type: 'wallet_topup',
    sql: `SELECT id::text AS id, (occurred_at AT TIME ZONE ${IST})::date::text AS date, ROUND(amount * 100)::bigint AS paise, NULL::text AS utr, external_ref AS ref
            FROM wallet_ledger WHERE tenant_id = $1 AND entry_type = 'recharge' AND amount > 0`,
    text: ['external_ref', 'note'],
    dateCol: 'occurred_at',
    amount: 'amount',
    map: (r, paise, rem) =>
      candidate('wallet_topup', r, paise, rem, {
        direction: 'debit',
        refs: [r.ref].filter((x): x is string => !!x),
        party: platformBrandName(),
        brand: r.ref?.startsWith('pay_') ? 'razorpay' : null,
        label: r.ref ?? r.id,
        windowBefore: 1,
      }),
  },
  {
    type: 'platform_charge',
    sql: `SELECT id::text AS id, (charged_at AT TIME ZONE ${IST})::date::text AS date, (amount_paise - refunded_paise)::bigint AS paise,
                 NULL::text AS utr, COALESCE(razorpay_invoice_id, razorpay_payment_id) AS ref
            FROM billing_charges WHERE tenant_id = $1 AND amount_paise > refunded_paise`,
    text: ['razorpay_payment_id', 'razorpay_invoice_id'],
    dateCol: 'charged_at',
    amount: '(amount_paise - refunded_paise) / 100.0',
    map: (r, paise, rem) =>
      candidate('platform_charge', r, paise, rem, {
        direction: 'debit',
        refs: [r.ref].filter((x): x is string => !!x),
        party: platformBrandName(),
        brand: 'razorpay',
        label: r.ref ?? r.id,
        windowBefore: 1,
      }),
  },
]

export async function controlPlaneCandidates(f: SourceFilter, only?: BankLinkTarget): Promise<BankCandidate[]> {
  const tenantId = await storeTenantId()
  if (!tenantId) return []
  const out: BankCandidate[] = []
  for (const s of CP) {
    if (only && s.type !== only) continue
    const params: unknown[] = [tenantId]
    const p = (v: unknown) => {
      params.push(v)
      return `$${params.length}`
    }
    const conds: string[] = []
    if (f.ids?.length) conds.push(`id::text = ANY(${p(f.ids)}::text[])`)
    else if (f.from && f.to)
      conds.push(`${s.dateCol} >= (${p(f.from)}::date::timestamp AT TIME ZONE ${IST}) AND ${s.dateCol} < ((${p(f.to)}::date + 1)::timestamp AT TIME ZONE ${IST})`)
    const text = f.q?.trim()
    const ors: string[] = []
    if (text) {
      const like = p(`%${esc(text)}%`)
      ors.push(...s.text.map(c => `${c} ILIKE ${like}`))
    }
    if (f.amountPaise) ors.push(`ROUND((${s.amount}) * 100)::bigint = ${p(f.amountPaise)}`)
    if (ors.length) conds.push(`(${ors.join(' OR ')})`)
    const sql = `${s.sql}${conds.length ? ` AND ${conds.join(' AND ')}` : ''} ORDER BY ${s.dateCol} DESC LIMIT ${Math.min(f.limit ?? 1000, 2000)}`
    const rows = await controlPlanePool()
      .query<CpRow>(sql, params)
      .then(r => r.rows)
      .catch(err => {
        console.error(`[bank] ${s.type} candidates failed:`, err instanceof Error ? err.message : err)
        return [] as CpRow[]
      })
    const linked = await linkedFor(s.type, rows.map(r => r.id)).catch(() => new Map<string, number>())
    for (const r of rows) {
      const paise = int(r.paise)
      out.push(s.map(r, paise, Math.max(0, paise - (linked.get(r.id) ?? 0))))
    }
  }
  return out
}

export const CP_TYPES: BankLinkTarget[] = CP.map(s => s.type)
