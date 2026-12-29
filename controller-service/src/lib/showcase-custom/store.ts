import 'server-only'
import { controlPlanePool } from '@/lib/tenant-registry'
import { LEASE_SECS } from './switch'
import { cleanWishes } from './wishes'
import type { CustomData, CustomDesign, CustomPrior, CustomStage, CustomWishes, Price } from './types'

// Custom designs are rows of showcase_site_revisions with kind custom, so the table's one-open-per-site index covers
// them with the redesigns from calls. Every change of stage is one compare-and-set: from the stages it may leave, and
// either by the worker holding the lease or, for the owner's clicks, when no live worker holds it.

const pool = () => controlPlanePool()

const LIVE = `(worker_at IS NOT NULL AND worker_at > now() - make_interval(secs => ${LEASE_SECS}))`
const COLS = `id, site_id, owner_id, tenant_id, stage, wishes, custom, page, theme, business, content, studio, prior, charge_ref, charged_amount, charged_currency,
  refunded_at, attempts, worker_id, ${LIVE} AS working, spent_inr, error, created_at, updated_at, ready_at`

type Row = Record<string, any>
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)
const rec = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0)

function toCustom(r: Row): CustomDesign {
  return {
    id: r.id,
    siteId: r.site_id,
    ownerId: r.owner_id ?? null,
    tenantId: r.tenant_id ?? null,
    stage: r.stage,
    wishes: cleanWishes(r.wishes),
    custom: rec(r.custom) as CustomData,
    page: r.page ?? null,
    theme: r.theme ?? null,
    business: r.business ?? null,
    content: r.content ?? null,
    studio: r.studio ?? null,
    prior: r.prior ?? null,
    chargeRef: r.charge_ref ?? null,
    charged: num(r.charged_amount) > 0 && r.charged_currency ? { amount: num(r.charged_amount), currency: String(r.charged_currency).trim() } : null,
    refundedAt: iso(r.refunded_at),
    attempts: num(r.attempts),
    workerId: r.worker_id ?? null,
    working: !!r.working,
    spentInr: num(r.spent_inr),
    error: r.error ?? null,
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
    readyAt: iso(r.ready_at),
  }
}

/** The revision status a stage keeps: open while it is asked for, made or waits; published once taken; discarded at its end. */
export function statusOf(stage: CustomStage): 'building' | 'ready' | 'published' | 'discarded' {
  if (stage === 'ready') return 'ready'
  if (stage === 'taken') return 'published'
  if (stage === 'failed' || stage === 'dropped') return 'discarded'
  return 'building'
}

export async function getCustom(id: string): Promise<CustomDesign | null> {
  const r = await pool().query(`SELECT ${COLS} FROM showcase_site_revisions WHERE id = $1 AND kind = 'custom'`, [id])
  return r.rows[0] ? toCustom(r.rows[0]) : null
}

/** The site's custom designs taken over (also while their round of changes runs), newest first: kept for good. */
export async function takenCustoms(siteId: string): Promise<CustomDesign[]> {
  const r = await pool().query(
    `SELECT ${COLS} FROM showcase_site_revisions WHERE site_id = $1 AND kind = 'custom'
      AND (stage = 'taken' OR (stage = 'changing' AND custom->'changes'->>'from' = 'taken')) ORDER BY created_at DESC LIMIT 20`,
    [siteId]
  )
  return r.rows.map(toCustom)
}

/** The site's newest custom design, of any stage. */
export async function latestCustom(siteId: string): Promise<CustomDesign | null> {
  const r = await pool().query(`SELECT ${COLS} FROM showcase_site_revisions WHERE site_id = $1 AND kind = 'custom' ORDER BY created_at DESC LIMIT 1`, [siteId])
  return r.rows[0] ? toCustom(r.rows[0]) : null
}

/** Designs in a background stage no live worker holds, the longest waiting first: the sweep goes on with them. */
export async function stalledCustoms(limit = 10): Promise<CustomDesign[]> {
  const r = await pool().query(
    `SELECT ${COLS} FROM showcase_site_revisions WHERE kind = 'custom' AND stage IN ('openings', 'building', 'checking', 'changing') AND NOT ${LIVE}
      ORDER BY updated_at LIMIT $1`,
    [limit]
  )
  return r.rows.map(toCustom)
}

/** Failed designs paid for and not yet paid back, the oldest first. */
export async function unrefundedCustoms(limit = 20): Promise<CustomDesign[]> {
  const r = await pool().query(
    `SELECT ${COLS} FROM showcase_site_revisions WHERE kind = 'custom' AND stage = 'failed' AND charged_amount > 0 AND refunded_at IS NULL
      ORDER BY updated_at LIMIT $1`,
    [limit]
  )
  return r.rows.map(toCustom)
}

/**
 * A new custom design asking for wishes. It replaces a redesign from a call still open; null when the site has an
 * open custom design (or another click made one at the same moment).
 */
export async function insertCustom(input: { siteId: string; ownerId: string; tenantId: string | null; wishes: CustomWishes }): Promise<string | null> {
  const client = await pool().connect()
  try {
    await client.query('BEGIN')
    await client.query(
      `UPDATE showcase_site_revisions SET status = 'discarded', decided_at = now(), updated_at = now()
        WHERE site_id = $1 AND status IN ('building', 'ready', 'failed') AND kind = 'redesign'`,
      [input.siteId]
    )
    const r = await client.query(
      `INSERT INTO showcase_site_revisions (site_id, kind, stage, status, owner_id, tenant_id, wishes, custom, request)
       VALUES ($1, 'custom', 'wishes', 'building', $2, $3, $4::jsonb, '{}'::jsonb, '{}'::jsonb) RETURNING id`,
      [input.siteId, input.ownerId, input.tenantId, JSON.stringify(input.wishes)]
    )
    await client.query('COMMIT')
    return r.rows[0]?.id ?? null
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    if ((e as { code?: string })?.code === '23505') return null
    throw e
  } finally {
    client.release()
  }
}

/** The owner's wishes, while they are still asked for. */
export async function saveWishes(id: string, wishes: CustomWishes): Promise<CustomDesign | null> {
  const r = await pool().query(
    `UPDATE showcase_site_revisions SET wishes = $2::jsonb, updated_at = now() WHERE id = $1 AND kind = 'custom' AND stage = 'wishes' RETURNING ${COLS}`,
    [id, JSON.stringify(wishes)]
  )
  return r.rows[0] ? toCustom(r.rows[0]) : null
}

export interface Fields {
  custom?: Partial<CustomData>
  error?: string | null
  tenantId?: string
  chargeRef?: string
  charged?: Price
  page?: unknown
  theme?: unknown
  business?: unknown
  content?: unknown
  studio?: unknown
  prior?: CustomPrior
  ready?: boolean
}

export interface Move {
  from: readonly CustomStage[]
  /** Omitted: the stage stays. */
  to?: CustomStage
  /** Who may move it: the worker holding the lease (its id), 'free' (no live worker: an owner's click or a resume) or 'any'. */
  by: string | 'free' | 'any'
  /** The lease after: a worker's id, null to release it; omitted, as it is. */
  worker?: string | null
  /** first: the stage's first try; next: one more; undo: one that never ran. */
  attempts?: 'first' | 'next' | 'undo'
  /** Omitted: statusOf(to); null: as it is. */
  status?: string | null
  set?: Fields
}

const JSON_COLS = ['page', 'theme', 'business', 'content', 'studio'] as const

/** One compare-and-set of a custom design; the design after it, null when it was not where `from` and `by` say. */
export async function move(id: string, m: Move): Promise<CustomDesign | null> {
  const params: unknown[] = [id]
  const p = (v: unknown) => `$${params.push(v)}`
  const sets = ['updated_at = now()']
  if (m.to) sets.push(`stage = ${p(m.to)}`)
  const status = m.status === undefined ? (m.to ? statusOf(m.to) : null) : m.status
  if (status) sets.push(`status = ${p(status)}`)
  if (m.to === 'taken' || m.to === 'dropped') sets.push('decided_at = now()')
  if (m.worker !== undefined) sets.push(m.worker ? `worker_id = ${p(m.worker)}::uuid, worker_at = now()` : 'worker_id = NULL, worker_at = NULL')
  if (m.attempts === 'first') sets.push('attempts = 1')
  if (m.attempts === 'next') sets.push('attempts = attempts + 1')
  if (m.attempts === 'undo') sets.push('attempts = GREATEST(attempts - 1, 0)')
  const f = m.set ?? {}
  if (f.custom) sets.push(`custom = coalesce(custom, '{}'::jsonb) || ${p(JSON.stringify(f.custom))}::jsonb`)
  if (f.error !== undefined) sets.push(`error = ${p(f.error ? f.error.slice(0, 300) : null)}`)
  if (f.tenantId !== undefined) sets.push(`tenant_id = ${p(f.tenantId)}::uuid`)
  if (f.chargeRef !== undefined) sets.push(`charge_ref = ${p(f.chargeRef)}`)
  if (f.charged !== undefined) sets.push(`charged_amount = ${p(f.charged.amount)}`, `charged_currency = ${p(f.charged.currency)}`)
  for (const k of JSON_COLS) if (f[k] !== undefined) sets.push(`${k} = ${p(f[k] == null ? null : JSON.stringify(f[k]))}::jsonb`)
  if (f.prior !== undefined) sets.push(`prior = ${p(JSON.stringify(f.prior))}::jsonb`)
  if (f.ready) sets.push('ready_at = coalesce(ready_at, now())')
  const where = [`id = $1`, `kind = 'custom'`, `stage = ANY(${p([...m.from])}::text[])`]
  if (m.by === 'free') where.push(`NOT ${LIVE}`)
  else if (m.by !== 'any') where.push(`worker_id = ${p(m.by)}::uuid`)
  const r = await pool().query(`UPDATE showcase_site_revisions SET ${sets.join(', ')} WHERE ${where.join(' AND ')} RETURNING ${COLS}`, params)
  return r.rows[0] ? toCustom(r.rows[0]) : null
}

/** The worker is alive; false when it no longer holds the design. */
export async function heartbeat(id: string, worker: string): Promise<boolean> {
  const r = await pool().query(`UPDATE showcase_site_revisions SET worker_at = now() WHERE id = $1 AND worker_id = $2::uuid RETURNING id`, [id, worker])
  return (r.rowCount ?? 0) > 0
}

/** Adds provider cost the design's AI spent. */
export async function addCustomSpend(id: string, inr: number): Promise<void> {
  if (!(inr > 0)) return
  await pool().query(`UPDATE showcase_site_revisions SET spent_inr = spent_inr + $2 WHERE id = $1`, [id, Math.round(inr * 10_000) / 10_000])
}

/** Marks the payment given back; false when it already was (or nothing was paid). */
export async function markRefunded(id: string): Promise<boolean> {
  const r = await pool().query(
    `UPDATE showcase_site_revisions SET refunded_at = now(), updated_at = now() WHERE id = $1 AND kind = 'custom' AND refunded_at IS NULL AND charged_amount > 0 RETURNING id`,
    [id]
  )
  return (r.rowCount ?? 0) > 0
}

/** The site's design before the take-over, kept once: a second take-over keeps the first one's. */
export async function keepPrior(id: string, prior: CustomPrior): Promise<boolean> {
  const r = await pool().query(
    `UPDATE showcase_site_revisions SET prior = $2::jsonb, updated_at = now() WHERE id = $1 AND kind = 'custom' AND stage = 'ready' AND prior IS NULL RETURNING id`,
    [id, JSON.stringify(prior)]
  )
  return (r.rowCount ?? 0) > 0
}
