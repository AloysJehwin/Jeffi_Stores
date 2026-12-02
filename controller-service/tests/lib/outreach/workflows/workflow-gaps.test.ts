// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), getAgent: vi.fn(), resolveAgent: vi.fn(), emit: vi.fn(), record: vi.fn(), cancelJob: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: (...a: unknown[]) => h.record(...a) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: (...a: unknown[]) => h.getAgent(...a) }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ TOOL_NAMES: [] }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ istDayStart: () => new Date(), maskPhone: (p: string) => p }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ cancelJob: (...a: unknown[]) => h.cancelJob(...a), contactProgram: () => 'store', SHOWCASE_PROGRAM: 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: vi.fn() }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ validateRow: vi.fn() }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: vi.fn() }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn(), suppressedAmong: async () => new Set() }))
vi.mock('@controller/lib/outreach/workflows/nodes/agent-pick', () => ({ resolveAgent: (...a: unknown[]) => h.resolveAgent(...a) }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitWorkflowEvent: (...a: unknown[]) => h.emit(...a) }))

import { graphAgentIds, graphListedAgents } from '@controller/lib/outreach/workflows/graph'
import { cancelRun } from '@controller/lib/outreach/workflows/runs'
import { setWorkflowStatus } from '@controller/lib/outreach/workflows/store'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })
const actor = { id: 'u1', label: 'admin' }

describe('graphAgentIds', () => {
  const g: WorkflowGraph = {
    nodes: [
      node('t', 'trigger.manual'),
      node('a', 'ai.agent', { skillId: ' id-1 ' }),
      node('c', 'call.place', { skillId: 'id-2' }),
      node('r', 'ai.respond', { skillId: 'id-3' }),
      node('router', 'agent.router', { agents: ['customer-support', ' shopping-assistant ', 'id-1', 7, ''] }),
      node('team', 'agent.team', { agents: ['lead-qualifier', 'customer-support'] }),
      node('x', 'ai.agent', { skillId: '' }),
      node('other', 'agent.router', { agents: 'not a list' }),
    ],
    edges: [],
  }

  it('lists the skill nodes’ agents and the router’s and team’s, once each', () => {
    expect(graphAgentIds(g)).toEqual(['id-1', 'id-2', 'id-3', 'customer-support', 'shopping-assistant', 'lead-qualifier'])
  })

  it('graphListedAgents is only the router and team lists', () => {
    expect(graphListedAgents(g)).toEqual(['customer-support', 'shopping-assistant', 'id-1', 'lead-qualifier'])
  })

  it('is empty for a graph with no agents', () => {
    expect(graphAgentIds({ nodes: [node('t', 'trigger.manual')], edges: [] })).toEqual([])
  })
})

describe('activation checks every agent a graph uses', () => {
  /** trigger -> each node by its first listed exit in turn -> end, so the graph validates. */
  const chain = (steps: [ReturnType<typeof node>, string][]): WorkflowGraph => {
    const nodes = [node('t', 'trigger.manual'), ...steps.map(([n]) => n), node('e', 'end', { outcome: 'x' })]
    const ids = ['t', ...steps.map(([n]) => n.id), 'e']
    const ports = ['out', ...steps.map(([, p]) => p)]
    return { nodes, edges: ids.slice(0, -1).map((from, i) => ({ id: `${from}>${ids[i + 1]}`, from, fromPort: ports[i], to: ids[i + 1] })) }
  }
  const wf = { id: 'w1', scope: 'outreach', slug: 'w', name: 'W', audience: 'shopper', status: 'draft', draft_graph: { nodes: [], edges: [] }, current_version_id: 'v1', webhook_token_hash: null, created_at: new Date(), updated_at: new Date(), archived_at: null }
  const published = (graph: WorkflowGraph) =>
    h.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('FROM workflows WHERE id')) return { rows: [wf] }
      if (String(sql).includes('FROM workflow_versions WHERE id')) return { rows: [{ id: 'v1', workflow_id: 'w1', version: 1, graph, validation: {}, created_at: new Date() }] }
      if (String(sql).startsWith('UPDATE workflows SET status')) return { rows: [{ ...wf, status: 'active' }] }
      return { rows: [] }
    })
  const router = (agents: string[]) => chain([[node('route', 'agent.router', { agents, text: 'x' }), 'none']])
  const active = (title: string) => ({ ref: 'x', id: 'i', status: 'active', title, description: '', inputs: {} })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('refuses a router whose agent is paused, naming it', async () => {
    published(router(['customer-support', 'shopping-assistant']))
    h.resolveAgent.mockImplementation(async (ref: string) => (ref === 'customer-support' ? active('Customer support') : { ...active('Shopping assistant'), status: 'paused' }))
    await expect(setWorkflowStatus('w1', 'active', actor)).rejects.toThrow('Activate the agents this workflow uses first: Shopping assistant (paused)')
    expect(h.resolveAgent).toHaveBeenCalledWith('customer-support')
    expect(h.resolveAgent).toHaveBeenCalledWith('shopping-assistant')
    expect(h.getAgent).not.toHaveBeenCalled()
  })

  it('refuses a team agent that is gone or archived', async () => {
    published(chain([[node('team', 'agent.team', { agents: ['lead-qualifier', 'ghost'] }), 'done']]))
    h.resolveAgent.mockImplementation(async (ref: string) => (ref === 'ghost' ? null : active('Lead qualifier')))
    await expect(setWorkflowStatus('w1', 'active', actor)).rejects.toThrow('Activate the agents this workflow uses first: ghost (gone or archived)')
  })

  it('activates when every listed agent is active', async () => {
    published(router(['customer-support']))
    h.resolveAgent.mockResolvedValue(active('Customer support'))
    expect((await setWorkflowStatus('w1', 'active', actor)).status).toBe('active')
  })

  it('still checks a skill node by id, and both kinds together', async () => {
    published(chain([[node('a', 'ai.agent', { skillId: 's1' }), 'done'], [node('route', 'agent.router', { agents: ['customer-support'], text: 'x' }), 'none']]))
    h.getAgent.mockResolvedValue({ archived: true, status: 'active', resolved: { skill: { meta: { title: 'Showcase agent' } } } })
    h.resolveAgent.mockResolvedValue({ ...active('Customer support'), status: 'draft' })
    await expect(setWorkflowStatus('w1', 'active', actor)).rejects.toThrow('Showcase agent (archived), Customer support (draft)')
    expect(h.getAgent).toHaveBeenCalledWith('s1')
  })
})

describe('cancelRun on a sub-workflow child', () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: 'child',
    workflow_id: 'w2',
    version_id: 'v2',
    subject_type: 'contact',
    subject_id: 'c1',
    status: 'cancelled',
    outcome: 'cancelled',
    source: 'manual',
    source_ref: 'sub:parent-run:call:3',
    steps: 1,
    started_at: new Date(),
    updated_at: new Date(),
    prior_wait: null,
    ...over,
  })

  beforeEach(() => {
    vi.clearAllMocks()
    h.record.mockResolvedValue(undefined)
    h.emit.mockResolvedValue({ resumed: 1 })
  })

  it('tells the parent, which waits for workflow.finished, so it does not sit out its timeout', async () => {
    h.query.mockResolvedValueOnce({ rows: [row()] })
    const run = await cancelRun('child', actor)
    expect(run?.status).toBe('cancelled')
    expect(h.emit).toHaveBeenCalledTimes(1)
    expect(h.emit).toHaveBeenCalledWith({ kind: 'workflow.finished', subjectType: 'contact', subjectId: 'c1', data: { runId: 'child', status: 'cancelled', outcome: 'cancelled' } })
  })

  it('says nothing for an ordinary run', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ source_ref: 'list:l1:c1' })] })
    await cancelRun('child', actor)
    h.query.mockResolvedValueOnce({ rows: [row({ source_ref: null })] })
    await cancelRun('child', actor)
    expect(h.emit).not.toHaveBeenCalled()
  })

  it('says nothing for a run that was not open (nothing was cancelled)', async () => {
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await cancelRun('child', actor)).toBeNull()
    expect(h.emit).not.toHaveBeenCalled()
  })

  it('still cancels when the event cannot be sent', async () => {
    h.query.mockResolvedValueOnce({ rows: [row()] })
    h.emit.mockRejectedValueOnce(new Error('engine down'))
    expect((await cancelRun('child', actor))?.status).toBe('cancelled')
  })

  it('still cancels the job of a call it was waiting on, as before', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ prior_wait: { match: { jobId: 'job-1' } } })] })
    h.cancelJob.mockResolvedValue(undefined)
    await cancelRun('child', actor)
    expect(h.cancelJob).toHaveBeenCalledWith('job-1', 'admin', 'workflow_cancelled')
    expect(h.emit).toHaveBeenCalledTimes(1)
  })
})
