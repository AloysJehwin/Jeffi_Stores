// @vitest-environment node
//
// DB-backed (jeffi_test): the showcase-call template from its trigger to the preview link, with a caller who corrects the
// inputs. The test row says a Madurai sweet shop; on the call the owner says refurbished phones in Whitefield, Bangalore.
// What the caller said must win everywhere after the call: the lead's columns and provenance, the facts step, the site,
// the photo search and the WhatsApp link (infra/docs/plans/WORKFLOW_GENERIC_INPUTS.md "Which value wins"). A second lead's
// address and hours come with it: they are on the site without being asked for, and a price question goes to the team
// while the call goes on. A third changes their mind over the goodbye, after the outcome was set. The fake voice-service
// plays the calls through the real session builder, tools route and events handler; the AI design run and the picture
// providers are mocked; WhatsApp stays in capture mode.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { FakeVoiceService, until, type CallScript } from '@controller/lib/outreach/workflows/simulate'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const h = vi.hoisted(() => ({
  sim: null as null | import('@controller/lib/outreach/workflows/simulate').FakeVoiceService,
  /** What the picture providers were asked for: the stock searches, and the prompts of the pictures to make. */
  searched: [] as string[],
  prompts: [] as string[],
}))

vi.mock('@controller/lib/outreach/voice-client', async orig => ({
  ...(await orig<typeof import('@controller/lib/outreach/voice-client')>()),
  placeCall: (i: never) => h.sim!.placeCall(i),
  hangupCall: (id: string) => h.sim!.hangupCall(id),
  injectToolResult: (id: string, r: never) => h.sim!.injectToolResult(id, r),
}))
vi.mock('@controller/lib/outreach/build/run', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/build/run')>()), startRun: vi.fn() }))
vi.mock('@/lib/shared/ai-client', async orig => ({ ...(await orig<typeof import('@/lib/shared/ai-client')>()), aiChat: async () => ({ content: 'ok' }) }))
vi.mock('@/lib/ai/stock', async orig => ({
  ...(await orig<typeof import('@/lib/ai/stock')>()),
  // Stock has a photo for the first place only; the others are made.
  stockPicture: async (r: { queries: string[]; shape: string }) => {
    h.searched.push(...r.queries)
    return r.shape === 'hero' ? { url: 'https://img.invalid/hero.jpg', width: 1600, height: 900, alt: 'Shop', credit: { name: 'P', source: 'pexels' } } : null
  },
  pictureFor: async (r: { ai?: { prompt: string } | null }) => (r.ai && h.prompts.push(r.ai.prompt), null),
}))

const PROGRAM = 'showcase-offer'
const position = { x: 0, y: 0 }
const end = (id: string, outcome: string) => ({ id, type: 'end', config: { outcome }, position })
const CALL_EXITS = ['callback', 'not_interested', 'wrong_number', 'no_consent', 'no_answer', 'busy', 'voicemail', 'timeout', 'ended', 'failed']

describe.skipIf(!API_DB_ENABLED)('Showcase call: what the caller says beats the run inputs (real DB, fake voice)', () => {
  let pool: { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> }
  let store: typeof import('@controller/lib/outreach/workflows/store')
  let executions: typeof import('@controller/lib/outreach/workflows/executions')
  let engine: typeof import('@controller/lib/outreach/workflows/engine')
  let whatsapp: typeof import('@controller/lib/outreach/whatsapp')
  const suffix = crypto.randomBytes(3).toString('hex')
  const [phone, phone2, phone3] = [7, 8, 9].map(n => `+91${9_500_000_000 + (parseInt(suffix, 16) % 1_000_000) * 100 + n}`)
  const actor = { id: null as string | null, label: `wf-facts-e2e-${suffix}` }
  const made = { workflows: [] as string[], skills: [] as string[] }
  let agentId = ''
  let workflowId = ''
  const sites: string[] = []
  const contactIds: string[] = []
  let programBefore: { enabled: boolean; daily_cap: number; concurrency: number; test_numbers: string[] } | null = null
  let voiceConfigBefore: { value: unknown } | null | undefined
  const q = (sql: string, params?: unknown[]) => pool.query(sql, params)

  /** The template's trigger, first call (agent, tools, speech), its result Switch, the link and the site steps up to the preview; every other exit ends. */
  function cut(): WorkflowGraph {
    const full = getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: agentId })
    const keep = new Set(['start', 'call', 'call_result', 'link_now', 'site_facts', 'site_copy', 'site_pictures', 'preview'])
    const subs = full.edges.filter(e => e.kind && e.kind !== 'main' && (e.to === 'call' || full.edges.some(a => a.kind === 'agent' && a.to === 'call' && a.from === e.to)))
    const subIds = new Set(subs.map(e => e.from))
    const nodes = full.nodes
      .filter(n => keep.has(n.id) || subIds.has(n.id))
      .map(n => (n.id === 'call' ? { ...n, config: { ...n.config, callbackWorkflowId: undefined } } : n))
    const main = (id: string, from: string, fromPort: string, to: string) => ({ id, from, fromPort, to })
    return {
      nodes: [...nodes, end('e_sent', 'preview_sent'), end('e_unsent', 'preview_not_sent'), end('e_build', 'build_failed'), end('e_other', 'other')],
      edges: [
        ...subs,
        main('m0', 'start', 'out', 'call'),
        main('m1', 'call', 'out', 'call_result'),
        main('m2', 'call_result', 'interested', 'link_now'),
        main('m2a', 'link_now', 'out', 'site_facts'),
        main('m2e', 'link_now', 'error', 'site_facts'),
        main('m2b', 'call_result', 'published', 'site_facts'),
        ...CALL_EXITS.map((p, i) => main(`x${i}`, 'call_result', p, 'e_other')),
        main('m3', 'site_facts', 'out', 'site_copy'),
        main('m4', 'site_copy', 'out', 'site_pictures'),
        main('m5', 'site_pictures', 'out', 'preview'),
        main('m6', 'preview', 'out', 'e_sent'),
        main('m7', 'preview', 'error', 'e_unsent'),
        ...['site_facts', 'site_copy', 'site_pictures'].map((n, i) => main(`f${i}`, n, 'error', 'e_build')),
      ],
    } as WorkflowGraph
  }

  const corrected: CallScript = {
    turns: [
      { caller: 'Hello, who is this?' },
      { caller: 'Yes, that is fine, you can send it on WhatsApp.', tools: [{ tool: 'recordConsent', args: { whatsapp: true, recording_ack: true, quote: 'Yes, that is fine, you can send it on WhatsApp.' } }] },
      {
        caller: 'No, we are not a sweet shop. We sell refurbished phones and accessories, and the shop is in Whitefield, Bangalore.',
        tools: [{ tool: 'addDetails', args: { what_they_do: 'Refurbished phones and accessories', city: 'Whitefield, Bangalore' } }],
      },
      { caller: 'Yes, Apple Store is right. Please make the preview.', tools: [{ tool: 'startPreview', args: { business_name: 'Apple Store' } }], say: 'The link will come on WhatsApp.' },
    ],
  }

  const asked = 'What does the website cost after the free trial?'
  const priced: CallScript = {
    turns: [
      { caller: 'Hello?' },
      { caller: 'Yes, that is us. Yes, send it on WhatsApp.', tools: [{ tool: 'startPreview', args: { business_name: 'Sri Ganesh Sweets', whatsapp_consent: true, consent_quote: 'Yes, send it on WhatsApp.' } }], say: 'It is on your WhatsApp now.' },
      { caller: 'And what does it cost later?', tools: [{ tool: 'askTeam', args: { question: asked, their_words: 'And what does it cost later?' } }], say: 'Our team will check and get back to you. Shall we show this number on the website?' },
      { caller: 'Yes, this number is fine.', tools: [{ tool: 'addDetails', args: { use_called_number: true } }], say: 'Done, thank you.' },
    ],
  }

  const changedMind: CallScript = {
    turns: [
      { caller: 'Hello?' },
      { caller: 'I am busy now, call me tomorrow.', tools: [{ tool: 'setOutcome', args: { outcome: 'callback' } }] },
      {
        overGoodbye: true,
        caller: 'Wait, just send it now. Yes, send it on WhatsApp.',
        tools: [{ tool: 'startPreview', args: { business_name: 'Meena Tailoring', whatsapp_consent: true, consent_quote: 'Yes, send it on WhatsApp.' } }],
        say: 'It is on your WhatsApp now.',
      },
      { caller: 'Got it, that is all.', tools: [{ tool: 'setOutcome', args: { outcome: 'interested' } }] },
    ],
  }

  /** One lead through the workflow: its call is played, then every step up to the end of the run. */
  async function play(row: Record<string, unknown>, script: CallScript) {
    const sim = new FakeVoiceService({ scripts: [script], autoStartMs: null })
    h.sim = sim
    h.searched.length = 0
    h.prompts.length = 0
    const exec = await executions.createExecution({ workflowId, mode: 'test', source: { kind: 'rows', rows: [row] } }, actor)
    const runId = (await q(`SELECT id FROM workflow_runs WHERE execution_id = $1`, [exec.id])).rows[0].id as string
    await sim.settle()
    const run = await until(async () => {
      await q(`UPDATE workflow_runs SET wake_at = now() - interval '1 minute', lease_until = NULL WHERE id = $1 AND status = 'waiting'`, [runId])
      await engine.runDueWorkflows(new Date())
      const r = (await q(`SELECT * FROM workflow_runs WHERE id = $1`, [runId])).rows[0]
      return r.status === 'waiting' || r.status === 'running' ? null : r
    }, 'the run to finish', 60_000)
    const steps = (await q(`SELECT node_id, status, port, output FROM workflow_steps WHERE run_id = $1 AND status NOT IN ('waiting', 'blocked') ORDER BY id`, [runId])).rows
    const contact = (await q(`SELECT * FROM outreach_contacts WHERE program = $1 AND phone = $2`, [PROGRAM, `+91${row.phone}`])).rows[0]
    const site = (await q(`SELECT id, business, content->'pictures' AS pictures FROM showcase_sites WHERE id = $1`, [contact.showcase_site_id])).rows[0]
    const call = sim.all()[0]
    sites.push(site.id)
    contactIds.push(contact.id)
    return { call, run, steps: steps as { node_id: string; port: string; output: Record<string, any> }[], contact, site }
  }

  /** The preview links that went out on WhatsApp (captured). */
  const previewsTo = async (contactId: string, since: Date) => (await whatsapp.readCapturedWhatsApp({ contactId, since })).filter(m => m.slug === 'outreach/preview_ready')

  beforeAll(async () => {
    const url = requireTestDb()
    const cpUrl = process.env.CONTROL_PLANE_DATABASE_URL
    if (cpUrl && new URL(cpUrl).pathname.replace(/^\//, '') !== 'jeffi_test') throw new Error('CONTROL_PLANE_DATABASE_URL must be jeffi_test for this test')
    process.env.CONTROL_PLANE_DATABASE_URL = url
    process.env.OUTREACH_TEST_MODE = '1'
    process.env.VOICE_SERVICE_URL = 'http://voice.invalid:8080'
    pool = (await import('@controller/lib/outreach/db')).outreachPool()
    store = await import('@controller/lib/outreach/workflows/store')
    executions = await import('@controller/lib/outreach/workflows/executions')
    engine = await import('@controller/lib/outreach/workflows/engine')
    whatsapp = await import('@controller/lib/outreach/whatsapp')
    const skills = await import('@controller/lib/outreach/agent/skill/store')
    const builtin = await import('@controller/lib/outreach/agent/skill/builtin')

    const ps = await (await import('@controller/lib/outreach/program-state')).getProgramState(PROGRAM)
    programBefore = { enabled: ps.enabled, daily_cap: ps.daily_cap, concurrency: ps.concurrency, test_numbers: ps.test_numbers ?? [] }
    await q(`UPDATE outreach_program_state SET enabled = true, daily_cap = 100000, concurrency = 100000, test_numbers = test_numbers || $2::text[] WHERE program = $1`, [PROGRAM, [phone, phone2, phone3]])
    // A fresh test DB has no caller id, and voice-service refuses a dial without one.
    voiceConfigBefore = (await q(`SELECT value FROM platform_provider_settings WHERE tenant_id IS NULL AND key = 'voice_config'`)).rows[0] ?? null
    const exotel = { ...((voiceConfigBefore?.value as { exotel?: object } | undefined)?.exotel ?? {}), callerId: '+911401234567' }
    await q(
      `INSERT INTO platform_provider_settings (tenant_id, key, value) VALUES (NULL, 'voice_config', $1::jsonb)
       ON CONFLICT (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), key) DO UPDATE SET value = EXCLUDED.value`,
      [JSON.stringify({ ...((voiceConfigBefore?.value as object) ?? {}), exotel })]
    )
    const src = builtin.BUILTIN_SKILLS.find(b => b.slug === 'showcase-offer')!
    const created = await skills.createSkill({ tenantId: null, program: PROGRAM, content: src.content.replace('name: showcase-offer', `name: wffacts-${suffix}`), actor })
    made.skills.push(created.skill.id)
    agentId = created.skill.id
    workflowId = (await store.createWorkflow({ name: `wffacts ${suffix}` }, actor)).id
    made.workflows.push(workflowId)
    await store.updateDraft(workflowId, { graph: cut() }, actor)
    await store.publishWorkflow(workflowId, actor)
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
    await quiet(q(`DELETE FROM showcase_preview_tokens WHERE site_id = ANY($1::uuid[])`, [sites]))
    await quiet(q(`DELETE FROM site_studio_sessions WHERE site_id = ANY($1::uuid[])`, [sites]))
    await quiet(q(`DELETE FROM admin_notifications WHERE link = ANY($1::text[])`, [contactIds.map(id => `/workflows/contacts/${id}`)]))
    await quiet(q(`DELETE FROM outreach_contacts WHERE phone = ANY($1::text[])`, [[phone, phone2, phone3]]))
    await quiet(q(`DELETE FROM showcase_sites WHERE id = ANY($1::uuid[])`, [sites]))
    await quiet(q(`DELETE FROM outreach_skills WHERE id = ANY($1::uuid[])`, [made.skills]))
    if (voiceConfigBefore === null) await quiet(q(`DELETE FROM platform_provider_settings WHERE tenant_id IS NULL AND key = 'voice_config'`))
    else if (voiceConfigBefore) await quiet(q(`UPDATE platform_provider_settings SET value = $1::jsonb WHERE tenant_id IS NULL AND key = 'voice_config'`, [JSON.stringify(voiceConfigBefore.value)]))
    if (programBefore) await quiet(q(`UPDATE outreach_program_state SET enabled = $2, daily_cap = $3, concurrency = $4, test_numbers = $5::text[] WHERE program = $1`, [PROGRAM, programBefore.enabled, programBefore.daily_cap, programBefore.concurrency, programBefore.test_numbers]))
  }, 60_000)

  it('builds and sends the preview for refurbished phones in Whitefield, not a Madurai sweet shop', async () => {
    const since = new Date(Date.now() - 1000)
    const { call, run, steps, contact: c, site } = await play({ business_name: 'Apple Store', phone: phone.slice(3), category: 'Sweet shop', source: 'google_maps', city: 'Madurai', address: '12 East Masi Street, Madurai', hours: '9 am to 9 pm', owner_name: 'Ramesh', language: 'en' }, corrected)
    expect(call.problems, 'the call plays cleanly').toEqual([])
    expect(call.tools.map(t => [t.tool, t.ok, t.error ?? ''])).toEqual([['recordConsent', true, ''], ['addDetails', true, ''], ['startPreview', true, '']])
    expect(call.session?.systemPrompt).toContain('(from the lead list, not confirmed)')

    expect(steps.map(s => `${s.node_id}:${s.port}`)).toEqual(expect.arrayContaining(['call:out', 'call_result:interested', 'link_now:out', 'site_facts:out', 'site_copy:out', 'site_pictures:out', 'preview:out']))
    expect(run.outcome).toBe('preview_sent')

    // The lead: the call's city and trade replaced the inputs, with who said it and what it replaced.
    expect(c.city).toBe('Whitefield, Bangalore')
    expect(c.business_name).toBe('Apple Store')
    expect(String(c.category ?? '')).not.toMatch(/sweet/i)
    expect(c.extra.provenance.city).toMatchObject({ source: 'call', was: 'Madurai' })
    expect(c.extra.provenance.whatTheyDo).toMatchObject({ source: 'call' })

    // The facts step and the site carry what was said.
    const facts = steps.find(s => s.node_id === 'site_facts')!.output
    expect(`${facts.kind} ${facts.whatTheyDo}`).toMatch(/phone/i)
    expect(`${facts.kind} ${facts.whatTheyDo}`).not.toMatch(/sweet/i)
    expect(site.business.city).toBe('Whitefield, Bangalore')
    expect(JSON.stringify(site.business)).not.toMatch(/madurai|sweet/i)

    // Pictures are looked for and made for phones in Whitefield.
    expect(h.searched.length).toBeGreaterThan(0)
    expect(h.prompts.length).toBeGreaterThan(0)
    expect([...h.searched, ...h.prompts].join(' ')).not.toMatch(/sweet|madurai/i)
    for (const p of h.prompts) expect(p).toContain('Whitefield, Bangalore')
    expect(site.pictures).toEqual([expect.objectContaining({ image: 'https://img.invalid/hero.jpg', sketch: true })])

    // The preview link went out on WhatsApp once, as the utility template, to the business as named: the call sent it, so
    // neither the link step nor the last one sent another.
    expect((await previewsTo(c.id, since)).map(m => m.variables['2'])).toEqual(['Apple Store'])
  }, 120_000)

  it('puts what came with the lead on the site unasked, and passes a price question on without ending the call', async () => {
    const since = new Date(Date.now() - 1000)
    const { call, run, contact, site } = await play({ business_name: 'Sri Ganesh Sweets', phone: phone2.slice(3), category: 'Sweet shop', source: 'google_maps', city: 'Madurai', address: '12 East Masi Street, Madurai', hours: '9 am to 9 pm', owner_name: 'Ramesh', language: 'en' }, priced)

    // The agent has the address and hours as known, and neither is among what it may still ask for.
    const prompt = call.session!.systemPrompt
    expect(prompt).toContain('- Address: 12 East Masi Street, Madurai')
    expect(prompt).toContain('- Hours: 9 am to 9 pm')
    // Nothing is asked on the call: what is still open (the highlights) waits for WhatsApp after it.
    expect(prompt).toContain('Everything the website needs is known: ask for nothing on this call.')
    const later = prompt.match(/- Asked on WhatsApp after the call, never on it: .*/)?.[0] ?? ''
    expect(later).toContain('two or three highlights')
    expect(later).not.toMatch(/address|hours/)
    expect(site.business.address).toBe('12 East Masi Street, Madurai')
    expect(JSON.stringify(site.business)).toContain('9 am to 9 pm')
    expect(site.business.phone).toBe(`+91 ${phone2.slice(3)}`)

    // The question went to the team; the call went on until the caller hung up.
    expect(call.problems, 'the call plays cleanly').toEqual([])
    expect(call.tools.map(t => [t.tool, t.ok, t.error ?? '', t.end ?? false])).toEqual([['startPreview', true, '', false], ['askTeam', true, '', false], ['addDetails', true, '', false]])
    expect([call.hangupBy, call.endedWith]).toEqual(['caller', 'ended'])
    const events = (await q(`SELECT call_id, data FROM outreach_events WHERE contact_id = $1 AND kind = 'team_question'`, [contact.id])).rows
    expect(events).toEqual([{ call_id: call.callId, data: expect.objectContaining({ question: asked, channel: 'voice' }) }])
    const bells = (await q(`SELECT type, title, message FROM admin_notifications WHERE link = $1`, [`/workflows/contacts/${contact.id}`])).rows
    expect(bells).toEqual([{ type: 'outreach_question', title: 'Question on a call: Sri Ganesh Sweets', message: expect.stringContaining(asked) }])
    expect(contact.handoff_at).toBeNull()

    // Their yes to WhatsApp came with the send itself, and the link went out once.
    expect(contact.consent_whatsapp_at).toBeTruthy()
    expect(await previewsTo(contact.id, since)).toHaveLength(1)
    expect(run.outcome).toBe('preview_sent')
  }, 120_000)

  it('keeps the tools and the job when they change their mind over the goodbye, and goes by the last outcome', async () => {
    const since = new Date(Date.now() - 1000)
    const { call, run, steps, contact } = await play({ business_name: 'Meena Tailoring', phone: phone3.slice(3), category: 'Tailor', source: 'google_maps', city: 'Madurai', language: 'en' }, changedMind)
    expect(call.problems, 'the call plays cleanly').toEqual([])
    expect(call.tools.map(t => [t.tool, t.ok, t.error ?? '', t.end ?? false])).toEqual([['setOutcome', true, '', true], ['startPreview', true, '', false], ['setOutcome', true, '', true]])
    expect([call.hangupBy, call.endedWith]).toEqual(['agent', 'ended'])
    expect(await previewsTo(contact.id, since)).toHaveLength(1)

    // The workflow leaves by the last outcome, and no second run is left open to hold back its next call.
    expect(steps.map(s => `${s.node_id}:${s.port}`)).toContain('call_result:interested')
    expect(run.outcome).toBe('preview_sent')
    expect((await q(`SELECT status, outcome FROM outreach_jobs WHERE contact_id = $1`, [contact.id])).rows).toEqual([{ status: 'completed', outcome: 'interested' }])
    expect((await q(`SELECT status, job_id IS NOT NULL AS for_job FROM outreach_agent_runs WHERE contact_id = $1`, [contact.id])).rows).toEqual([{ status: 'completed', for_job: true }])
  }, 120_000)
})
