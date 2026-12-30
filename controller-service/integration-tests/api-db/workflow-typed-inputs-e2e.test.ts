// @vitest-environment node
//
// DB-backed (jeffi_test): a Showcase call workflow runs on freely typed data, with no store or tenant data involved.
// The workflow is the showcase-call template (14 declared inputs). Covered (infra/docs/plans/WORKFLOW_GENERIC_INPUTS.md section 9):
// (a) the inputs the form asks for, (b) a dry test on a typed row (trigger data, the call's context, Simulate), (c) no
// tenant/owner SQL anywhere, (d) a dry test leaves an existing lead's business columns alone, (e) a non-dry test to a
// non-test number is a 400 row problem, (f) a non-dry test to a test number stores the call context and the voice prompt
// carries it, (g) a second test on the same number replaces the first, (h) typed rows and a mapped list start three runs each
// and a second tick starts none, (i) opted-out, suppressed and outside-window guards, (j) a draft test on an unpublished workflow.
// Only boundaries are mocked: the voice client and the AI gateway. WhatsApp stays in capture mode; nothing is dialled or sent.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'
import { coerceRow, workflowInputs } from '@controller/lib/outreach/workflows/inputs'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const h = vi.hoisted(() => ({ placeCall: vi.fn(), hangupCall: vi.fn(), sql: [] as string[] }))

vi.mock('@controller/lib/outreach/voice-client', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/voice-client')>()), placeCall: h.placeCall, hangupCall: h.hangupCall }))
vi.mock('@/lib/shared/ai-client', async orig => ({ ...(await orig<typeof import('@/lib/shared/ai-client')>()), aiChat: async () => ({ content: 'ok' }) }))
// The shared db helpers write their SQL to the same log as the control-plane pool (patched in beforeAll).
vi.mock('@/lib/shared/db', async orig => {
  const m = await orig<typeof import('@/lib/shared/db')>()
  const rec =
    <F extends (...a: any[]) => any>(f: F) =>
    (...a: any[]) => {
      h.sql.push(String(a[0]))
      return f(...a)
    }
  return { ...m, query: rec(m.query), queryOne: rec(m.queryOne), queryMany: rec(m.queryMany) } as typeof m
})

const PROGRAM = 'showcase-offer'
const IST_MS = 330 * 60_000
const SRI = 'Sri Ganesh Sweets'
const TENANT_SQL = /\b(tenants|owner_tenants|owners)\b/
const position = { x: 0, y: 0 }
const endNode = (id: string, outcome: string) => ({ id, type: 'end', config: { outcome }, position })

/** Today's IST wall clock hour:minute as an instant. */
const istAt = (hour: number, minute = 0) => {
  const d = new Date(Date.now() + IST_MS)
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour, minute) - IST_MS)
}

describe.skipIf(!API_DB_ENABLED)('typed workflow inputs end to end (real DB, real engine, mocked boundaries)', () => {
  type Pool = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>; connect: () => Promise<any> }
  let pool: Pool
  let rawQuery: Pool['query']
  let store: typeof import('@controller/lib/outreach/workflows/store')
  let executions: typeof import('@controller/lib/outreach/workflows/executions')
  let engine: typeof import('@controller/lib/outreach/workflows/engine')
  let recipient: typeof import('@controller/lib/outreach/workflows/recipient')
  let runtime: typeof import('@controller/lib/outreach/agent/runtime')
  let callEvents: typeof import('@controller/lib/outreach/call-events')

  const suffix = crypto.randomBytes(3).toString('hex')
  const base = 9_600_000_000 + (parseInt(suffix, 16) % 1_000_000) * 100
  let phoneIdx = 0
  const actor = { id: null as string | null, label: `wf-typed-e2e-${suffix}` }
  const made = { workflows: [] as string[], phones: [] as string[], skills: [] as string[], lists: [] as string[] }
  let agentId = ''
  let programBefore: { enabled: boolean; daily_cap: number; concurrency: number; test_numbers: string[] } | null = null

  // The test's own queries bypass the spy (rawQuery); everything the code under test runs is logged in h.sql.
  const q = (sql: string, params?: unknown[]) => rawQuery(sql, params)
  const nextPhone = (test = false) => {
    const p = `+91${base + ++phoneIdx}`
    made.phones.push(p)
    if (test) void 0
    return p
  }
  const testNumber = async (phone: string) => {
    await q(`UPDATE outreach_program_state SET test_numbers = array_append(test_numbers, $2) WHERE program = $1`, [PROGRAM, phone])
    return phone
  }
  const freeze = (when: Date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(when)
  }

  const templateGraph = (): WorkflowGraph => getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: agentId })
  /** The template's own trigger and first call (its agent and tools), a Switch on how the call went, an End per result: no site build, no link. */
  function callGraph(): WorkflowGraph {
    const full = templateGraph()
    const trigger = full.nodes.find(n => n.type === 'trigger.manual')!
    const tpl = full.nodes.find(n => n.id === 'call')!
    const { callbackWorkflowId: _c, ...config } = tpl.config
    const call = { ...tpl, config }
    // The agent attached under the call, and its tools.
    const subs = full.edges.filter(e => e.to === 'call' ? e.kind === 'agent' : full.edges.some(a => a.kind === 'agent' && a.to === 'call' && a.from === e.to) && e.kind === 'tool')
    const ports = ['answered', 'no_answer', 'failed']
    const status = { id: 'call_status', type: 'logic.switch', config: { mode: 'expression', value: '{{nodes.call.status}}', cases: ports, fallback: 'none' }, position: tpl.position }
    return {
      nodes: [trigger, call, status, ...full.nodes.filter(n => subs.some(e => e.from === n.id)), ...ports.map(p => endNode(`e_${p}`, `call_${p}`))],
      edges: [
        { id: 't', from: trigger.id, fromPort: 'out', to: 'call' },
        ...subs,
        { id: 's', from: 'call', fromPort: 'out', to: 'call_status' },
        ...ports.map(p => ({ id: `x_${p}`, from: 'call_status', fromPort: p, to: `e_${p}` })),
      ],
    } as WorkflowGraph
  }
  /** The template's trigger alone, then an End: runs that only prove who started. */
  function startOnlyGraph(): WorkflowGraph {
    const trigger = templateGraph().nodes.find(n => n.type === 'trigger.manual')!
    return { nodes: [trigger, endNode('done', 'done')], edges: [{ id: 't', from: trigger.id, fromPort: 'out', to: 'done' }] } as WorkflowGraph
  }

  async function draft(name: string, graph: WorkflowGraph) {
    const wf = await store.createWorkflow({ name: `wftyped ${name} ${suffix}` }, actor)
    made.workflows.push(wf.id)
    await store.updateDraft(wf.id, { graph }, actor)
    return wf
  }
  async function publish(name: string, graph: WorkflowGraph) {
    const wf = await draft(name, graph)
    await store.publishWorkflow(wf.id, actor)
    return wf
  }

  const row = (phone: string, over: Record<string, unknown> = {}) => ({
    business_name: SRI,
    phone: phone.slice(3),
    category: 'Sweet shop',
    source: 'google_maps',
    google_rating: '4.6',
    review_count: '312',
    years_running: '12',
    city: 'Madurai',
    owner_name: 'Ramesh',
    language: 'en',
    notes: 'Ask for the owner.',
    ...over,
  })
  const test = (workflowId: string, rows: Record<string, unknown>[], o: { dry?: boolean; draft?: boolean } = {}) =>
    executions.createExecution({ workflowId, mode: 'test', dry: o.dry, draft: o.draft, source: { kind: 'rows', rows } }, actor)
  const runsOf = async (executionId: string) => (await q(`SELECT * FROM workflow_runs WHERE execution_id = $1 ORDER BY started_at`, [executionId])).rows
  const runOf = async (id: string) => (await q(`SELECT * FROM workflow_runs WHERE id = $1`, [id])).rows[0]
  const stepsOf = async (id: string) => (await q(`SELECT node_id, node_type, status, port, output FROM workflow_steps WHERE run_id = $1 ORDER BY id`, [id])).rows
  const contactOf = async (phone: string) => (await q(`SELECT * FROM outreach_contacts WHERE program = $1 AND phone = $2`, [PROGRAM, phone])).rows[0]
  const firstRun = async (executionId: string) => {
    const runs = await runsOf(executionId)
    expect(runs, 'a test of one row makes exactly one run').toHaveLength(1)
    return runs[0]
  }
  const rejection = (p: Promise<unknown>) => p.then(() => null, e => e as Error & { status?: number; rows?: { row: number; error?: string }[]; missing?: string[] })

  beforeAll(async () => {
    const url = requireTestDb()
    const cpUrl = process.env.CONTROL_PLANE_DATABASE_URL
    if (cpUrl && new URL(cpUrl).pathname.replace(/^\//, '') !== 'jeffi_test') throw new Error('CONTROL_PLANE_DATABASE_URL must be jeffi_test for this test')
    process.env.CONTROL_PLANE_DATABASE_URL = url
    process.env.OUTREACH_TEST_MODE = '1'
    process.env.VOICE_SERVICE_URL = 'http://voice.invalid:8080'
    h.placeCall.mockImplementation(async (i: { callId: string }) => ({ providerCallId: `p-${i.callId.slice(0, 8)}`, duplicate: false }))

    pool = (await import('@controller/lib/outreach/db')).outreachPool() as unknown as Pool
    rawQuery = pool.query.bind(pool)
    // The control-plane pool is one object: log what the code under test sends through it, pool queries and checked-out clients alike.
    const log = (a: unknown) => h.sql.push(typeof a === 'string' ? a : String((a as { text?: string })?.text ?? a))
    pool.query = ((...a: Parameters<Pool['query']>) => {
      log(a[0])
      return rawQuery(...a)
    }) as Pool['query']
    // pg's own pool.query checks out through connect(callback): keep both forms, and wrap each client once.
    const rawConnect = pool.connect.bind(pool) as (cb?: (err: Error | undefined, c: any, done: () => void) => void) => any
    const wrap = (c: any) => {
      if (c && !c.__logged) {
        const cq = c.query.bind(c)
        c.query = (...a: unknown[]) => {
          log(a[0])
          return cq(...a)
        }
        c.__logged = true
      }
      return c
    }
    pool.connect = ((cb?: (err: Error | undefined, c: any, done: () => void) => void) =>
      cb ? rawConnect((err, c, done) => cb(err, wrap(c), done)) : rawConnect().then(wrap)) as unknown as Pool['connect']

    store = await import('@controller/lib/outreach/workflows/store')
    executions = await import('@controller/lib/outreach/workflows/executions')
    engine = await import('@controller/lib/outreach/workflows/engine')
    recipient = await import('@controller/lib/outreach/workflows/recipient')
    runtime = await import('@controller/lib/outreach/agent/runtime')
    callEvents = await import('@controller/lib/outreach/call-events')
    const skills = await import('@controller/lib/outreach/agent/skill/store')
    const builtin = await import('@controller/lib/outreach/agent/skill/builtin')

    const ps = await (await import('@controller/lib/outreach/program-state')).getProgramState(PROGRAM)
    programBefore = { enabled: ps.enabled, daily_cap: ps.daily_cap, concurrency: ps.concurrency, test_numbers: ps.test_numbers ?? [] }
    await q(`UPDATE outreach_program_state SET enabled = true, daily_cap = 100000, concurrency = 100000 WHERE program = $1`, [PROGRAM])

    // The Showcase agent under a test name; the template's call nodes name it.
    const src = builtin.BUILTIN_SKILLS.find(b => b.slug === 'showcase-offer')!
    const content = src.content.replace('name: showcase-offer', `name: wftyped-${suffix}`)
    expect(content).not.toBe(src.content)
    const created = await skills.createSkill({ tenantId: null, program: PROGRAM, content, actor })
    made.skills.push(created.skill.id)
    agentId = created.skill.id
  }, 60_000)

  afterEach(() => {
    vi.useRealTimers()
  })

  afterAll(async () => {
    if (!pool) return
    const wf = made.workflows
    const quiet = (p: Promise<unknown>) => p.catch(() => {})
    await quiet(q(`DELETE FROM workflow_steps WHERE run_id IN (SELECT id FROM workflow_runs WHERE workflow_id = ANY($1::uuid[]))`, [wf]))
    await quiet(q(`DELETE FROM workflow_runs WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflow_executions WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`UPDATE workflows SET current_version_id = NULL WHERE id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflow_versions WHERE workflow_id = ANY($1::uuid[])`, [wf]))
    await quiet(q(`DELETE FROM workflows WHERE id = ANY($1::uuid[])`, [wf]))
    // The contact cascades its jobs, runs, calls, messages and events; the skill its versions.
    await quiet(q(`DELETE FROM outreach_contacts WHERE phone = ANY($1::text[])`, [made.phones]))
    await quiet(q(`DELETE FROM outreach_lists WHERE id = ANY($1::uuid[])`, [made.lists]))
    await quiet(q(`DELETE FROM outreach_suppressions WHERE phone = ANY($1::text[])`, [made.phones]))
    await quiet(q(`DELETE FROM outreach_skills WHERE id = ANY($1::uuid[])`, [made.skills]))
    await quiet(q(`DELETE FROM outreach_events WHERE actor = $1`, [actor.label]))
    if (programBefore) await quiet(q(`UPDATE outreach_program_state SET enabled = $2, daily_cap = $3, concurrency = $4, test_numbers = $5::text[] WHERE program = $1`, [PROGRAM, programBefore.enabled, programBefore.daily_cap, programBefore.concurrency, programBefore.test_numbers]))
  }, 60_000)

  describe('the Showcase call workflow on typed data', () => {
    let wfId = ''
    let wfDraftSchema: ReturnType<typeof workflowInputs> = []

    it('(a) asks for exactly the 18 declared fields, and who the run is about', async () => {
      const wf = await publish('showcase', templateGraph())
      wfId = wf.id
      const { inputs, subject, sample } = await executions.executionInputs(wf.id)
      wfDraftSchema = inputs
      expect(inputs.map(i => i.name)).toEqual(['business_name', 'phone', 'category', 'city', 'language', 'source', 'google_maps_url', 'reviews', 'notes', 'google_rating', 'rating_source', 'review_count', 'customers_like', 'services', 'address', 'hours', 'years_running', 'owner_name'])
      expect(inputs.filter(i => i.required).map(i => i.name)).toEqual(['business_name', 'phone', 'category', 'source'])
      expect(subject).toBe('phone')
      expect(sample).toEqual([])
      expect((await executions.executionInputs(wf.id, true)).inputs).toHaveLength(18)
    })

    it('(b) a dry test on the Sri Ganesh row: trigger data is the coerced row, the call step carries its context, Simulate answered completes it', async () => {
      const wf = await publish('dry call', callGraph())
      const phone = nextPhone()
      const typed = row(phone)
      const exec = await test(wf.id, [typed], { dry: true })
      const run = await firstRun(exec.id)

      const expected = coerceRow(wfDraftSchema, typed)
      expect(expected.problems).toEqual([])
      expect(run.context.trigger.data).toEqual(expected.data)
      expect(run.context.trigger.data).toMatchObject({ business_name: SRI, phone, google_rating: 4.6, review_count: 312, years_running: 12, source: 'google_maps', language: 'en' })
      expect(run.is_dry).toBe(true)

      expect(run.status).toBe('waiting')
      const call = (await stepsOf(run.id)).find(s => s.node_id === 'call')!
      expect(call.output.wouldSend).toMatchObject({
        channel: 'voice',
        agent: agentId,
        context: { business_name: SRI, google_rating: 4.6, review_count: 312, years_running: 12, source: 'google_maps', city: 'Madurai' },
        language: '{{input.language}}' === call.output.wouldSend.language ? undefined : 'en',
      })
      expect(String(call.output.wouldSend.instruction)).toContain('4.6')
      expect(h.placeCall).not.toHaveBeenCalledWith(expect.objectContaining({ to: phone }))

      // Simulate: the call was answered.
      expect(await engine.advanceRun(run.id, { port: 'out', output: { status: 'answered', simulated: true } }, 'call')).toBeTruthy()
      expect(await runOf(run.id)).toMatchObject({ status: 'completed', outcome: 'call_answered' })
    })

    it('(c) no tenant, owner or owners SQL ran so far', () => {
      expect(h.sql.length, 'the spy saw the engine work').toBeGreaterThan(20)
      expect(h.sql.filter(s => TENANT_SQL.test(s))).toEqual([])
    })

    it('(d) a dry test leaves a pre-existing lead with the same phone as it was', async () => {
      const phone = nextPhone()
      await recipient.upsertRecipient(phone, { display: { business_name: 'Old Bakery', name: 'Asha', category: 'Bakery', city: 'Chennai', language: 'ta' }, overwrite: true })
      await q(`UPDATE outreach_contacts SET status = 'interested' WHERE program = $1 AND phone = $2`, [PROGRAM, phone])
      const before = await contactOf(phone)
      const wf = await publish('dry keeps lead', callGraph())
      await test(wf.id, [row(phone, { category: 'Sweet shop', city: 'Madurai', language: 'en', owner_name: 'Ramesh' })], { dry: true })
      const after = await contactOf(phone)
      for (const col of ['business_name', 'owner_name', 'category', 'city', 'language', 'status', 'extra', 'consent_whatsapp_at', 'opted_out_at']) expect(after[col], col).toEqual(before[col])
      expect(after).toMatchObject({ business_name: 'Old Bakery', owner_name: 'Asha', category: 'Bakery', city: 'Chennai', language: 'ta', status: 'interested' })
    })

    it('(d) a dry test fills only the blanks of an existing row', async () => {
      const phone = nextPhone()
      await recipient.upsertRecipient(phone, { display: { business_name: 'Kept Name' } })
      const wf = await publish('dry fills blanks', callGraph())
      await test(wf.id, [row(phone)], { dry: true })
      expect(await contactOf(phone)).toMatchObject({ business_name: 'Kept Name', category: 'Sweet shop', city: 'Madurai', language: 'en' })
    })

    it('(e) a non-dry test to a number that is not a test number is a 400 with the row named, and writes nothing', async () => {
      const phone = nextPhone()
      const err = await rejection(test(wfId, [row(phone)]))
      expect(err).toBeTruthy()
      expect(err!.status).toBe(400)
      expect(err!.message).toMatch(/^Row 1: /)
      expect(err!.rows![0]).toMatchObject({ row: 0 })
      expect(err!.rows![0].error).toMatch(/not a test number/)
      expect(await contactOf(phone), 'validation creates no contact').toBeUndefined()
      expect((await q(`SELECT count(*)::int AS n FROM workflow_executions WHERE workflow_id = $1`, [wfId])).rows[0].n).toBe(0)
    })

    it('(e) a missing required field is a 400 naming it', async () => {
      const phone = await testNumber(nextPhone())
      const err = await rejection(test(wfId, [row(phone, { business_name: '' })], { dry: true }))
      expect(err!.status).toBe(400)
      expect(err!.missing).toEqual(['business_name'])
    })

    it('(f) a non-dry test to a test number stores the call context; the voice prompt carries it; answered and ended resume the run', async () => {
      freeze(istAt(12))
      const wf = await publish('real call', callGraph())
      const phone = await testNumber(nextPhone())
      const exec = await test(wf.id, [row(phone)])
      const run = await firstRun(exec.id)
      expect(run.is_dry).toBe(false)
      expect(run.status, `run error ${run.error}`).toBe('waiting')

      const contact = await contactOf(phone)
      const job = (await q(`SELECT * FROM outreach_jobs WHERE contact_id = $1 ORDER BY created_at DESC LIMIT 1`, [contact.id])).rows[0]
      expect(job, 'the call node made a job for the typed phone').toBeTruthy()
      expect(job.context.facts).toMatchObject({ business_name: SRI, google_rating: 4.6, review_count: 312, years_running: 12, source: 'google_maps', city: 'Madurai' })
      expect(job.context.instruction).toContain('Google rating is 4.6')
      expect(job.context.language).toBe('en')
      expect(h.placeCall).toHaveBeenCalledWith(expect.objectContaining({ callId: expect.any(String) }))

      const callId = (await q(`SELECT id FROM outreach_calls WHERE contact_id = $1 ORDER BY created_at DESC LIMIT 1`, [contact.id])).rows[0].id as string
      const session = (await runtime.buildVoiceSession(callId))!
      for (const s of [SRI, '4.6', '312', '12', 'google_maps', 'Google rating is 4.6']) expect(session.systemPrompt, s).toContain(s)

      await callEvents.handleCallEvent(callId, { type: 'ringing', data: { provider: 'exotel', providerCallId: 'p-typed' } })
      await callEvents.handleCallEvent(callId, { type: 'answered' })
      await callEvents.handleCallEvent(callId, { type: 'ended', data: { durationS: 45 } })
      // call.ended reaches the engine fire-and-forget.
      await vi.waitFor(async () => expect(await runOf(run.id)).toMatchObject({ status: 'completed', outcome: 'call_answered' }), { timeout: 15_000, interval: 100 })
      expect((await stepsOf(run.id)).filter(s => s.node_id === 'call').map(s => [s.status, s.port])).toEqual([['waiting', null], ['ok', 'out']])
    }, 60_000)

    it('(g) a second test on the same number cancels the first with replaced_by_new_test', async () => {
      const wf = await publish('replace', callGraph())
      const phone = nextPhone()
      const first = await firstRun((await test(wf.id, [row(phone)], { dry: true })).id)
      expect(first.status).toBe('waiting')
      const second = await firstRun((await test(wf.id, [row(phone)], { dry: true })).id)
      expect(second.status).toBe('waiting')
      expect(await runOf(first.id)).toMatchObject({ status: 'cancelled', outcome: 'replaced_by_new_test' })
      expect(second.id).not.toBe(first.id)
      expect((await q(`SELECT count(*)::int AS n FROM workflow_runs WHERE workflow_id = $1 AND status IN ('running', 'waiting')`, [wf.id])).rows[0].n).toBe(1)
    })

    it('(h) a production execution of 3 typed rows starts 3 runs, and a second tick starts no more', async () => {
      const wf = await publish('production rows', startOnlyGraph())
      const phones = [nextPhone(), nextPhone(), nextPhone()]
      const exec = await executions.createExecution({ workflowId: wf.id, mode: 'production', source: { kind: 'rows', rows: phones.map((p, i) => row(p, { business_name: `Typed ${i}` })) } }, actor)
      expect(exec).toMatchObject({ total: 3, status: 'scheduled' })
      expect(await runsOf(exec.id)).toHaveLength(0)
      await executions.startDueExecutions(new Date())
      expect(await runsOf(exec.id)).toHaveLength(3)
      await executions.startDueExecutions(new Date())
      const runs = await runsOf(exec.id)
      expect(runs).toHaveLength(3)
      expect(runs.every(r => !r.is_test && !r.is_dry)).toBe(true)
      expect(runs.map(r => r.context.trigger.data.business_name).sort()).toEqual(['Typed 0', 'Typed 1', 'Typed 2'])
      expect((await executions.getExecution(exec.id))!.execution).toMatchObject({ total: 3, started: 3 })
    }, 60_000)

    it('(h) a list execution with a column mapping starts 3 runs, and a second tick starts no more', async () => {
      const wf = await publish('production list', startOnlyGraph())
      const list = (await q(`INSERT INTO outreach_lists (program, name, source) VALUES ($1, $2, 'upload') RETURNING id`, [PROGRAM, `typed list ${suffix}`])).rows[0].id as string
      made.lists.push(list)
      const phones = [nextPhone(), nextPhone(), nextPhone()]
      for (const [i, p] of phones.entries()) {
        await q(`INSERT INTO outreach_contacts (list_id, program, phone, category, source, extra) VALUES ($1, $2, $3, 'Sweet shop', 'google_maps', $4)`, [list, PROGRAM, p, JSON.stringify({ shop: `Mapped ${i}` })])
      }
      // The list has no business_name column: the workflow's input comes from the `shop` field of each row.
      const exec = await executions.createExecution({ workflowId: wf.id, mode: 'production', source: { kind: 'list', listId: list, mapping: { business_name: 'shop' } } }, actor)
      expect(exec.total).toBe(3)
      await executions.startDueExecutions(new Date())
      expect(await runsOf(exec.id)).toHaveLength(3)
      await executions.startDueExecutions(new Date())
      const runs = await runsOf(exec.id)
      expect(runs).toHaveLength(3)
      expect(runs.map(r => r.context.trigger.data.business_name).sort()).toEqual(['Mapped 0', 'Mapped 1', 'Mapped 2'])
      expect(runs.every(r => typeof r.context.trigger.data.phone === 'string' && r.context.trigger.data.phone.startsWith('+91'))).toBe(true)
    }, 60_000)

    it('(i) an opted-out number is refused in production; a test number that opted out is still tested', async () => {
      const wf = await publish('guards optout', callGraph())
      const phone = nextPhone()
      await recipient.upsertRecipient(phone)
      await q(`UPDATE outreach_contacts SET opted_out_at = now(), status = 'opted_out' WHERE program = $1 AND phone = $2`, [PROGRAM, phone])
      expect(await recipient.recipientRefusal(phone)).toBe('opted_out')
      const err = await rejection(executions.createExecution({ workflowId: wf.id, mode: 'production', source: { kind: 'rows', rows: [row(phone)] } }, actor))
      expect(err!.status).toBe(400)
      expect(err!.rows![0].error).toMatch(/opted out or suppressed/i)

      const tester = await testNumber(nextPhone())
      await recipient.upsertRecipient(tester)
      await q(`UPDATE outreach_contacts SET opted_out_at = now(), status = 'opted_out' WHERE program = $1 AND phone = $2`, [PROGRAM, tester])
      expect((await firstRun((await test(wf.id, [row(tester)], { dry: true })).id)).status).toBe('waiting')
    })

    it('(i) a number on the suppression list is refused in production; a suppressed test number is still tested', async () => {
      const wf = await publish('guards suppressed', callGraph())
      const phone = nextPhone()
      await q(`INSERT INTO outreach_suppressions (phone, reason, source) VALUES ($1, 'test', 'typed-e2e') ON CONFLICT DO NOTHING`, [phone])
      expect(await recipient.recipientRefusal(phone)).toBe('suppressed')
      const err = await rejection(executions.createExecution({ workflowId: wf.id, mode: 'production', source: { kind: 'rows', rows: [row(phone)] } }, actor))
      expect(err!.status).toBe(400)
      expect(err!.rows![0].error).toMatch(/opted out or suppressed/i)
      expect(await contactOf(phone), 'nothing was written for a refused number').toBeUndefined()

      const tester = await testNumber(nextPhone())
      await q(`INSERT INTO outreach_suppressions (phone, reason, source) VALUES ($1, 'test', 'typed-e2e') ON CONFLICT DO NOTHING`, [tester])
      expect((await firstRun((await test(wf.id, [row(tester)], { dry: true })).id)).status).toBe('waiting')
    })

    it('(i) a test number is called even outside the calling window', async () => {
      freeze(istAt(22))
      const wf = await publish('guards window', callGraph())
      const phone = await testNumber(nextPhone())
      const dialled = h.placeCall.mock.calls.length
      const run = await firstRun((await test(wf.id, [row(phone)])).id)
      expect(run.status, `run error ${run.error}`).toBe('waiting')
      const contact = await contactOf(phone)
      expect((await q(`SELECT count(*)::int AS n FROM outreach_calls WHERE contact_id = $1`, [contact.id])).rows[0].n).toBe(1)
      expect(h.placeCall.mock.calls.length).toBe(dialled + 1)
    }, 60_000)

    it('(j) a draft test on an unpublished workflow runs a negative-version snapshot, and publishing still numbers from 1', async () => {
      const wf = await draft('unpublished', callGraph())
      expect(await rejection(test(wf.id, [row(nextPhone())], { dry: true }))).toMatchObject({ status: 409 })
      const phone = nextPhone()
      const exec = await test(wf.id, [row(phone)], { dry: true, draft: true })
      expect(exec.version).toBeLessThan(0)
      const run = await firstRun(exec.id)
      expect(run.status).toBe('waiting')
      const versions = (await q(`SELECT id, version FROM workflow_versions WHERE workflow_id = $1`, [wf.id])).rows
      expect(versions.map(v => Number(v.version))).toEqual([-1])
      expect(run.version_id).toBe(versions[0].id)
      // The snapshot is a test artefact: the UI's version list and the publish numbering ignore it, and it can still be loaded by id.
      expect((await store.getWorkflow(wf.id))!.versions).toEqual([])
      expect((await store.getVersion(versions[0].id))!.version).toBe(-1)
      const published = await store.publishWorkflow(wf.id, actor)
      expect(published.version.version).toBe(1)
      expect((await store.getWorkflow(wf.id))!.versions.map(v => v.version)).toEqual([1])
      const again = await test(wf.id, [row(nextPhone())], { dry: true, draft: true })
      expect(again.version).toBe(-2)
    }, 60_000)

    it('(c) still no tenant, owner or owners SQL after every case above', () => {
      expect(h.sql.filter(s => TENANT_SQL.test(s))).toEqual([])
    })
  })
})
