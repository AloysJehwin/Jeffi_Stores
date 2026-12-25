// @vitest-environment node
//
// DB-backed (jeffi_test): a call workflow built from the decomposed nodes (call.place + agent.voice + voice.stt + voice.tts)
// runs from the trigger to its End against the fake voice-service (workflows/simulate). The fake takes the real dial request,
// fetches the real session, plays a script through the real tools route and posts the real call events, so the engine, the
// session builder, the tools route and the events handler are the ones a live call reaches. Only the voice client is swapped.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../packages/store-core/integration-tests/db/harness'
import { FakeVoiceService, until } from '@controller/lib/outreach/workflows/simulate'

const h = vi.hoisted(() => ({ sim: null as null | import('@controller/lib/outreach/workflows/simulate').FakeVoiceService }))

vi.mock('@controller/lib/outreach/voice-client', async orig => ({
  ...(await orig<typeof import('@controller/lib/outreach/voice-client')>()),
  placeCall: (i: never) => h.sim!.placeCall(i),
  hangupCall: (id: string) => h.sim!.hangupCall(id),
  injectToolResult: (id: string, r: never) => h.sim!.injectToolResult(id, r),
}))

const PROGRAM = 'showcase-offer'

describe.skipIf(!API_DB_ENABLED)('call workflow against the fake voice-service', () => {
  let pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }
  let store: typeof import('@controller/lib/outreach/workflows/store')
  let executions: typeof import('@controller/lib/outreach/workflows/executions')
  let engine: typeof import('@controller/lib/outreach/workflows/engine')
  let recipient: typeof import('@controller/lib/outreach/workflows/recipient')
  const suffix = crypto.randomBytes(3).toString('hex')
  const base = 9_700_000_000 + (parseInt(suffix, 16) % 1_000_000) * 100
  let phoneIdx = 0
  const actor = { id: null as string | null, label: `wf-call-sim-${suffix}` }
  const made = { workflows: [] as string[], phones: [] as string[], skills: [] as string[] }
  let skillId = ''
  let programBefore: { enabled: boolean; daily_cap: number; concurrency: number; test_numbers: string[] } | null = null
  let voiceConfigBefore: { value: unknown } | null | undefined
  const position = { x: 0, y: 0 }
  const q = (sql: string, params?: unknown[]) => pool.query(sql, params)

  // Retired call nodes: publishing upgrades them to a Phone Call and a Switch on how the call went (call_result).
  const graph = (callSettings: Record<string, unknown> = {}) => ({
    nodes: [
      { id: 't', type: 'trigger.manual', config: { subject: 'phone', inputs: [{ name: 'phone', label: 'Phone', type: 'phone', required: true }] }, position },
      { id: 'call', type: 'call.place', config: { to: '{{input.phone}}', timeoutMinutes: 30 }, settings: callSettings, position },
      { id: 'agent', type: 'agent.voice', config: { skillId, greeting: 'Hello from the simulator.' }, position },
      { id: 'mark', type: 'tool.markOutcome', config: {}, position },
      { id: 'stt', type: 'voice.stt', config: {}, position },
      { id: 'tts', type: 'voice.tts', config: {}, position },
      { id: 'e_answered', type: 'end', config: { outcome: 'port:answered' }, position },
      { id: 'e_no_answer', type: 'end', config: { outcome: 'port:no_answer' }, position },
      { id: 'e_failed', type: 'end', config: { outcome: 'port:failed' }, position },
    ],
    edges: [
      { id: 'x0', from: 't', fromPort: 'out', to: 'call' },
      { id: 'a0', from: 'agent', fromPort: 'agent', to: 'call', kind: 'agent' },
      { id: 's0', from: 'stt', fromPort: 'stt', to: 'call', kind: 'stt' },
      { id: 's1', from: 'tts', fromPort: 'tts', to: 'call', kind: 'tts' },
      { id: 'm0', from: 'mark', fromPort: 'tool', to: 'agent', kind: 'tool' },
      { id: 'o1', from: 'call', fromPort: 'answered', to: 'e_answered' },
      { id: 'o2', from: 'call', fromPort: 'no_answer', to: 'e_no_answer' },
      { id: 'o3', from: 'call', fromPort: 'failed', to: 'e_failed' },
    ],
  })

  // ageHolds backdates the call's hold, for holds that only give up after minutes (the engine reads the real clock).
  async function runCall(sim: FakeVoiceService, opts: { callSettings?: Record<string, unknown>; ageHolds?: boolean } = {}) {
    h.sim = sim
    const phone = `+91${base + ++phoneIdx}`
    made.phones.push(phone)
    const c = await recipient.upsertRecipient(phone, { display: { business_name: `Sim ${phone.slice(-4)}` }, overwrite: true })
    await q(`UPDATE outreach_contacts SET consent_whatsapp_at = now(), wa_window_expires_at = now() + interval '20 hours' WHERE id = $1`, [c.id])
    await q(`UPDATE outreach_program_state SET test_numbers = array_append(test_numbers, $2) WHERE program = $1`, [PROGRAM, phone])
    const wf = await store.createWorkflow({ name: `wfsim ${suffix} ${made.workflows.length}` }, actor)
    made.workflows.push(wf.id)
    await store.updateDraft(wf.id, { graph: graph(opts.callSettings) }, actor)
    await store.publishWorkflow(wf.id, actor)
    const exec = await executions.createExecution({ workflowId: wf.id, mode: 'test', source: { kind: 'rows', rows: [{ phone }] } }, actor)
    const runId = (await q(`SELECT id FROM workflow_runs WHERE execution_id = $1`, [exec.id])).rows[0].id as string
    await sim.settle()
    const run = await until(async () => {
      if (opts.ageHolds) {
        await q(`UPDATE workflow_runs SET context = jsonb_set(context, '{nodes,call,blockedSince}', to_jsonb($2::text)) WHERE id = $1 AND context->'nodes'->'call' ? 'blockedSince'`, [runId, new Date(Date.now() - 10 * 60_000).toISOString()])
      }
      await q(`UPDATE workflow_runs SET wake_at = now() - interval '1 minute', lease_until = NULL WHERE id = $1 AND status = 'waiting'`, [runId])
      await engine.runDueWorkflows(new Date())
      const r = (await q(`SELECT * FROM workflow_runs WHERE id = $1`, [runId])).rows[0]
      return r.status === 'waiting' || r.status === 'running' ? null : r
    }, 'the run to finish')
    // The path taken: a call's waiting and held rows sit before the row that took its exit.
    const steps = (await q(`SELECT node_id, status, port FROM workflow_steps WHERE run_id = $1 AND status NOT IN ('waiting', 'blocked') ORDER BY id`, [runId])).rows
    return { run, steps, contactId: c.id as string }
  }

  beforeAll(async () => {
    const url = requireTestDb()
    process.env.CONTROL_PLANE_DATABASE_URL = url
    process.env.OUTREACH_TEST_MODE = '1'
    process.env.VOICE_SERVICE_URL = 'http://voice.invalid:8080'
    pool = (await import('@controller/lib/outreach/db')).outreachPool()
    store = await import('@controller/lib/outreach/workflows/store')
    executions = await import('@controller/lib/outreach/workflows/executions')
    engine = await import('@controller/lib/outreach/workflows/engine')
    recipient = await import('@controller/lib/outreach/workflows/recipient')
    const skills = await import('@controller/lib/outreach/agent/skill/store')
    const builtin = await import('@controller/lib/outreach/agent/skill/builtin')
    const ps = await (await import('@controller/lib/outreach/program-state')).getProgramState(PROGRAM)
    programBefore = { enabled: ps.enabled, daily_cap: ps.daily_cap, concurrency: ps.concurrency, test_numbers: ps.test_numbers ?? [] }
    await q(`UPDATE outreach_program_state SET enabled = true, daily_cap = 100000, concurrency = 100000 WHERE program = $1`, [PROGRAM])
    // A fresh test DB has no caller id, and voice-service refuses a dial without one.
    voiceConfigBefore = (await q(`SELECT value FROM platform_provider_settings WHERE tenant_id IS NULL AND key = 'voice_config'`)).rows[0] ?? null
    const exotel = { ...((voiceConfigBefore?.value as { exotel?: object } | undefined)?.exotel ?? {}), callerId: '+911401234567' }
    await q(
      `INSERT INTO platform_provider_settings (tenant_id, key, value) VALUES (NULL, 'voice_config', $1::jsonb)
       ON CONFLICT (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify({ ...((voiceConfigBefore?.value as object) ?? {}), exotel })]
    )
    const src = builtin.BUILTIN_SKILLS.find(b => b.slug === 'showcase-offer')!
    const created = await skills.createSkill({ tenantId: null, program: PROGRAM, content: src.content.replace('name: showcase-offer', `name: wfsim-${suffix}`), actor })
    made.skills.push(created.skill.id)
    skillId = created.skill.id
  }, 60_000)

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
    await quiet(q(`DELETE FROM outreach_contacts WHERE phone = ANY($1::text[])`, [made.phones]))
    await quiet(q(`DELETE FROM outreach_skills WHERE id = ANY($1::uuid[])`, [made.skills]))
    if (voiceConfigBefore === null) await quiet(q(`DELETE FROM platform_provider_settings WHERE tenant_id IS NULL AND key = 'voice_config'`))
    else if (voiceConfigBefore) await quiet(q(`UPDATE platform_provider_settings SET value = $1::jsonb WHERE tenant_id IS NULL AND key = 'voice_config'`, [JSON.stringify(voiceConfigBefore.value)]))
    if (programBefore) await quiet(q(`UPDATE outreach_program_state SET enabled = $2, daily_cap = $3, concurrency = $4, test_numbers = $5 WHERE program = $1`, [PROGRAM, programBefore.enabled, programBefore.daily_cap, programBefore.concurrency, programBefore.test_numbers]))
  })

  it('an answered call with a recorded outcome takes the answered exit and the session is valid', async () => {
    const sim = new FakeVoiceService({ scripts: [{ turns: [{ caller: 'Hello?' }, { caller: 'Tell me more.', say: 'Sure.' }], outcome: 'not_interested' }], autoStartMs: null })
    const { run, steps } = await runCall(sim)
    const [call] = sim.all()
    expect(call.problems, call.problems.join('\n')).toEqual([])
    expect(call.endedWith).toBe('ended')
    // The typed greeting, and the recording notice it left out.
    expect(call.session?.greeting).toBe('Hello from the simulator. This call may be recorded so we get your details right.')
    expect(run.status).toBe('completed')
    expect(steps.map(s => s.node_id)).toEqual(['t', 'call', 'call_result', 'e_answered'])
  })

  it('a call nobody picks up takes the no_answer exit', async () => {
    const sim = new FakeVoiceService({ scripts: [{ ring: 'no_answer' }], autoStartMs: null })
    const { steps } = await runCall(sim)
    expect(sim.all()[0].events).toContain('no_answer')
    expect(steps.map(s => s.node_id)).toEqual(['t', 'call', 'call_result', 'e_no_answer'])
  })

  it('a provider that refuses the dial takes the failed exit', async () => {
    const sim = new FakeVoiceService({ refuse: { status: 503, missing: ['VOICE_PROVIDER'] }, autoStartMs: null })
    const { steps } = await runCall(sim, { callSettings: { maxBlockedMinutes: 1 }, ageHolds: true })
    expect(steps.map(s => s.node_id)).toEqual(['t', 'call', 'call_result', 'e_failed'])
  })
})
