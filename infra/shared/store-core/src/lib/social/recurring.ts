import crypto from 'crypto'
import { z } from 'zod'
import { LOCALES, DEFAULT_LOCALE, type Locale } from '@jeffi/i18n'
import { controlPlanePool } from '@/lib/tenant-registry/shared'
import { enqueueSocialPost, type SocialPlatform } from '@/lib/tenant-registry'
import { PLATFORMS } from './posts'
import { isEcomSocialOwner } from './owner'
import { socialAbout, suggestPostIdeas } from './ideas'
import { nextRun, upcomingRuns, validTimeZone, type Schedule } from './recurring-schedule'

// Recurring posts: a rule repeats a post on a schedule. The social-recurring cron queues each run's posts in
// scheduled_social_posts ahead of time (source 'recurring'); the publisher sends them like any other post.
// Every statement is scoped to the owner (a store, null for the flagship, or ecom's owner id).

const url = z.string().trim().url().max(2000)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const RecurringPostSchema = z.object({
  caption: z.string().max(63_000).nullish(),
  hashtags: z.string().max(2000).nullish(),
  title: z.string().max(200).nullish(),
  linkUrl: url.nullish(),
  imageUrl: url.nullish(),
  imageUrls: z.array(url).max(10).nullish(),
  videoUrl: url.nullish(),
  productId: z.string().uuid().nullish(),
})
export type RecurringPostContent = z.infer<typeof RecurringPostSchema>

export const SubjectSchema = z.object({
  kind: z.enum(['any', 'category', 'brand', 'service']),
  id: z.string().trim().max(120).nullish(),
  label: z.string().trim().max(200).nullish(),
})
export type Subject = z.infer<typeof SubjectSchema>

const ItemSchema = z.union([z.object({ templateId: z.string().uuid(), label: z.string().max(200).nullish() }), z.object({ post: RecurringPostSchema })])

export const RecurringSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    cadence: z.enum(['daily', 'weekly', 'monthly']),
    weekdays: z.array(z.number().int().min(0).max(6)).max(7).nullish(),
    monthDay: z.number().int().min(1).max(31).nullish(),
    timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    timeZone: z.string().trim().min(1).max(64).refine(validTimeZone, 'timeZone'),
    startDate: day,
    endDate: day.nullish(),
    maxRuns: z.number().int().min(1).max(10_000).nullish(),
    platforms: z.array(z.enum(PLATFORMS as [SocialPlatform, ...SocialPlatform[]])).min(1).max(8),
    contentMode: z.enum(['same', 'rotate', 'ai']),
    content: z.object({
      post: RecurringPostSchema.nullish(),
      items: z.array(ItemSchema).max(50).nullish(),
      brief: z.string().max(1000).nullish(),
      subject: SubjectSchema.nullish(),
      language: z.enum(LOCALES as [Locale, ...Locale[]]).nullish(),
      imageUrl: url.nullish(),
      linkUrl: url.nullish(),
    }),
    requireApproval: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message })
    if (v.cadence === 'weekly' && !v.weekdays?.length) bad('weekdays', 'weekdays')
    if (v.cadence === 'monthly' && !v.monthDay) bad('monthDay', 'monthDay')
    if (v.endDate && v.endDate < v.startDate) bad('endDate', 'endDate')
    const p = v.content.post
    if (v.contentMode === 'same' && !(p?.caption?.trim() || p?.imageUrl || p?.videoUrl)) bad('content', 'post')
    if (v.contentMode === 'rotate' && !v.content.items?.length) bad('content', 'items')
    if (v.contentMode === 'ai' && !(v.content.brief?.trim() || v.content.subject)) bad('content', 'brief')
  })
export type RecurringInput = z.infer<typeof RecurringSchema>

export const StatusSchema = z.object({ status: z.enum(['active', 'paused']) })

export interface RecurringPost extends Omit<RecurringInput, 'requireApproval'> {
  id: string
  requireApproval: boolean
  rotationIndex: number
  status: 'active' | 'paused' | 'ended'
  nextRunAt: string | null
  runsCount: number
  lastRunAt: string | null
  lastError: string | null
  createdAt: string
  upcoming: string[]
}

export interface RecurringRun {
  id: string
  runAt: string
  status: 'queued' | 'skipped' | 'failed'
  error: string | null
  groupId: string | null
  posts: Array<{ id: string; platform: string; status: string; approvalStatus: string; permalink: string | null }>
}

const COLS = `id, tenant_id, name, cadence, weekdays, month_day, time_of_day, time_zone, start_date::text AS start_date, end_date::text AS end_date,
  max_runs, platforms, content_mode, content, rotation_index, require_approval, status, next_run_at, runs_count, last_run_at, last_error,
  created_by, created_at`

const scope = (owner: string | null, idx: number) => (owner ? { sql: `tenant_id = $${idx}`, args: [owner] } : { sql: 'tenant_id IS NULL', args: [] as string[] })
const iso = (v: any) => (v ? new Date(v).toISOString() : null)

const scheduleOf = (r: any): Schedule => ({
  cadence: r.cadence,
  weekdays: r.weekdays,
  monthDay: r.month_day,
  timeOfDay: r.time_of_day,
  timeZone: r.time_zone,
  startDate: r.start_date,
  endDate: r.end_date,
})

function toRecurring(r: any, now = new Date()): RecurringPost {
  const left = r.max_runs ? r.max_runs - r.runs_count : null
  return {
    id: r.id,
    name: r.name,
    cadence: r.cadence,
    weekdays: r.weekdays,
    monthDay: r.month_day,
    timeOfDay: r.time_of_day,
    timeZone: r.time_zone,
    startDate: r.start_date,
    endDate: r.end_date,
    maxRuns: r.max_runs,
    platforms: r.platforms,
    contentMode: r.content_mode,
    content: r.content ?? {},
    requireApproval: r.require_approval,
    rotationIndex: r.rotation_index,
    status: r.status,
    nextRunAt: iso(r.next_run_at),
    runsCount: r.runs_count,
    lastRunAt: iso(r.last_run_at),
    lastError: r.last_error,
    createdAt: iso(r.created_at)!,
    upcoming: r.status === 'active' ? upcomingRuns(scheduleOf(r), new Date(Math.min(now.getTime(), new Date(r.next_run_at ?? now).getTime() - 1)), 5, left).map(d => d.toISOString()) : [],
  }
}

export async function listRecurring(owner: string | null): Promise<RecurringPost[]> {
  const s = scope(owner, 1)
  const r = await controlPlanePool().query(`SELECT ${COLS} FROM social_recurring_posts WHERE ${s.sql} ORDER BY created_at DESC LIMIT 200`, s.args)
  return r.rows.map(row => toRecurring(row))
}

/** Create, or update the rule `id`; the next run is worked out again from now. Null when `id` is not the owner's. */
export async function saveRecurring(owner: string | null, input: RecurringInput, opts: { id?: string; createdBy?: string | null } = {}): Promise<RecurringPost | null> {
  const pool = controlPlanePool()
  const sched: Schedule = { ...input }
  let runsCount = 0
  let status = 'active'
  if (opts.id) {
    const s = scope(owner, 2)
    const cur = (await pool.query(`SELECT status, runs_count FROM social_recurring_posts WHERE id = $1 AND ${s.sql}`, [opts.id, ...s.args])).rows[0]
    if (!cur) return null
    runsCount = cur.runs_count
    status = cur.status === 'paused' ? 'paused' : 'active'
  }
  const left = input.maxRuns ? input.maxRuns - runsCount : null
  const next = left !== null && left <= 0 ? null : nextRun(sched, new Date())
  if (!next) status = 'ended'
  const vals = [
    input.name,
    input.cadence,
    input.cadence === 'weekly' ? [...new Set(input.weekdays ?? [])].sort() : null,
    input.cadence === 'monthly' ? input.monthDay ?? null : null,
    input.timeOfDay,
    input.timeZone,
    input.startDate,
    input.endDate ?? null,
    input.maxRuns ?? null,
    [...new Set(input.platforms)],
    input.contentMode,
    JSON.stringify(input.content),
    !!input.requireApproval,
    status,
    next ? next.toISOString() : null,
  ]
  if (!opts.id) {
    const r = await pool.query(
      `INSERT INTO social_recurring_posts (name, cadence, weekdays, month_day, time_of_day, time_zone, start_date, end_date, max_runs, platforms,
         content_mode, content, require_approval, status, next_run_at, tenant_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING ${COLS}`,
      [...vals, owner, opts.createdBy ?? null]
    )
    return toRecurring(r.rows[0])
  }
  const s = scope(owner, 17)
  const r = await pool.query(
    `UPDATE social_recurring_posts SET name = $1, cadence = $2, weekdays = $3, month_day = $4, time_of_day = $5, time_zone = $6, start_date = $7,
       end_date = $8, max_runs = $9, platforms = $10, content_mode = $11, content = $12, require_approval = $13, status = $14, next_run_at = $15,
       last_error = NULL, updated_at = now()
     WHERE id = $16 AND ${s.sql} RETURNING ${COLS}`,
    [...vals, opts.id, ...s.args]
  )
  return r.rows[0] ? toRecurring(r.rows[0]) : null
}

/** Pause, or resume from the next run after now (missed runs are not caught up). */
export async function setRecurringStatus(owner: string | null, id: string, status: 'active' | 'paused'): Promise<RecurringPost | null> {
  const pool = controlPlanePool()
  const s = scope(owner, 2)
  const cur = (await pool.query(`SELECT ${COLS} FROM social_recurring_posts WHERE id = $1 AND ${s.sql}`, [id, ...s.args])).rows[0]
  if (!cur) return null
  let next: Date | null = null
  let to: string = status
  if (status === 'active') {
    const left = cur.max_runs ? cur.max_runs - cur.runs_count : null
    next = left !== null && left <= 0 ? null : nextRun(scheduleOf(cur), new Date())
    if (!next) to = 'ended'
  }
  const r = await pool.query(
    `UPDATE social_recurring_posts SET status = $2, next_run_at = CASE WHEN $2::varchar = 'paused' THEN next_run_at ELSE $3 END, updated_at = now()
     WHERE id = $1 RETURNING ${COLS}`,
    [id, to, next ? next.toISOString() : null]
  )
  return toRecurring(r.rows[0])
}

export async function deleteRecurring(owner: string | null, id: string): Promise<boolean> {
  const s = scope(owner, 2)
  const r = await controlPlanePool().query(`DELETE FROM social_recurring_posts WHERE id = $1 AND ${s.sql}`, [id, ...s.args])
  return (r.rowCount ?? 0) > 0
}

export async function listRecurringRuns(owner: string | null, id: string, limit = 50): Promise<RecurringRun[] | null> {
  const s = scope(owner, 2)
  const pool = controlPlanePool()
  const own = await pool.query(`SELECT 1 FROM social_recurring_posts WHERE id = $1 AND ${s.sql}`, [id, ...s.args])
  if (!own.rowCount) return null
  const r = await pool.query(
    `SELECT r.id, r.run_at, r.status, r.error, r.group_id,
            COALESCE(json_agg(json_build_object('id', p.id, 'platform', p.platform, 'status', p.status, 'approvalStatus', p.approval_status,
              'permalink', p.permalink) ORDER BY p.platform) FILTER (WHERE p.id IS NOT NULL), '[]') AS posts
       FROM social_recurring_runs r LEFT JOIN scheduled_social_posts p ON p.group_id = r.group_id
      WHERE r.recurring_id = $1 GROUP BY r.id ORDER BY r.run_at DESC LIMIT $2`,
    [id, Math.min(Math.max(limit, 1), 200)]
  )
  return r.rows.map(x => ({ id: x.id, runAt: iso(x.run_at)!, status: x.status, error: x.error, groupId: x.group_id, posts: x.posts }))
}

// --- The cron ---

/** A post's subject for an AI run, from the owner's catalogue (a store's products, ecom's services). */
export interface ResolvedSubject {
  name: string
  description?: string | null
  url?: string | null
  imageUrl?: string | null
  productId?: string | null
}
export type SubjectResolver = (subject: Subject, index: number, language?: Locale) => Promise<ResolvedSubject | null>

const LEAD_MS = 15 * 60_000
const APPROVAL_LEAD_MS = 24 * 60 * 60_000
const MISSED_MS = 2 * 60 * 60_000

async function templatePost(owner: string | null, templateId: string): Promise<RecurringPostContent | null> {
  const s = scope(owner, 2)
  const r = await controlPlanePool().query(`SELECT caption, hashtags FROM social_templates WHERE id = $1 AND ${s.sql}`, [templateId, ...s.args])
  return r.rows[0] ? { caption: r.rows[0].caption, hashtags: r.rows[0].hashtags } : null
}

/** What this run posts. Exported for tests. */
export async function postForRun(owner: string | null, rule: RecurringPost, resolve: SubjectResolver): Promise<RecurringPostContent | null> {
  const c = rule.content
  const shared = { imageUrl: c.imageUrl ?? null, linkUrl: c.linkUrl ?? null }
  if (rule.contentMode === 'same') return c.post ?? null
  if (rule.contentMode === 'rotate') {
    const items = c.items ?? []
    for (let i = 0; i < items.length; i++) {
      const item = items[(rule.rotationIndex + i) % items.length]
      const post = 'post' in item ? item.post : await templatePost(owner, item.templateId)
      if (post) return { ...shared, ...Object.fromEntries(Object.entries(post).filter(([, v]) => v != null)) }
    }
    return null
  }
  const language = c.language ?? DEFAULT_LOCALE
  const subject = c.subject ? await resolve(c.subject, rule.runsCount, language) : null
  const about = await socialAbout(isEcomSocialOwner(owner))
  const what = subject ? [subject.name, subject.description?.slice(0, 400), subject.url ? `Link: ${subject.url}` : null].filter(Boolean).join(' — ') : c.subject?.label
  const [idea] = await suggestPostIdeas({ about, subject: what, brief: c.brief, language, count: 1 })
  if (!idea) throw new Error('AI wrote no post')
  return {
    caption: idea.caption,
    hashtags: idea.hashtags.join(' '),
    imageUrl: c.imageUrl ?? subject?.imageUrl ?? null,
    linkUrl: c.linkUrl ?? subject?.url ?? null,
    productId: subject?.productId ?? null,
  }
}

/** Queue the posts of every run of the owner's rules that is due (24 h ahead when they need approval). */
export async function runRecurring(owner: string | null, opts: { resolveSubject: SubjectResolver; now?: Date }): Promise<{ queued: number; skipped: number; failed: number }> {
  const pool = controlPlanePool()
  const now = opts.now ?? new Date()
  const s = scope(owner, 2)
  const due = await pool.query(
    `SELECT ${COLS} FROM social_recurring_posts
      WHERE status = 'active' AND next_run_at IS NOT NULL AND ${s.sql}
        AND next_run_at <= $1::timestamptz + CASE WHEN require_approval THEN make_interval(secs => ${APPROVAL_LEAD_MS / 1000}) ELSE make_interval(secs => ${LEAD_MS / 1000}) END
      ORDER BY next_run_at LIMIT 50`,
    [now.toISOString(), ...s.args]
  )
  const out = { queued: 0, skipped: 0, failed: 0 }
  for (const row of due.rows) {
    const rule = toRecurring(row, now)
    const runAt = new Date(row.next_run_at)
    const claimed = await pool.query(
      `INSERT INTO social_recurring_runs (recurring_id, tenant_id, run_at, status) VALUES ($1, $2, $3, 'queued')
       ON CONFLICT (recurring_id, run_at) DO NOTHING RETURNING id`,
      [rule.id, owner, runAt.toISOString()]
    )
    const runId = claimed.rows[0]?.id as string | undefined
    let status: 'queued' | 'skipped' | 'failed' = 'queued'
    let error: string | null = null
    let groupId: string | null = null
    if (runId) {
      if (runAt.getTime() < now.getTime() - MISSED_MS) {
        status = 'skipped'
        error = 'missed'
      } else {
        try {
          const post = await postForRun(owner, rule, opts.resolveSubject)
          if (!post) {
            status = 'skipped'
            error = 'nothing_to_post'
          } else {
            groupId = crypto.randomUUID()
            for (const platform of rule.platforms) {
              await enqueueSocialPost({
                tenantId: owner,
                productId: post.productId ?? null,
                platform,
                caption: post.caption ?? null,
                hashtags: post.hashtags ?? null,
                title: post.title ?? null,
                linkUrl: post.linkUrl ?? null,
                imageUrl: post.imageUrl ?? null,
                imageUrls: post.imageUrls ?? null,
                videoUrl: post.videoUrl ?? null,
                scheduledAt: runAt,
                groupId,
                status: 'pending',
                approvalStatus: rule.requireApproval ? 'pending' : 'none',
                source: 'recurring',
                createdBy: row.created_by,
              })
            }
          }
        } catch (e: any) {
          status = 'failed'
          error = String(e?.message ?? e).slice(0, 300)
        }
      }
      await pool.query(`UPDATE social_recurring_runs SET status = $2, error = $3, group_id = $4 WHERE id = $1`, [runId, status, error, groupId])
      out[status]++
    }
    // Move to the next run (also when an earlier tick already claimed this one).
    const counted = !!runId && status === 'queued'
    const runs = rule.runsCount + (counted ? 1 : 0)
    const next = rule.maxRuns && runs >= rule.maxRuns ? null : nextRun(scheduleOf(row), runAt)
    await pool.query(
      `UPDATE social_recurring_posts SET runs_count = $2, rotation_index = rotation_index + $3, next_run_at = $4, status = $5,
         last_run_at = CASE WHEN $6 THEN now() ELSE last_run_at END, last_error = $7, updated_at = now()
       WHERE id = $1`,
      [rule.id, runs, counted && rule.contentMode === 'rotate' ? 1 : 0, next ? next.toISOString() : null, next ? 'active' : 'ended', !!runId, runId ? error : rule.lastError]
    )
  }
  return out
}
