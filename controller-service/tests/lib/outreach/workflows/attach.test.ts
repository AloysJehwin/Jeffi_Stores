import { describe, it, expect } from 'vitest'
import { attachedAgent, compileCallAgent, subNodes } from '@controller/lib/outreach/workflows/attach'
import { QUIET_TOOLS } from '@controller/lib/outreach/workflows/node-manifest/attach'
import { TOOLS } from '@controller/lib/outreach/agent/catalog'
import template from '@controller/lib/outreach/workflows/templates/showcase-call.json'
import { nodePorts, nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { validateGraph } from '@controller/lib/outreach/workflows/validate'
import type { EdgeKind, WorkflowEdge, WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const n = (id: string, type: string, config: Record<string, unknown> = {}): WorkflowNode => ({ id, type, config, position: { x: 0, y: 0 } })
const e = (from: string, fromPort: string, to: string): WorkflowEdge => ({ id: `${from}.${fromPort}.${to}`, from, fromPort, to })
const sub = (from: string, to: string, kind: Exclude<EdgeKind, 'main'>): WorkflowEdge => ({ id: `${from}.${kind}.${to}`, from, fromPort: kind, to, kind })

const PHONE = '+919876543210'
const call = (config: Record<string, unknown> = {}) => n('call', 'call.place', { to: PHONE, ...config })
const ends = (ports: string[]) => ports.map(p => n(`end_${p}`, 'end', { outcome: p }))
const exits = (ports: string[]) => ports.map(p => e('call', p, `end_${p}`))
const CLASSIC = ['answered', 'no_answer', 'failed']

/** trigger -> call -> an end per classic exit, plus whatever hangs under the call. */
const graph = (extra: WorkflowNode[], edges: WorkflowEdge[], callConfig: Record<string, unknown> = {}): WorkflowGraph => ({
  nodes: [n('t', 'trigger.manual'), call(callConfig), ...ends(CLASSIC), ...extra],
  edges: [e('t', 'out', 'call'), ...exits(CLASSIC), ...edges],
})
const errs = (g: WorkflowGraph) => validateGraph(g).errors
const texts = (g: WorkflowGraph) => errs(g).map(x => x.message)

const agent = (config: Record<string, unknown> = {}) => n('agent', 'agent.voice', { skillId: 'showcase-offer', ...config })
const attached = (tools: WorkflowNode[], callConfig: Record<string, unknown> = {}, agentConfig: Record<string, unknown> = {}) =>
  graph([agent(agentConfig), ...tools], [sub('agent', 'call', 'agent'), ...tools.map(t => sub(t.id, 'agent', 'tool'))], callConfig)

const identity = (_node: WorkflowNode, config: Record<string, unknown>) => config

describe('sub-node specs', () => {
  it('has the agent, a node per voice tool, and the two canvas tools', () => {
    expect(nodeSpec('agent.voice')).toMatchObject({ subNode: 'agent', slots: { tool: null }, category: 'ai' })
    expect(nodeSpec('tool.startPreview')).toMatchObject({ subNode: 'tool', builtinTool: 'startPreview', category: 'tool' })
    expect(nodeSpec('tool.http')).toMatchObject({ subNode: 'tool' })
    expect(nodeSpec('tool.workflow')).toMatchObject({ subNode: 'tool' })
    // endCall is voice-only; placeCall is not a voice tool; opt-out is always on.
    expect(nodeSpec('tool.endCall')).toBeTruthy()
    expect(nodeSpec('tool.placeCall')).toBeNull()
    expect(nodeSpec('tool.optOut')).toBeNull()
  })

  it('every tool waits for its result by default', () => {
    const def = (t: string) => nodeSpec(t)!.fields.find(f => f.key === 'cancelOnInterrupt')!.default
    expect(def('tool.getSiteStatus')).toBe(true)
    expect(def('tool.publishSite')).toBe(true)
  })
})

describe('call exits', () => {
  it('classic: answered, no answer, failed', () => {
    expect(nodePorts({ type: 'call.place', config: {} })).toEqual(CLASSIC)
    expect(nodePorts({ type: 'call.place', config: { exits: 'classic', outcomes: ['x'] } })).toEqual(CLASSIC)
  })

  it('outcomes: each slugged, unique outcome, then the fixed exits', () => {
    expect(nodePorts({ type: 'call.place', config: { exits: 'outcomes', outcomes: ['Interested', ' Call me back ', 'interested', ''] } })).toEqual(['interested', 'call_me_back', 'ended', 'no_answer', 'voicemail', 'busy', 'failed', 'timeout'])
  })

  it('an outcome that is already a fixed exit appears once', () => {
    expect(nodePorts({ type: 'call.place', config: { exits: 'outcomes', outcomes: ['busy'] } })).toEqual(['busy', 'ended', 'no_answer', 'voicemail', 'failed', 'timeout'])
  })
})

describe('attached nodes in a graph', () => {
  const tools = [n('start', 'tool.startPreview', { filler: 'One moment', timeoutSeconds: 20 }), n('site', 'tool.getSiteStatus')]

  it('reads the agent and its tools off the sub-node edges', () => {
    const g = attached(tools)
    expect(attachedAgent(g, 'call')?.id).toBe('agent')
    expect(subNodes(g, 'agent', 'tool').map(t => t.id)).toEqual(['start', 'site'])
    expect(attachedAgent(g, 'agent')).toBeNull()
  })

  it('a call with an agent and tools attached is valid, and sub-nodes count as reached', () => {
    expect(errs(attached(tools))).toEqual([])
  })

  it('a call needs an agent of its own or an attached one', () => {
    expect(texts(graph([], []))).toContain('Attach an AI Agent to this call')
    expect(errs(graph([], [], { skillId: 'showcase-offer' }))).toEqual([])
    expect(errs(attached([]))).toEqual([])
  })

  it('refuses an agent or a tool that is not attached', () => {
    expect(texts(graph([agent()], []))).toContain('Attach this to a call')
    expect(texts(graph([n('x', 'tool.getSiteStatus')], []))).toContain('Attach this to an agent')
  })

  it('refuses a tool attached to a call, and an agent attached to an agent', () => {
    expect(texts(graph([n('x', 'tool.getSiteStatus')], [sub('x', 'call', 'tool')])).join('|')).toMatch(/cannot take a tool/)
    expect(texts(graph([agent(), n('a2', 'agent.voice', { skillId: 's' })], [sub('agent', 'call', 'agent'), sub('a2', 'agent', 'agent')])).join('|')).toMatch(/cannot take an agent/)
  })

  it('refuses a sub-node connected as the wrong kind, or by the wrong port', () => {
    expect(texts(graph([agent()], [sub('agent', 'call', 'tool')])).join('|')).toMatch(/cannot be attached as a tool/)
    expect(texts(graph([agent()], [{ ...sub('agent', 'call', 'agent'), fromPort: 'out' }])).join('|')).toMatch(/attaches by its "agent" connection/)
  })

  it('a call takes one agent; a sub-node has one parent', () => {
    const two = graph([agent(), n('a2', 'agent.voice', { skillId: 's' })], [sub('agent', 'call', 'agent'), sub('a2', 'call', 'agent')])
    expect(texts(two).join('|')).toMatch(/takes one agent/)
    const g = attached([n('x', 'tool.getSiteStatus')])
    g.nodes.push(n('a2', 'agent.voice', { skillId: 's' }))
    g.edges.push(sub('agent', 'call', 'agent'), sub('a2', 'call', 'agent'), sub('x', 'a2', 'tool'))
    expect(texts(g)).toContain('This can be attached to only one parent')
  })

  it('a sub-node has no main edges in or out', () => {
    const g = attached([n('x', 'tool.getSiteStatus')])
    g.edges.push(e('x', 'out', 'end_failed'))
    expect(texts(g).join('|')).toMatch(/no exits or entries of its own/)
  })

  it('tool names are unique per agent, and the catalog names are kept', () => {
    const http = (id: string, name: string) => n(id, 'tool.http', { name, description: 'd', url: 'https://example.com/x' })
    expect(errs(attached([http('h1', 'lookup_stock'), http('h2', 'lookup_price')]))).toEqual([])
    expect(texts(attached([http('h1', 'lookup'), http('h2', 'lookup')])).join('|')).toMatch(/already called "lookup"/)
    expect(texts(attached([http('h1', 'getLead')])).join('|')).toMatch(/built-in tool/)
    expect(texts(attached([http('h1', 'Bad Name')])).join('|')).toMatch(/starts with a lowercase letter/)
    expect(texts(attached([n('a', 'tool.getSiteStatus'), n('b', 'tool.getSiteStatus')])).join('|')).toMatch(/already called "getSiteStatus"/)
  })

  it('outcome exits need real, distinct codes', () => {
    const outcomes = (list: unknown[]) => errs(attached([], { exits: 'outcomes', outcomes: list })).filter(x => x.field === 'outcomes').map(x => x.message)
    expect(outcomes([])).toEqual(['Add at least one outcome'])
    expect(outcomes(['!!!'])[0]).toMatch(/needs letters or numbers/)
    expect(outcomes(['Failed'])[0]).toMatch(/already an exit/)
    expect(outcomes(['Timeout'])[0]).toMatch(/already an exit/)
    expect(outcomes(['interested', 'callback'])).toEqual([])
  })

  it('in outcomes mode a main edge must leave by one of the declared exits', () => {
    const g = graph([agent()], [sub('agent', 'call', 'agent')], { exits: 'outcomes', outcomes: ['interested'] })
    expect(texts(g).join('|')).toMatch(/has no exit called "answered"/)
  })
})

describe('compileCallAgent', () => {
  it('is null when nothing is attached', async () => {
    expect(await compileCallAgent(graph([], []), 'call', identity)).toBeNull()
  })

  it('compiles the agent, built-in tools, a web tool and a workflow tool', async () => {
    const tools = [
      n('start', 'tool.startPreview', { filler: 'One moment', timeoutSeconds: 20 }),
      n('site', 'tool.getSiteStatus'),
      n('stock', 'tool.http', { name: 'lookup_stock', description: 'Checks stock', connectionId: 'c1', method: 'post', url: '/stock', params: { sku: 'The product code', size: 'The size asked for' }, headers: { Authorization: '{{secrets.STOCK_KEY}}' }, body: '{"shop":1}', timeoutSeconds: 4 }),
      n('wf', 'tool.workflow', { workflowId: 'w1', filler: 'Checking' }),
    ]
    const g = attached(tools, { exits: 'outcomes', outcomes: ['Interested', 'Not now'] }, { greeting: 'Hello!', language: 'ta', instruction: 'Be brief', aboutUs: '  We also print visiting cards.  ', maxToolCallsPerTurn: 2 })
    const seen: string[] = []
    const out = await compileCallAgent(g, 'call', (node, config) => (seen.push(node.id), config), {
      workflow: async id => (id === 'w1' ? { slug: 'order_status', description: 'Gives the order status', inputSchema: { type: 'object', properties: { order: { type: 'string' } }, required: ['order'] } } : null),
    })
    expect(seen).toEqual(['agent', 'start', 'site', 'stock', 'wf'])
    expect(out).toMatchObject({
      nodeId: 'agent',
      skillId: 'showcase-offer',
      greeting: 'Hello!',
      language: 'ta',
      instruction: 'Be brief',
      aboutUs: 'We also print visiting cards.',
      maxToolCallsPerTurn: 2,
      tools: ['startPreview', 'getSiteStatus'],
      outcomes: ['interested', 'not_now'],
    })
    expect(out!.meta.startPreview).toEqual({ filler: 'One moment', timeoutS: 20 })
    expect(out!.meta.getSiteStatus).toBeUndefined()
    expect(out!.meta.lookup_stock).toEqual({ timeoutS: 4 })
    expect(out!.custom.map(c => [c.kind, c.name])).toEqual([['http', 'lookup_stock'], ['workflow', 'wf_order_status']])
    const http = out!.custom[0]
    expect(http.inputSchema).toEqual({
      type: 'object',
      properties: { sku: { type: 'string', description: 'The product code' }, size: { type: 'string', description: 'The size asked for' } },
      required: ['sku', 'size'],
      additionalProperties: false,
    })
    expect(http.config).toMatchObject({ connectionId: 'c1', method: 'POST', url: '/stock', headers: { Authorization: '{{secrets.STOCK_KEY}}' }, body: '{"shop":1}' })
    expect(out!.custom[1]).toMatchObject({ description: 'Gives the order status', config: { workflowId: 'w1' } })
    expect(out!.custom[1].inputSchema).toMatchObject({ required: ['order'] })
  })

  it('runs a node doing a quiet tool\'s job as quietly, so the agent never waits for a save, a change or the link', async () => {
    const g = template.workflow.graph as unknown as WorkflowGraph
    const out = (await compileCallAgent(g, 'call', identity))!
    for (const name of ['recordConsent', 'startPreview', 'addDetails', 'setAccountEmail', 'requestChange']) expect(out.meta[name], name).toEqual({ quiet: true })
    for (const name of ['getSiteStatus', 'publishSite']) expect(out.meta[name], name).toBeUndefined()
    // Asked to run in the background, it does.
    const bg = attached([n('save', 'contacts', { resource: 'contact', operation: 'update', toolName: 'addDetails', runtime: 'background', filler: 'One sec' })])
    expect((await compileCallAgent(bg, 'call', identity))!.meta.addDetails).toEqual({ filler: 'One sec', background: true })
  })

  it('knows the quiet tools the catalog has', () => {
    expect([...QUIET_TOOLS].sort()).toEqual(Object.values(TOOLS).filter(t => t.quiet).map(t => t.name).sort())
  })

  it('defaults: three tool calls per turn, no outcomes in classic mode, no empty overrides', async () => {
    const out = await compileCallAgent(attached([]), 'call', identity)
    expect(out).toEqual({ nodeId: 'agent', skillId: 'showcase-offer', maxToolCallsPerTurn: 3, tools: [], custom: [], meta: {} })
  })

  it('renders every sub-node config through the callback', async () => {
    const g = attached([n('site', 'tool.getSiteStatus', { filler: '{{input.line}}' })], {}, { greeting: 'Hi {{input.name}}' })
    const out = await compileCallAgent(g, 'call', (_node, config) => JSON.parse(JSON.stringify(config).replace('{{input.name}}', 'Ravi').replace('{{input.line}}', 'Wait')))
    expect(out).toMatchObject({ greeting: 'Hi Ravi', announced: false })
    expect(out!.meta.getSiteStatus.filler).toBe('Wait')
  })

  it('notes whether the greeting announces the recording in its own words, not through a name filled in', async () => {
    const fill = (_node: unknown, config: Record<string, unknown>) => ({ ...config, greeting: String(config.greeting).replace('{{input.name}}', 'Record World') })
    const announced = async (greeting: string) => (await compileCallAgent(attached([], {}, { greeting }), 'call', fill))!.announced
    expect(await announced('Hi, a quick call: is this {{input.name}}?')).toBe(false)
    expect(await announced('Hi {{input.name}}, this call may be recorded.')).toBe(true)
  })

  it('leaves out a workflow tool whose workflow cannot be called, and a repeated name', async () => {
    const tools = [n('wf', 'tool.workflow', { workflowId: 'gone' }), n('a', 'tool.getSiteStatus'), n('b', 'tool.getSiteStatus')]
    const out = await compileCallAgent(attached(tools), 'call', identity, { workflow: async () => null })
    expect(out!.custom).toEqual([])
    expect(out!.tools).toEqual(['getSiteStatus'])
  })

  it('skips a tool that is turned off', async () => {
    const off = { ...n('site', 'tool.getSiteStatus'), disabled: true }
    expect((await compileCallAgent(attached([off]), 'call', identity))!.tools).toEqual([])
  })
})
