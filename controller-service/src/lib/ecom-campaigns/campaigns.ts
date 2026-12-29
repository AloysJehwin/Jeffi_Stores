import { randomUUID } from 'node:crypto'
import { broughtBy, readOutcomes, tally, type Brought } from './outcomes'
import { namesCoupon } from './render'
import { pool } from './suppression'
import { CAMPAIGN_KINDS, STEP_CONDITIONS, type Campaign, type CampaignKind, type CampaignStatus, type Step, type TemplateContent } from './types'

// Ecom campaigns: one or more steps over a segment. A broadcast is one step; drips, follow-ups and re-engagement
// are sequences where each later step waits delayHours after the one before and may go only to who did not open
// or click it.

export class CampaignError extends Error {
  constructor(message: string, public status = 400) {
    super(message)
  }
}

export const MAX_STEPS = 10
const MAX_DELAY_HOURS = 24 * 90
const SLUG = /^[a-z0-9][a-z0-9/_.-]{0,99}$/i
const URLISH = /^https?:\/\/\S+$/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

function cleanTemplate(v: any, channel: string, n: number): TemplateContent | undefined {
  if (!v) return undefined
  const slug = str(v.slug, 100)
  if (!SLUG.test(slug)) throw new CampaignError(`Step ${n}: pick a ${channel} template`)
  const vars: Record<string, string> = {}
  for (const [k, val] of Object.entries(v.vars ?? {})) if (/^\d{1,2}$/.test(k)) vars[k] = str(val, 500)
  const buttonUrl = str(v.buttonUrl, 1000)
  if (buttonUrl && !URLISH.test(buttonUrl)) throw new CampaignError(`Step ${n}: the button link must start with http(s)://`)
  return { slug, vars, ...(buttonUrl ? { buttonUrl } : {}) }
}

export function cleanSteps(input: unknown, kind: CampaignKind): Step[] {
  if (!Array.isArray(input) || !input.length) throw new CampaignError('Add at least one step')
  if (input.length > MAX_STEPS) throw new CampaignError(`At most ${MAX_STEPS} steps`)
  if (kind === 'broadcast' && input.length > 1) throw new CampaignError('A broadcast has one step; use a drip or follow-up for a sequence')
  return input.map((s: any, i) => {
    const n = i + 1
    const step: Step = {
      id: typeof s?.id === 'string' && /^[\w-]{1,40}$/.test(s.id) ? s.id : randomUUID().slice(0, 8),
      delayHours: i === 0 ? 0 : Math.min(MAX_DELAY_HOURS, Math.max(0, Math.round(Number(s?.delayHours) || 0))),
      when: i > 0 && STEP_CONDITIONS.includes(s?.when) ? s.when : 'all',
    }
    if (s?.email) {
      const subject = str(s.email.subject, 200)
      const body = typeof s.email.body === 'string' ? s.email.body.slice(0, 50000) : ''
      if (!subject || !body.trim()) throw new CampaignError(`Step ${n}: the email needs a subject and a body`)
      const ctaUrl = str(s.email.ctaUrl, 1000)
      if (ctaUrl && !URLISH.test(ctaUrl)) throw new CampaignError(`Step ${n}: the button link must start with http(s)://`)
      step.email = { subject, body, preheader: str(s.email.preheader, 200) || undefined, ctaLabel: str(s.email.ctaLabel, 60) || undefined, ctaUrl: ctaUrl || undefined }
    }
    step.whatsapp = cleanTemplate(s?.whatsapp, 'WhatsApp', n)
    step.sms = cleanTemplate(s?.sms, 'SMS', n)
    if (!step.email && !step.whatsapp && !step.sms) throw new CampaignError(`Step ${n}: choose at least one channel`)
    if (s?.coupon) {
      if (!UUID.test(String(s.coupon))) throw new CampaignError(`Step ${n}: pick a coupon from the list`)
      step.coupon = s.coupon
    } else if (namesCoupon(step)) throw new CampaignError(`Step ${n}: the text has {coupon}, so pick a coupon`)
    return step
  })
}

export interface CampaignInput {
  name: string
  kind: CampaignKind
  segment_id: string | null
  steps: Step[]
  start_at: string | null
  quiet_start: number
  quiet_end: number
  rate_per_minute: number
  daily_limit: number | null
  require_consent: boolean
}

const MAX_DAILY = 100_000
const perDay = (v: unknown): number | null => {
  const n = Math.round(Number(v))
  return n >= 1 ? Math.min(MAX_DAILY, n) : null
}

const hour = (v: unknown, d: number) => {
  const n = Number(v)
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : d
}

export function cleanCampaign(b: any, prev?: Campaign | null): CampaignInput {
  const kind: CampaignKind = CAMPAIGN_KINDS.includes(b?.kind) ? b.kind : prev?.kind ?? 'broadcast'
  const name = b?.name !== undefined ? str(b.name, 160) : prev?.name ?? ''
  if (!name) throw new CampaignError('Name the campaign')
  const segment = b?.segment_id !== undefined ? b.segment_id : prev?.segment_id ?? null
  if (segment !== null && segment !== '' && !UUID.test(String(segment))) throw new CampaignError('Unknown segment')
  let start: string | null = b?.start_at !== undefined ? b.start_at || null : prev?.start_at ?? null
  if (start && Number.isNaN(Date.parse(start))) throw new CampaignError('Invalid start time')
  if (start) start = new Date(start).toISOString()
  const rate = Number(b?.rate_per_minute ?? prev?.rate_per_minute ?? 60)
  return {
    name,
    kind,
    segment_id: segment || null,
    steps: cleanSteps(b?.steps !== undefined ? b.steps : prev?.steps, kind),
    start_at: start,
    quiet_start: hour(b?.quiet_start, prev?.quiet_start ?? 21),
    quiet_end: hour(b?.quiet_end, prev?.quiet_end ?? 9),
    rate_per_minute: Number.isFinite(rate) ? Math.min(600, Math.max(1, Math.round(rate))) : 60,
    daily_limit: perDay(b?.daily_limit !== undefined ? b.daily_limit : prev?.daily_limit),
    require_consent: b?.require_consent !== undefined ? !!b.require_consent : prev?.require_consent ?? false,
  }
}

const FIELDS = ['id', 'name', 'kind', 'status', 'segment_id', 'scenario', 'steps', 'start_at', 'started_at', 'completed_at', 'quiet_start', 'quiet_end',
  'rate_per_minute', 'daily_limit', 'require_consent', 'last_run_at', 'last_error', 'created_at', 'updated_at']
const COLS = FIELDS.join(', ')

export interface CampaignRow extends Campaign {
  segment_name: string | null
  sent: number
  failed: number
  opened: number
  clicked: number
  unsubscribed: number
  /** What it brought (outcomes.ts); null when that could not be read. */
  brought: Brought | null
}

/** Every campaign, and what all of them together brought. */
export async function listCampaigns(): Promise<{ campaigns: CampaignRow[]; brought: Brought | null }> {
  const [r, outcomes] = await Promise.all([pool().query(
    `SELECT ${FIELDS.map(f => `c.${f}`).join(', ')}, s.name AS segment_name,
            COALESCE(x.sent, 0) AS sent, COALESCE(x.failed, 0) AS failed, COALESCE(x.opened, 0) AS opened, COALESCE(x.clicked, 0) AS clicked,
            COALESCE(x.unsubscribed, 0) AS unsubscribed
       FROM ecom_campaigns c LEFT JOIN ecom_campaign_segments s ON s.id = c.segment_id
       LEFT JOIN LATERAL (
         SELECT count(*) FILTER (WHERE status = 'sent')::int AS sent, count(*) FILTER (WHERE status = 'failed')::int AS failed,
                count(*) FILTER (WHERE opened_at IS NOT NULL)::int AS opened, count(*) FILTER (WHERE clicked_at IS NOT NULL)::int AS clicked,
                count(*) FILTER (WHERE unsubscribed_at IS NOT NULL)::int AS unsubscribed
           FROM ecom_campaign_recipients WHERE campaign_id = c.id AND NOT test
       ) x ON true
      ORDER BY c.created_at DESC`
  ), readOutcomes()])
  return { campaigns: r.rows.map(c => ({ ...c, brought: broughtBy(outcomes, c.id) })), brought: outcomes && tally(outcomes) }
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  if (!UUID.test(id)) return null
  const r = await pool().query(`SELECT ${COLS} FROM ecom_campaigns WHERE id = $1`, [id])
  return r.rows[0] ?? null
}

export async function createCampaign(input: CampaignInput, actor: string | null, scenario: string | null = null): Promise<Campaign> {
  const r = await pool().query(
    `INSERT INTO ecom_campaigns (name, kind, segment_id, steps, start_at, quiet_start, quiet_end, rate_per_minute, daily_limit, require_consent, created_by, scenario)
     VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${COLS}`,
    [input.name, input.kind, input.segment_id, JSON.stringify(input.steps), input.start_at, input.quiet_start, input.quiet_end, input.rate_per_minute, input.daily_limit, input.require_consent, actor, scenario]
  )
  return r.rows[0]
}

/** Only a campaign that is not sending can be edited: pause a running one first. */
export async function updateCampaign(id: string, input: CampaignInput): Promise<Campaign | null> {
  const r = await pool().query(
    `UPDATE ecom_campaigns SET name = $2, kind = $3, segment_id = $4, steps = $5::jsonb, start_at = $6, quiet_start = $7, quiet_end = $8,
            rate_per_minute = $9, daily_limit = $10, require_consent = $11, updated_at = now()
      WHERE id = $1 AND status IN ('draft', 'scheduled', 'paused') RETURNING ${COLS}`,
    [id, input.name, input.kind, input.segment_id, JSON.stringify(input.steps), input.start_at, input.quiet_start, input.quiet_end, input.rate_per_minute, input.daily_limit, input.require_consent]
  )
  return r.rows[0] ?? null
}

/** Not while it sends, and not a scenario that has started: its recipients are what keeps anybody from getting it twice. */
export async function deleteCampaign(id: string): Promise<boolean> {
  if (!UUID.test(id)) return false
  const r = await pool().query(`DELETE FROM ecom_campaigns WHERE id = $1 AND status <> 'running' AND (scenario IS NULL OR started_at IS NULL)`, [id])
  return (r.rowCount ?? 0) > 0
}

export const CAMPAIGN_ACTIONS = ['schedule', 'send_now', 'pause', 'resume', 'cancel', 'duplicate'] as const
export type CampaignAction = (typeof CAMPAIGN_ACTIONS)[number]

const FROM: Record<Exclude<CampaignAction, 'duplicate'>, CampaignStatus[]> = {
  schedule: ['draft', 'paused'],
  send_now: ['draft', 'scheduled', 'paused'],
  pause: ['scheduled', 'running'],
  resume: ['paused'],
  cancel: ['draft', 'scheduled', 'running', 'paused'],
}

/** A status change; schedule and send_now are refused while the campaign has problems (see readiness). */
export async function applyAction(id: string, action: CampaignAction, actor: string | null): Promise<Campaign | null> {
  const c = await getCampaign(id)
  if (!c) return null
  if (action === 'duplicate') {
    return createCampaign({ ...cleanCampaign({}, c), name: `${c.name} (copy)`.slice(0, 160), start_at: null }, actor)
  }
  if (c.scenario && action === 'cancel') throw new CampaignError('Pause a scenario to stop it', 409)
  if (!FROM[action].includes(c.status)) throw new CampaignError(`Cannot ${action.replace('_', ' ')} a ${c.status} campaign`, 409)
  const set =
    action === 'schedule' ? `status = 'scheduled', start_at = COALESCE(start_at, now())`
    : action === 'send_now' ? `status = CASE WHEN started_at IS NULL THEN 'scheduled' ELSE 'running' END, start_at = now()`
    : action === 'pause' ? `status = 'paused'`
    : action === 'resume' ? `status = CASE WHEN started_at IS NULL THEN 'scheduled' ELSE 'running' END`
    : `status = 'cancelled', completed_at = now()`
  const r = await pool().query(
    `UPDATE ecom_campaigns SET ${set}, last_error = NULL, lock_until = NULL, updated_at = now() WHERE id = $1 AND status = ANY($2::text[]) RETURNING ${COLS}`,
    [id, FROM[action]]
  )
  if (!r.rows[0]) throw new CampaignError('The campaign changed meanwhile; reload', 409)
  return r.rows[0]
}
