// SQL behind the outreach KPI views, each for one period (IST days) and scope: workflow, workflow version, program,
// agent version, workflow owner. Calls and messages of test and dry runs are left out while their run is kept
// (retention deletes runs; outreach_calls.workflow_id keeps the workflow), and so is what test numbers did. With
// `tests` it is the other way round: only test runs and test numbers, so the two are never mixed.

import { istRangeSql, type Period } from '@/lib/overview/period'
import { sanitizeCallMetrics } from '../call-metrics'
import { outreachPool } from '../db'
import { AI_WORDS_SOURCE } from './ai-words'
import type { CallFact, RunDay } from './formulas'

export interface KpiScope {
  workflowId?: string | null
  versionId?: string | null
  program?: string | null
  agentRef?: string | null
  owner?: string | null
  /** Only test runs and the test numbers they reach; without it both are left out. Dry runs never count. */
  tests?: boolean
}

export class Params {
  readonly values: unknown[] = []
  add(v: unknown): string {
    this.values.push(v)
    return `$${this.values.length}`
  }
  range(col: string, p: Period): string {
    const r = istRangeSql(col, p, this.values.length + 1)
    this.values.push(...r.params)
    return r.sql
  }
}

const AGENT = `('agent', 'assistant', 'bot', 'ai')`
const CALLER = `('caller', 'user', 'customer', 'human')`
export const notTest = (run: string) => `NOT COALESCE(${run}.is_test OR ${run}.is_dry, false)`
/** Rows of the runs asked for: real ones, or with `tests` test ones. A row outside a run counts as real. */
export const runSide = (run: string, tests?: boolean | null) => (tests ? `COALESCE(${run}.is_test AND NOT ${run}.is_dry, false)` : notTest(run))
// Test runs reach only test numbers (engine/execute.ts), so a contact's events are a test's when its number is one: on
// the program's list or a workflow's own (settings.testNumbers), the workflow shown or any in the overall view.
function testNumbers(q: Params, k: string, workflowId?: string | null): [string, string] {
  const own = workflowId ? `tw.id = ${q.add(workflowId)}::uuid AND ` : ''
  return [
    `EXISTS (SELECT 1 FROM outreach_program_state tn WHERE ${k}.phone = ANY (tn.test_numbers))`,
    `EXISTS (SELECT 1 FROM workflows tw WHERE ${own}jsonb_exists(tw.settings->'testNumbers', ${k}.phone))`,
  ]
}
export function contactSide(q: Params, k: string, s: Pick<KpiScope, 'tests' | 'workflowId'>): string {
  const [program, workflow] = testNumbers(q, k, s.workflowId)
  return s.tests ? `(${program} OR ${workflow})` : `(NOT ${program} AND NOT ${workflow})`
}
const UUID = `'^[0-9a-fA-F-]{36}$'`

// Scope on a call or message row (alias row) with its run (run), workflow (wf) and contact (k).
function rowScope(q: Params, s: KpiScope, row: string, run: string, wf: string, agentOnRow: boolean): string[] {
  const out: string[] = []
  if (s.workflowId) out.push(`COALESCE(${row}.workflow_id, ${run}.workflow_id) = ${q.add(s.workflowId)}::uuid`)
  if (s.versionId) out.push(`COALESCE(${row}.workflow_version_id, ${run}.version_id) = ${q.add(s.versionId)}::uuid`)
  if (s.program) out.push(`k.program = ${q.add(s.program)}`)
  if (s.owner) out.push(`${wf}.created_by = ${q.add(s.owner)}`)
  if (s.agentRef) out.push(agentOnRow ? `${row}.agent_ref = ${q.add(s.agentRef)}` : agentContact(q, s.agentRef))
  return out
}

const agentContact = (q: Params, ref: string) => `EXISTS (SELECT 1 FROM outreach_calls ac WHERE ac.contact_id = k.id AND ac.agent_ref = ${q.add(ref)})`

// Scope on a contact (alias k): real or test numbers, its program, and a call or message of the workflow, version or owner.
// With `at`, the time of the result counted, that call or message came first: a result before the workflow reached the
// person is not its own. It counts from the start of the step that made it, which records its own results (the preview
// link it sends) a moment before its message.
export function contactScope(q: Params, s: KpiScope, at?: string): string[] {
  const out: string[] = [contactSide(q, 'k', s)]
  if (s.program) out.push(`k.program = ${q.add(s.program)}`)
  const conds: string[] = []
  if (s.workflowId) conds.push(`COALESCE(x.workflow_id, xr.workflow_id) = ${q.add(s.workflowId)}::uuid`)
  if (s.versionId) conds.push(`COALESCE(x.workflow_version_id, xr.version_id) = ${q.add(s.versionId)}::uuid`)
  if (s.owner) conds.push(`xw.created_by = ${q.add(s.owner)}`)
  if (conds.length) {
    if (at) conds.push(`COALESCE((SELECT max(xs.started_at) FROM workflow_steps xs WHERE xs.run_id = x.workflow_run_id AND xs.started_at <= x.created_at), x.created_at) <= ${at}`)
    const touched = (table: string) =>
      `EXISTS (SELECT 1 FROM ${table} x LEFT JOIN workflow_runs xr ON xr.id = x.workflow_run_id LEFT JOIN workflows xw ON xw.id = COALESCE(x.workflow_id, xr.workflow_id)
                WHERE x.contact_id = k.id AND ${conds.join(' AND ')})`
    out.push(`(${touched('outreach_calls')} OR ${touched('outreach_messages')})`)
  }
  if (s.agentRef) out.push(agentContact(q, s.agentRef))
  return out
}

/** FROM … WHERE of the period's calls in scope (alias c, contact k, run r, workflow w); `lateral` joins more after them. */
export function callSource(q: Params, s: KpiScope, p: Period, lateral = ''): string {
  const where = [q.range('c.created_at', p), runSide('r', s.tests), ...rowScope(q, s, 'c', 'r', 'w', true)]
  return `FROM outreach_calls c
          JOIN outreach_contacts k ON k.id = c.contact_id
          LEFT JOIN workflow_runs r ON r.id = c.workflow_run_id
          LEFT JOIN workflows w ON w.id = COALESCE(c.workflow_id, r.workflow_id)
          ${lateral}
         WHERE ${where.join(' AND ')}`
}

export const int = (v: unknown) => Number(v) || 0
const flagsOf = (v: unknown): Record<string, string> =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string')) : {}

export async function loadCallFacts(s: KpiScope, p: Period): Promise<CallFact[]> {
  const q = new Params()
  const words = q.add(AI_WORDS_SOURCE)
  // Per call from its transcript: agent lines, those with a question, a caller cut-in, a caller line with an AI word.
  const turns = `CROSS JOIN LATERAL (
       SELECT count(*) FILTER (WHERE e->>'role' IN ${AGENT})::int AS agent_turns,
              count(*) FILTER (WHERE e->>'role' IN ${AGENT} AND position('?' IN e->>'text') > 0)::int AS questions,
              COALESCE(bool_or(e->>'role' IN ${AGENT} AND e->>'interrupted' = 'true'), false) AS cut_in,
              COALESCE(bool_or(e->>'role' IN ${CALLER} AND e->>'text' ~* ${words}), false) AS ai_mention
         FROM jsonb_array_elements(CASE WHEN jsonb_typeof(c.transcript) = 'array' THEN c.transcript ELSE '[]'::jsonb END) AS turns(e)) t`
  const r = await outreachPool().query(
    `SELECT to_char(c.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day, c.direction,
            (c.answered_at IS NOT NULL AND c.status <> 'voicemail') AS answered, c.duration_s, c.outcome, c.flags, c.metrics,
            COALESCE(c.cost_paise, 0) + COALESCE(c.ai_cost_paise, 0) AS cost_paise,
            COALESCE(c.workflow_id, r.workflow_id) AS workflow_id, COALESCE(c.workflow_version_id, r.version_id) AS version_id, c.agent_ref,
            t.agent_turns, t.questions, t.cut_in, t.ai_mention
       ${callSource(q, s, p, turns)}`,
    q.values
  )
  return r.rows.map(x => ({
    day: String(x.day),
    direction: String(x.direction ?? 'outbound'),
    answered: !!x.answered,
    durationS: x.duration_s == null ? null : Number(x.duration_s),
    outcome: x.outcome ?? null,
    agentTurns: int(x.agent_turns),
    questions: int(x.questions),
    cutIn: !!x.cut_in,
    aiMention: !!x.ai_mention,
    flags: flagsOf(x.flags),
    metrics: sanitizeCallMetrics(x.metrics),
    costPaise: int(x.cost_paise),
    workflowId: x.workflow_id ?? null,
    versionId: x.version_id ?? null,
    agentRef: x.agent_ref ?? null,
  }))
}

export interface ToolUse {
  tool: string
  calls: number
  ok: number
  failed: number
  topError: string | null
}

/** The agent's tool calls on the period's calls, per tool. */
export async function loadToolUse(s: KpiScope, p: Period): Promise<ToolUse[]> {
  const q = new Params()
  const r = await outreachPool().query(
    `SELECT e.data->>'tool' AS tool, count(DISTINCT e.call_id)::int AS calls,
            count(*) FILTER (WHERE e.data->>'ok' = 'true')::int AS ok, count(*) FILTER (WHERE e.data->>'ok' = 'false')::int AS failed,
            mode() WITHIN GROUP (ORDER BY left(e.data->>'error', 120)) FILTER (WHERE e.data->>'ok' = 'false' AND COALESCE(e.data->>'error', '') <> '') AS top_error
       FROM outreach_events e
      WHERE e.kind = 'tool_call' AND e.data->>'tool' IS NOT NULL AND e.call_id IN (SELECT c.id ${callSource(q, s, p)})
      GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 12`,
    q.values
  )
  return r.rows.map(x => ({ tool: String(x.tool), calls: int(x.calls), ok: int(x.ok), failed: int(x.failed), topError: x.top_error ?? null }))
}

export interface MessageCounts {
  sent: number
  failed: number
  delivered: number
  read: number
  reached: number
  replied: number
  converted: number
}

export interface ChannelCounts {
  whatsapp: MessageCounts
  sms: MessageCounts
  email: { sent: number; failed: number; reached: number; converted: number }
  optedOut: { whatsapp: number; calls: number }
  /** previewOpens: contacts who opened their preview; null while the preview page has never recorded an open. */
  showcase: { previews: number; previewContacts: number; previewOpens: number | null; published: number; visits: number; enquiries: number }
  /** paid: of the contacts who claimed in the period, those on a paid plan now. */
  signups: { claimed: number; paid: number; transferred: number }
}

// The contact (alias k) had their site put live or claimed. Their events say it too: a workflow's lead keeps the status `new`.
const CONVERTED = `(k.status IN ('published', 'claimed') OR EXISTS (SELECT 1 FROM outreach_events v WHERE v.contact_id = k.id AND v.kind IN ('published', 'claimed')))`

const NO_MESSAGES: MessageCounts = { sent: 0, failed: 0, delivered: 0, read: 0, reached: 0, replied: 0, converted: 0 }

async function messageCounts(s: KpiScope, p: Period): Promise<Pick<ChannelCounts, 'whatsapp' | 'sms'>> {
  const q = new Params()
  const where = [`m.direction = 'out'`, `m.status IS DISTINCT FROM 'captured'`, q.range('m.created_at', p), runSide('mr', s.tests), ...rowScope(q, s, 'm', 'mr', 'mw', false)]
  const r = await outreachPool().query(
    `WITH sent AS (
       SELECT m.contact_id, m.status, COALESCE(m.template_slug, '') LIKE 'sms:%' AS sms, ${CONVERTED} AS converted,
              (SELECT ml.delivery_status FROM message_logs ml WHERE ml.provider_sid = m.provider_message_id ORDER BY ml.sent_at DESC NULLS LAST LIMIT 1) AS receipt,
              EXISTS (SELECT 1 FROM outreach_messages i WHERE i.contact_id = m.contact_id AND i.direction = 'in' AND i.created_at > m.created_at) AS replied
         FROM outreach_messages m
         JOIN outreach_contacts k ON k.id = m.contact_id
         LEFT JOIN workflow_runs mr ON mr.id = m.workflow_run_id
         LEFT JOIN workflows mw ON mw.id = COALESCE(m.workflow_id, mr.workflow_id)
        WHERE ${where.join(' AND ')})
     SELECT sms, count(*) FILTER (WHERE status IS DISTINCT FROM 'failed')::int AS sent, count(*) FILTER (WHERE status = 'failed')::int AS failed,
            count(*) FILTER (WHERE receipt IN ('delivered', 'read'))::int AS delivered, count(*) FILTER (WHERE receipt = 'read')::int AS read,
            count(DISTINCT contact_id) FILTER (WHERE status IS DISTINCT FROM 'failed')::int AS reached,
            count(DISTINCT contact_id) FILTER (WHERE status IS DISTINCT FROM 'failed' AND replied)::int AS replied,
            count(DISTINCT contact_id) FILTER (WHERE status IS DISTINCT FROM 'failed' AND converted)::int AS converted
       FROM sent GROUP BY sms`,
    q.values
  )
  const pick = (sms: boolean): MessageCounts => {
    const x = r.rows.find(row => !!row.sms === sms)
    return x ? { sent: int(x.sent), failed: int(x.failed), delivered: int(x.delivered), read: int(x.read), reached: int(x.reached), replied: int(x.replied), converted: int(x.converted) } : { ...NO_MESSAGES }
  }
  return { whatsapp: pick(false), sms: pick(true) }
}

async function emailCounts(s: KpiScope, p: Period): Promise<ChannelCounts['email']> {
  const q = new Params()
  const runId = `CASE WHEN e.metadata->>'runId' ~ ${UUID} THEN (e.metadata->>'runId')::uuid END`
  const wfId = `CASE WHEN e.metadata->>'workflowId' ~ ${UUID} THEN (e.metadata->>'workflowId')::uuid END`
  const where = [`e.kind = 'outreach_workflow'`, q.range('e.sent_at', p), runSide('er', s.tests)]
  if (s.workflowId) where.push(`COALESCE(er.workflow_id, ${wfId}) = ${q.add(s.workflowId)}::uuid`)
  if (s.versionId) where.push(`er.version_id = ${q.add(s.versionId)}::uuid`)
  if (s.program) where.push(`k.program = ${q.add(s.program)}`)
  if (s.owner) where.push(`ew.created_by = ${q.add(s.owner)}`)
  if (s.agentRef) where.push(agentContact(q, s.agentRef))
  const r = await outreachPool().query(
    `SELECT count(*) FILTER (WHERE e.status = 'sent')::int AS sent, count(*) FILTER (WHERE e.status = 'failed')::int AS failed,
            count(DISTINCT e.entity_id) FILTER (WHERE e.status = 'sent')::int AS reached,
            count(DISTINCT e.entity_id) FILTER (WHERE e.status = 'sent' AND ${CONVERTED})::int AS converted
       FROM email_logs e
       LEFT JOIN outreach_contacts k ON e.entity_type = 'outreach_contact' AND k.id::text = e.entity_id
       LEFT JOIN workflow_runs er ON er.id = ${runId}
       LEFT JOIN workflows ew ON ew.id = COALESCE(er.workflow_id, ${wfId})
      WHERE ${where.join(' AND ')}`,
    q.values
  )
  const x = r.rows[0] ?? {}
  return { sent: int(x.sent), failed: int(x.failed), reached: int(x.reached), converted: int(x.converted) }
}

async function optOuts(s: KpiScope, p: Period): Promise<ChannelCounts['optedOut']> {
  const q = new Params()
  const range = q.range('o.created_at', p)
  const scope = contactScope(q, s, 'o.created_at')
  const r = await outreachPool().query(
    `SELECT count(DISTINCT o.phone) FILTER (WHERE o.source IN ('whatsapp', 'team_whatsapp'))::int AS whatsapp,
            count(DISTINCT o.phone) FILTER (WHERE o.source = 'call')::int AS calls
       FROM outreach_suppressions o
      WHERE ${range} AND EXISTS (SELECT 1 FROM outreach_contacts k WHERE k.phone = o.phone${scope.map(c => ` AND ${c}`).join('')})`,
    q.values
  )
  const x = r.rows[0] ?? {}
  return { whatsapp: int(x.whatsapp), calls: int(x.calls) }
}

// The contact (alias k) pays now: for the site they claimed, or a store plan of their own (their store, or one they own).
const PAID = `EXISTS (SELECT 1 FROM billing_lines bl
   WHERE bl.status IN ('active', 'ending', 'legacy_wallet')
     AND ((bl.kind = 'showcase_site' AND bl.ref = k.showcase_site_id::text)
       OR (bl.kind = 'store_plan' AND (bl.tenant_id = k.tenant_id OR bl.tenant_id IN (SELECT ot.tenant_id FROM owner_tenants ot WHERE ot.owner_id = k.claimed_owner_id)))))`

async function showcaseCounts(s: KpiScope, p: Period): Promise<Pick<ChannelCounts, 'showcase' | 'signups'>> {
  const q = new Params()
  const events = [`e.kind IN ('preview_link', 'preview_opened', 'published', 'claimed', 'site_transferred')`, q.range('e.created_at', p), ...contactScope(q, s, 'e.created_at')]
  const v = new Params()
  const sites = [`k.showcase_site_id = ss.site_id`, ...contactScope(v, s, 'ss.started_at')]
  const visitRange = v.range('ss.started_at', p)
  const pool = outreachPool()
  const [ev, vis] = await Promise.all([
    pool.query(
      `SELECT count(*) FILTER (WHERE x.kind = 'preview_link')::int AS previews,
              count(DISTINCT x.contact_id) FILTER (WHERE x.kind = 'preview_link')::int AS preview_contacts,
              count(DISTINCT x.contact_id) FILTER (WHERE x.kind = 'preview_opened')::int AS preview_opens,
              count(DISTINCT x.contact_id) FILTER (WHERE x.kind = 'published')::int AS published,
              count(DISTINCT x.contact_id) FILTER (WHERE x.kind = 'claimed')::int AS claimed,
              count(DISTINCT x.contact_id) FILTER (WHERE x.paid)::int AS paid,
              count(DISTINCT x.contact_id) FILTER (WHERE x.kind = 'site_transferred')::int AS transferred,
              EXISTS (SELECT 1 FROM outreach_events o WHERE o.kind = 'preview_opened') AS opens_recorded
         FROM (SELECT e.kind, e.contact_id, (e.kind = 'claimed' AND ${PAID}) AS paid
                 FROM outreach_events e JOIN outreach_contacts k ON k.id = e.contact_id
                WHERE ${events.join(' AND ')}) x`,
      q.values
    ),
    pool.query(
      `SELECT count(*)::int AS visits, count(*) FILTER (WHERE ss.form_submitted_at IS NOT NULL OR ss.contact_at IS NOT NULL)::int AS enquiries
         FROM showcase_sessions ss
        WHERE ${visitRange} AND EXISTS (SELECT 1 FROM outreach_contacts k WHERE ${sites.join(' AND ')})`,
      v.values
    ),
  ])
  const e = ev.rows[0] ?? {}
  const w = vis.rows[0] ?? {}
  return {
    showcase: {
      previews: int(e.previews),
      previewContacts: int(e.preview_contacts),
      previewOpens: e.opens_recorded ? int(e.preview_opens) : null,
      published: int(e.published),
      visits: int(w.visits),
      enquiries: int(w.enquiries),
    },
    signups: { claimed: int(e.claimed), paid: int(e.paid), transferred: int(e.transferred) },
  }
}

/** WhatsApp, SMS, email, Showcase and store sign-ups for the period. */
export async function loadChannelCounts(s: KpiScope, p: Period): Promise<ChannelCounts> {
  const [messages, email, optedOut, showcase] = await Promise.all([messageCounts(s, p), emailCounts(s, p), optOuts(s, p), showcaseCounts(s, p)])
  return { ...messages, email, optedOut, ...showcase }
}

/** Daily run stats (workflow_stats_daily outlives retention); null when the scope asks for a split they do not keep. They leave test runs out. */
export async function loadRunDays(s: KpiScope, p: Period): Promise<RunDay[] | null> {
  if (s.versionId || s.program || s.agentRef || s.tests) return null
  const q = new Params()
  const where = [`s.day >= ${q.add(p.from)}::date`, `s.day <= ${q.add(p.to)}::date`]
  if (s.workflowId) where.push(`s.workflow_id = ${q.add(s.workflowId)}::uuid`)
  if (s.owner) where.push(`w.created_by = ${q.add(s.owner)}`)
  const r = await outreachPool().query(
    `SELECT s.started, s.completed, s.failed, s.cancelled, s.p50_ms, s.steps,
            COALESCE((SELECT sum(CASE WHEN jsonb_typeof(e->'count') = 'number' THEN (e->>'count')::numeric ELSE 0 END)
                        FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.errors) = 'array' THEN s.errors ELSE '[]'::jsonb END) AS errs(e)), 0)::int AS step_errors
       FROM workflow_stats_daily s LEFT JOIN workflows w ON w.id = s.workflow_id
      WHERE ${where.join(' AND ')}`,
    q.values
  )
  return r.rows.map(x => ({
    started: int(x.started),
    completed: int(x.completed),
    failed: int(x.failed),
    cancelled: int(x.cancelled),
    p50Ms: x.p50_ms == null ? null : Number(x.p50_ms),
    steps: int(x.steps),
    stepErrors: int(x.step_errors),
  }))
}

export interface KpiOptions {
  workflows: { id: string; name: string; archived: boolean }[]
  versions: { id: string; version: number; note: string | null }[]
  programs: string[]
  agents: string[]
  owners: { id: string; name: string }[]
}

/** The filter choices: workflows (archived last), the chosen workflow's versions, programs, agent versions, owners. */
export async function loadOptions(workflowId?: string | null): Promise<KpiOptions> {
  const pool = outreachPool()
  const [wf, ver, prog, agents, owners] = await Promise.all([
    pool.query(`SELECT id, name, archived_at IS NOT NULL AS archived FROM workflows WHERE scope = 'outreach' ORDER BY archived_at IS NOT NULL, lower(name) LIMIT 500`),
    workflowId
      ? pool.query(`SELECT id, version, note FROM workflow_versions WHERE workflow_id = $1 AND version > 0 ORDER BY version DESC LIMIT 50`, [workflowId])
      : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
    pool.query(`SELECT program FROM outreach_program_state UNION SELECT DISTINCT program FROM outreach_lists ORDER BY 1 LIMIT 50`),
    pool.query(`SELECT agent_ref FROM outreach_calls WHERE agent_ref IS NOT NULL GROUP BY agent_ref ORDER BY max(created_at) DESC LIMIT 50`),
    pool.query(
      `SELECT DISTINCT w.created_by AS id, COALESCE(NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email, w.created_by) AS name
         FROM workflows w LEFT JOIN admins a ON a.id::text = w.created_by LEFT JOIN users u ON u.id = a.user_id
        WHERE w.scope = 'outreach' AND w.created_by IS NOT NULL ORDER BY 2 LIMIT 100`
    ),
  ])
  return {
    workflows: wf.rows.map(x => ({ id: String(x.id), name: String(x.name), archived: !!x.archived })),
    versions: ver.rows.map(x => ({ id: String(x.id), version: Number(x.version), note: (x.note as string | null) ?? null })),
    programs: prog.rows.map(x => String(x.program)),
    agents: agents.rows.map(x => String(x.agent_ref)),
    owners: owners.rows.map(x => ({ id: String(x.id), name: String(x.name) })),
  }
}

/** Version numbers for the per-version table. */
export async function loadVersionNumbers(ids: string[]): Promise<Record<string, number>> {
  if (!ids.length) return {}
  const r = await outreachPool().query(`SELECT id, version FROM workflow_versions WHERE id = ANY($1::uuid[])`, [ids])
  return Object.fromEntries(r.rows.map(x => [String(x.id), Number(x.version)]))
}
