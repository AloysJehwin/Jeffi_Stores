// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(),
  workflows: new Map<string, any>(),
  versions: new Map<string, any>(),
  getAgent: vi.fn(),
  getContact: vi.fn(),
  getList: vi.fn(),
  state: vi.fn(),
  suppressed: vi.fn(),
  validateRow: vi.fn(),
  advance: vi.fn(),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: (...a: unknown[]) => h.getContact(...a) }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: (...a: unknown[]) => h.getList(...a) }))
vi.mock('@controller/lib/outreach/import', () => ({ validateRow: (...a: unknown[]) => h.validateRow(...a) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: (...a: unknown[]) => h.state(...a) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: (...a: unknown[]) => h.suppressed(...a), suppressedAmong: async () => new Set() }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: (...a: unknown[]) => h.getAgent(...a) }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ maskPhone: (p: string) => `••••${String(p).slice(-4)}` }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ contactProgram: (a: string) => (a === 'shopper' ? 'store' : 'showcase-offer'), SHOWCASE_PROGRAM: 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: (...a: unknown[]) => h.advance(...a) }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null, getVersion: async (id: string) => h.versions.get(id) ?? null }
})

import { requiredRunInputs, startRun, startRunsForContacts, startTestRun, TestRunInputError, upsertWorkflowContact } from '@controller/lib/outreach/workflows/runs'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })
const g = (nodes: any[]): WorkflowGraph => ({ nodes, edges: [] })

function addWorkflow(graph: WorkflowGraph, over: Record<string, unknown> = {}, id = 'w1') {
  h.workflows.set(id, { id, scope: 'outreach', audience: 'lead', status: 'active', current_version_id: `v-${id}`, draft_graph: graph, ...over })
  h.versions.set(`v-${id}`, { id: `v-${id}`, graph })
}

const CONTACT = { id: 'c1', phone: '+919876543210', kind: 'lead', status: 'new', opted_out_at: null }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.workflows.clear()
  h.versions.clear()
  h.query.mockResolvedValue({ rows: [] })
  h.getContact.mockResolvedValue({ ...CONTACT })
  h.getAgent.mockResolvedValue(null)
  h.getList.mockResolvedValue(null)
  h.state.mockResolvedValue({ enabled: true, test_numbers: ['+919876543210'] })
  h.suppressed.mockResolvedValue(false)
  h.advance.mockResolvedValue({ status: 'waiting' })
  h.validateRow.mockImplementation((_n: number, v: Record<string, string>) => ({
    ok: true,
    contact: { phone: v.phone, business_name: v.business_name, owner_name: v.owner_name ?? null, category: v.category ?? null, city: v.city ?? null, address: null, language: null, source: v.source, dnd_status: 'unknown', extra: {} },
  }))
})

const paths = (r: { fields: { path: string; source: string; required: boolean }[] }) => r.fields.map(f => `${f.source}:${f.path}${f.required ? '' : '?'}`)

describe('requiredRunInputs', () => {
  it('a lead run needs phone, business name and source, plus every {{contact.X}} the graph uses', async () => {
    addWorkflow(g([node('t', 'trigger.manual'), node('m', 'whatsapp.text', { text: 'Hi from {{contact.city}}, {{contact.business_name}}' })]))
    expect(paths(await requiredRunInputs('w1'))).toEqual(['contact:phone', 'contact:business_name', 'contact:source', 'contact:city'])
  })

  it('a shopper run needs phone and name', async () => {
    addWorkflow(g([node('t', 'trigger.event', { event: 'order.delivered' })]), { audience: 'shopper' })
    const r = await requiredRunInputs('w1')
    expect(paths(r).slice(0, 2)).toEqual(['contact:phone', 'contact:name'])
  })

  it('a store-event trigger lists what the poll yields; the order itself is required, the rest only when used', async () => {
    addWorkflow(g([node('t', 'trigger.event', { event: 'order.delivered' }), node('m', 'whatsapp.text', { text: 'Total {{trigger.data.total}}' })]), { audience: 'shopper' })
    const r = await requiredRunInputs('w1')
    expect(paths(r)).toEqual(expect.arrayContaining(['trigger:order', 'trigger:first_name?', 'trigger:total', 'trigger:delivered_at?']))
    expect(r.fields.find(f => f.path === 'order')).toMatchObject({ label: 'Order number', required: true })
  })

  it('a checkout trigger lists the checkout, not the order', async () => {
    addWorkflow(g([node('t', 'trigger.event', { event: 'checkout.abandoned' })]), { audience: 'shopper' })
    const p = paths(await requiredRunInputs('w1'))
    expect(p).toContain('trigger:checkout')
    expect(p).not.toContain('trigger:order')
  })

  it('a list trigger lists the list’s mapped columns that are not contact fields', async () => {
    h.getList.mockResolvedValue({ mapping: { business_name: 'Shop', phone: 'Mobile', gstin: 'GST No' } })
    addWorkflow(g([node('t', 'trigger.list', { listId: 'L1' })]))
    expect(paths(await requiredRunInputs('w1'))).toContain('trigger:gstin')
    expect(paths(await requiredRunInputs('w1'))).not.toContain('trigger:phone')
  })

  it('webhook and manual triggers need every {{trigger.data.X}} the graph uses', async () => {
    addWorkflow(g([node('t', 'trigger.webhook'), node('m', 'whatsapp.text', { text: '{{trigger.data.plan}} {{trigger.data.plan}}' }), node('s', 'set', { values: { a: '{{trigger.data.region}}' } })]))
    const p = paths(await requiredRunInputs('w1'))
    expect(p.filter(x => x === 'trigger:plan')).toHaveLength(1)
    expect(p).toContain('trigger:region')
  })

  it('adds the required inputs of every agent a node runs, unless the node fills them', async () => {
    h.getAgent.mockResolvedValue({
      resolved: {
        skill: {
          meta: {
            title: 'Review agent',
            inputs: {
              phone: { required: true, role: 'contact' },
              topic: { required: true, role: null },
              city: { required: true, role: null },
              note: { required: false, role: null },
            },
          },
        },
      },
    })
    addWorkflow(g([node('t', 'trigger.manual'), node('a', 'ai.agent', { skillId: 's1', inputs: { city: 'Pune' } })]))
    const r = await requiredRunInputs('w1')
    const agent = r.fields.filter(f => f.source === 'agent')
    expect(agent).toEqual([{ path: 'topic', label: 'Review agent: topic', required: true, source: 'agent' }])
  })

  it('reads the published version, else the draft, and refuses an unknown workflow', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]), { current_version_id: null, draft_graph: g([node('t', 'trigger.manual'), node('m', 'whatsapp.text', { text: '{{contact.city}}' })]) })
    expect(paths(await requiredRunInputs('w1'))).toContain('contact:city')
    await expect(requiredRunInputs('nope')).rejects.toMatchObject({ status: 404 })
  })
})

describe('startTestRun', () => {
  const graph = () => g([node('t', 'trigger.webhook'), node('m', 'whatsapp.text', { text: '{{contact.city}} {{trigger.data.plan}}' })])

  it('is refused, naming each missing field, unless the test carries everything a real run would', async () => {
    addWorkflow(graph())
    const err = await startTestRun('w1', { phone: '9876543210', contact: { business_name: 'Sharma Sweets' } }, { id: null, label: 'admin' }).catch(e => e)
    expect(err).toBeInstanceOf(TestRunInputError)
    expect(err.status).toBe(422)
    expect(err.missing.map((f: any) => f.path)).toEqual(['source', 'city', 'plan'])
    expect(err.message).toBe('A test run needs everything a real run carries. Missing: Lead source, City, plan')
    expect(h.query).not.toHaveBeenCalled()
  })

  it('refuses a blank phone as missing', async () => {
    addWorkflow(graph())
    const err = await startTestRun('w1', { phone: ' ', contact: { business_name: 'S', source: 'x', city: 'Pune' }, triggerData: { plan: 'pro' } }, { id: null, label: 'admin' }).catch(e => e)
    expect(err.missing.map((f: any) => f.path)).toEqual(['phone'])
  })

  it('needs the workflow published', async () => {
    addWorkflow(graph(), { current_version_id: null })
    await expect(startTestRun('w1', { phone: '9876543210' }, { id: null, label: 'a' })).rejects.toMatchObject({ status: 409 })
  })

  const full = { phone: '9876543210', contact: { business_name: 'Sharma Sweets', source: 'webhook', city: 'Jaipur' }, triggerData: { plan: 'pro' } }

  it('runs a complete test through startRun with source test and the same trigger data', async () => {
    addWorkflow(graph())
    h.query.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO outreach_contacts')) return { rows: [{ ...CONTACT }] }
      if (sql.includes('INSERT INTO workflow_runs')) return { rows: [{ id: 'r1', workflow_id: 'w1', version_id: 'v-w1', subject_type: 'contact', subject_id: 'c1', status: 'running', context: {}, started_at: new Date(), updated_at: new Date() }] }
      return { rows: [] }
    })
    const r: any = await startTestRun('w1', full, { id: null, label: 'admin' })
    expect(r.run.id).toBe('r1')
    const insert = h.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO workflow_runs'))!
    expect(insert[1]).toEqual(['w1', 'v-w1', 'c1', 't', JSON.stringify({ trigger: { kind: 'trigger.webhook', data: { plan: 'pro' } }, vars: {}, nodes: {} }), 'test', null])
    expect(h.advance).toHaveBeenCalledWith('r1')
  })

  it('only ever goes to the program’s test numbers, before any contact is made', async () => {
    addWorkflow(graph())
    h.state.mockResolvedValue({ enabled: true, test_numbers: ['+919000000000'] })
    expect(await startTestRun('w1', full, { id: null, label: 'admin' })).toEqual({ skipped: 'not_test_number' })
    expect(h.query).not.toHaveBeenCalled()
  })
})

describe('startRun', () => {
  beforeEach(() => addWorkflow(g([node('t', 'trigger.manual')])))
  const subject = { type: 'contact' as const, id: 'c1' }
  const insertRow = (over: Record<string, unknown> = {}) => ({ id: 'r1', workflow_id: 'w1', version_id: 'v-w1', subject_type: 'contact', subject_id: 'c1', status: 'running', context: {}, started_at: new Date(), updated_at: new Date(), ...over })

  it('starts a run on the published version at the trigger, and advances it', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    const r: any = await startRun({ workflowId: 'w1', subject, source: 'manual' })
    expect(r.run.id).toBe('r1')
    const [sql, params] = h.query.mock.calls[0]
    expect(sql).toContain('ON CONFLICT DO NOTHING')
    expect(params).toEqual(['w1', 'v-w1', 'c1', 't', JSON.stringify({ trigger: { kind: 'trigger.manual', data: {} }, vars: {}, nodes: {} }), 'manual', null])
    expect(h.advance).toHaveBeenCalledWith('r1')
  })

  it('does not advance when asked not to', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    await startRun({ workflowId: 'w1', subject, source: 'list', sourceRef: 'list:L:c1', advance: false })
    expect(h.advance).not.toHaveBeenCalled()
  })

  it('skips with a reason, never throwing', async () => {
    expect(await startRun({ workflowId: 'w1', subject: { type: 'order', id: 'o1' }, source: 'manual' })).toEqual({ skipped: 'unsupported_subject' })
    expect(await startRun({ workflowId: 'nope', subject, source: 'manual' })).toEqual({ skipped: 'not_found' })
    addWorkflow(g([node('t', 'trigger.manual')]), { status: 'paused' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'not_active' })
    addWorkflow(g([node('t', 'trigger.manual')]), { current_version_id: null })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'not_published' })
    addWorkflow(g([node('t', 'trigger.manual')]))
    h.getContact.mockResolvedValueOnce(null)
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'no_contact' })
    h.getContact.mockResolvedValueOnce({ ...CONTACT, kind: 'shopper' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'wrong_audience' })
    h.getContact.mockResolvedValueOnce({ ...CONTACT, opted_out_at: '2026-12-01' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'opted_out' })
    h.suppressed.mockResolvedValueOnce(true)
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'opted_out' })
  })

  it('skips when the contact already has an open run, or the source ref was used', async () => {
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toEqual({ skipped: 'already_running' })
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await startRun({ workflowId: 'w1', subject, source: 'event', sourceRef: 'order.delivered:JS-1' })).toEqual({ skipped: 'duplicate_or_open' })
  })

  it('a test run also works on a published workflow that is not active, but only for test numbers', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]), { status: 'draft' })
    h.query.mockResolvedValueOnce({ rows: [insertRow({ source: 'test' })] })
    expect(await startRun({ workflowId: 'w1', subject, source: 'test' })).toHaveProperty('run')
    h.state.mockResolvedValue({ enabled: true, test_numbers: [] })
    expect(await startRun({ workflowId: 'w1', subject, source: 'test' })).toEqual({ skipped: 'not_test_number' })
  })

  it('a test run is not allowed on an unpublished workflow', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]), { current_version_id: null, status: 'draft' })
    expect(await startRun({ workflowId: 'w1', subject, source: 'test' })).toEqual({ skipped: 'not_published' })
  })

  it('a first advance that fails never fails the start', async () => {
    h.query.mockResolvedValueOnce({ rows: [insertRow()] })
    h.advance.mockRejectedValueOnce(new Error('boom'))
    expect(await startRun({ workflowId: 'w1', subject, source: 'manual' })).toHaveProperty('run')
  })
})

describe('startRunsForContacts', () => {
  it('starts one run per distinct contact without advancing, and reports the skips', async () => {
    addWorkflow(g([node('t', 'trigger.manual')]))
    h.query.mockResolvedValueOnce({ rows: [{ id: 'r1', workflow_id: 'w1', version_id: 'v-w1', subject_type: 'contact', subject_id: 'c1', status: 'running', context: {}, started_at: new Date(), updated_at: new Date() }] })
    h.query.mockResolvedValueOnce({ rows: [] })
    const out = await startRunsForContacts('w1', ['c1', 'c1', 'c2'], { id: null, label: 'admin' })
    expect(out).toEqual({ started: 1, skipped: [{ contactId: 'c2', reason: 'already_running' }] })
    expect(h.advance).not.toHaveBeenCalled()
  })
})

describe('upsertWorkflowContact', () => {
  it('makes a shopper from a number and a name, queued like a job’s contact', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'c5' }] })
    expect((await upsertWorkflowContact('shopper', { phone: '98765 43210', name: ' Asha ' })).id).toBe('c5')
    const [sql, params] = h.query.mock.calls[0]
    expect(sql).toContain("'shopper'")
    expect(params).toEqual(['store', '+919876543210', 'Asha', null])
  })

  it('makes a lead through the list import’s row normaliser, as a new (not queued) contact', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'c6' }] })
    await upsertWorkflowContact('lead', { phone: '9876543210', name: 'Ravi', businessName: 'Sharma Sweets', extra: { city: 'Jaipur' } })
    expect(h.validateRow).toHaveBeenCalledWith(1, expect.objectContaining({ phone: '+919876543210', business_name: 'Sharma Sweets', owner_name: 'Ravi', city: 'Jaipur', source: 'workflow' }), expect.any(Set))
    const [sql] = h.query.mock.calls[0]
    expect(sql).toContain("'lead'")
    expect(sql).toMatch(/'new'\)\s+ON CONFLICT/)
  })

  it('names a lead after the person or the number when there is no business name', async () => {
    h.query.mockResolvedValue({ rows: [{ id: 'c6' }] })
    await upsertWorkflowContact('lead', { phone: '9876543210', name: 'Ravi' })
    expect(h.validateRow.mock.calls[0][1].business_name).toBe('Ravi')
    await upsertWorkflowContact('lead', { phone: '9876543210' })
    expect(h.validateRow.mock.calls[1][1].business_name).toBe('+919876543210')
  })

  it('rejects a bad number, or a row the import would reject', async () => {
    await expect(upsertWorkflowContact('lead', { phone: '12345' })).rejects.toThrow('Not a valid Indian mobile number: 12345')
    h.validateRow.mockReturnValueOnce({ ok: false, rejection: { row: 1, reason: 'Already has a website' } })
    await expect(upsertWorkflowContact('lead', { phone: '9876543210', extra: { website: 'x.in' } })).rejects.toThrow('Already has a website')
  })
})
