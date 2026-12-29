import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getWorkflowTemplate } from '@controller/lib/outreach/workflows/templates'

const m = vi.hoisted(() => ({ row: vi.fn(), update: vi.fn(), build: vi.fn(), event: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: m.event }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { getWorkflowRow: m.row, updateDraft: m.update, buildTemplateGraph: m.build, WorkflowError }
})

import { takeOverApply, takeOverPreview } from '@controller/lib/outreach/workflows/take-over'

const ID = '11111111-1111-4111-8111-111111111111'
const ACTOR = { id: 'a1', label: 'admin:a1' }
const graph = () => getWorkflowTemplate('showcase-call')!.build({ showcaseAgentId: 'agent-1' })

beforeEach(() => {
  vi.clearAllMocks()
  m.build.mockImplementation(async () => graph())
  m.update.mockImplementation(async (_id: string, patch: { graph: unknown }) => ({ workflow: { id: ID, draft_graph: patch.graph }, validation: { ok: true, errors: [], warnings: [] } }))
})

describe('take over the template\'s new version', () => {
  it('previews the changes on the draft it read, and makes the draft with that revision', async () => {
    const own = graph()
    own.nodes = own.nodes.filter(n => n.id !== 'cut_wait')
    m.row.mockResolvedValue({ id: ID, draft_graph: own, draft_rev: 7 })
    const p = await takeOverPreview(ID)
    expect(p).toMatchObject({ template: { key: 'showcase-call', name: 'Showcase reach on call' }, rev: 7 })
    expect(p.summary!.newSteps).toEqual(['Wait 3 min, or take their call-back'])
    expect(m.build).toHaveBeenCalledWith('showcase-call')
    const out = await takeOverApply(ID, ACTOR, { rev: 7 })
    expect(m.update).toHaveBeenCalledWith(ID, { graph: expect.objectContaining({ nodes: expect.arrayContaining([expect.objectContaining({ id: 'cut_wait' })]) }) }, ACTOR, { rev: 7 })
    expect(out.summary.newSteps).toEqual(['Wait 3 min, or take their call-back'])
    expect(m.event).toHaveBeenCalledWith(null, 'workflow_template_taken_over', { actor: 'admin:a1', data: expect.objectContaining({ workflowId: ID, template: 'showcase-call', newSteps: 1 }) })
  })

  it('says so for a workflow not made from a template, or one that already matches it, and writes nothing', async () => {
    m.row.mockResolvedValue({ id: ID, draft_graph: { nodes: [], edges: [] }, draft_rev: 1 })
    expect(await takeOverPreview(ID)).toEqual({ template: null, summary: null, rev: 1 })
    await expect(takeOverApply(ID, ACTOR)).rejects.toMatchObject({ status: 409 })
    m.row.mockResolvedValue({ id: ID, draft_graph: graph(), draft_rev: 2 })
    await expect(takeOverApply(ID, ACTOR)).rejects.toMatchObject({ status: 409 })
    m.row.mockResolvedValue(null)
    await expect(takeOverPreview(ID)).rejects.toMatchObject({ status: 404 })
    expect(m.update).not.toHaveBeenCalled()
    expect(m.event).not.toHaveBeenCalled()
  })
})
