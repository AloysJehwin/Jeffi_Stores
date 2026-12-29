import 'server-only'
import { queryMany } from '@/lib/shared/db'
import type { BankCandidate, BankLinkTarget, Direction } from './types'
import { compact, int, normUtr } from './normalize'
import { candidate, esc, IST, str, type SourceFilter } from './candidate'
import { controlPlaneCandidates, CP_TYPES } from './control-plane-sources'
import { payoutStoreFactor } from '@/lib/marketplace/sources'

// Where candidates come from: one query per record type, in three modes: a date window (matching),
// a text/amount search (linking by hand) or a list of ids (checking a link). Remaining = amount minus
// what bank lines already link to it. Store tables come from the store's DB; Route payouts, wallet
// top-ups and platform charges from the control plane, always for the resolved store only.

type Row = Record<string, unknown> & { id: string; date: string; paise: string | number; linked: string | number }

interface Spec {
  type: BankLinkTarget
  from: string
  base: string[]
  id: string
  /** Column the window filters on, and whether it is a timestamptz (IST day boundaries). */
  dateCol: string
  ts: boolean
  /** Amount in rupees; signed only for marketplace settlements. */
  amount: string
  text: string[]
  select: string
  /** No bank_matches rows point at it (open bills): nothing is subtracted. */
  unlinked?: boolean
  map: (r: Row, paise: number, remaining: number) => BankCandidate | null
}

const day = (col: string, ts: boolean) => (ts ? `(${col} AT TIME ZONE ${IST})::date` : `${col}::date`)

function sqlFor(s: Spec, f: SourceFilter, params: unknown[]): string {
  const p = (v: unknown) => {
    params.push(v)
    return `$${params.length}`
  }
  const conds = [...s.base]
  if (f.ids?.length) conds.push(`${s.id}::text = ANY(${p(f.ids)}::text[])`)
  else if (f.from && f.to) {
    conds.push(
      s.ts
        ? `${s.dateCol} >= (${p(f.from)}::date::timestamp AT TIME ZONE ${IST}) AND ${s.dateCol} < ((${p(f.to)}::date + 1)::timestamp AT TIME ZONE ${IST})`
        : `${s.dateCol} BETWEEN ${p(f.from)}::date AND ${p(f.to)}::date`
    )
  }
  const text = f.q?.trim()
  const amount = f.amountPaise && f.amountPaise > 0 ? f.amountPaise : null
  if (text || amount) {
    const ors: string[] = []
    if (text) {
      const like = p(`%${esc(text)}%`)
      ors.push(...s.text.map(c => `${c} ILIKE ${like}`))
    }
    if (amount) ors.push(`ABS(ROUND((${s.amount}) * 100))::bigint = ${p(amount)}`)
    conds.push(`(${ors.join(' OR ')})`)
  }
  const linked = s.unlinked ? '0' : `COALESCE((SELECT SUM(m.amount_paise) FROM bank_matches m WHERE m.record_type = '${s.type}' AND m.record_id = ${s.id}::text), 0)`
  return `SELECT ${s.id}::text AS id, ${day(s.dateCol, s.ts)}::text AS date, ROUND((${s.amount}) * 100)::bigint AS paise,
                 ${linked}::bigint AS linked, ${s.select}
            FROM ${s.from}
           WHERE ${[...conds, `${s.dateCol} IS NOT NULL`].join(' AND ')}
           ORDER BY ${s.dateCol} DESC
           LIMIT ${Math.min(Math.max(f.limit ?? 3000, 1), 5000)}`
}

// COD orders: remitted ones by the day the books marked them, collected ones by delivery day.
const COD_ORDERS: Spec = {
  type: 'order',
  from: 'orders o',
  base: [`o.payment_mode = 'cod'`, `o.payment_status IN ('cod_collected','paid')`, `o.status NOT IN ('cancelled','returned','draft')`],
  id: 'o.id',
  dateCol: 'COALESCE(o.cod_remitted_at, o.delivered_at)',
  ts: true,
  amount: 'o.total_amount',
  text: ['o.order_number', 'o.customer_name'],
  select: 'o.order_number, o.customer_name, o.shipping_provider, o.cod_remitted_at IS NOT NULL AS remitted',
  map: (r, paise, rem) => {
    const courier = str(r.shipping_provider)
    const remitted = r.remitted === true
    return candidate('order', r, paise, rem, {
      refs: [str(r.order_number)].filter((x): x is string => !!x),
      party: str(r.customer_name),
      brand: courier,
      method: 'neft',
      label: String(r.order_number ?? r.id),
      orderId: r.id,
      windowBefore: remitted ? 3 : 0,
      windowAfter: remitted ? 3 : 20,
      group: remitted ? `cod:${courier ?? ''}:${r.date}` : `codd:${courier ?? ''}`,
    })
  },
}

const SPECS: Spec[] = [
  {
    type: 'razorpay_settlement',
    from: 'razorpay_settlements s',
    base: ['s.amount > 0', `COALESCE(s.status, '') <> 'failed'`],
    id: 's.id',
    dateCol: 's.settled_at',
    ts: true,
    amount: 's.amount',
    text: ['s.id', 's.utr'],
    select: 's.utr',
    map: (r, paise, rem) => candidate('razorpay_settlement', r, paise, rem, { utr: str(r.utr), refs: [r.id], brand: 'razorpay', method: 'neft', windowAfter: 4 }),
  },
  {
    type: 'marketplace_settlement',
    from: 'marketplace_settlements ms',
    // The bank receives the store's currency: a payout in another one matches by its value there, or not at all.
    base: ['ms.net_amount <> 0', `(${payoutStoreFactor('ms')}) IS NOT NULL`],
    id: 'ms.id',
    dateCol: 'ms.settled_on',
    ts: false,
    amount: `round(ms.net_amount * (${payoutStoreFactor('ms')}), 2)`,
    text: ['ms.settlement_ref', 'ms.channel', 'ms.file_name'],
    select: 'ms.settlement_ref AS ref, ms.channel',
    map: (r, paise, rem) =>
      candidate('marketplace_settlement', r, paise, rem, {
        direction: paise > 0 ? 'credit' : 'debit',
        refs: [str(r.ref)].filter((x): x is string => !!x),
        brand: str(r.channel),
        label: `${String(r.channel ?? '')} ${String(r.ref ?? '')}`.trim(),
        method: 'neft',
        windowBefore: 2,
        windowAfter: 5,
      }),
  },
  {
    type: 'amazon_settlement',
    from: 'amazon_settlements a',
    base: ['a.total_amount <> 0'],
    id: 'a.settlement_id',
    dateCol: 'a.deposit_date',
    ts: true,
    amount: 'a.total_amount',
    text: ['a.settlement_id'],
    select: 'NULL::text AS ref',
    map: (r, paise, rem) =>
      candidate('amazon_settlement', r, paise, rem, { direction: paise > 0 ? 'credit' : 'debit', refs: [r.id], brand: 'amazon', method: 'neft', windowBefore: 2, windowAfter: 5 }),
  },
  COD_ORDERS,
  {
    type: 'bank_transfer_proof',
    from: 'bank_transfer_proofs p JOIN orders o ON o.id = p.order_id',
    base: [`p.status <> 'rejected'`],
    id: 'p.id',
    dateCol: 'p.paid_on',
    ts: false,
    amount: 'p.amount',
    text: ['p.utr', 'o.order_number', 'o.customer_name'],
    select: 'p.utr, o.order_number, o.customer_name, p.order_id::text AS order_id',
    map: (r, paise, rem) =>
      candidate('bank_transfer_proof', r, paise, rem, {
        utr: str(r.utr),
        refs: [str(r.order_number)].filter((x): x is string => !!x),
        party: str(r.customer_name),
        method: 'bank_transfer',
        label: String(r.order_number ?? r.id),
        orderId: str(r.order_id),
        windowAfter: 4,
      }),
  },
  {
    // Paid straight to the store's UPI ID (UPG). PhonePe payments settle in batches, not one by one.
    type: 'upi_payment',
    from: `upi_payment_intents u LEFT JOIN orders o ON o.id::text = u.refs->>'orderId'`,
    base: [`u.provider = 'upg'`, `u.status = 'completed'`],
    id: 'u.id',
    dateCol: 'COALESCE(u.confirmed_at, u.updated_at)',
    ts: true,
    amount: 'u.amount_paise / 100.0',
    text: ['u.utr', 'u.payer_vpa', 'u.merchant_order_id', 'o.order_number', 'o.customer_name'],
    select: 'u.utr, u.payer_vpa, u.merchant_order_id, o.order_number, o.customer_name, o.id::text AS order_id',
    map: (r, paise, rem) =>
      candidate('upi_payment', r, paise, rem, {
        utr: str(r.utr),
        refs: [str(r.order_number), str(r.merchant_order_id)].filter((x): x is string => !!x),
        party: str(r.customer_name),
        vpa: str(r.payer_vpa),
        method: 'upi',
        label: String(r.order_number ?? r.merchant_order_id ?? r.id),
        orderId: str(r.order_id),
        windowBefore: 0,
      }),
  },
  {
    // Cash sales not collected through Razorpay; cash is deposited in batches.
    type: 'cash_sale',
    from: 'cash_sales c',
    base: [`c.status = 'active'`, 'c.razorpay_payment_id IS NULL', 'c.total_amount > 0'],
    id: 'c.id',
    dateCol: 'c.invoice_date',
    ts: true,
    amount: 'c.total_amount',
    text: ['c.sale_number', 'c.invoice_number', 'c.customer_name'],
    select: 'c.sale_number, c.customer_name, c.payment_mode',
    map: (r, paise, rem) => {
      const mode = str(r.payment_mode) ?? 'cash'
      const cash = mode === 'cash'
      return candidate('cash_sale', r, paise, rem, {
        party: str(r.customer_name),
        method: mode,
        label: String(r.sale_number ?? r.id),
        refs: [str(r.sale_number)].filter((x): x is string => !!x),
        windowBefore: 0,
        windowAfter: cash ? 10 : 3,
        group: cash ? 'cash' : null,
      })
    },
  },
  {
    type: 'expense_payment',
    from: 'expense_payments ep JOIN expenses e ON e.id = ep.expense_id',
    base: ['ep.amount > 0'],
    id: 'ep.id',
    dateCol: 'ep.payment_date',
    ts: false,
    amount: 'ep.amount',
    text: ['e.expense_number', 'e.supplier_name', 'ep.reference', 'e.description'],
    select: 'e.expense_number, e.supplier_name, ep.reference, ep.payment_method, ep.expense_id::text AS expense_id',
    map: (r, paise, rem) => {
      const ref = str(r.reference)
      return candidate('expense_payment', r, paise, rem, {
        direction: 'debit',
        utr: normUtr(ref, 10) ? ref : null,
        refs: [ref, str(r.expense_number)].filter((x): x is string => !!x),
        party: str(r.supplier_name),
        method: str(r.payment_method),
        label: String(r.expense_number ?? r.id),
        expenseId: str(r.expense_id),
        windowBefore: 5,
        windowAfter: 5,
      })
    },
  },
  {
    // Open bills: linking a debit to one records its payment (expense_payments) and links that.
    type: 'expense',
    from: 'expenses e',
    base: [`e.status IN ('unpaid','partial')`],
    id: 'e.id',
    dateCol: 'COALESCE(e.due_date, e.expense_date)',
    ts: false,
    amount: 'e.total_amount - COALESCE((SELECT SUM(x.amount) FROM expense_payments x WHERE x.expense_id = e.id), 0)',
    text: ['e.expense_number', 'e.supplier_name', 'e.description'],
    select: 'e.expense_number, e.supplier_name',
    unlinked: true,
    map: (r, paise, rem) =>
      paise <= 0
        ? null
        : candidate('expense', r, paise, rem, {
            direction: 'debit',
            refs: [str(r.expense_number)].filter((x): x is string => !!x),
            party: str(r.supplier_name),
            label: String(r.expense_number ?? r.id),
            expenseId: r.id,
            windowBefore: 30,
            windowAfter: 60,
          }),
  },
  {
    // Refunds paid outside Razorpay (bank transfer, UPI, cheque): payments.gateway_response.
    type: 'refund',
    from: `payments p JOIN orders o ON o.id = p.order_id
           CROSS JOIN LATERAL (
             SELECT p.gateway_response->'external_refund' AS e WHERE jsonb_typeof(p.gateway_response->'external_refund') = 'object'
             UNION ALL
             SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p.gateway_response->'partial_refunds') = 'array'
                                                     THEN p.gateway_response->'partial_refunds' ELSE '[]'::jsonb END) x
           ) r`,
    base: [`r.e->>'method' IN ('bank_transfer','upi','cheque','other')`, `(r.e->>'amount') ~ '^[0-9]+(\\.[0-9]+)?$'`, `(r.e->>'at') ~ '^[0-9]{4}-'`],
    id: `(p.id::text || COALESCE('#' || (r.e->>'id'), ''))`,
    dateCol: `(r.e->>'at')::timestamptz`,
    ts: true,
    amount: `(r.e->>'amount')::numeric`,
    text: ['o.order_number', 'o.customer_name', `r.e->>'reference'`],
    select: `o.order_number, o.customer_name, o.id::text AS order_id, r.e->>'reference' AS reference, r.e->>'method' AS method`,
    map: (r, paise, rem) => {
      const ref = str(r.reference)
      return candidate('refund', r, paise, rem, {
        direction: 'debit',
        utr: normUtr(ref, 10) ? ref : null,
        refs: [ref, str(r.order_number)].filter((x): x is string => !!x),
        party: str(r.customer_name),
        method: str(r.method),
        label: String(r.order_number ?? r.id),
        orderId: str(r.order_id),
        windowBefore: 2,
        windowAfter: 4,
      })
    },
  },
]

async function runSpec(s: Spec, f: SourceFilter): Promise<BankCandidate[]> {
  const params: unknown[] = []
  try {
    const rows = await queryMany<Row>(sqlFor(s, f, params), params)
    return rows.flatMap(r => {
      const paise = int(r.paise)
      const c = s.map(r, paise, Math.max(0, Math.abs(paise) - int(r.linked)))
      return c ? [c] : []
    })
  } catch (err) {
    console.error(`[bank] ${s.type} candidates failed:`, err instanceof Error ? err.message : err)
    return []
  }
}

/** Every candidate in the window (or matching the search / ids), from every source. */
export async function loadCandidates(f: SourceFilter, opts: { direction?: Direction; types?: BankLinkTarget[] } = {}): Promise<BankCandidate[]> {
  const want = (t: BankLinkTarget) => !opts.types || opts.types.includes(t)
  const store = await Promise.all(SPECS.filter(s => want(s.type)).map(s => runSpec(s, f)))
  const cp = CP_TYPES.some(want) ? await controlPlaneCandidates(f) : []
  let all = [...store.flat(), ...cp.filter(c => want(c.type))]
  // An Amazon settlement imported both from the API and from a file: keep the file's row only.
  const marketRefs = new Set(all.filter(c => c.type === 'marketplace_settlement' && c.brand === 'amazon').flatMap(c => c.refs.map(compact)))
  if (marketRefs.size) all = all.filter(c => c.type !== 'amazon_settlement' || !marketRefs.has(compact(c.id)))
  return opts.direction ? all.filter(c => c.direction === opts.direction) : all
}

// Linking by hand may name any order (prepaid, credit…), not only COD ones.
const ANY_ORDER: Spec = {
  ...COD_ORDERS,
  base: [`o.status NOT IN ('cancelled','draft')`],
  dateCol: 'o.created_at',
  map: (r, paise, rem) =>
    candidate('order', r, paise, rem, {
      refs: [str(r.order_number)].filter((x): x is string => !!x),
      party: str(r.customer_name),
      brand: str(r.shipping_provider),
      label: String(r.order_number ?? r.id),
      orderId: r.id,
      windowBefore: 0,
      windowAfter: 30,
    }),
}

/** The records a link names, with what is left on each; unknown ids are left out. */
export async function loadRecords(refs: Array<{ type: BankLinkTarget; id: string }>): Promise<Map<string, BankCandidate>> {
  const byType = new Map<BankLinkTarget, string[]>()
  for (const r of refs) byType.set(r.type, [...(byType.get(r.type) ?? []), r.id])
  const out = new Map<string, BankCandidate>()
  for (const [type, ids] of byType) {
    const spec = SPECS.find(s => s.type === type)
    const rows = spec
      ? await runSpec(type === 'order' ? ANY_ORDER : spec, { ids, limit: ids.length })
      : await controlPlaneCandidates({ ids, limit: ids.length }, type)
    for (const c of rows) out.set(`${c.type}:${c.id}`, c)
  }
  return out
}

/** Search for the drawer's "link by hand": text or an amount, any order, newest first. */
export async function searchCandidates(q: string, amountPaise: number | null, direction: Direction): Promise<BankCandidate[]> {
  const f: SourceFilter = { q: q || null, amountPaise, limit: 8 }
  const specs = SPECS.map(s => (s.type === 'order' ? ANY_ORDER : s))
  const store = await Promise.all(specs.map(s => runSpec(s, f)))
  const cp = await controlPlaneCandidates(f)
  return [...store.flat(), ...cp].filter(c => c.direction === direction && c.remainingPaise > 0)
}
