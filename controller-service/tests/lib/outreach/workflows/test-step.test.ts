// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ wf: null as unknown, nodeContext: vi.fn(), execute: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: vi.fn(async () => ({ rows: [] })) }) }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflowRow: async () => h.wf }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ getRun: vi.fn(async () => null) }))
vi.mock('@controller/lib/outreach/workflows/engine/state', () => ({ nodeContext: (...a: unknown[]) => h.nodeContext(...a) }))
vi.mock('@controller/lib/outreach/workflows/engine/execute', () => ({ execute: (...a: unknown[]) => h.execute(...a) }))

import { testStep } from '@controller/lib/outreach/workflows/dry-run'

const INPUTS = [
  { name: 'phone', type: 'phone', required: true, example: '+919000000012' },
  { name: 'business_name', type: 'text', example: 'Apple Store' },
]
const graph = (config: Record<string, unknown> = {}) => ({
  nodes: [
    { id: 't', type: 'trigger.manual', config: { inputs: INPUTS, subject: 'phone', ...config }, position: { x: 0, y: 0 } },
    { id: 'n1', type: 'flow.noop', config: {}, position: { x: 0, y: 0 } },
  ],
  edges: [{ id: 'e1', from: 't', fromPort: 'out', to: 'n1' }],
})
const seen = () => {
  const [run, , , contact] = h.nodeContext.mock.calls[0] as [{ context: { trigger: { data: Record<string, unknown> } } }, unknown, unknown, { phone: string }]
  return { data: run.context.trigger.data, phone: contact.phone }
}

beforeEach(() => {
  vi.clearAllMocks()
  h.nodeContext.mockImplementation(async (run: unknown, _l: unknown, node: unknown, contact: unknown) => ({ run, node, contact, config: {}, scope: {} }))
  h.execute.mockResolvedValue({ kind: 'next', port: 'out', output: {} })
})

describe('testStep: the input when no run is picked', () => {
  it('is empty without pinned data: the examples are never used as values', async () => {
    h.wf = { id: 'w1', current_version_id: null, settings: {}, draft_graph: graph() }
    expect(await testStep({ workflowId: 'w1', nodeId: 'n1' })).toMatchObject({ ok: true, port: 'out' })
    expect(seen()).toEqual({ data: {}, phone: '' })
  })

  it('is the pinned row, or the input the editor sent', async () => {
    h.wf = { id: 'w1', current_version_id: null, settings: {}, draft_graph: graph({ sample: [{ phone: '9000000012', business_name: 'Sri Ganesh Sweets' }] }) }
    await testStep({ workflowId: 'w1', nodeId: 'n1' })
    expect(seen()).toEqual({ data: { phone: '9000000012', business_name: 'Sri Ganesh Sweets' }, phone: '+919000000012' })
    h.nodeContext.mockClear()
    await testStep({ workflowId: 'w1', nodeId: 'n1', input: { business_name: 'Acme' } })
    expect(seen()).toEqual({ data: { business_name: 'Acme' }, phone: '' })
  })
})
