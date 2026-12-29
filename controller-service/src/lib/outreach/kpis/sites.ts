// What the calls led to on Showcase: the sites that went live in the period and what each cost (the site AI's running
// total, never summed, and the calls), the time from the first answered call to live, the answered calls that ended in
// a live site, and the wishes for a change asked and carried out. Then how fast the agent answers on the line.

import type { Period } from '@/lib/overview/period'
import { outreachPool } from '../db'
import { mean, percentile } from './formulas'
import { callSource, contactScope, int, Params, type KpiScope } from './load'

export interface LiveSite {
  /** From the contact's first answered call to the site going live; null without an answered call before it. */
  toLiveMs: number | null
  /** The site AI's running total (its highest spent_inr, of finished and failed builds alike) in paise, and the builds that finished. */
  aiPaise: number
  rounds: number
}

export interface SiteCounts {
  live: LiveSite[]
  /** AI spent on sites in the period: how much each site's running total grew. */
  spendPaise: number
  /** Contacts whose call was answered in the period, and those whose site went live after it. */
  answered: number
  answeredLive: number
  /** Wishes asked in the period; carried out (a change applied or a design finished before the next wish); failed. */
  wishes: number
  wishesDone: number
  wishesFailed: number
}

export interface SiteKpis {
  live: number
  /** The period's site AI spend and call cost, per site that went live in it. */
  costPerLivePaise: number | null
  spendPaise: number
  callCostPaise: number
  /** Of the sites that went live: their AI cost so far and builds, on average. */
  aiPerSitePaise: number | null
  roundsPerSite: number | null
  answered: number
  answeredLive: number
  answeredLiveRate: number | null
  toLiveP50Ms: number | null
  toLiveP90Ms: number | null
  wishes: number
  wishesDone: number
  wishesFailed: number
  wishesDoneRate: number | null
}

export interface AnswerSpeed {
  /** Answers timed on the line, and the calls they were on. */
  turns: number
  calls: number
  /** From the caller's last word to the agent's answer (waitMs), and to its first sound (soundMs). */
  waitP50Ms: number | null
  waitP90Ms: number | null
  soundP50Ms: number | null
}

const share = (part: number, whole: number) => (whole ? part / whole : null)
const num = (v: unknown) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const msOf = (v: unknown) => {
  const n = num(v)
  return n == null ? null : Math.round(n)
}
const INR = (col: string) => `CASE WHEN jsonb_typeof(${col}->'spent_inr') = 'number' THEN (${col}->>'spent_inr')::numeric END`

export function siteKpis(c: SiteCounts, callCostPaise: number): SiteKpis {
  const live = c.live.length
  const calls = callCostPaise || 0
  const total = c.spendPaise + calls
  const times = c.live.flatMap(s => (s.toLiveMs == null || s.toLiveMs < 0 ? [] : [s.toLiveMs]))
  const ai = mean(c.live.map(s => s.aiPaise))
  return {
    live,
    // No recorded cost gives no cost per site rather than a free one.
    costPerLivePaise: live && total > 0 ? Math.round(total / live) : null,
    spendPaise: c.spendPaise,
    callCostPaise: calls,
    aiPerSitePaise: ai == null ? null : Math.round(ai),
    roundsPerSite: mean(c.live.map(s => s.rounds)),
    answered: c.answered,
    answeredLive: c.answeredLive,
    answeredLiveRate: share(c.answeredLive, c.answered),
    toLiveP50Ms: percentile(times, 50),
    toLiveP90Ms: percentile(times, 90),
    wishes: c.wishes,
    wishesDone: c.wishesDone,
    wishesFailed: c.wishesFailed,
    wishesDoneRate: share(c.wishesDone, c.wishes),
  }
}

// The period's edges in India's days, as istRangeSql draws them.
function edges(q: Params, p: Period) {
  const from = q.add(p.from)
  const to = q.add(p.to)
  return { start: `(${from}::date)::timestamp AT TIME ZONE 'Asia/Kolkata'`, end: `(${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'` }
}

async function liveSites(s: KpiScope, p: Period): Promise<LiveSite[]> {
  const q = new Params()
  const { start, end } = edges(q, p)
  const scope = contactScope(q, s, 'f.live_at')
  const r = await outreachPool().query(
    `SELECT (extract(epoch FROM f.live_at - a.first_at) * 1000)::float8 AS to_live_ms, COALESCE(b.spent, 0)::float8 AS spent_inr, COALESCE(b.rounds, 0)::int AS rounds
       FROM (SELECT e.contact_id, min(e.created_at) AS live_at FROM outreach_events e WHERE e.kind = 'published' GROUP BY e.contact_id) f
       JOIN outreach_contacts k ON k.id = f.contact_id
       LEFT JOIN LATERAL (SELECT min(x.created_at) AS first_at FROM outreach_events x
                           WHERE x.contact_id = k.id AND x.kind = 'call_answered' AND x.created_at <= f.live_at) a ON true
       LEFT JOIN LATERAL (SELECT max(${INR('x.data')}) AS spent, count(*) FILTER (WHERE x.kind = 'build_finished') AS rounds FROM outreach_events x
                           WHERE x.contact_id = k.id AND x.kind IN ('build_finished', 'build_failed')) b ON true
      WHERE f.live_at >= ${start} AND f.live_at < ${end}${scope.map(c => ` AND ${c}`).join('')}
      LIMIT 5000`,
    q.values
  )
  return r.rows.map(x => ({ toLiveMs: msOf(x.to_live_ms), aiPaise: Math.round((num(x.spent_inr) ?? 0) * 100), rounds: int(x.rounds) }))
}

async function siteSpend(s: KpiScope, p: Period): Promise<number> {
  const q = new Params()
  const { start, end } = edges(q, p)
  const scope = contactScope(q, s)
  // The running total is the session's spend so far, failed builds' included: the growth over the period is what the period spent.
  const r = await outreachPool().query(
    `SELECT COALESCE(sum(GREATEST(x.upto - x.before, 0)), 0)::float8 AS spend_inr
       FROM (SELECT b.contact_id, max(${INR('b.data')}) FILTER (WHERE b.created_at >= ${start}) AS upto,
                    COALESCE(max(${INR('b.data')}) FILTER (WHERE b.created_at < ${start}), 0) AS before
               FROM outreach_events b JOIN outreach_contacts k ON k.id = b.contact_id
              WHERE b.kind IN ('build_finished', 'build_failed') AND b.created_at < ${end}${scope.map(c => ` AND ${c}`).join('')}
              GROUP BY b.contact_id) x
      WHERE x.upto IS NOT NULL`,
    q.values
  )
  return Math.round((num(r.rows[0]?.spend_inr) ?? 0) * 100)
}

async function answeredToLive(s: KpiScope, p: Period): Promise<Pick<SiteCounts, 'answered' | 'answeredLive'>> {
  const q = new Params()
  const where = [`e.kind = 'call_answered'`, q.range('e.created_at', p), ...contactScope(q, s, 'e.created_at')]
  const r = await outreachPool().query(
    `SELECT count(*)::int AS answered,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM outreach_events v WHERE v.contact_id = a.contact_id AND v.kind = 'published' AND v.created_at >= a.first_at))::int AS answered_live
       FROM (SELECT e.contact_id, min(e.created_at) AS first_at
               FROM outreach_events e JOIN outreach_contacts k ON k.id = e.contact_id
              WHERE ${where.join(' AND ')}
              GROUP BY e.contact_id) a`,
    q.values
  )
  const x = r.rows[0] ?? {}
  return { answered: int(x.answered), answeredLive: int(x.answered_live) }
}

async function wishCounts(s: KpiScope, p: Period): Promise<Pick<SiteCounts, 'wishes' | 'wishesDone' | 'wishesFailed'>> {
  const q = new Params()
  const scope = contactScope(q, s, 'e.created_at')
  const { start, end } = edges(q, p)
  // A wish is answered by what follows it before the contact's next wish.
  const after = (kinds: string) =>
    `EXISTS (SELECT 1 FROM outreach_events d WHERE d.contact_id = w.contact_id AND d.kind IN (${kinds}) AND d.created_at >= w.created_at AND (w.next_at IS NULL OR d.created_at < w.next_at))`
  const r = await outreachPool().query(
    `SELECT count(*)::int AS wishes, count(*) FILTER (WHERE w.done)::int AS done, count(*) FILTER (WHERE NOT w.done AND w.failed)::int AS failed
       FROM (SELECT w.*, ${after(`'change_applied', 'build_finished'`)} AS done, ${after(`'change_failed', 'build_failed'`)} AS failed
               FROM (SELECT e.contact_id, e.created_at, lead(e.created_at) OVER (PARTITION BY e.contact_id ORDER BY e.created_at, e.id) AS next_at
                       FROM outreach_events e JOIN outreach_contacts k ON k.id = e.contact_id
                      WHERE e.kind = 'change_requested'${scope.map(c => ` AND ${c}`).join('')}) w
              WHERE w.created_at >= ${start} AND w.created_at < ${end}) w`,
    q.values
  )
  const x = r.rows[0] ?? {}
  return { wishes: int(x.wishes), wishesDone: int(x.done), wishesFailed: int(x.failed) }
}

/** The period's sites, their cost, the answered calls that led to one, and the wishes. */
export async function loadSiteCounts(s: KpiScope, p: Period): Promise<SiteCounts> {
  const [live, spendPaise, answered, wishes] = await Promise.all([liveSites(s, p), siteSpend(s, p), answeredToLive(s, p), wishCounts(s, p)])
  return { live, spendPaise, ...answered, ...wishes }
}

/** The agent's answer times on the period's calls, from their run log (call-log.ts writes each 'answer' with its timing). */
export async function loadAnswerSpeed(s: KpiScope, p: Period): Promise<AnswerSpeed> {
  const q = new Params()
  const ms = (key: string) => `CASE WHEN jsonb_typeof(l.data->'${key}') = 'number' THEN (l.data->>'${key}')::float8 END`
  const logs = `JOIN workflow_run_logs l ON l.run_id = c.workflow_run_id AND l.kind = 'call' AND l.data->>'kind' = 'answer' AND l.data->>'callId' = c.id::text`
  const r = await outreachPool().query(
    `SELECT count(t.wait_ms)::int AS turns, count(DISTINCT t.call_id) FILTER (WHERE t.wait_ms IS NOT NULL)::int AS calls,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY t.wait_ms) AS wait_p50, percentile_cont(0.9) WITHIN GROUP (ORDER BY t.wait_ms) AS wait_p90,
            percentile_cont(0.5) WITHIN GROUP (ORDER BY t.sound_ms) AS sound_p50
       FROM (SELECT ${ms('waitMs')} AS wait_ms, ${ms('soundMs')} AS sound_ms, c.id AS call_id ${callSource(q, s, p, logs)}) t`,
    q.values
  )
  const x = r.rows[0] ?? {}
  return { turns: int(x.turns), calls: int(x.calls), waitP50Ms: msOf(x.wait_p50), waitP90Ms: msOf(x.wait_p90), soundP50Ms: msOf(x.sound_p50) }
}
