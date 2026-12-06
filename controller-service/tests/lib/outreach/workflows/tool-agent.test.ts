import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ aiChat: vi.fn(), query: vi.fn(), startRun: vi.fn(), advanceRun: vi.fn(), getWorkflowRow: vi.fn(), getVersion: vi.fn(), log: vi.fn() }))
vi.mock('@/lib/shared/ai-client', () => ({ aiChat: (...a: unknown[]) => h.aiChat(...a) }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: (...a: unknown[]) => h.query(...a) }) }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ createJob: vi.fn(), cancelJob: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/runs', () => ({ startRun: (...a: unknown[]) => h.startRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: (...a: unknown[]) => h.advanceRun(...a) }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({ getWorkflowRow: (...a: unknown[]) => h.getWorkflowRow(...a), getVersion: (...a: unknown[]) => h.getVersion(...a) }))
vi.mock('@controller/lib/outreach/workflows/run-log', () => ({ currentRunLog: () => ({ add: (...a: unknown[]) => h.log(...a) }) }))
vi.mock('@controller/lib/outreach/workflows/nodes/shared', () => ({
  actorOf: () => 'workflow:w1',
  agentInputs: () => ({}),
  callContext: () => ({ facts: {} }),
  at: (n: Date, m: number) => new Date(n.getTime() + m * 60_000),
  errText: (e: any) => String(e?.message || 'error'),
  minutesOf: (v: unknown, f: number) => f,
}))

import { aiToolAgent, loadWorkflowTools, runWorkflowTool, toolDef, toolParameters } from '@controller/lib/outreach/workflows/nodes/agents'

const NOW = new Date('2026-12-04T06:00:00.000Z')
const LOOKUP = 'wf-lookup'
const inputs = [
  { name: 'order', type: 'text', required: true, description: 'The order number, like JS-1001' },
  { name: 'qty', type: 'number' },
  { name: 'gift', type: 'boolean' },
  { name: 'extra', type: 'json' },
]

const run = (over: Record<string, unknown> = {}) => ({ id: 'r1', steps: 3, source: 'manual', subject_type: 'contact', subject_id: 'c1', context: { trigger: { data: {} }, vars: {}, nodes: {} }, ...over })
const ctx = (config: Record<string, unknown>, runOver: Record<string, unknown> = {}) =>
  ({ config, now: NOW, run: run(runOver), node: { id: 'agent1' }, workflow: { id: 'w-parent' }, contact: { id: 'c1' }, signal: new AbortController().signal }) as any

let memoryRow: { summary: string | null; turns: unknown[] } | null
let saved: unknown[][]

beforeEach(() => {
  vi.clearAllMocks()
  memoryRow = null
  saved = []
  h.getWorkflowRow.mockImplementation(async (id: string) => (id === LOOKUP ? { id, slug: 'look-up-order', name: 'Look up order', description: 'Finds an order by its number', current_version_id: 'v1' } : null))
  h.getVersion.mockResolvedValue({ graph: { nodes: [{ id: 't', type: 'trigger.workflow', config: { inputs } }] } })
  h.startRun.mockResolvedValue({ run: { id: 'child-1' } })
  h.advanceRun.mockResolvedValue({ status: 'completed' })
  h.query.mockImplementation(async (sql: string, p: unknown[]) => {
    if (sql.includes('FROM workflow_runs WHERE id')) return { rows: [{ status: 'completed', outcome: 'returned', error: null, result: { status: 'shipped', eta: 'tomorrow' } }] }
    if (sql.includes('FROM workflow_memory')) return { rows: memoryRow ? [memoryRow] : [] }
    if (sql.includes('INSERT INTO workflow_memory')) {
      saved.push(p)
      return { rows: [] }
    }
    return { rows: [] }
  })
})

describe('the tool schema built from declared inputs', () => {
  it('maps types, required and descriptions', () => {
    expect(toolParameters(inputs as any)).toEqual({
      type: 'object',
      properties: {
        order: { type: 'string', description: 'The order number, like JS-1001' },
        qty: { type: 'number', description: 'qty' },
        gift: { type: 'boolean', description: 'gift' },
        extra: { description: 'extra (a JSON value)' },
      },
      required: ['order'],
      additionalProperties: false,
    })
  })

  it('offers a published callable workflow as a function, and leaves out one that is gone or not callable', async () => {
    const tools = await loadWorkflowTools([LOOKUP, 'missing', LOOKUP])
    expect(tools).toHaveLength(1)
    expect(toolDef(tools[0])).toMatchObject({ type: 'function', function: { name: 'wf_look_up_order', description: 'Finds an order by its number', parameters: { required: ['order'] } } })
    h.getVersion.mockResolvedValueOnce({ graph: { nodes: [{ id: 't', type: 'trigger.manual', config: {} }] } })
    expect(await loadWorkflowTools([LOOKUP])).toEqual([])
  })
})

describe('a tool call starts the child workflow', () => {
  it('links it to the run, dedupes it by source_ref, advances it inline and returns its result', async () => {
    const [tool] = await loadWorkflowTools([LOOKUP])
    const out = await runWorkflowTool(ctx({}), tool, { order: 'JS-1001', qty: '2' }, 1)
    expect(h.startRun).toHaveBeenCalledWith(
      expect.objectContaining({
        workflowId: LOOKUP,
        subject: { type: 'contact', id: 'c1' },
        source: 'manual',
        sourceRef: 'call:r1:agent1:3:1',
        parentRunId: 'r1',
        triggerData: { order: 'JS-1001', qty: 2, parentRunId: 'r1', _depth: 1 },
        advance: false,
      })
    )
    expect(h.advanceRun).toHaveBeenCalledWith('child-1')
    expect(out).toEqual({ status: 'completed', runId: 'child-1', outcome: 'returned', result: { status: 'shipped', eta: 'tomorrow' } })
  })

  it('uses source test for a test run and no subject for a run without a contact', async () => {
    const [tool] = await loadWorkflowTools([LOOKUP])
    await runWorkflowTool(ctx({}, { source: 'test', subject_type: 'none', subject_id: null }), tool, { order: 'JS-1' }, 2)
    expect(h.startRun).toHaveBeenCalledWith(expect.objectContaining({ source: 'test', subject: { type: 'none', id: null }, sourceRef: 'call:r1:agent1:3:2' }))
  })

  it('refuses a missing required input, too deep a chain and the same workflow, without starting anything', async () => {
    const [tool] = await loadWorkflowTools([LOOKUP])
    expect(await runWorkflowTool(ctx({}), tool, {}, 1)).toEqual({ status: 'failed', error: 'missing or invalid inputs: order is required' })
    const deep = ctx({}, { context: { trigger: { data: { _depth: 3 } }, vars: {}, nodes: {} } })
    expect(await runWorkflowTool(deep, tool, { order: 'x' }, 1)).toEqual({ status: 'failed', error: 'too_deep' })
    expect(await runWorkflowTool({ ...ctx({}), workflow: { id: LOOKUP } }, tool, { order: 'x' }, 1)).toEqual({ status: 'failed', error: 'same_workflow' })
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('answers pending with the run id when the child is not done and the node is aborted', async () => {
    const [tool] = await loadWorkflowTools([LOOKUP])
    h.query.mockImplementation(async (sql: string) => (sql.includes('FROM workflow_runs WHERE id') ? { rows: [{ status: 'waiting', outcome: null, error: null, result: null }] } : { rows: [] }))
    const c = ctx({})
    const ac = new AbortController()
    ac.abort()
    c.signal = ac.signal
    expect(await runWorkflowTool(c, tool, { order: 'JS-1' }, 1)).toEqual({ status: 'pending', runId: 'child-1' })
  })

  it('finds the child a replayed step already started', async () => {
    const [tool] = await loadWorkflowTools([LOOKUP])
    h.startRun.mockResolvedValueOnce({ skipped: 'duplicate_or_open' })
    h.query.mockImplementation(async (sql: string) => {
      if (sql.includes('source_ref = $2')) return { rows: [{ id: 'child-0' }] }
      if (sql.includes('FROM workflow_runs WHERE id')) return { rows: [{ status: 'completed', outcome: 'returned', error: null, result: { ok: 1 } }] }
      return { rows: [] }
    })
    expect(await runWorkflowTool(ctx({}), tool, { order: 'JS-1' }, 1)).toMatchObject({ status: 'completed', runId: 'child-0' })
    expect(h.advanceRun).not.toHaveBeenCalled()
  })
})

describe('ai.tool_agent', () => {
  const config = { instruction: 'You are the support agent.', message: 'Where is JS-1001?', tools: [LOOKUP] }
  const toolTurn = { content: '', toolCalls: [{ id: 't1', name: 'wf_look_up_order', arguments: { order: 'JS-1001' } }], usage: { promptTokens: 100, completionTokens: 10, costInr: 0.01 } }

  it('lets the model call the workflow, hands the result back, logs the call and answers', async () => {
    h.aiChat.mockResolvedValueOnce(toolTurn).mockResolvedValueOnce({ content: 'It shipped and arrives tomorrow.', usage: { promptTokens: 150, completionTokens: 12, costInr: 0.02 } })
    const c = ctx(config)
    const { withNodeSignal } = await import('@controller/lib/outreach/workflows/nodes/types')
    const r: any = await withNodeSignal(c.signal, () => aiToolAgent.execute(c))
    expect(r).toMatchObject({ kind: 'next', port: 'done', output: { ok: true, text: 'It shipped and arrives tomorrow.' } })
    expect(r.output.toolCalls).toHaveLength(1)
    expect(r.output.toolCalls[0]).toMatchObject({ tool: 'wf_look_up_order', workflowId: LOOKUP, input: { order: 'JS-1001' }, output: { status: 'completed', result: { status: 'shipped' } } })
    expect(r.output.usage).toEqual({ inputTokens: 250, outputTokens: 22, cost: 0.03 })
    expect(r.vars._aiUsage).toEqual({ inputTokens: 250, outputTokens: 22, cost: 0.03 })
    expect(h.log).toHaveBeenCalledWith(expect.objectContaining({ kind: 'tool', data: expect.objectContaining({ tool: 'wf_look_up_order', input: { order: 'JS-1001' }, tokens: { inputTokens: 100, outputTokens: 10 } }) }))
    const second = h.aiChat.mock.calls[1][0].messages
    expect(second.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 't1' })
    expect(JSON.parse(second.at(-1).content)).toMatchObject({ status: 'completed' })
    expect(h.aiChat.mock.calls[0][0]).toMatchObject({ feature: 'outreach_workflow', cacheNamespace: 'platform', modelHint: 'agent' })
    expect(h.aiChat.mock.calls[0][0].tools).toHaveLength(1)
  })

  it('stops offering tools past the cap and tells the model the limit', async () => {
    h.aiChat.mockResolvedValueOnce(toolTurn).mockResolvedValueOnce({ ...toolTurn, toolCalls: [{ id: 't2', name: 'wf_look_up_order', arguments: { order: 'JS-2' } }, { id: 't3', name: 'wf_look_up_order', arguments: { order: 'JS-3' } }] })
    h.aiChat.mockResolvedValueOnce({ content: 'Done.' })
    const r: any = await aiToolAgent.execute(ctx({ ...config, maxToolCalls: 2 }))
    expect(r.output.toolCalls.map((t: any) => t.output.error ?? t.output.status)).toEqual(['completed', 'completed', 'tool_limit'])
    expect(h.startRun).toHaveBeenCalledTimes(2)
    expect(h.aiChat.mock.calls[2][0].tools).toBeUndefined()
  })

  it('answers an unknown tool name with an error, not a crash', async () => {
    h.aiChat.mockResolvedValueOnce({ content: '', toolCalls: [{ id: 'x', name: 'wf_nope', arguments: {} }] }).mockResolvedValueOnce({ content: 'Sorry.' })
    const r: any = await aiToolAgent.execute(ctx(config))
    expect(r.port).toBe('done')
    expect(r.output.toolCalls[0].output).toEqual({ status: 'failed', error: 'unknown_tool' })
  })

  it('remembers the shopper’s earlier question on the next run', async () => {
    h.aiChat.mockResolvedValueOnce({ content: 'Your order JS-1001 is on its way.' })
    await aiToolAgent.execute(ctx({ instruction: 'You are the support agent.', message: 'Where is JS-1001?', remember: true, rememberTurns: 6 }))
    expect(saved).toHaveLength(1)
    const [type, id, key, summary, turns] = saved[0] as [string, string, string, string | null, string]
    expect([type, id, key, summary]).toEqual(['contact', 'c1', '', null])
    expect(JSON.parse(turns).map((t: any) => [t.role, t.text])).toEqual([['user', 'Where is JS-1001?'], ['assistant', 'Your order JS-1001 is on its way.']])

    // Next run: the stored turns are in the prompt.
    memoryRow = { summary: null, turns: JSON.parse(turns) }
    h.aiChat.mockResolvedValueOnce({ content: 'Yes, still on its way.' })
    await aiToolAgent.execute(ctx({ instruction: 'You are the support agent.', message: 'Any news?', remember: true }))
    const system = h.aiChat.mock.calls.at(-1)![0].messages[0].content as string
    expect(system).toContain('Customer: Where is JS-1001?')
    expect(system).toContain('Assistant: Your order JS-1001 is on its way.')
  })

  it('takes the error exit on a gateway error', async () => {
    h.aiChat.mockRejectedValueOnce(new Error('gateway down'))
    expect(await aiToolAgent.execute(ctx(config))).toMatchObject({ port: 'error', output: { ok: false, error: 'gateway down' } })
  })
})
