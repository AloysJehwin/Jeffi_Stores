import 'server-only'
import { query, queryMany, queryOne } from '@/lib/shared/db'
import type { OcrFields, ProofChecks } from './match'
import type { PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import { orderCurrencySql } from '@/lib/orders/store-money'

/** A refusal the customer or the reviewer is told about; `code` picks the message. */
export class BankProofError extends Error {
  constructor(
    readonly code: string,
    readonly status: number
  ) {
    super(code)
    this.name = 'BankProofError'
  }
}

export type ProofStatus = 'pending' | 'approved' | 'rejected'
export const PROOF_STATUSES: ProofStatus[] = ['pending', 'approved', 'rejected']

export interface ProofFile {
  key: string
  name: string
  mime: string
  size: number
}

export interface BankProof {
  id: string
  order_id: string
  status: ProofStatus
  utr: string
  amount: string
  paid_on: string
  files: ProofFile[]
  ocr_status: 'pending' | 'done' | 'failed'
  ocr_fields: OcrFields | null
  checks: ProofChecks | null
  reject_reason: string | null
  decided_by: string | null
  decided_at: string | null
  created_at: string
  /** The manual method paid with, as it stood when the proof was sent; null for a bank transfer. `utr` then holds
   *  the shopper's reference, '' when none was given. */
  method: PublicManualMethod | null
}

const COLS = `id, order_id, status, utr, amount, to_char(paid_on, 'YYYY-MM-DD') AS paid_on, files, ocr_status, ocr_fields, checks,
  reject_reason, decided_by, decided_at, created_at, method`

export const getProof = (id: string) => queryOne<BankProof>(`SELECT ${COLS} FROM bank_transfer_proofs WHERE id = $1`, [id])

export const latestProof = (orderId: string) =>
  queryOne<BankProof>(`SELECT ${COLS} FROM bank_transfer_proofs WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`, [orderId])

export async function proofCount(orderId: string): Promise<number> {
  const r = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM bank_transfer_proofs WHERE order_id = $1`, [orderId])
  return r?.n ?? 0
}

/** Null when the order already has a proof waiting for review (one open proof per order). */
export async function insertProof(p: {
  id: string
  orderId: string
  utr: string
  amount: number
  paidOn: string
  files: ProofFile[]
  checks: ProofChecks
  method?: PublicManualMethod | null
}): Promise<BankProof | null> {
  return queryOne<BankProof>(
    `INSERT INTO bank_transfer_proofs (id, order_id, utr, amount, paid_on, files, checks, method, currency)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ${orderCurrencySql('$2')})
     ON CONFLICT (order_id) WHERE status = 'pending' DO NOTHING
     RETURNING ${COLS}`,
    [p.id, p.orderId, p.utr, p.amount.toFixed(2), p.paidOn, JSON.stringify(p.files), JSON.stringify(p.checks), p.method ? JSON.stringify(p.method) : null]
  )
}

export async function saveReading(id: string, r: { status: 'done' | 'failed'; fields: OcrFields | null; checks: ProofChecks }): Promise<void> {
  await query(`UPDATE bank_transfer_proofs SET ocr_status = $2, ocr_fields = $3, checks = $4, updated_at = NOW() WHERE id = $1`, [
    id,
    r.status,
    r.fields ? JSON.stringify(r.fields) : null,
    JSON.stringify(r.checks),
  ])
}

/** The one call that moves a pending proof; null when someone else already decided it. */
export const claimProof = (id: string, to: 'approved' | 'rejected', adminId: string | null, reason: string | null) =>
  queryOne<BankProof>(
    `UPDATE bank_transfer_proofs SET status = $2, decided_by = $3, decided_at = NOW(), reject_reason = $4, updated_at = NOW()
      WHERE id = $1 AND status = 'pending' RETURNING ${COLS}`,
    [id, to, adminId, reason]
  )

export async function releaseProof(id: string): Promise<void> {
  await query(`UPDATE bank_transfer_proofs SET status = 'pending', decided_by = NULL, decided_at = NULL, updated_at = NOW() WHERE id = $1 AND status = 'approved'`, [id])
}

export interface ProofRow extends BankProof {
  order_number: string
  /** What the transfer should bring while it waits; once approved, what it brought, though the order changed since. */
  total_amount: string
  order_status: string
  payment_status: string
  customer_name: string | null
  customer_email: string | null
  /** Other orders whose live proof quotes the same UTR. */
  utr_also_on: string | null
}

export async function listProofs(opts: { status: ProofStatus | null; orderId?: string | null; limit: number; offset: number }): Promise<{ items: ProofRow[]; total: number }> {
  const params: unknown[] = []
  const where: string[] = []
  if (opts.status) {
    params.push(opts.status)
    where.push(`p.status = $${params.length}`)
  }
  if (opts.orderId) {
    params.push(opts.orderId)
    where.push(`p.order_id = $${params.length}`)
  }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const count = await queryOne<{ n: number }>(`SELECT count(*)::int AS n FROM bank_transfer_proofs p ${sql}`, params)
  const items = await queryMany<ProofRow>(
    `SELECT p.id, p.order_id, p.status, p.utr, p.amount, to_char(p.paid_on, 'YYYY-MM-DD') AS paid_on, p.files, p.ocr_status, p.ocr_fields, p.checks,
            p.reject_reason, p.decided_by, p.decided_at, p.created_at, p.method,
            o.order_number, o.status AS order_status, o.payment_status, o.customer_name, o.customer_email,
            CASE WHEN p.status = 'approved'
                 THEN COALESCE((SELECT pm.amount FROM payments pm WHERE pm.order_id = p.order_id AND pm.gateway_response->>'proof_id' = p.id::text
                                 ORDER BY pm.created_at LIMIT 1), p.amount)
                 ELSE o.total_amount END AS total_amount,
            (SELECT string_agg(DISTINCT o2.order_number, ', ') FROM bank_transfer_proofs p2 JOIN orders o2 ON o2.id = p2.order_id
              WHERE p.utr <> '' AND upper(p2.utr) = upper(p.utr) AND p2.order_id <> p.order_id AND p2.status <> 'rejected') AS utr_also_on
       FROM bank_transfer_proofs p JOIN orders o ON o.id = p.order_id
       ${sql}
      ORDER BY (p.status = 'pending') DESC, p.created_at DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, opts.limit, opts.offset]
  )
  return { items: items ?? [], total: count?.n ?? 0 }
}
