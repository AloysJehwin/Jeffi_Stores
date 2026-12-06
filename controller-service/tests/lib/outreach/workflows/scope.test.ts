// @vitest-environment node
//
// What a node's templates see: input (the run's input item), json (the previous node's output), recipient, and the
// deprecated contact alias (input plus the recipient's number). Runs go through the real engine over the in-memory db.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { addRunTo, edge, line, makePool, newDb, node, type FakeDb } from './engine-harness'

const h = vi.hoisted(() => ({
  pool: null as any,
  executors: {} as Record<string, any>,
  workflows: new Map<string, any>(),
  versions: new Map<string, any>(),
}))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => h.pool }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn(async () => false) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: vi.fn(async () => ({ enabled: true })) }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ phoneHolder: vi.fn(async () => null), SHOWCASE_PROGRAM: 'showcase-offer', contactProgram: () => 'store' }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/store/triggers', () => ({ findTriggerCandidates: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/nodes', () => ({ NODE_EXECUTORS: h.executors }))
vi.mock('@controller/lib/outreach/workflows/library/registry', () => ({ executorOf: (t: string) => h.executors[t] ?? null }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({ NIL_UUID: '00000000-0000-0000-0000-000000000000' }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({
  getWorkflowRow: async (id: string) => h.workflows.get(id) ?? null,
  getVersion: async (id: string) => h.versions.get(id) ?? null,
  toWorkflow: (r: unknown) => r,
}))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ toRun: (r: unknown) => ({ ...(r as object) }), startRun: vi.fn() }))

import { advanceRun } from '@controller/lib/outreach/workflows/engine'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const NOW = new Date('2026-12-02T06:00:00.000Z')
const CONTACT = { id: 'c1', phone: '+919876543210', status: 'new', kind: 'lead', language: 'ta', opted_out_at: null, handoff_at: null, owner_name: 'Ravi', business_name: 'DB Name', extra: { stored: 'x' } }
let db: FakeDb
let seen: any

function run(values: Record<string, string>, over: Record<string, unknown> = {}) {
  const graph: WorkflowGraph = line(
    [node('t', 'trigger.manual'), node('a', 'set', { values: {} }), node('b', 'set', { values })],
    [edge('t', 'out', 'a'), edge('a', 'out', 'b')]
  )
  h.workflows.set('w1', { id: 'w1', slug: 'w1', scope: 'outreach', status: 'active', current_version_id: 'v1', draft_graph: graph, settings: { variables: { shop: 'Jeffi' } } })
  h.versions.set('v1', { id: 'v1', workflow_id: 'w1', version: 1, graph })
  return addRunTo(db, graph, 'r1', 'w1', 'v1', { context: { trigger: { kind: 'trigger.manual', data: { x: 'hello', phone: '+919000000012', business_name: 'Typed Name' } }, vars: {}, nodes: {} }, ...over }, NOW)
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = newDb({ c1: { ...CONTACT } })
  h.pool = makePool(db)
  h.workflows.clear()
  h.versions.clear()
  seen = undefined
  for (const k of Object.keys(h.executors)) delete h.executors[k]
  Object.assign(h.executors, {
    'trigger.manual': { execute: async () => ({ kind: 'next', port: 'out', output: {} }) },
    set: {
      execute: async (ctx: any) => {
        if (ctx.node.id === 'a') return { kind: 'next', port: 'out', output: { y: 'from-a', n: 7 } }
        seen = ctx
        return { kind: 'next', port: 'out', output: {} }
      },
    },
  })
})

describe('scope names', () => {
  it('{{input.x}} reads the run’s input item, {{json.x}} the previous node’s output after an edge', async () => {
    run({ i: '{{input.x}}', j: '{{json.y}}', k: '{{nodes.a.y}}', t: '{{trigger.data.x}}', e: '{{env.shop}}' })
    await advanceRun('r1')
    expect(seen.config.values).toMatchObject({ i: 'hello', j: 'from-a', k: 'from-a', t: 'hello', e: 'Jeffi' })
  })

  it('json is empty before any node has run', async () => {
    const r = run({ j: '{{json.y}}' }, { current_node_id: 'b' })
    r.context.prev = null
    await advanceRun('r1')
    expect(seen.config.values.j).toBe('')
    expect(seen.scope.json).toEqual({})
  })

  it('prev follows the edge taken, and is saved on the run', async () => {
    run({ j: '{{json.n}}' })
    await advanceRun('r1')
    expect(seen.config.values.j).toBe('7')
    expect(db.runs.r1.context.prev).toBe('a')
  })

  it('{{= $input.x }} and {{= $json.y }} work in JSONata, with types kept', async () => {
    run({ i: '{{= $input.x & "!" }}', j: '{{= $json.n * 2 }}', r: '{{= $recipient.phone }}' })
    await advanceRun('r1')
    expect(seen.config.values.i).toBe('hello!')
    expect(seen.config.values.j).toBe(14)
    expect(seen.config.values.r).toBe('+919876543210')
  })

  it('recipient is the number the node reaches: phone and language', async () => {
    run({ p: '{{recipient.phone}}', l: '{{recipient.language}}', n: '{{recipient.business_name}}' })
    await advanceRun('r1')
    expect(seen.config.values).toMatchObject({ p: '+919876543210', l: 'ta', n: '' })
    expect(seen.scope.recipient).toEqual({ phone: '+919876543210', language: 'ta' })
  })

  it('contact is the input item plus the recipient’s phone, id and language, not the contact columns', async () => {
    run({ n: '{{contact.business_name}}', x: '{{contact.x}}', p: '{{contact.phone}}', s: '{{contact.stored}}', o: '{{contact.owner_name}}' })
    await advanceRun('r1')
    expect(seen.config.values).toMatchObject({ n: 'Typed Name', x: 'hello', p: '+919876543210', s: '', o: '' })
    expect(seen.scope.contact).toEqual({ x: 'hello', phone: '+919876543210', business_name: 'Typed Name', id: 'c1', language: 'ta' })
  })

  it('a run with no subject has an empty recipient and a contact that is just the input', async () => {
    run({ p: '{{recipient.phone}}', c: '{{contact.phone}}', x: '{{contact.x}}' }, { subject_type: 'none', subject_id: null })
    await advanceRun('r1')
    expect(seen.scope.recipient).toEqual({})
    expect(seen.config.values).toMatchObject({ p: '', c: '+919000000012', x: 'hello' })
  })

  it('the node context carries only the workflow id, slug and test numbers', async () => {
    run({ a: '1' })
    await advanceRun('r1')
    expect(seen.workflow).toEqual({ id: 'w1', slug: 'w1', testNumbers: [] })
  })
})
