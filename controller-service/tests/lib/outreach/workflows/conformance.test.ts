// @vitest-environment node
//
// One loop over every NODE_MANIFEST type. Adding a node type adds a case here without touching this file: the only thing
// it needs is an entry in node-fixtures.ts, and every test below fails naming the type until it has one.
// Boundaries (AI gateway, tool runner, WhatsApp/mail senders, jobs, voice, store, fetch, the DB) are mocked once, here;
// `h.state.throwing` makes every one of them fail, for the "a boundary is down" cases.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { addRunTo, edge, line, makePool, newDb, node, type FakeDb } from './engine-harness'
import { NODE_FIXTURES, type NodeFixture } from './node-fixtures'

const h = vi.hoisted(() => {
  const state = { throwing: false, ai: 'ok', toolData: {} as Record<string, unknown> }
  const guarded = (f: (...a: any[]) => unknown = () => undefined) =>
    vi.fn(async (...a: any[]) => {
      if (state.throwing) throw new Error('boundary down')
      return f(...a)
    })
  const AGENT = { status: 'active', archived: false, resolved: { skill: { meta: { title: 'Sales agent', description: 'Sells sites', inputs: {} } } } }
  const b = {
    aiChat: guarded(() => ({ content: state.ai })),
    invokeTool: guarded(() => ({ status: 200, ok: true, data: state.toolData })),
    resolveRefs: guarded(() => ({ refs: {}, errors: [] })),
    recordEvent: guarded(),
    getList: guarded(() => ({ id: '33333333-3333-4333-8333-333333333333', program: 'showcase-offer', name: 'L', mapping: {} })),
    getAgent: guarded((id: string) => (id ? AGENT : null)),
    loadJobSkill: guarded(() => ({ versionId: 'v1', ref: 'agent@v1' })),
    createJob: guarded(() => ({ job: { id: 'job1' }, created: true, errors: [] })),
    cancelJob: guarded(),
    completeJob: guarded(),
    failJob: guarded(),
    setJobStatus: guarded(),
    phoneHolder: guarded(() => null),
    createRun: guarded(() => ({ job_id: 'job1' })),
    bookedCallAt: guarded(() => null),
    onCallNow: guarded(() => false),
    dialJobCall: guarded(() => ({ callId: 'call1' })),
    startRun: guarded(() => ({ run: { id: 'child' } })),
    upsertWorkflowContact: guarded(() => ({ id: 'c9' })),
    sendWaMedia: guarded(() => ({ ok: true, mode: 'sent', messageId: 'm1' })),
    sendWaButtons: guarded(() => ({ ok: true, mode: 'sent', messageId: 'm2', via: 'meta' })),
    sendAuditedMail: guarded(() => ({ messageId: 'mail1' })),
    sendLibraryTemplate: guarded(() => ({ ok: true, mode: 'sent', messageId: 'lib1', providerMessageId: null })),
    createAdminNotification: guarded(),
    transcript: guarded(() => []),
    mergeBrief: guarded(() => ({ building: true, missing: [] })),
    startDraft: guarded(() => ({ siteId: 's1', previewUrl: 'https://preview.example.com/s1' })),
    requestChange: guarded(() => ({ ok: true, summary: 'Header is blue' })),
    sitePictures: guarded(() => 2),
    runFacts: guarded(() => ({ siteId: 's1', ready: true, missing: [], brief: { whatTheyDo: 'Sweets', language: 'hi' } })),
    runCopy: guarded(() => ({ siteId: 's1', tagline: 'Fresh sweets', about: 'About', services: 3 })),
    runPictures: guarded(() => ({ siteId: 's1', pictures: 2, searched: true })),
    runQa: guarded(() => ({ siteId: 's1', checked: true, found: 1, fixed: 1, left: [] })),
    recordStep: guarded(),
    getContact: guarded(() => ({ showcase_site_id: 's1', extra: {} })),
    transition: guarded(),
    shopperConsent: guarded(() => ({ userId: 'u1', marketingOptOut: false, whatsappOptIn: true })),
    loadOrder: guarded(() => ({ ref: { number: 'JS-1', status: 'delivered' } })),
    getProduct: guarded(() => ({ id: 'p1', name: 'Kurta' })),
    withFlagshipStore: guarded((fn: () => unknown) => fn()),
    getProgramState: guarded(() => ({ enabled: true, test_numbers: [] })),
    contactGate: guarded(() => null),
    isSuppressed: guarded(() => false),
    inboundCallOf: guarded(() => ({ contactId: 'c1', ended: false, runId: null })),
    claimInboundCall: guarded(() => true),
    beginMails: guarded(() => ({ thread: { token: 'mail-1', address: 'info@sharma-sweets.com', test: false, state: 'draft' } })),
    threadByToken: guarded(() => ({ token: 'mail-1', address: 'info@sharma-sweets.com', test: false, state: 'replied', reason: null, answer: 'Yes please' })),
    previewFromWords: guarded(() => ({ ok: true, url: 'https://ecom.example.com/store-preview/x', ownProducts: 1, expiresAt: '2026-12-31T00:00:00.000Z' })),
    httpCalls: [] as unknown[],
  }
  return { state, b, pool: null as any, workflows: new Map<string, any>(), versions: new Map<string, any>() }
})

vi.mock('@/lib/shared/ai-client', () => ({ aiChat: h.b.aiChat }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: h.b.sendAuditedMail }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: h.b.createAdminNotification }))
vi.mock('@controller/lib/outreach/agent/invoke', () => ({ invokeTool: h.b.invokeTool }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ MANDATORY_TOOLS: [] }))
vi.mock('@controller/lib/outreach/agent/limits', () => ({ effectiveLimits: () => ({}) }))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({ resolveRefs: h.b.resolveRefs }))
vi.mock('@controller/lib/outreach/agent/store', () => ({ shopperConsent: h.b.shopperConsent, loadOrder: h.b.loadOrder, getProduct: h.b.getProduct, withFlagshipStore: h.b.withFlagshipStore }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({
  createJob: h.b.createJob, cancelJob: h.b.cancelJob, completeJob: h.b.completeJob, failJob: h.b.failJob, setJobStatus: h.b.setJobStatus, phoneHolder: h.b.phoneHolder,
}))
vi.mock('@controller/lib/outreach/agent/runs', () => ({ createRun: h.b.createRun, bookedCallAt: h.b.bookedCallAt, onCallNow: h.b.onCallNow }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ dialJobCall: h.b.dialJobCall, settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: h.b.getAgent, loadJobSkill: h.b.loadJobSkill }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ deniesBeingAi: (t: string) => /not an ai|i am (a )?human/i.test(t), contactGate: h.b.contactGate, sendQuota: async () => null }))
vi.mock('@controller/lib/outreach/agent/wa-lines', () => ({ transcript: h.b.transcript }))
vi.mock('@controller/lib/outreach/prompt', () => ({ asLanguage: () => 'en', LINES: { en: { aiAnswer: 'I am an AI assistant.' } } }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => h.pool }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: h.b.recordEvent }))
vi.mock('@controller/lib/outreach/whatsapp', async orig => ({ ...(await orig<object>()), sendLibraryTemplate: h.b.sendLibraryTemplate }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: h.b.getList }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: h.b.isSuppressed }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: h.b.getProgramState }))
vi.mock('@controller/lib/outreach/inbound-calls', () => ({ inboundCallOf: h.b.inboundCallOf, claimInboundCall: h.b.claimInboundCall }))
vi.mock('@controller/lib/outreach/worker', () => ({ inCallingWindow: () => true, nextWindowTime: (d: Date) => d }))
vi.mock('@controller/lib/outreach/mail/begin', () => ({ beginMails: h.b.beginMails }))
vi.mock('@controller/lib/outreach/mail/threads', () => ({ MAIL_EVENT: 'mail.outreach', threadByToken: h.b.threadByToken }))
vi.mock('@controller/lib/store-preview/words', () => ({ previewFromWords: h.b.previewFromWords }))
vi.mock('@controller/lib/outreach/build', () => ({ mergeBrief: h.b.mergeBrief, startDraft: h.b.startDraft, requestChange: h.b.requestChange, sitePictures: h.b.sitePictures, OutreachBuildError: class OutreachBuildError extends Error { code = 'x' } }))
vi.mock('@controller/lib/outreach/build/steps', () => ({ runFacts: h.b.runFacts, runCopy: h.b.runCopy, runPictures: h.b.runPictures, runQa: h.b.runQa, recordStep: h.b.recordStep }))
vi.mock('@controller/lib/outreach/build/state', () => ({ readBuild: () => ({}), isRunning: () => false }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: h.b.getContact }))
vi.mock('@controller/lib/outreach/state', () => ({ transition: h.b.transition, InvalidTransitionError: class InvalidTransitionError extends Error {} }))
vi.mock('@controller/lib/outreach/workflows/nodes/wa-send', () => ({ sendWaMedia: h.b.sendWaMedia, sendWaButtons: h.b.sendWaButtons }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ toRun: (r: unknown) => ({ ...(r as object) }), startRun: h.b.startRun, upsertWorkflowContact: h.b.upsertWorkflowContact }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({
  getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null,
  getVersion: async (id: string) => h.versions.get(id) ?? null,
  toWorkflow: (r: unknown) => r,
}))
vi.mock('node:dns/promises', () => ({
  lookup: async () => {
    if (h.state.throwing) throw new Error('dns down')
    return [{ address: '93.184.216.34', family: 4 }]
  },
}))
vi.mock('node:https', async () => {
  const { EventEmitter } = await import('node:events')
  const request = (opts: unknown, cb: (res: any) => void) => {
    const req: any = new EventEmitter()
    req.write = () => {}
    req.destroy = () => {}
    h.b.httpCalls.push(opts)
    req.end = () =>
      queueMicrotask(() => {
        if (h.state.throwing) return req.emit('error', new Error('connect ECONNREFUSED'))
        const res: any = new EventEmitter()
        res.statusCode = 200
        res.destroy = () => {}
        cb(res)
        res.emit('data', Buffer.from('{"ok":true}'))
        res.emit('close')
      })
    return req
  }
  return { default: { request } }
})

import { DRY_SIDE_EFFECTS, dryChannelTypes } from '@controller/lib/outreach/workflows/dry-run'
import { advanceRun } from '@controller/lib/outreach/workflows/engine'
import { withDefaults } from '@controller/lib/outreach/workflows/graph'
import { NODE_LIBRARY } from '@controller/lib/outreach/workflows/library/registry'
import { isKeepWaiting, isReWait, type NodeContext } from '@controller/lib/outreach/workflows/nodes/types'
import { hooksOf } from '@controller/lib/outreach/workflows/library/hooks'
import { NODE_CATEGORIES, NODE_MANIFEST, nodePorts, nodeWaits, visibleFields, type FieldKind } from '@controller/lib/outreach/workflows/node-manifest'
import { renderTemplate } from '@controller/lib/outreach/workflows/template'
import { WORKFLOW_EVENT_KINDS, type NodeResult } from '@controller/lib/outreach/workflows/types'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'

const NOW = new Date('2026-12-02T06:00:00.000Z')
// Sub-nodes are never steps of a run: no executor, no dry run (attach.test.ts covers them).
// Legacy-engine nodes only: items-engine (n8n core) nodes have their own suites under ./items.
const TYPES = Object.keys(NODE_MANIFEST).filter(t => !NODE_MANIFEST[t].subNode && !NODE_MANIFEST[t].items)
const KINDS: FieldKind[] = ['text', 'textarea', 'number', 'minutes', 'boolean', 'select', 'labels', 'skill', 'list', 'template', 'sms_template', 'tool', 'phone', 'args', 'event', 'agents', 'workflow', 'mapping', 'datetime', 'multiselect', 'inputs', 'workflow_inputs', 'conditions', 'connection', 'workflows', 'json', 'collection', 'fixed_collection', 'params', 'output_fields']
const FIX = 'tests/lib/outreach/workflows/node-fixtures.ts'

const fixtureOf = (type: string): NodeFixture => {
  const f = NODE_FIXTURES[type]
  if (!f) throw new Error(`Node type "${type}" has no fixture: add an entry for it in ${FIX} (minimal config, what it returns, how it resumes).`)
  return f
}

const CONTACT_ROW = {
  id: 'c1', program: 'showcase-offer', phone: '+919876543210', business_name: 'Sharma Sweets', owner_name: 'Ravi', category: 'sweets', city: 'Pune', address: null, language: 'hi',
  status: 'interested', kind: 'lead', extra: {}, list_id: 'l1', showcase_site_id: null, opted_out_at: null, handoff_at: null, consent_whatsapp_at: '2026-12-01T06:00:00.000Z', wa_window_expires_at: '2026-12-03T06:00:00.000Z',
}
const SPARSE_CONTACT = { id: 'c1', phone: '+919876543210' }

const useEnv = (env?: NodeFixture['env']) => {
  h.state.ai = env?.ai ?? 'ok'
  h.state.toolData = env?.toolData ?? {}
}

function mkCtx(type: string, rawConfig: Record<string, unknown>, o: { prior?: unknown; contact?: Record<string, unknown>; trigger?: Record<string, unknown> } = {}): NodeContext {
  const contact = o.contact ?? CONTACT_ROW
  const nodes: Record<string, unknown> = o.prior ? { n1: o.prior } : {}
  const run = {
    id: 'run-1', workflow_id: 'wf-1', version_id: 'v1', subject_type: 'contact', subject_id: 'c1', status: 'running', current_node_id: 'n1',
    context: { trigger: { kind: 'trigger.manual', data: o.trigger ?? NODE_FIXTURES[type]?.trigger ?? {} }, vars: {}, nodes }, wait: null, wake_at: null,
    source: 'test', source_ref: null, outcome: null, error: null, steps: 2, started_at: NOW.toISOString(), updated_at: NOW.toISOString(), finished_at: null,
  }
  const input = { phone: contact.phone, ...run.context.trigger.data }
  const scope = { input, json: {}, recipient: { phone: contact.phone }, contact, trigger: run.context.trigger, vars: {}, nodes }
  const nodeObj = { id: 'n1', type, config: rawConfig, position: { x: 0, y: 0 } }
  return {
    run, workflow: { id: 'wf-1', slug: 'wf' }, graph: { nodes: [nodeObj], edges: [] }, node: nodeObj,
    config: renderTemplate(withDefaults(type, rawConfig), scope), contact, scope, now: NOW,
    allowedTools: ['sendWhatsAppText', 'sendWhatsAppTemplate', 'sendSms', 'sendLink', 'updateLead', 'handOff', 'optOut', 'publishSite', 'readMessages'],
  } as unknown as NodeContext
}

/** Exits the node may take: those its config declares, with and without the manifest defaults filled in. */
const declared = (type: string, raw: Record<string, unknown>): string[] => [...new Set([...nodePorts({ type, config: raw }), ...nodePorts({ type, config: withDefaults(type, raw) })])]

const exec = (type: string, config: Record<string, unknown>, o?: Parameters<typeof mkCtx>[2]) => NODE_LIBRARY[type].executor.execute(mkCtx(type, config, o))

function expectWellFormed(type: string, r: unknown, ports: string[]): NodeResult {
  const res = r as NodeResult
  expect(res, `${type} returned nothing`).toBeTruthy()
  expect(() => JSON.stringify(res), `${type}: result is not JSON-serialisable`).not.toThrow()
  switch (res.kind) {
    case 'next':
      expect(typeof res.port, `${type}: port`).toBe('string')
      expect(ports, `${type} took the undeclared exit "${res.port}"`).toContain(res.port)
      if (res.output !== undefined) expect(res.output && typeof res.output === 'object' && !Array.isArray(res.output), `${type}: output must be an object`).toBe(true)
      if (res.vars !== undefined) expect(typeof res.vars).toBe('object')
      break
    case 'wait':
      expect(WORKFLOW_EVENT_KINDS as readonly string[], `${type} waits on an event nothing emits`).toContain(res.wait.event)
      expect(typeof res.wait.match, `${type}: wait.match`).toBe('object')
      expect(Number.isFinite(Date.parse(String(res.wait.timeoutAt))), `${type}: a wait needs a timeout`).toBe(true)
      break
    case 'delay':
      expect(Number.isFinite(Date.parse(res.until)), `${type}: delay.until`).toBe(true)
      break
    case 'end':
      expect(res.outcome && typeof res.outcome === 'string', `${type}: end needs an outcome`).toBeTruthy()
      break
    case 'fail':
      expect(res.error && typeof res.error === 'string', `${type}: fail needs a reason`).toBeTruthy()
      break
    default:
      throw new Error(`${type} returned an unknown result kind: ${JSON.stringify(res)}`)
  }
  expect(JSON.parse(JSON.stringify(res))).toEqual(res)
  return res
}

const SENDERS = [h.b.invokeTool, h.b.sendWaMedia, h.b.sendWaButtons, h.b.sendAuditedMail, h.b.sendLibraryTemplate, h.b.createJob, h.b.dialJobCall, h.b.aiChat]

beforeEach(() => {
  vi.clearAllMocks()
  h.state.throwing = false
  useEnv()
  h.workflows.clear()
  h.versions.clear()
  h.b.httpCalls.length = 0
  h.b.getProgramState.mockResolvedValue({ enabled: true, test_numbers: [] })
  const inner = makePool(newDb({ c1: { ...CONTACT_ROW } }))
  h.pool = {
    query: async (...a: [string, any[]?]) => {
      if (h.state.throwing) throw new Error('db down')
      return inner.query(...a)
    },
    connect: inner.connect,
  }
  vi.stubEnv('MAIL_DISABLED', '')
})
afterEach(() => vi.unstubAllEnvs())

describe('fixtures', () => {
  it('has a fixture for every manifest type and none for a type that is gone', () => {
    const missing = TYPES.filter(t => !NODE_FIXTURES[t])
    expect(missing, `node types without a fixture in ${FIX}: ${missing.join(', ')}`).toEqual([])
    expect(Object.keys(NODE_FIXTURES).filter(t => !NODE_MANIFEST[t])).toEqual([])
  })

  it('every skipped end-to-end run says why', () => {
    for (const [t, f] of Object.entries(NODE_FIXTURES)) if (f.e2e.skip !== undefined) expect(f.e2e.skip.length, t).toBeGreaterThan(20)
  })
})

describe('manifest entries', () => {
  it.each(TYPES)('%s is well formed', type => {
    const f = fixtureOf(type)
    const spec = NODE_MANIFEST[type]
    expect(spec.label.trim(), 'label').not.toBe('')
    expect(NODE_CATEGORIES as readonly string[], 'category').toContain(spec.category)
    expect(spec.description.trim().length, 'description').toBeGreaterThan(10)

    const ports = nodePorts({ type, config: withDefaults(type, {}) })
    if (f.terminal) expect(ports, `${type} is terminal and must have no exits`).toEqual([])
    else expect(ports.length, `${type} needs at least one exit for its default config`).toBeGreaterThan(0)
    expect(new Set(ports).size, 'exits are distinct').toBe(ports.length)
    if (spec.trigger) expect(ports).toEqual(['out'])

    const keys = new Set<string>()
    for (const field of spec.fields) {
      expect(field.key.trim(), `${type}: a field has no key`).not.toBe('')
      // A key may repeat only as alternatives shown under different operations or options (displayOptions on each copy).
      expect(keys.has(field.key) && !(field.displayOptions && spec.fields.filter(f => f.key === field.key).every(f => f.displayOptions)), `${type}: field ${field.key} is listed twice`).toBe(false)
      keys.add(field.key)
      expect(field.label.trim(), `${type}.${field.key}: label`).not.toBe('')
      expect(KINDS, `${type}.${field.key}: kind ${field.kind}`).toContain(field.kind)
      if ((field.kind === 'select' || field.kind === 'multiselect') && !field.loadOptions) expect(field.options?.length ?? 0, `${type}.${field.key}: a select needs options`).toBeGreaterThan(0)
      if (field.options) for (const o of field.options) expect(o.label.trim() && o.value.trim(), `${type}.${field.key}: option`).toBeTruthy()
    }
  })

  it.each(TYPES)('%s: the fixture config and every field default pass validation', type => {
    const f = fixtureOf(type)
    const spec = NODE_MANIFEST[type]
    const graph = (config: Record<string, unknown>) => {
      const n = node('n1', type, config)
      if (spec.trigger) return line([n, node('e0', 'end', { outcome: 'done' })], [edge('n1', 'out', 'e0')])
      // A Merge is valid only where it closes a "Do at once" step.
      if (type === 'flow.merge') return line([node('t', 'trigger.manual'), node('p', 'flow.parallel', { branches: ['a', 'b'] }), n, node('e_out', 'end', { outcome: 'port:out' })], [edge('t', 'out', 'p'), edge('p', 'a', 'n1'), edge('p', 'b', 'n1'), edge('n1', 'out', 'e_out')])
      const ports = nodePorts(n)
      return line([node('t', 'trigger.manual'), n, ...ports.map(p => node(`e_${p}`, 'end', { outcome: `port:${p}` }))], [edge('t', 'out', 'n1'), ...ports.map(p => edge('n1', p, `e_${p}`))])
    }
    const check = (config: Record<string, unknown>, what: string) => {
      const v = validateGraph(graph(config), { toolNames: ['readMessages'] })
      expect(v.errors.filter(e => e.nodeId === 'n1' || e.nodeId === null), `${type} ${what}: ${JSON.stringify(v.errors)}`).toEqual([])
    }
    check(f.config, 'fixture config')
    // The fields the fixture's operation shows; switching the resource or operation itself swaps the whole form.
    for (const field of visibleFields(spec, f.config)) if (field.default !== undefined && field.key !== 'resource' && field.key !== 'operation') check({ ...f.config, [field.key]: field.default }, `default of ${field.key}`)
  })
})

describe('executors', () => {
  it.each(TYPES)('%s has an executor', type => {
    expect(NODE_LIBRARY[type]?.executor, `no executor for ${type}`).toBeDefined()
    expect(typeof NODE_LIBRARY[type].executor.execute).toBe('function')
    if (NODE_MANIFEST[type].waits && !['delay', 'flow.wait_until', 'showcase.publish'].includes(type) && fixtureOf(type).happy.kind === 'wait') expect(typeof NODE_LIBRARY[type].executor.resume, `${type} waits and cannot resume`).toBe('function')
  })
})

describe('execute with a minimal valid config', () => {
  it.each(TYPES)('%s returns what its fixture says, well formed', async type => {
    const f = fixtureOf(type)
    useEnv(f.env)
    const r = expectWellFormed(type, await exec(type, f.config), declared(type, f.config))
    expect(r.kind).toBe(f.happy.kind)
    if (f.happy.kind === 'next') expect((r as Extract<NodeResult, { kind: 'next' }>).port).toBe(f.happy.port)
  })
})

describe('execute with broken input', () => {
  it.each(TYPES)('%s: an empty config takes a declared safe exit and does not throw', async type => {
    fixtureOf(type)
    expectWellFormed(type, await exec(type, {}), declared(type, {}))
  })

  it.each(TYPES)('%s: a contact with only an id and a phone does not break it', async type => {
    const f = fixtureOf(type)
    useEnv(f.env)
    expectWellFormed(type, await exec(type, f.config, { contact: SPARSE_CONTACT }), declared(type, f.config))
  })

  it.each(TYPES)('%s: a config of the wrong types takes a declared safe exit', async type => {
    fixtureOf(type)
    const junk: Record<string, unknown> = {}
    for (const field of NODE_MANIFEST[type].fields) junk[field.key] = field.kind === 'labels' || field.kind === 'agents' ? [1, null, {}] : field.kind === 'args' || field.kind === 'mapping' ? 'not an object' : { nested: [1, 2] }
    expectWellFormed(type, await exec(type, junk), declared(type, junk))
  })

  it.each(TYPES)('%s: when every boundary is down it still returns a declared exit instead of throwing', async type => {
    const f = fixtureOf(type)
    useEnv(f.env)
    h.state.throwing = true
    expectWellFormed(type, await exec(type, f.config), declared(type, f.config))
    if (f.waitingEnv) {
      useEnv(f.waitingEnv)
      expectWellFormed(type, await exec(type, f.config), declared(type, f.config))
    }
  })
})

describe('waiting nodes', () => {
  const WAITING = TYPES.filter(t => NODE_MANIFEST[t].waits)

  it('the manifest still has waiting nodes', () => expect(WAITING.length).toBeGreaterThan(0))

  it.each(WAITING)('%s parks with a timeout, resumes on it to a declared exit and handles other events', async type => {
    const f = fixtureOf(type)
    useEnv(f.waitingEnv ?? f.env)
    const first = expectWellFormed(type, await exec(type, f.config), declared(type, f.config))
    expect(['wait', 'delay'], `${type} must park the run`).toContain(first.kind)
    if (first.kind === 'wait') expect(Date.parse(String(first.wait.timeoutAt)), `${type}: the timeout is in the past`).toBeGreaterThan(NOW.getTime())

    const resume = NODE_LIBRARY[type].executor.resume
    if (!resume) {
      expect(first.kind, `${type} cannot resume, so it can only hold until a time`).toBe('delay')
      return
    }
    const prior = f.prior ?? (first.kind === 'wait' ? first.output : undefined)
    const ctx = mkCtx(type, f.config, { prior })
    const ports = declared(type, f.config)

    const timed = await resume(ctx, 'timeout')
    expect(isKeepWaiting(timed), `${type} must not keep waiting after its timeout`).toBe(false)
    if (!isKeepWaiting(timed) && !isReWait(timed)) {
      expect(ports, `${type} timed out to an undeclared exit`).toContain(timed.port)
      expect(() => JSON.stringify(timed)).not.toThrow()
    }

    if (f.resume) {
      const got = await resume(mkCtx(type, f.config, { prior }), f.resume.event)
      expect(isKeepWaiting(got), `${type} did not take its event`).toBe(false)
      if (!isKeepWaiting(got) && !isReWait(got)) expect(got.port).toBe(f.resume.port)
    }

    if (f.stray) {
      const got = await resume(mkCtx(type, f.config, { prior }), f.stray)
      if (!isKeepWaiting(got) && !isReWait(got)) expect(ports, `${type} routed a stray event to an undeclared exit`).toContain(got.port)
    }
  })
})

describe('channel nodes and the outreach guards', () => {
  const CHANNEL = TYPES.filter(t => NODE_MANIFEST[t].channel)

  it('the manifest still has channel nodes', () => expect(CHANNEL.length).toBeGreaterThan(0))

  const scenarios: { name: string; contact: Record<string, unknown>; program?: Record<string, unknown>; outcome?: string }[] = [
    { name: 'opted out', contact: { opted_out_at: '2026-12-01T00:00:00.000Z' }, outcome: 'opted_out' },
    { name: 'status opted_out', contact: { status: 'opted_out' }, outcome: 'opted_out' },
    { name: 'suppressed', contact: { status: 'suppressed' }, outcome: 'opted_out' },
    { name: 'handed off to a person', contact: { handoff_at: '2026-12-01T00:00:00.000Z' }, outcome: 'handed_off' },
    { name: 'the program switched off', contact: {}, program: { enabled: false, test_numbers: [] } },
  ]

  describe.each(scenarios)('$name', sc => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(NOW)
      vi.spyOn(console, 'error').mockImplementation(() => {})
    })
    afterEach(() => vi.useRealTimers())

    it.each(CHANNEL)('%s sends nothing', async type => {
      const f = fixtureOf(type)
      useEnv(f.env)
      const db: FakeDb = newDb({ c1: { ...CONTACT_ROW, ...sc.contact } })
      h.pool = makePool(db)
      if (sc.program) h.b.getProgramState.mockResolvedValue(sc.program)
      const n = node('n', type, f.config)
      const ports = nodePorts(n)
      const graph = line([node('t', 'trigger.manual'), n, ...ports.map(p => node(`e_${p}`, 'end', { outcome: `port:${p}` }))], [edge('t', 'out', 'n'), ...ports.map(p => edge('n', p, `e_${p}`))])
      h.workflows.set('w1', { id: 'w1', slug: 'w1', scope: 'outreach', status: 'active', current_version_id: 'v1', draft_graph: graph })
      h.versions.set('v1', { id: 'v1', workflow_id: 'w1', version: 1, graph })
      addRunTo(db, graph)

      const res = await advanceRun('r1')
      expect(res, `${type}: the engine must answer`).not.toBeNull()
      for (const s of SENDERS) expect(s, `${type} reached a sender although the contact is ${sc.name}`).not.toHaveBeenCalled()
      if (sc.outcome) expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: sc.outcome })
      else expect(db.runs.r1).toMatchObject({ status: 'waiting' })
      if (sc.outcome) expect(db.steps.map(s => s.node_id)).toEqual(['t', 'n'])
    })
  })
})

describe('templates with missing variables', () => {
  const LEAK = 'x {{vars.nope}} {{contact.nope}} {{nodes.ghost.deep.path}} {{trigger.data.nada}} {{nodes.last_reply.text}} y'
  const leaky = (v: unknown): unknown => (typeof v === 'string' ? LEAK : Array.isArray(v) ? v.map(leaky) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, leaky(x)])) : v)

  it.each(TYPES)('%s renders unknown variables as empty text: no "undefined", no throw', async type => {
    const f = fixtureOf(type)
    useEnv(f.env)
    const config = leaky(f.config) as Record<string, unknown>
    const result = expectWellFormed(type, await exec(type, config), declared(type, config))
    const seen = JSON.stringify([result, ...SENDERS.map(s => s.mock.calls), h.b.createAdminNotification.mock.calls, h.b.startRun.mock.calls])
    expect(seen, `${type} let a missing variable leak into what it sends or returns`).not.toMatch(/undefined|\[object Object\]/)
  })
})

// WP3.2, contract C8: a dry run sends nothing. The list is dry-run.ts's own, so a new channel node is covered the day it is flagged.
describe('dry runs send nothing', () => {
  const DRY = dryChannelTypes()
  // Parks after its dry send: the hook names the event, and a service node only on an operation that waits.
  const WAITS = DRY.filter(t => hooksOf(t).dryWait && (!NODE_MANIFEST[t].operations?.length || nodeWaits(NODE_MANIFEST[t], fixtureOf(t).config)))
  it('the parking list still has the classic waits', () => expect(WAITS).toEqual(expect.arrayContaining(['whatsapp.buttons', 'call.place', 'ai.agent', 'agent.team'])))
  const nodesOf = (db: FakeDb) => {
    const c = db.runs.r1.context
    return (typeof c === 'string' ? JSON.parse(c) : c).nodes as Record<string, any>
  }
  const dryRun = (type: string, config: Record<string, unknown>, o: { contact?: Record<string, unknown> } = {}) => {
    const db: FakeDb = newDb({ c1: { ...CONTACT_ROW, ...(o.contact ?? {}) } })
    h.pool = makePool(db)
    const n = node('n', type, config)
    const ports = nodePorts(n)
    const graph = line([node('t', 'trigger.manual'), n, ...ports.map(p => node(`e_${p}`, 'end', { outcome: `port:${p}` }))], [edge('t', 'out', 'n'), ...ports.map(p => edge('n', p, `e_${p}`))])
    h.workflows.set('w1', { id: 'w1', slug: 'w1', scope: 'outreach', status: 'active', current_version_id: 'v1', draft_graph: graph })
    h.versions.set('v1', { id: 'v1', workflow_id: 'w1', version: 1, graph })
    addRunTo(db, graph, 'r1', 'w1', 'v1', { is_dry: true })
    return db
  }

  it('the list is the manifest channel nodes plus email', () => {
    expect(DRY).toEqual(expect.arrayContaining(['whatsapp.template', 'call.place', 'email.send', 'ai.agent']))
    expect(new Set(DRY).size).toBe(DRY.length)
  })

  it.each(DRY)('%s renders what it would send and calls no sender, even for an opted-out contact', async type => {
    const f = fixtureOf(type)
    useEnv(f.env)
    const db = dryRun(type, f.config, { contact: { opted_out_at: '2026-12-01T00:00:00.000Z' } })
    const res = await advanceRun('r1')
    expect(res, `${type}: the engine must answer`).not.toBeNull()
    for (const s of SENDERS) expect(s, `${type} reached a sender in a dry run`).not.toHaveBeenCalled()
    expect(h.b.createAdminNotification).not.toHaveBeenCalled()
    expect(nodesOf(db).n, `${type} left no dry output`).toMatchObject({ dry: true, sent: false })
    expect(nodesOf(db).n.wouldSend, `${type} did not say what it would send`).toBeTruthy()
    expect(db.runs.r1.status).toBe(WAITS.includes(type) ? 'waiting' : 'completed')
  })

  it.each(DRY_SIDE_EFFECTS)('%s records what it would do and changes nothing in a dry run', async type => {
    const f = fixtureOf(type)
    useEnv(f.env)
    const db = dryRun(type, f.config)
    await advanceRun('r1')
    for (const s of SENDERS) expect(s, `${type} reached a sender in a dry run`).not.toHaveBeenCalled()
    expect(h.b.createAdminNotification).not.toHaveBeenCalled()
    // A node with no exits ends the run: its output is on its step, not in context.nodes.
    const out = nodePorts({ type, config: f.config }).length ? nodesOf(db).n : db.steps.find(s => s.node_id === 'n')?.output
    expect(out, `${type} ran for real in a dry run`).toMatchObject({ dry: true, applied: false, wouldDo: { type } })
    expect(db.runs.r1.status).toBe('completed')
  })

  it('a button question parks, and Simulate takes the exit through the resume path', async () => {
    const db = dryRun('whatsapp.buttons', { body: 'Want a preview?', buttons: ['Yes', 'No'], timeoutMinutes: 60 })
    await advanceRun('r1')
    expect(db.runs.r1.status).toBe('waiting')
    expect(nodesOf(db).n.buttons).toEqual(['Yes', 'No'])
    const r = await advanceRun('r1', { port: 'Yes', output: { simulated: true, button: 'Yes', text: 'yes please' } }, 'n')
    expect(r).toMatchObject({ status: 'completed' })
    expect(db.runs.r1).toMatchObject({ status: 'completed', outcome: 'port:Yes' })
    expect(h.b.sendWaButtons).not.toHaveBeenCalled()
  })

  it('http.request POST returns the request and does not send it; GET goes out', async () => {
    const post = dryRun('http.request', { url: 'https://example.com/hook', method: 'POST', headers: { Authorization: 'Bearer {{secrets.TOKEN}}' }, body: { a: 1 } })
    await advanceRun('r1')
    expect(h.b.httpCalls).toHaveLength(0)
    expect(nodesOf(post).n).toMatchObject({ dry: true, sent: false, wouldSend: { method: 'POST', url: 'https://example.com/hook', body: { a: 1 } } })
    const get = dryRun('http.request', { url: 'https://example.com/read', method: 'GET' })
    await advanceRun('r1')
    expect(h.b.httpCalls).toHaveLength(1)
    expect(nodesOf(get).n.dry).toBeUndefined()
  })

  it('http.request POST goes out in a dry run only when the node says sendInDryRun', async () => {
    dryRun('http.request', { url: 'https://example.com/hook', method: 'POST', sendInDryRun: true })
    await advanceRun('r1')
    expect(h.b.httpCalls).toHaveLength(1)
  })

  it('an AI node runs through the gateway in a dry run, and is skipped (stub) with skipAiInDryRun', async () => {
    const f = fixtureOf('ai.classify')
    useEnv(f.env)
    dryRun('ai.classify', f.config)
    await advanceRun('r1')
    expect(h.b.aiChat).toHaveBeenCalled()
    h.b.aiChat.mockClear()
    const db = dryRun('ai.classify', { ...f.config, skipAiInDryRun: true })
    await advanceRun('r1')
    expect(h.b.aiChat).not.toHaveBeenCalled()
    expect(nodesOf(db).n).toMatchObject({ dry: true, skippedAi: true, stub: true })
  })

  it('flow.dedupe never counts a dry run: always the first exit', async () => {
    const ctx = mkCtx('flow.dedupe', { window: 30, key: 'k' })
    ;(ctx.run as { is_dry?: boolean }).is_dry = true
    expect(await NODE_LIBRARY['flow.dedupe'].executor.execute(ctx)).toMatchObject({ kind: 'next', port: 'first' })
  })
})
