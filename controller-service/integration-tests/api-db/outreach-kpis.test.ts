// @vitest-environment node
//
// DB-backed (jeffi_test): the outreach KPI queries on made-up rows. A workflow's own test numbers stay out of the real
// numbers; the site AI's spend takes failed builds in; a result counts for a workflow only after its first call or
// message to that person; a timer waits to the run's next step, and each park to its own resume. Nothing is sent.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'
import { addDays, istToday } from '@/lib/overview/period'

type Wf = { id: string; version: string }

describe.skipIf(!API_DB_ENABLED)('outreach KPIs (real DB)', () => {
  let pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }
  let load: typeof import('@controller/lib/outreach/kpis/load')
  let sites: typeof import('@controller/lib/outreach/kpis/sites')
  let steps: typeof import('@controller/lib/outreach/kpis/steps')
  const suffix = crypto.randomBytes(3).toString('hex')
  const base = 9_600_000_000 + (parseInt(suffix, 16) % 1_000_000) * 100
  let phoneIdx = 0
  const made = { workflows: [] as string[], contacts: [] as string[] }
  // Rows sit in the last few hours (one build days before): inside a period of the last three days whatever the hour.
  const T = Date.now()
  const at = (minutesAgo: number) => new Date(T - minutesAgo * 60_000).toISOString()
  const today = istToday()
  const period = { from: addDays(today, -2), to: today }
  const program = (topic: string) => `kpi-${topic}-${suffix}`
  const q = (sql: string, params?: unknown[]) => pool.query(sql, params)

  async function workflow(name: string, settings: Record<string, unknown> = {}): Promise<Wf> {
    const id = (await q(`INSERT INTO workflows (slug, name, status, settings, created_by) VALUES ($1, $2, 'active', $3::jsonb, $4) RETURNING id`, [`kpi-${name}-${suffix}`, `kpi ${name} ${suffix}`, JSON.stringify(settings), `kpi-test-${suffix}`])).rows[0].id
    made.workflows.push(id)
    const version = (await q(`INSERT INTO workflow_versions (workflow_id, version, graph) VALUES ($1, 1, '{"nodes": [], "edges": []}'::jsonb) RETURNING id`, [id])).rows[0].id
    await q(`UPDATE workflows SET current_version_id = $2 WHERE id = $1`, [id, version])
    return { id, version }
  }
  async function contact(topic: string) {
    const phone = `+91${base + ++phoneIdx}`
    const id = (await q(`INSERT INTO outreach_contacts (program, phone, source) VALUES ($1, $2, 'apitest') RETURNING id`, [program(topic), phone])).rows[0].id
    made.contacts.push(id)
    return { id: id as string, phone }
  }
  const run = async (wf: Wf, status: string, startedAgo: number, wakeAt: string | null = null) =>
    (await q(`INSERT INTO workflow_runs (workflow_id, version_id, subject_type, subject_id, status, started_at, wake_at) VALUES ($1, $2, 'contact', $3, $4, $5, $6) RETURNING id`, [wf.id, wf.version, crypto.randomUUID(), status, at(startedAgo), wakeAt])).rows[0].id as string
  const step = (runId: string, nodeId: string, type: string, status: string, port: string | null, ago: number, output: unknown = null) =>
    q(`INSERT INTO workflow_steps (run_id, node_id, node_type, status, port, output, started_at, finished_at) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $7)`, [runId, nodeId, type, status, port, output == null ? null : JSON.stringify(output), at(ago)])
  const event = (contactId: string, kind: string, ago: number, data: Record<string, unknown> = {}) =>
    q(`INSERT INTO outreach_events (contact_id, kind, data, created_at) VALUES ($1, $2, $3::jsonb, $4)`, [contactId, kind, JSON.stringify(data), at(ago)])
  const message = (contactId: string, wf: Wf, ago: number, runId: string | null = null) =>
    q(`INSERT INTO outreach_messages (contact_id, direction, status, workflow_id, workflow_version_id, workflow_run_id, created_at) VALUES ($1, 'out', 'sent', $2, $3, $4, $5)`, [contactId, wf.id, wf.version, runId, at(ago)])

  beforeAll(async () => {
    const url = requireTestDb()
    const cpUrl = process.env.CONTROL_PLANE_DATABASE_URL
    if (cpUrl && new URL(cpUrl).pathname.replace(/^\//, '') !== 'jeffi_test') throw new Error('CONTROL_PLANE_DATABASE_URL must be jeffi_test for this test')
    process.env.CONTROL_PLANE_DATABASE_URL = url
    pool = (await import('@controller/lib/outreach/db')).outreachPool()
    load = await import('@controller/lib/outreach/kpis/load')
    sites = await import('@controller/lib/outreach/kpis/sites')
    steps = await import('@controller/lib/outreach/kpis/steps')
  }, 60_000)

  afterAll(async () => {
    if (!pool) return
    const quiet = (p: Promise<unknown>) => p.catch(() => {})
    const wf = made.workflows
    // Events and messages go with their contact; steps with their run.
    await quiet(q(`DELETE FROM outreach_contacts WHERE id = ANY($1::uuid[])`, [made.contacts]))
    await quiet(q(`DELETE FROM workflow_runs WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`UPDATE workflows SET current_version_id = NULL WHERE id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflow_versions WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflows WHERE id = ANY($1::uuid[])`, [wf]))
    await endPool()
  }, 60_000)

  it("keeps a workflow's own test numbers out of the real numbers, and only those in the test view", async () => {
    const tester = await contact('tn')
    const lead = await contact('tn')
    const own = await workflow('own', { testNumbers: [tester.phone] })
    const other = await workflow('other')
    for (const c of [tester, lead]) {
      await message(c.id, own, 100)
      await event(c.id, 'preview_link', 90)
    }
    await message(tester.id, other, 95)
    const previews = async (s: Parameters<typeof load.loadChannelCounts>[0]) => (await load.loadChannelCounts(s, period)).showcase.previews
    expect(await previews({ workflowId: own.id })).toBe(1)
    expect(await previews({ workflowId: own.id, tests: true })).toBe(1)
    // The overall view leaves out the numbers of any workflow; another workflow's view only its own.
    expect(await previews({ program: program('tn') })).toBe(1)
    expect(await previews({ program: program('tn'), tests: true })).toBe(1)
    expect(await previews({ workflowId: other.id })).toBe(1)
    expect(await previews({ workflowId: other.id, tests: true })).toBe(0)
  })

  it("takes the site AI's money of failed builds in, and counts only finished builds as rounds", async () => {
    const c = await contact('ai')
    await event(c.id, 'build_finished', 5 * 24 * 60, { spent_inr: 10 })
    await event(c.id, 'build_failed', 120, { spent_inr: 25 })
    await event(c.id, 'published', 30)
    const counts = await sites.loadSiteCounts({ program: program('ai') }, period)
    expect(counts.live).toEqual([{ toLiveMs: null, aiPaise: 2500, rounds: 1 }])
    expect(counts.spendPaise).toBe(1500)
  })

  it('credits a workflow only with what came after its own first call or message to the person', async () => {
    const wf = await workflow('first')
    const before = await contact('ft')
    const after = await contact('ft')
    const sent = await contact('ft')
    await event(before.id, 'published', 180)
    await message(before.id, wf, 120)
    await message(after.id, wf, 180)
    await event(after.id, 'published', 120)
    // The step that sends the preview records its link a moment before its message.
    const r = await run(wf, 'completed', 100)
    await step(r, 'send', 'showcase', 'ok', 'out', 90)
    await event(sent.id, 'preview_link', 89)
    await message(sent.id, wf, 88, r)
    expect((await load.loadChannelCounts({ workflowId: wf.id }, period)).showcase).toMatchObject({ published: 1, previews: 1 })
    expect((await sites.loadSiteCounts({ workflowId: wf.id }, period)).live).toHaveLength(1)
    // The program's numbers keep every result.
    expect((await load.loadChannelCounts({ program: program('ft') }, period)).showcase).toMatchObject({ published: 2, previews: 1 })
  })

  it("measures a timer to the run's next step, or to wake_at while the run stands there, and each park to its own resume", async () => {
    const wf = await workflow('waits')
    const until = (ago: number) => ({ until: at(ago) })
    // A timer of 10 minutes that ended at the next step, and one of an hour the run still waits out.
    const done = await run(wf, 'completed', 120)
    await step(done, 't', 'trigger.manual', 'ok', 'out', 120)
    await step(done, 'pause', 'delay', 'ok', 'out', 119, until(109))
    await step(done, 'send', 'whatsapp.text', 'ok', 'out', 109)
    const waiting = await run(wf, 'waiting', 11, at(-50))
    await step(waiting, 't', 'trigger.manual', 'ok', 'out', 11)
    await step(waiting, 'pause', 'delay', 'ok', 'out', 10, until(-50))
    // A wait met twice: resumed after 5 minutes, then parked again and still there. Another waits again once and resumes after 6.
    const twice = await run(wf, 'waiting', 70)
    await step(twice, 'w', 'flow.wait', 'waiting', null, 60)
    await step(twice, 'w', 'flow.wait', 'ok', 'out', 55)
    await step(twice, 'w', 'flow.wait', 'waiting', null, 40)
    const again = await run(wf, 'completed', 35)
    await step(again, 'w', 'flow.wait', 'waiting', null, 30)
    await step(again, 'w', 'flow.wait', 'waiting', null, 28)
    await step(again, 'w', 'flow.wait', 'ok', 'out', 24)
    const stats = await steps.loadStepStats(wf.id, null, period)
    const of = (id: string) => stats.find(s => s.nodeId === id)
    expect(of('pause')).toMatchObject({ runs: 2, waited: 2, stillWaiting: 1, waitP50Ms: 35 * 60_000, waitP90Ms: 55 * 60_000 })
    expect(of('w')).toMatchObject({ runs: 2, waited: 2, stillWaiting: 1, waitP50Ms: 5.5 * 60_000 })
    expect(of('send')).toMatchObject({ waited: 0, stillWaiting: 0, waitP50Ms: null })
  })
})
