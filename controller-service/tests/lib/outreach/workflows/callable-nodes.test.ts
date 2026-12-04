import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), getRow: vi.fn(), getVersion: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflowRow: (...a: unknown[]) => h.getRow(...a), getVersion: (...a: unknown[]) => h.getVersion(...a) }))

import { buildInputs, callableInputsByWorkflow, childContract, CALLABLE_EXECUTORS } from '@controller/lib/outreach/workflows/nodes/callable'
import { declaredInputs } from '@controller/lib/outreach/workflows/node-manifest/callable'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'

const ctx = (config: Record<string, unknown>, data: Record<string, unknown> = {}) => ({ config, run: { context: { trigger: { data } } } }) as any
const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })

beforeEach(() => vi.clearAllMocks())

describe('declared inputs', () => {
  it('keeps well-formed unique names and defaults an unknown type to text', () => {
    expect(declaredInputs({ inputs: [{ name: 'a', type: 'number', required: true, description: ' the a ' }, { name: 'a', type: 'text' }, { name: '1bad', type: 'text' }, { name: 'b', type: 'weird' }, null] })).toMatchObject([
      { name: 'a', type: 'number', required: true, description: 'the a' },
      { name: 'b', type: 'text' },
    ])
    expect(declaredInputs({})).toEqual([])
  })

  it('buildInputs requires, coerces and keeps what is not declared', () => {
    const inputs = declaredInputs({ inputs: [{ name: 'n', type: 'number', required: true }, { name: 'ok', type: 'boolean' }] })
    expect(buildInputs(inputs, { n: '4', ok: 'true', other: 1 })).toEqual({ data: { n: 4, ok: true, other: 1 } })
    expect(buildInputs(inputs, { ok: 'true' })).toEqual({ error: expect.stringMatching(/^missing or invalid inputs: n /) })
    expect(buildInputs(inputs, { n: 'x' })).toEqual({ error: expect.stringMatching(/^missing or invalid inputs: n /) })
  })

  it('buildInputs normalises a declared phone and names every problem', () => {
    const inputs = declaredInputs({ inputs: [{ name: 'phone', type: 'phone', required: true }, { name: 'n', type: 'number', required: true }] })
    expect(buildInputs(inputs, { phone: '98765 43210', n: 1 })).toEqual({ data: { phone: '+919876543210', n: 1 } })
    const bad = buildInputs(inputs, { phone: '12', n: 'x' }) as { error: string }
    expect(bad.error).toMatch(/phone/)
    expect(bad.error).toMatch(/\bn\b/)
  })
})

describe('callable nodes', () => {
  it('trigger.workflow passes its data on and fails on a missing required input', async () => {
    const cfg = { inputs: [{ name: 'order', type: 'text', required: true }] }
    expect(await CALLABLE_EXECUTORS['trigger.workflow'].execute(ctx(cfg, { order: 'JS-1' }))).toEqual({ kind: 'next', port: 'out', output: { order: 'JS-1' } })
    expect(await CALLABLE_EXECUTORS['trigger.workflow'].execute(ctx(cfg, {}))).toEqual({ kind: 'fail', error: expect.stringMatching(/^missing or invalid inputs: order /) })
  })

  it('trigger.workflow copies the coerced data, not the raw values', async () => {
    const cfg = { inputs: [{ name: 'attempts', type: 'number', required: true }] }
    expect(await CALLABLE_EXECUTORS['trigger.workflow'].execute(ctx(cfg, { attempts: '3', parentRunId: 'r0' }))).toEqual({ kind: 'next', port: 'out', output: { attempts: 3, parentRunId: 'r0' } })
    expect(await CALLABLE_EXECUTORS['trigger.workflow'].execute(ctx(cfg, { attempts: 'many' }))).toMatchObject({ kind: 'fail', error: expect.stringContaining('attempts') })
  })

  it('trigger.error passes the failure data on', async () => {
    const data = { failedRun: { id: 'r1', url: '/workflows/runs/r1' }, error: 'boom' }
    expect(await CALLABLE_EXECUTORS['trigger.error'].execute(ctx({}, data))).toEqual({ kind: 'next', port: 'out', output: data })
  })

  it('workflow.return ends the run with its fields as the result', async () => {
    expect(await CALLABLE_EXECUTORS['workflow.return'].execute(ctx({ outcome: '', fields: { channel: 'sms' } }))).toEqual({ kind: 'end', outcome: 'returned', result: { channel: 'sms' } })
    expect(await CALLABLE_EXECUTORS['workflow.return'].execute(ctx({ outcome: 'sent' }))).toEqual({ kind: 'end', outcome: 'sent', result: {} })
  })

  it('reads a child’s contract from its published version, null for any other trigger', async () => {
    h.getRow.mockResolvedValue({ id: 'w2', current_version_id: 'v1' })
    h.getVersion.mockResolvedValue({ graph: { nodes: [node('t', 'trigger.workflow', { inputs: [{ name: 'phone', type: 'text', required: true }] })], edges: [] } })
    expect(await childContract('w2')).toEqual({ inputs: [{ name: 'phone', type: 'text', required: true }] })
    h.getVersion.mockResolvedValue({ graph: { nodes: [node('t', 'trigger.manual')], edges: [] } })
    expect(await childContract('w2')).toBeNull()
    h.getRow.mockRejectedValue(new Error('db'))
    expect(await childContract('w2')).toBeNull()
  })

  it('lists every callable workflow’s inputs for the editor', async () => {
    h.query.mockResolvedValue({ rows: [{ id: 'a', graph: { nodes: [node('t', 'trigger.workflow', { inputs: [{ name: 'x', type: 'json' }] })] } }, { id: 'b', graph: { nodes: [node('t', 'trigger.manual')] } }] })
    expect([...(await callableInputsByWorkflow())]).toEqual([['a', [{ name: 'x', type: 'json' }]]])
  })
})

describe('validating callable workflows', () => {
  const line = (nodes: ReturnType<typeof node>[]) => ({ nodes, edges: nodes.slice(1).map((n, i) => ({ id: `e${i}`, from: nodes[i].id, fromPort: 'out', to: n.id })) })

  it('refuses duplicate, malformed or mistyped input declarations', () => {
    const bad = validateGraph(line([node('t', 'trigger.workflow', { inputs: [{ name: 'a', type: 'text' }, { name: 'a', type: 'text' }, { name: '9x', type: 'text' }, { name: 'c', type: 'nope' }] }), node('r', 'workflow.return', {})]) as any)
    const msgs = bad.errors.map((e: any) => e.message).join(' | ')
    expect(msgs).toMatch(/listed twice/)
    expect(msgs).toMatch(/letters, numbers/)
    expect(msgs).toMatch(/unknown type/)
    const ok = validateGraph(line([node('t', 'trigger.workflow', { inputs: [{ name: 'a', type: 'text', required: true }] }), node('r', 'workflow.return', { fields: { x: '{{trigger.data.a}}' } })]) as any)
    expect(ok.errors).toEqual([])
  })

  it('an error workflow cannot use contact nodes behind its trigger', () => {
    const g = validateGraph(line([node('t', 'trigger.error'), node('m', 'whatsapp.text', { text: 'hi' }), node('e', 'end', { outcome: 'x' })]) as any)
    expect(g.errors.some((e: any) => e.nodeId === 'm' && /set To/.test(e.message))).toBe(true)
  })
})
