import { controlPlanePool } from '@/lib/tenant-registry'
import { normalizeEmail, normalizePhone } from './contacts'

// The global unsubscribe list: every ecom campaign send checks it, test sends included. Outreach's own phone
// suppressions (opt-outs from calls and WhatsApp) count too.

export const pool = () => controlPlanePool()

export const SUPPRESSION_REASONS = ['unsubscribed', 'bounced', 'complaint', 'manual'] as const
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number]

export interface Suppression {
  id: string
  channel: 'email' | 'phone'
  value: string
  reason: SuppressionReason
  source: string | null
  created_at: string
}

/** An email or phone as the list keys it, or null when it is neither. */
export function suppressionKey(raw: string): { channel: 'email' | 'phone'; value: string } | null {
  const s = raw.trim()
  if (s.includes('@')) {
    const e = normalizeEmail(s)
    return e.valid ? { channel: 'email', value: e.value! } : null
  }
  const p = normalizePhone(s)
  return p.valid ? { channel: 'phone', value: p.value! } : null
}

export async function addSuppression(raw: string, reason: SuppressionReason, source: string, by: string | null = null): Promise<Suppression | null> {
  const key = suppressionKey(raw)
  if (!key) return null
  const r = await pool().query(
    `INSERT INTO ecom_marketing_suppressions (channel, value, reason, source, created_by) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (channel, value) DO UPDATE SET reason = CASE WHEN ecom_marketing_suppressions.reason = 'manual' THEN EXCLUDED.reason ELSE ecom_marketing_suppressions.reason END
     RETURNING id, channel, value, reason, source, created_at`,
    [key.channel, key.value, reason, source.slice(0, 80), by]
  )
  return r.rows[0]
}

export async function removeSuppression(id: string): Promise<boolean> {
  const r = await pool().query(`DELETE FROM ecom_marketing_suppressions WHERE id = $1`, [id])
  return (r.rowCount ?? 0) > 0
}

export async function listSuppressions(o: { q?: string; limit: number; offset: number }): Promise<{ rows: Suppression[]; total: number }> {
  const q = o.q?.trim().toLowerCase() || null
  const [rows, total] = await Promise.all([
    pool().query(
      `SELECT id, channel, value, reason, source, created_at FROM ecom_marketing_suppressions
        WHERE ($1::text IS NULL OR value ILIKE '%' || $1 || '%') ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      [q, o.limit, o.offset]
    ),
    pool().query(`SELECT count(*)::int AS n FROM ecom_marketing_suppressions WHERE ($1::text IS NULL OR value ILIKE '%' || $1 || '%')`, [q]),
  ])
  return { rows: rows.rows, total: total.rows[0]?.n ?? 0 }
}

/** Which of these destinations may not be sent to (emails lower-cased, phones E.164). */
export async function suppressedAmong(emails: string[], phones: string[]): Promise<Set<string>> {
  const out = new Set<string>()
  if (!emails.length && !phones.length) return out
  const r = await pool().query(
    `SELECT value FROM ecom_marketing_suppressions WHERE (channel = 'email' AND value = ANY($1::text[])) OR (channel = 'phone' AND value = ANY($2::text[]))
     UNION SELECT phone FROM outreach_suppressions WHERE phone = ANY($2::text[])`,
    [emails, phones]
  )
  for (const row of r.rows) out.add(row.value)
  return out
}
