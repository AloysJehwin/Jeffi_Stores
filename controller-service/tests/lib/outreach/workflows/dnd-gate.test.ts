// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  query: vi.fn(),
  client: vi.fn(),
  release: vi.fn(),
  standing: vi.fn(),
  mark: vi.fn(),
  upsert: vi.fn(),
  isTest: vi.fn(),
  agentIdOf: vi.fn(),
  getAgent: vi.fn(),
  bell: vi.fn(),
  logAdd: vi.fn(),
  workflows: new Map<string, any>(),
  versions: new Map<string, any>(),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query, connect: async () => ({ query: h.client, release: h.release }) }) }))
vi.mock('@controller/lib/outreach/dnd-checked', () => ({
  DndRefusedError: class DndRefusedError extends Error {},
  dndStanding: (...a: unknown[]) => h.standing(...a),
  markDndChecked: (...a: unknown[]) => h.mark(...a),
}))
vi.mock('@controller/lib/outreach/workflows/recipient', () => ({ upsertRecipient: (...a: unknown[]) => h.upsert(...a) }))
vi.mock('@controller/lib/outreach/workflows/test-numbers', () => ({ isTestRecipient: (...a: unknown[]) => h.isTest(...a) }))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ currentRunLog: () => ({ add: h.logAdd }) }))
vi.mock('@controller/lib/outreach/workflows/nodes/agent-pick', () => ({ agentIdOf: (...a: unknown[]) => h.agentIdOf(...a) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: (...a: unknown[]) => h.getAgent(...a) }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ advertises: (m: { purpose: string; audience: string }) => m.purpose === 'promotional' || m.audience === 'lead' }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: (...a: unknown[]) => h.bell(...a) }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null, getVersion: async (id: string) => h.versions.get(id) ?? null }
})

import { DndRefusedError } from '@controller/lib/outreach/dnd-checked'
import { ExecutionInputError } from '@controller/lib/outreach/workflows/execution-rows'
import { callSkillIds, checkStartNumbers, dndEnd, hasAdvertisingCall, LISTED_WORDS, noteUncheckedOnce, startStanding, UNCHECKED_WORDS } from '@controller/lib/outreach/workflows/dnd-gate'

const OWN = '22222222-2222-4222-8222-222222222222'
const OFF = '33333333-3333-4333-8333-333333333333'
const actor = { id: 'a1', label: 'admin:a1' }
const NOW = new Date('2026-12-29T20:00:00.000Z') // 30 Dec, 01:30 in India

const node = (id: string, type: string, config: Record<string, unknown> = {}, more: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 }, ...more })
const callGraph = (): any => ({
  nodes: [
    node('t', 'trigger.manual'),
    node('call', 'phone_call', { operation: 'place' }),
    node('agent', 'ai_agent', { skillId: 'showcase-offer' }),
    node('lang', 'phone_call', { operation: 'switch_language' }),
    node('old', 'call.place', { skillId: OWN }),
    node('off', 'call.place', { skillId: OFF }, { disabled: true }),
    node('answer', 'call_flow', { operation: 'answer' }),
  ],
  edges: [
    { id: 'e1', from: 'agent', fromPort: 'agent', to: 'call', kind: 'agent' },
    { id: 'e2', from: 'lang', fromPort: 'tool', to: 'agent', kind: 'tool' },
  ],
})
const agentOf = (purpose: string, audience: string) => ({ status: 'active', archived: false, resolved: { skill: { meta: { purpose, audience } } } })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.workflows.clear()
  h.versions.clear()
  h.agentIdOf.mockImplementation(async (ref: string) => (ref === 'showcase-offer' ? 'id-offer' : ref.startsWith('2222') ? ref : null))
  h.getAgent.mockImplementation(async (id: string) => (id === 'id-offer' ? agentOf('service', 'lead') : agentOf('service', 'owner')))
  h.isTest.mockResolvedValue(false)
  h.standing.mockResolvedValue(new Map())
  h.upsert.mockResolvedValue({ id: 'c1' })
  h.mark.mockResolvedValue(['c1'])
  h.query.mockResolvedValue({ rows: [] })
  h.client.mockResolvedValue({ rows: [] })
  h.bell.mockResolvedValue(undefined)
})

describe('which calls count', () => {
  it('the agents of the calls that dial out: an attached AI Agent, else an older call its own; not a disabled call, a tool or an answered call', () => {
    expect(callSkillIds(callGraph())).toEqual(['showcase-offer', OWN])
  })

  it('an advertising call as the dialler decides it: by slug or id; a placeholder counts; no call asks nobody', async () => {
    expect(await hasAdvertisingCall(callGraph())).toBe(true)
    expect(h.agentIdOf).toHaveBeenCalledWith('showcase-offer')
    const own = callGraph()
    own.nodes = own.nodes.filter((n: any) => n.id !== 'call' && n.id !== 'agent')
    expect(await hasAdvertisingCall(own)).toBe(false)
    h.getAgent.mockResolvedValue(agentOf('promotional', 'owner'))
    expect(await hasAdvertisingCall(own)).toBe(true)
    h.getAgent.mockClear()
    expect(await hasAdvertisingCall({ nodes: [node('c', 'call.place', { skillId: '{{vars.agent}}' })], edges: [] } as any)).toBe(true)
    expect(h.getAgent).not.toHaveBeenCalled()
    expect(await hasAdvertisingCall({ nodes: [node('t', 'trigger.manual')], edges: [] } as any)).toBe(false)
    expect(await hasAdvertisingCall({ nodes: [node('c', 'call.place', { skillId: 'gone' })], edges: [] } as any)).toBe(false)
  })
})

describe('startStanding', () => {
  beforeEach(() => {
    h.workflows.set('w1', { id: 'w1', current_version_id: 'v1', draft_graph: { nodes: [], edges: [] }, settings: { testNumbers: ['+919000000004'] } })
    h.versions.set('v1', { id: 'v1', graph: callGraph() })
  })

  it('names each typed number for the form: clear, on the list, not checked or a test number', async () => {
    h.standing.mockResolvedValue(new Map([['+919000000001', 'clear'], ['+919000000002', 'dnd'], ['+919000000003', 'unknown'], ['+919000000004', 'unknown']]))
    h.isTest.mockImplementation(async (p: string) => p === '+919000000004')
    const r = await startStanding('w1', ['+919000000001', '+919000000002', '+919000000003', '+919000000004'])
    expect(r).toEqual({ advertises: true, numbers: { '+919000000001': 'clear', '+919000000002': 'dnd', '+919000000003': 'unknown', '+919000000004': 'test' } })
    expect(h.isTest).toHaveBeenCalledWith('+919000000004', { testNumbers: ['+919000000004'] })
  })

  it('a workflow without an advertising call needs nothing; an unpublished one is read from its draft; an unknown one is a 404', async () => {
    h.versions.set('v1', { id: 'v1', graph: { nodes: [node('t', 'trigger.manual')], edges: [] } })
    expect(await startStanding('w1', ['+919000000001'])).toEqual({ advertises: false, numbers: {} })
    expect(h.standing).not.toHaveBeenCalled()
    h.workflows.set('w2', { id: 'w2', current_version_id: null, draft_graph: callGraph(), settings: null })
    expect((await startStanding('w2', [])).advertises).toBe(true)
    await expect(startStanding('w9', [])).rejects.toMatchObject({ status: 404 })
  })
})

describe('checkStartNumbers', () => {
  const rows = [
    { phone: '+919000000001', business_name: 'Clear Co' },
    { phone: '+919000000003', business_name: 'Asha Stores', owner_name: 'Asha', city: 'Madurai', language: 'ta' },
    { phone: '' },
    { phone: '+919000000004' },
  ]
  beforeEach(() => {
    h.standing.mockResolvedValue(new Map([['+919000000001', 'clear'], ['+919000000003', 'unknown'], ['+919000000004', 'unknown']]))
    h.isTest.mockImplementation(async (p: string) => p === '+919000000004')
  })

  it('refuses a number nobody checked with its row, before anything is made', async () => {
    const err = await checkStartNumbers(rows, 'phone', [], null, actor).catch(e => e)
    expect(err).toBeInstanceOf(ExecutionInputError)
    expect(err.message).toBe('Row 2: Not checked against the do-not-disturb list yet: tick that the shop agreed to a call or that you checked this number')
    expect(err.rows).toEqual([{ row: 1, missing: [], problems: [], error: expect.stringContaining('Not checked') }])
    expect(h.upsert).not.toHaveBeenCalled()
    expect(h.mark).not.toHaveBeenCalled()
  })

  it('a ticked number passes, and is cleared with its evidence only when the start is made (its contact first)', async () => {
    const clear = await checkStartNumbers(rows, 'phone', [{ phone: '9000000003', evidence: 'consent' }], null, actor)
    expect(h.mark).not.toHaveBeenCalled()
    await clear()
    expect(h.upsert).toHaveBeenCalledWith('+919000000003', { display: { business_name: 'Asha Stores', name: 'Asha', city: 'Madurai', language: 'ta' } })
    expect(h.mark).toHaveBeenCalledWith('+919000000003', 'consent', actor)
    expect(h.mark).toHaveBeenCalledTimes(1)
    expect(h.upsert.mock.invocationCallOrder[0]).toBeLessThan(h.mark.mock.invocationCallOrder[0])
  })

  it('a number on the list stays refused, tick or not', async () => {
    h.standing.mockResolvedValue(new Map([['+919000000001', 'dnd'], ['+919000000003', 'unknown']]))
    const err = await checkStartNumbers(rows, 'phone', [{ phone: '+919000000001', evidence: 'checked' }, { phone: '+919000000003', evidence: 'checked' }], null, actor).catch(e => e)
    expect(err.rows).toEqual([{ row: 0, missing: [], problems: [], error: 'This number is on the do-not-disturb list, so it is not called' }])
    expect(err.message).toBe('Row 1: This number is on the do-not-disturb list, so it is not called')
  })

  it('a number put on the list since the check is refused with its row; a workflow with no phone input checks nothing', async () => {
    h.mark.mockRejectedValue(new DndRefusedError('This number is on the do-not-disturb list, so it is not called'))
    const clear = await checkStartNumbers(rows, 'phone', [{ phone: '+919000000003', evidence: 'checked' }], null, actor)
    await expect(clear()).rejects.toMatchObject({ message: 'Row 2: This number is on the do-not-disturb list, so it is not called', rows: [{ row: 1, missing: [], problems: [], error: expect.any(String) }] })
    h.standing.mockClear()
    await (await checkStartNumbers(rows, null, [], null, actor))()
    expect(h.standing).not.toHaveBeenCalled()
  })
})

describe('a run nobody watches, refused at the call', () => {
  const listRun = { workflow_id: 'w1', source: 'list', source_ref: 'list:L1:row9', execution_id: null } as any

  it('ends quietly with the reason in words, logged as a warning', async () => {
    const r = await dndEnd(listRun, 'dnd_unchecked', NOW)
    expect(r).toEqual({ kind: 'end', outcome: 'dnd_unchecked', output: { reason: UNCHECKED_WORDS }, result: { reason: UNCHECKED_WORDS } })
    expect(h.logAdd).toHaveBeenCalledWith({ level: 'warn', kind: 'node', message: UNCHECKED_WORDS })
    h.bell.mockClear()
    expect(await dndEnd(listRun, 'dnd', NOW)).toMatchObject({ outcome: 'dnd', result: { reason: LISTED_WORDS } })
    expect(h.bell).not.toHaveBeenCalled()
  })

  it('tells the team once per list and Indian day, under a lock, not once per number', async () => {
    expect(await noteUncheckedOnce(listRun, NOW)).toBe(true)
    expect(h.client).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', ['dnd-note:list:L1:2026-12-30'])
    expect(h.bell).toHaveBeenCalledTimes(1)
    expect(h.bell.mock.calls[0][0]).toMatchObject({ type: 'outreach_dnd_unchecked', category: 'support', severity: 'warning', link: '/workflows?tab=lists', entityId: 'list:L1:2026-12-30' })
    expect(h.client.mock.calls.map(c => c[0]).at(-1)).toBe('COMMIT')
    h.client.mockImplementation(async (sql: string) => ({ rows: sql.includes('FROM admin_notifications') ? [{ '?column?': 1 }] : [] }))
    expect(await noteUncheckedOnce({ ...listRun, source_ref: 'list:L1:row10' }, NOW)).toBe(false)
    expect(h.bell).toHaveBeenCalledTimes(1)
    expect(h.release).toHaveBeenCalledTimes(2)
  })

  it('a list execution counts as its list; an event or a webhook as its workflow; typed rows were checked at the form', async () => {
    h.query.mockResolvedValue({ rows: [{ list_id: 'L2' }] })
    await noteUncheckedOnce({ workflow_id: 'w1', source: 'manual', source_ref: 'exec:e1:3', execution_id: 'e1' } as any, NOW)
    expect(h.bell.mock.calls[0][0].entityId).toBe('list:L2:2026-12-30')
    h.query.mockResolvedValue({ rows: [] })
    await noteUncheckedOnce({ workflow_id: 'w1', source: 'event', source_ref: 'order.created:o1', execution_id: null } as any, NOW)
    expect(h.bell.mock.calls[1][0]).toMatchObject({ entityId: 'workflow:w1:2026-12-30', link: '/workflows/w1' })
    h.query.mockResolvedValue({ rows: [{ list_id: null }] })
    expect(await noteUncheckedOnce({ workflow_id: 'w1', source: 'manual', source_ref: 'exec:e2:0', execution_id: 'e2' } as any, NOW)).toBe(false)
    expect(h.bell).toHaveBeenCalledTimes(2)
  })

  it('a failing bell rolls back and never fails the run', async () => {
    h.bell.mockRejectedValue(new Error('db down'))
    expect(await noteUncheckedOnce(listRun, NOW)).toBe(false)
    expect(h.client.mock.calls.map(c => c[0])).toContain('ROLLBACK')
    expect(h.release).toHaveBeenCalledTimes(1)
  })
})
