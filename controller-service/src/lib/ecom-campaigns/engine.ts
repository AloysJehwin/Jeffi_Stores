import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { getCoupon } from '@controller/lib/platform-coupons/admin'
import type { CouponState } from '@controller/lib/platform-coupons/schema'
import { getCampaign } from './campaigns'
import { normalizeEmail, normalizePhone } from './contacts'
import { syncDataset } from './datasets'
import { heldBy, heldSql, pauseDays } from './pause'
import { scenarioAudience } from './scenarios/dataset'
import { audienceWhere, getSegment, SUPPRESSED_SQL } from './segments'
import { deliver, renderStep, type Rendered } from './send'
import { stopIfFailing } from './stop'
import { pool, suppressedAmong } from './suppression'
import { languageOf } from './language'
import { findTemplate } from './templates'
import { linkMark, newToken } from './tracking'
import { stepChannels, type Campaign, type Channel, type Contact, type Segment } from './types'

// The sender, run every minute by the ecom_campaigns cron. Per campaign and tick: nothing in its quiet hours (IST),
// at most rate_per_minute messages and daily_limit a day, and a platform-wide cap. Each send first claims its recipient row (unique per
// contact, step and channel), so a message goes out at most once; a destination two contacts share gets it once.
// Whoever got another automatic message lately, or is talking to us, waits (pause.ts).
// A scenario (scenarios/) runs on until it is paused: its people are read anew before each run.

export const GLOBAL_PER_TICK = 300
const BATCH = 200
const MAX_ROWS_PER_TICK = 3000
const TICK_MS = 45_000

export function istHour(now: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(now))
}

export function inQuietHours(c: Pick<Campaign, 'quiet_start' | 'quiet_end'>, now = new Date()): boolean {
  const h = istHour(now)
  const s = c.quiet_start
  const e = c.quiet_end
  if (s === e) return false
  return s > e ? h >= s || h < e : h >= s && h < e
}

const DEST: Record<Channel, { col: string; valid: string }> = {
  email: { col: 'c.email', valid: 'c.email_valid' },
  whatsapp: { col: 'c.phone', valid: 'c.phone_valid' },
  sms: { col: 'c.phone', valid: 'c.phone_valid' },
}

type Candidate = Pick<Contact, 'id' | 'name' | 'email' | 'phone' | 'company' | 'city' | 'fields' | 'consent'> & { destination: string; suppressed: boolean; taken?: boolean }

const needsYes = (c: Campaign, channel: Channel) => c.require_consent || (!!c.scenario && channel !== 'email')
/** An email and a WhatsApp of one step count as one message, unless a day lies between them ($1 campaign, $2 step, $3 channel). */
const SAME_STEP = `r.campaign_id = $1 AND r.step = $2 AND r.channel <> $3 AND r.sent_at > now() - interval '1 day'`

/** Contacts due this step on this channel: step 0 is the segment; a later step is who got the one before, delayHours ago. */
function dueWhere(c: Campaign, k: number, channel: Channel, segment: Segment, p: unknown[]): string {
  const step = c.steps[k]
  // A scenario's people wait, with no row written, until they allow WhatsApp or SMS.
  const yes = c.scenario && needsYes(c, channel) ? `c.consent = 'opted_in' AND ` : ''
  const base = `${yes}${DEST[channel].valid} AND NOT EXISTS (SELECT 1 FROM ecom_campaign_recipients r WHERE r.campaign_id = $1 AND r.contact_id = c.id AND r.step = $2 AND r.channel = $3 AND NOT r.test)`
  if (k === 0) return `${base} AND ${audienceWhere(segment.dataset_ids, segment.rules, p)}`
  p.push(step.delayHours)
  const prev = `FROM ecom_campaign_recipients q WHERE q.campaign_id = $1 AND q.contact_id = c.id AND q.step = $2 - 1 AND NOT q.test`
  const cond = step.when === 'not_opened' ? ` AND NOT EXISTS (SELECT 1 ${prev} AND q.opened_at IS NOT NULL)`
    : step.when === 'not_clicked' ? ` AND NOT EXISTS (SELECT 1 ${prev} AND q.clicked_at IS NOT NULL)` : ''
  return `${base} AND EXISTS (SELECT 1 ${prev} AND q.status = 'sent' AND q.sent_at <= now() - make_interval(hours => $${p.length}::int))${cond}`
}

/** Who is due: those free to get it (or only a row that says why not), or, with `held`, whether the pause still keeps anyone for a while. */
async function candidates(c: Campaign, k: number, channel: Channel, segment: Segment, pause: number, limit: number, held = false): Promise<Candidate[]> {
  const p: unknown[] = [c.id, k, channel, pause]
  const where = dueWhere(c, k, channel, segment, p)
  p.push(limit)
  const to = DEST[channel].col
  const out = `taken OR suppressed OR consent = 'opted_out'${needsYes(c, channel) ? ` OR consent <> 'opted_in'` : ''}`
  const r = await pool().query(
    `WITH ${heldSql('$4::int', SAME_STEP)}, due AS (
       SELECT c.id, c.name, c.email, c.phone, c.company, c.city, c.fields, c.consent, c.created_at, ${to} AS destination, ${SUPPRESSED_SQL} AS suppressed,
              EXISTS (SELECT 1 FROM ecom_campaign_recipients t WHERE t.campaign_id = $1 AND t.step = $2 AND t.channel = $3 AND NOT t.test
                         AND t.status IN ('sending', 'sent', 'failed') AND t.destination = ${to}) AS taken,
              ${heldBy('c')} AS waits, ${heldBy('c', ` AND h.until IS NULL`)} AS talking
         FROM ecom_campaign_contacts c WHERE ${where})
     SELECT * FROM due WHERE ${held ? `waits AND NOT talking AND NOT (${out})` : `NOT waits OR ${out}`} ORDER BY created_at, id LIMIT $${p.length}`,
    p
  )
  return r.rows
}

/** Contacts still waiting out a later step's delay or the pause: the campaign is not done while any are. It doesn't wait for an open support conversation, which has no end. */
async function waiting(c: Campaign, segment: Segment, pause: number): Promise<boolean> {
  for (let k = 1; k < c.steps.length; k++) {
    const r = await pool().query(
      `SELECT 1 FROM ecom_campaign_recipients p WHERE p.campaign_id = $1 AND NOT p.test AND p.step = $2 - 1 AND p.status = 'sent'
          AND p.sent_at > now() - make_interval(hours => $3::int)
          AND NOT EXISTS (SELECT 1 FROM ecom_campaign_recipients q WHERE q.campaign_id = $1 AND q.contact_id = p.contact_id AND q.step = $2 AND NOT q.test)
        LIMIT 1`,
      [c.id, k, c.steps[k].delayHours]
    )
    if (r.rows.length) return true
  }
  for (const [k, step] of c.steps.entries()) {
    for (const ch of stepChannels(step)) if ((await candidates(c, k, ch, segment, pause, 1, true)).length) return true
  }
  return false
}

export interface Readiness {
  problems: string[]
  /** Channels that cannot send right now (switched off in Site Controls, template not approved); their messages wait. */
  blocked: Partial<Record<Channel, string>>
}

const COUPON_OFF: Record<Exclude<CouponState, 'active'>, string> = {
  notStarted: 'cannot be taken yet', paused: 'is paused', allTaken: 'has been taken as often as it may be', runOut: 'is past its last day', ended: 'has ended',
}

/** Also the code of each step's coupon. While nobody can take one, the campaign waits: it would send people a dead code. */
export async function readiness(c: Campaign): Promise<Readiness & { segment: Segment | null; codes: (string | undefined)[] }> {
  const problems: string[] = []
  const blocked: Readiness['blocked'] = {}
  const segment = c.scenario ? await scenarioAudience(c.scenario) : c.segment_id ? await getSegment(c.segment_id) : null
  if (!segment) problems.push(c.scenario ? 'The list of people is missing; set the scenario up again' : c.segment_id ? 'The segment was deleted; pick another' : 'Pick a segment to send to')
  if (!c.steps.length) problems.push('Add at least one step')
  const flags = await getFeatureFlags().catch(() => null)
  if (flags && !flags.whatsappEnabled) blocked.whatsapp = 'WhatsApp is switched off in Site Controls'
  if (flags && !flags.smsEnabled) blocked.sms = 'SMS is switched off in Site Controls'
  const codes: (string | undefined)[] = []
  for (const [i, s] of c.steps.entries()) {
    if (s.coupon) {
      const k = await getCoupon(s.coupon)
      codes[i] = k?.code
      if (!k) problems.push(`Step ${i + 1}: the coupon was deleted; pick another`)
      else if (k.state !== 'active') problems.push(`Step ${i + 1}: the coupon ${k.code} ${COUPON_OFF[k.state]}`)
    }
    for (const ch of ['whatsapp', 'sms'] as const) {
      const t = s[ch]
      if (!t) continue
      const found = await findTemplate(ch, t.slug).catch(() => null)
      const problem = !found ? `Step ${i + 1}: ${ch === 'sms' ? 'SMS' : 'WhatsApp'} template ${t.slug} is not in the library`
        : !found.approved ? `Step ${i + 1}: WhatsApp template ${t.slug} is not approved on the sending provider` : null
      if (!problem) continue
      // A scenario's emails go out meanwhile; the messages follow by themselves once the template is there.
      if (c.scenario) blocked[ch] ??= problem
      else problems.push(problem)
    }
  }
  return { problems, blocked, segment, codes }
}

async function claim(c: Campaign, k: number, channel: Channel, x: Candidate, status: string, reason: string | null, token = newToken()): Promise<string | null> {
  const r = await pool().query(
    `INSERT INTO ecom_campaign_recipients (campaign_id, contact_id, step, channel, destination, name, status, reason, token)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (campaign_id, contact_id, step, channel) WHERE contact_id IS NOT NULL AND test = false DO NOTHING RETURNING id`,
    [c.id, x.id, k, channel, x.destination, x.name, status, reason, token]
  )
  return r.rows[0]?.id ?? null
}

async function finish(id: string, o: { status: string; reason?: string; providerRef?: string | null; locale?: string | null }): Promise<void> {
  await pool().query(
    `UPDATE ecom_campaign_recipients SET status = $2::text, reason = $3, provider_ref = $4, locale = $5, sent_at = CASE WHEN $2::text = 'sent' THEN now() ELSE sent_at END WHERE id = $1`,
    [id, o.status, o.reason ?? null, o.providerRef ?? null, o.locale ?? null]
  )
}

/** What the daily limit (India day) still allows; Infinity without one. */
async function leftToday(c: Campaign): Promise<number> {
  if (!c.daily_limit) return Infinity
  const r = await pool().query(
    `SELECT count(*)::int AS n FROM ecom_campaign_recipients WHERE campaign_id = $1 AND NOT test AND status IN ('sending', 'sent', 'failed')
        AND sent_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`,
    [c.id]
  )
  return Math.max(0, c.daily_limit - r.rows[0].n)
}

export interface TickResult {
  campaignId: string
  sent: number
  failed: number
  skipped: number
  quiet?: boolean
  completed?: boolean
  error?: string
}

/** One campaign's share of a tick. */
export async function runCampaign(c: Campaign, budget: number, deadline: number): Promise<TickResult> {
  const out: TickResult = { campaignId: c.id, sent: 0, failed: 0, skipped: 0 }
  const ready = await readiness(c)
  if (ready.problems.length || !ready.segment) {
    out.error = ready.problems.join('; ')
    return out
  }
  let remaining = Math.min(budget, c.rate_per_minute, await leftToday(c))
  if (remaining <= 0) return out
  if (c.scenario) await syncDataset(ready.segment.dataset_ids[0])
  const pause = await pauseDays()
  let rows = 0
  let drained = true
  // Under a daily limit, people already written to get their next step before new ones get the first.
  const order = c.steps.map((_, k) => k)
  if (c.daily_limit) order.reverse()
  for (const k of order) {
    for (const ch of stepChannels(c.steps[k])) {
      if (ready.blocked[ch]) {
        drained = false
        continue
      }
      for (;;) {
        if (remaining <= 0 || rows >= MAX_ROWS_PER_TICK || Date.now() > deadline) {
          drained = false
          break
        }
        const batch = await candidates(c, k, ch, ready.segment, pause, BATCH)
        if (!batch.length) break
        const seen = new Set<string>()
        const told = new Set<string>()
        for (const x of batch) {
          rows++
          const reason = x.consent === 'opted_out' ? 'opted_out'
            : needsYes(c, ch) && x.consent !== 'opted_in' ? 'no_consent'
            : x.suppressed ? 'unsubscribed'
            : x.taken || seen.has(x.destination) ? 'duplicate' : null
          if (reason) {
            await claim(c, k, ch, x, reason === 'unsubscribed' ? 'suppressed' : 'skipped', reason)
            out.skipped++
            continue
          }
          if (remaining <= 0 || Date.now() > deadline) break
          // The same person under another address of theirs: held from the next read on.
          const own = [x.email, x.phone].filter((a): a is string => !!a)
          if (own.some(a => told.has(a))) continue
          const token = newToken()
          const id = await claim(c, k, ch, x, 'sending', null, token)
          if (!id) continue
          seen.add(x.destination)
          own.forEach(a => told.add(a))
          remaining--
          let rendered: Rendered
          try {
            rendered = renderStep(c.steps[k], ch, x, { token, campaign: c.name, mark: linkMark(c.id, k), coupon: ready.codes[k], track: true })
          } catch (e: any) {
            await finish(id, { status: 'failed', reason: `render: ${e?.message || e}`.slice(0, 300) })
            out.failed++
            continue
          }
          const res = await deliver(ch, c.steps[k], x.destination, rendered, { campaignId: c.id, token, locale: languageOf(x) })
          await finish(id, res)
          if (res.status === 'sent') out.sent++
          else if (res.status === 'failed') out.failed++
          else out.skipped++
        }
      }
    }
  }
  const blockedNote = Object.values(ready.blocked).join('; ')
  out.error = blockedNote || undefined
  if (!c.scenario && drained && !Object.keys(ready.blocked).length && !(await waiting(c, ready.segment, pause))) out.completed = true
  return out
}

/** Claims due campaigns (a lease, so overlapping ticks never share one) and runs each within the tick's budget. */
export async function runDue(now = new Date()): Promise<TickResult[]> {
  const claimed = await pool().query(
    `UPDATE ecom_campaigns SET lock_until = now() + interval '55 seconds'
      WHERE id IN (SELECT id FROM ecom_campaigns WHERE status IN ('scheduled', 'running') AND (start_at IS NULL OR start_at <= now())
                      AND (lock_until IS NULL OR lock_until < now()) ORDER BY last_run_at NULLS FIRST, start_at LIMIT 25 FOR UPDATE SKIP LOCKED)
      RETURNING id`
  )
  const results: TickResult[] = []
  let budget = GLOBAL_PER_TICK
  const deadline = Date.now() + TICK_MS
  for (const { id } of claimed.rows) {
    const c = await getCampaign(id)
    if (!c) continue
    try {
      if (inQuietHours(c, now)) {
        results.push({ campaignId: id, sent: 0, failed: 0, skipped: 0, quiet: true })
        continue
      }
      if (c.status === 'scheduled') await pool().query(`UPDATE ecom_campaigns SET status = 'running', started_at = COALESCE(started_at, now()) WHERE id = $1 AND status = 'scheduled'`, [id])
      const r: TickResult = budget > 0 && Date.now() < deadline ? await runCampaign(c, budget, deadline) : { campaignId: id, sent: 0, failed: 0, skipped: 0 }
      budget -= r.sent + r.failed
      results.push(r)
      if (r.failed && !r.sent && (await stopIfFailing(id))) continue
      await pool().query(
        `UPDATE ecom_campaigns SET last_run_at = now(), last_error = CASE WHEN status = 'paused' THEN last_error ELSE $2 END,
                status = CASE WHEN $3 AND status = 'running' THEN 'completed' ELSE status END,
                completed_at = CASE WHEN $3 AND status = 'running' THEN now() ELSE completed_at END
          WHERE id = $1`,
        [id, r.error ?? null, !!r.completed]
      )
    } catch (e: any) {
      results.push({ campaignId: id, sent: 0, failed: 0, skipped: 0, error: String(e?.message || e) })
      await pool().query(`UPDATE ecom_campaigns SET last_run_at = now(), last_error = $2 WHERE id = $1`, [id, String(e?.message || e).slice(0, 500)])
    } finally {
      await pool().query(`UPDATE ecom_campaigns SET lock_until = NULL WHERE id = $1`, [id])
    }
  }
  return results
}

const SAMPLE: Candidate = {
  id: '', name: 'Asha Verma', email: 'asha@example.com', phone: '+919800000000', company: 'Asha Hardware', city: 'Chennai',
  fields: {}, consent: 'opted_in', destination: '', suppressed: false,
}

/** A real contact of the segment, for previews and test sends (merge fields only; nothing is sent to it). */
async function sampleContact(segment: Segment | null): Promise<Candidate> {
  if (!segment) return SAMPLE
  const p: unknown[] = []
  const where = audienceWhere(segment.dataset_ids, segment.rules, p)
  const r = await pool().query(`SELECT c.id, c.name, c.email, c.phone, c.company, c.city, c.fields, c.consent FROM ecom_campaign_contacts c WHERE ${where} ORDER BY c.created_at LIMIT 1`, p)
  return r.rows[0] ? { ...r.rows[0], destination: '', suppressed: false } : SAMPLE
}

export interface TestResult {
  channel: Channel
  to: string
  status: 'sent' | 'failed' | 'skipped' | 'suppressed'
  reason?: string
}

/** One step to the operator's own address or number, recorded as a test. The global list and the switches still apply. */
export async function testSend(campaignId: string, stepIndex: number, to: { email?: string; phone?: string; locale?: string }): Promise<TestResult[]> {
  const c = await getCampaign(campaignId)
  if (!c) throw new Error('not_found')
  const step = c.steps[stepIndex]
  if (!step) throw new Error('Unknown step')
  const ready = await readiness(c)
  const contact = await sampleContact(ready.segment)
  const email = normalizeEmail(to.email ?? '')
  const phone = normalizePhone(to.phone ?? '')
  const out: TestResult[] = []
  const suppressed = await suppressedAmong(email.valid ? [email.value!] : [], phone.valid ? [phone.value!] : [])
  for (const ch of stepChannels(step)) {
    const dest = ch === 'email' ? email : phone
    if (!dest.valid) {
      out.push({ channel: ch, to: '', status: 'skipped', reason: ch === 'email' ? 'Enter a test email' : 'Enter a test phone number' })
      continue
    }
    const destination = dest.value!
    if (suppressed.has(destination)) {
      out.push({ channel: ch, to: destination, status: 'suppressed', reason: 'On the unsubscribe list' })
      continue
    }
    const tmpl = ch === 'email' ? null : step[ch]!
    const problem = tmpl && [...ready.problems, ...Object.values(ready.blocked)].find(p => p.startsWith(`Step ${stepIndex + 1}:`) && p.includes(tmpl.slug))
    if (problem) {
      out.push({ channel: ch, to: destination, status: 'skipped', reason: problem })
      continue
    }
    const token = newToken()
    const r = await pool().query(
      `INSERT INTO ecom_campaign_recipients (campaign_id, contact_id, step, channel, destination, name, status, token, test) VALUES ($1, NULL, $2, $3, $4, $5, 'sending', $6, true) RETURNING id`,
      [c.id, stepIndex, ch, destination, contact.name, token]
    )
    const rendered = renderStep(step, ch, contact, { token, campaign: c.name, coupon: ready.codes[stepIndex], track: true })
    if (rendered.subject) rendered.subject = `[Test] ${rendered.subject}`
    const res = await deliver(ch, step, destination, rendered, { campaignId: c.id, token, locale: to.locale })
    await finish(r.rows[0].id, res)
    out.push({ channel: ch, to: destination, status: res.status, reason: res.reason })
  }
  return out
}

export interface ChannelReach {
  channel: Channel
  reachable: number
  opted_out: number
  no_consent: number
  suppressed: number
  /** Held by the pause between messages; they get it once they are free. */
  held: number
  duplicates: number
  eligible: number
  already: number
}

export interface DryRun {
  problems: string[]
  blocked: Readiness['blocked']
  quietNow: boolean
  first: ChannelReach[]
  /** Minutes to send the first step at the campaign's rate, outside quiet hours. */
  minutes: number
  /** Days the first step takes under the daily limit; null without one. */
  days: number | null
  preview: Partial<Record<Channel, Rendered>>
  sample: string | null
}

/** What the first step would do now; nothing is sent. */
export async function dryRun(campaignId: string): Promise<DryRun> {
  const c = await getCampaign(campaignId)
  if (!c) throw new Error('not_found')
  const ready = await readiness(c)
  // One already running refreshes the list itself.
  if (c.scenario && ready.segment) await syncDataset(ready.segment.dataset_ids[0]).catch(() => null)
  const pause = await pauseDays()
  const first: ChannelReach[] = []
  const step = c.steps[0]
  if (ready.segment && step) {
    for (const ch of stepChannels(step)) {
      const p: unknown[] = [c.id, 0, ch, pause, needsYes(c, ch)]
      const where = audienceWhere(ready.segment.dataset_ids, ready.segment.rules, p)
      const d = DEST[ch]
      const r = await pool().query(
        `WITH ${heldSql('$4::int', SAME_STEP)}, a AS (
           SELECT ${d.col} AS dest,
                  CASE WHEN EXISTS (SELECT 1 FROM ecom_campaign_recipients r WHERE r.campaign_id = $1 AND r.contact_id = c.id AND r.step = $2 AND r.channel = $3 AND NOT r.test) THEN 'already'
                       WHEN c.consent = 'opted_out' THEN 'opted_out' WHEN $5::boolean AND c.consent <> 'opted_in' THEN 'no_consent'
                       WHEN ${SUPPRESSED_SQL} THEN 'suppressed' WHEN ${heldBy('c')} THEN 'held' ELSE 'go' END AS fate
             FROM ecom_campaign_contacts c WHERE ${d.valid} AND ${where})
         SELECT count(*)::int AS reachable, ${['already', 'opted_out', 'no_consent', 'suppressed', 'held'].map(f => `count(*) FILTER (WHERE fate = '${f}')::int AS ${f}`).join(', ')},
                count(*) FILTER (WHERE fate = 'go')::int AS rows, count(DISTINCT dest) FILTER (WHERE fate = 'go')::int AS eligible
           FROM a`,
        p
      )
      const x = r.rows[0]
      first.push({ channel: ch, reachable: x.reachable, already: x.already, opted_out: x.opted_out, no_consent: x.no_consent, suppressed: x.suppressed, held: x.held, duplicates: x.rows - x.eligible, eligible: x.eligible })
    }
  }
  const total = first.reduce((n, f) => n + f.eligible, 0)
  const contact = await sampleContact(ready.segment)
  const preview: DryRun['preview'] = {}
  if (step) for (const ch of stepChannels(step)) preview[ch] = renderStep(step, ch, contact, { token: 'preview-token-000000', campaign: c.name, coupon: ready.codes[0], track: false })
  return {
    problems: ready.problems,
    blocked: ready.blocked,
    quietNow: inQuietHours(c),
    first,
    minutes: Math.ceil(total / Math.max(1, c.rate_per_minute)),
    days: c.daily_limit ? Math.ceil(total / c.daily_limit) : null,
    preview,
    sample: contact === SAMPLE ? null : contact.name || contact.email || contact.phone,
  }
}
