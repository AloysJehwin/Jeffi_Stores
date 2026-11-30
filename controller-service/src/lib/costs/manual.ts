import type { Pool } from 'pg'
import { z } from 'zod'
import { fxRate } from './sync'
import { COST_CATEGORIES, COST_SOURCES, type CostSource } from './types'

// Bills entered by hand (platform_costs source 'manual'): a provider with no billing API (Google, Replicate, Sarvam),
// telephony, a credit (negative). A hand-entered bill adds to whatever a sync pulled for the same provider, so to correct
// a synced bill enter the difference. A bill covers `from` to `to`; the Profitability page counts the share of it that
// falls in the period.

const DAY = /^\d{4}-\d{2}-\d{2}$/

export const ManualBill = z
  .object({
    provider: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9 ._-]{0,31}$/, 'Provider: letters, numbers, dots, dashes'),
    service: z.string().trim().max(160).default(''),
    category: z.enum(COST_CATEGORIES as [string, ...string[]]),
    tenantId: z.string().uuid().nullable().optional(),
    from: z.string().regex(DAY),
    to: z.string().regex(DAY).nullable().optional(),
    amount: z.number().finite().min(-10_000_000).max(10_000_000),
    currency: z.enum(['INR', 'USD']),
    ref: z.string().trim().max(160).default(''),
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .refine(b => !b.to || b.to >= b.from, { message: 'The period ends before it starts', path: ['to'] })

export type ManualBillInput = z.infer<typeof ManualBill>

export interface ManualBillRow {
  id: string
  provider: string
  service: string
  category: string
  tenant_id: string | null
  from: string
  to: string
  amount: number
  currency: string
  amount_inr: number
  ref: string
  note: string | null
  created_by: string | null
  created_at: string
}

/** Records a bill; USD converts at `usdInr`. */
export async function addManualBill(pool: Pick<Pool, 'query'>, input: ManualBillInput, actor: string | null, usdInr: number): Promise<{ id: string }> {
  const fx = fxRate(input.currency, usdInr)
  // A credit always lowers what is paid, whichever sign it was typed with.
  const amount = input.category === 'credits' ? -Math.abs(input.amount) : input.amount
  const r = await pool.query(
    `INSERT INTO platform_costs (source, provider, service, category, tenant_id, day, period_end, amount, currency, fx_rate, amount_inr, ref, note, created_by)
     VALUES ('manual', $1, $2, $3, $4, $5::date, $6::date, $7, $8, $9, $10, $11, $12, $13) RETURNING id::text AS id`,
    [
      input.provider,
      input.service,
      input.category,
      input.tenantId ?? null,
      input.from,
      input.to && input.to !== input.from ? input.to : null,
      amount,
      input.currency,
      fx,
      Math.round(amount * fx * 10000) / 10000,
      input.ref,
      input.note ?? null,
      actor,
    ]
  )
  return { id: String(r.rows[0].id) }
}

/** Deletes a hand-entered bill; synced rows can't be deleted this way. */
export async function deleteManualBill(pool: Pick<Pool, 'query'>, id: string): Promise<boolean> {
  const r = await pool.query(`DELETE FROM platform_costs WHERE id = $1::uuid AND source = 'manual'`, [id])
  return (r.rowCount ?? 0) > 0
}

/** Hand-entered bills that overlap a period, newest first. */
export async function listManualBills(pool: Pick<Pool, 'query'>, range?: { from: string; to: string }): Promise<ManualBillRow[]> {
  const r = await pool.query(
    `SELECT id::text AS id, provider, service, category, tenant_id::text AS tenant_id, day::text AS "from",
            COALESCE(period_end, day)::text AS "to", amount, currency, amount_inr, ref, note, created_by, synced_at AS created_at
     FROM platform_costs
     WHERE source = 'manual'${range ? ` AND day <= $2::date AND COALESCE(period_end, day) >= $1::date` : ''}
     ORDER BY day DESC, synced_at DESC LIMIT 200`,
    range ? [range.from, range.to] : []
  )
  return r.rows.map(x => ({
    id: x.id,
    provider: x.provider,
    service: x.service,
    category: x.category,
    tenant_id: x.tenant_id ?? null,
    from: x.from,
    to: x.to,
    amount: Number(x.amount),
    currency: String(x.currency),
    amount_inr: Number(x.amount_inr),
    ref: x.ref,
    note: x.note ?? null,
    created_by: x.created_by ?? null,
    created_at: new Date(x.created_at).toISOString(),
  }))
}

export interface SyncRow {
  source: CostSource
  last_run_at: string | null
  last_ok_at: string | null
  last_error: string | null
  rows: number
  range_from: string | null
  range_to: string | null
  amount_inr: number
}

/** Each source's last sync. */
export async function syncRows(pool: Pick<Pool, 'query'>): Promise<SyncRow[]> {
  const r = await pool.query(
    `SELECT source, last_run_at, last_ok_at, last_error, rows, range_from::text AS range_from, range_to::text AS range_to, amount_inr
     FROM platform_cost_syncs WHERE source = ANY($1::text[])`,
    [COST_SOURCES]
  )
  const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
  return r.rows.map(x => ({
    source: x.source,
    last_run_at: iso(x.last_run_at),
    last_ok_at: iso(x.last_ok_at),
    last_error: x.last_error ?? null,
    rows: Number(x.rows) || 0,
    range_from: x.range_from ?? null,
    range_to: x.range_to ?? null,
    amount_inr: Number(x.amount_inr) || 0,
  }))
}
