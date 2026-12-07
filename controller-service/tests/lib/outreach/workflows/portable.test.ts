// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), insert: vi.fn(), getRow: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/workflows/store', async importOriginal => {
  const real = await importOriginal<typeof import('@controller/lib/outreach/workflows/store')>()
  return { ...real, getWorkflowRow: h.getRow, insertDraft: h.insert }
})

import { duplicateWorkflow, exportWorkflow, fromPortable, importWorkflow, loadRefMaps, toPortable } from '@controller/lib/outreach/workflows/portable'

const A1 = '11111111-1111-4111-8111-111111111111'
const L1 = '22222222-2222-4222-8222-222222222222'
const W2 = '33333333-3333-4333-8333-333333333333'
const actor = { id: 'u1', label: 'admin' }
const pos = { x: 0, y: 0 }
const graph = {
  nodes: [
    { id: 't', type: 'trigger.manual', config: {}, position: pos },
    { id: 'a', type: 'ai.agent', config: { skillId: A1, prompt: 'Hi' }, position: pos, pinned: { port: 'done', output: { secret: 'x' } } },
    { id: 'h', type: 'http.request', config: { url: 'https://x.test', headers: '{"authorization": "Bearer {{secrets.CRM_TOKEN}}"}' }, position: pos },
    { id: 'e', type: 'end', config: { outcome: 'x' }, position: pos },
  ],
  edges: [{ id: 'e1', from: 't', fromPort: 'out', to: 'a' }],
}

function rows() {
  h.query.mockImplementation(async (sql: string) => {
    if (sql.includes('FROM outreach_skills')) return { rows: [{ id: A1, slug: 'showcase-offer' }] }
    if (sql.includes('FROM outreach_lists')) return { rows: [{ id: L1, name: 'May leads' }] }
    if (sql.includes('FROM workflows')) return { rows: [{ id: W2, slug: 'error-handler' }] }
    return { rows: [] }
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  rows()
  h.insert.mockImplementation(async (input: unknown) => ({ id: 'new', ...(input as object) }))
})

describe('toPortable / fromPortable', () => {
  it('writes agent ids as slugs, drops pins and lists what the graph needs (secret names only)', async () => {
    const maps = await loadRefMaps()
    const out = toPortable(graph as any, maps)
    expect(out.graph.nodes[1].config.skillId).toBe('showcase-offer')
    expect(out.graph.nodes[1].pinned).toBeUndefined()
    expect(out.requires.agents).toEqual(['showcase-offer'])
    expect(out.requires.secrets).toEqual(['CRM_TOKEN'])
    expect(JSON.stringify(out)).not.toContain(A1)
    expect(toPortable(graph as any, maps, { includePinned: true }).graph.nodes[1].pinned).toBeDefined()
  })

  it('round-trips: slugs back to this install ids, and an unknown name is emptied and reported', async () => {
    const maps = await loadRefMaps()
    const back = fromPortable(toPortable(graph as any, maps).graph, maps)
    expect(back.unresolved).toEqual([])
    expect(back.graph.nodes[1].config.skillId).toBe(A1)
    const lost = fromPortable({ nodes: [{ id: 'a', type: 'ai.agent', config: { skillId: 'gone-agent' }, position: pos }], edges: [] }, maps)
    expect(lost.graph.nodes[0].config.skillId).toBe('')
    expect(lost.unresolved).toEqual([{ kind: 'agent', name: 'gone-agent', nodeId: 'a', field: 'skillId' }])
  })

  it('names lists and sub-workflows too', async () => {
    const maps = await loadRefMaps()
    const g = { nodes: [{ id: 'l', type: 'trigger.list', config: { listId: L1 }, position: pos }, { id: 's', type: 'flow.subworkflow', config: { workflowId: W2 }, position: pos }], edges: [] }
    const p = toPortable(g as any, maps)
    expect(p.graph.nodes[0].config.listId).toBe('May leads')
    expect(p.graph.nodes[1].config.workflowId).toBe('error-handler')
    expect(p.requires.lists).toEqual(['May leads'])
    expect(p.requires.workflows).toEqual(['error-handler'])
    expect(fromPortable(p.graph, maps).graph.nodes[0].config.listId).toBe(L1)
  })

  it("names an agent's tool workflows and maps them back", async () => {
    const maps = await loadRefMaps()
    const g = { nodes: [{ id: 'ta', type: 'ai.tool_agent', config: { tools: [W2] }, position: pos }], edges: [] }
    const p = toPortable(g as any, maps)
    expect(p.graph.nodes[0].config.tools).toEqual(['error-handler'])
    expect(p.requires.workflows).toEqual(['error-handler'])
    expect(fromPortable(p.graph, maps).graph.nodes[0].config.tools).toEqual([W2])
    const lost = fromPortable({ nodes: [{ id: 'ta', type: 'ai.tool_agent', config: { tools: ['gone'] }, position: pos }], edges: [] }, maps)
    expect(lost.graph.nodes[0].config.tools).toEqual([])
    expect(lost.unresolved).toEqual([{ kind: 'workflow', name: 'gone', nodeId: 'ta', field: 'tools' }])
  })
})

describe('exportWorkflow', () => {
  it('builds the jeffi-workflow file with the error workflow named by slug', async () => {
    h.getRow.mockResolvedValue({ id: 'w1', name: 'Showcase', description: 'd', audience: 'lead', draft_graph: graph, settings: { errorWorkflowId: W2, retentionDays: 7, testNumbers: ['+919876543210'] } })
    const f = await exportWorkflow('w1')
    expect(f.format).toBe('jeffi-workflow')
    expect(f.v).toBe(1)
    expect(f.workflow.settings).toEqual({ retentionDays: 7, errorWorkflow: 'error-handler' })
    expect(f.requires.workflows).toEqual(['error-handler'])
  })
  it('omits the audience, even for a row that still has the column', async () => {
    h.getRow.mockResolvedValue({ id: 'w1', name: 'Showcase', description: null, audience: 'owner', draft_graph: graph, settings: {} })
    const f = await exportWorkflow('w1')
    expect(f.workflow).not.toHaveProperty('audience')
    expect(Object.keys(f.workflow).sort()).toEqual(['description', 'graph', 'name', 'settings'])
  })
  it('404s a missing workflow', async () => {
    h.getRow.mockResolvedValue(null)
    await expect(exportWorkflow('x')).rejects.toMatchObject({ status: 404 })
  })
})

describe('importWorkflow', () => {
  const file = (over: Record<string, unknown> = {}) => ({ format: 'jeffi-workflow', v: 1, workflow: { name: 'Showcase', audience: 'lead' as unknown, settings: {}, graph: { nodes: [...graph.nodes.slice(0, 2).map(n => ({ ...n, pinned: undefined })), graph.nodes[3]], edges: graph.edges }, ...over } })

  it('resolves names, creates a draft and lists what did not resolve', async () => {
    const f = file()
    f.workflow.graph.nodes[1] = { ...f.workflow.graph.nodes[1], config: { skillId: 'gone-agent' } } as any
    const r = await importWorkflow(f as any, actor)
    expect(r.unresolved).toEqual([{ kind: 'agent', name: 'gone-agent', nodeId: 'a', field: 'skillId' }])
    expect(h.insert.mock.calls[0][0].graph.nodes[1].config.skillId).toBe('')
    expect(r.validation.ok).toBe(false)
  })

  it('ignores the audience of an older file, and reads one without it', async () => {
    await importWorkflow(file({ audience: 'shopper' }) as any, actor)
    expect(h.insert.mock.calls[0][0]).not.toHaveProperty('audience')
    const bare = file()
    delete (bare.workflow as Record<string, unknown>).audience
    await importWorkflow(bare as any, actor)
    expect(h.insert.mock.calls[1][0]).toMatchObject({ name: 'Showcase' })
    expect(h.insert.mock.calls[1][0]).not.toHaveProperty('audience')
  })

  it('resolves the error workflow slug and refuses a foreign or duplicate-id file', async () => {
    await importWorkflow(file({ settings: { errorWorkflow: 'error-handler', retentionDays: 5, testNumbers: ['+919876543210'] } }) as any, actor)
    expect(h.insert.mock.calls[0][0].settings).toEqual({ retentionDays: 5, errorWorkflowId: W2 })
    await expect(importWorkflow({ ...file(), format: 'n8n' } as any, actor)).rejects.toMatchObject({ status: 422 })
    await expect(importWorkflow({ ...file(), v: 9 } as any, actor)).rejects.toMatchObject({ status: 422 })
    const dup = file()
    dup.workflow.graph.nodes.push({ ...dup.workflow.graph.nodes[0] })
    await expect(importWorkflow(dup as any, actor)).rejects.toMatchObject({ status: 422 })
  })
})

describe('duplicateWorkflow', () => {
  it('makes a copy of the draft with the same graph and settings', async () => {
    h.getRow.mockResolvedValue({ id: 'w1', name: 'Showcase', description: 'd', audience: 'owner', draft_graph: graph, settings: { retentionDays: 7 } })
    await duplicateWorkflow('w1', actor)
    expect(h.insert).toHaveBeenCalledWith({ name: 'Showcase (copy)', description: 'd', graph, settings: { retentionDays: 7 } }, actor, { duplicateOf: 'w1' })
  })
  it('404s a missing workflow', async () => {
    h.getRow.mockResolvedValue(null)
    await expect(duplicateWorkflow('x', actor)).rejects.toMatchObject({ status: 404 })
  })
})
