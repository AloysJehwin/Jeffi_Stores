// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), cq: vi.fn(), release: vi.fn(), getAgent: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query, connect: async () => ({ query: h.cq, release: h.release }) }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: (...a: unknown[]) => h.getAgent(...a) }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ TOOL_NAMES: ['sendReviewLink', 'confirmCodOrder'] }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ istDayStart: () => new Date('2026-12-01T18:30:00Z') }))

import {
  archiveWorkflow,
  cleanGraph,
  cleanSettings,
  createWorkflow,
  getVersion,
  getWorkflow,
  hashToken,
  publishWorkflow,
  rotateWebhookToken,
  setWorkflowStatus,
  DraftConflict,
  updateDraft,
  verifyWebhookToken,
  WorkflowError,
} from '@controller/lib/outreach/workflows/store'

const actor = { id: 'u1', label: 'admin' }
const GOOD = { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }, { id: 'e', type: 'end', config: { outcome: 'x' }, position: { x: 0, y: 0 } }], edges: [{ id: 'a', from: 't', fromPort: 'out', to: 'e' }] }
const row = (over: Record<string, unknown> = {}) => ({ id: 'w1', scope: 'outreach', slug: 'w', name: 'W', status: 'draft', draft_graph: GOOD, current_version_id: null, webhook_token_hash: null, created_at: new Date(), updated_at: new Date(), archived_at: null, ...over })
const sqls = () => h.query.mock.calls.map(c => String(c[0]).replace(/\s+/g, ' '))
const csqls = () => h.cq.mock.calls.map(c => String(c[0]).replace(/\s+/g, ' '))

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
  h.cq.mockResolvedValue({ rows: [] })
})

describe('webhook token', () => {
  it('returns the token once and stores only its sha256', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'w1' }] })
    const { token } = await rotateWebhookToken('w1', actor)
    expect(token).toMatch(/^wfk_[A-Za-z0-9_-]{32}$/)
    const params = h.query.mock.calls[0][1]
    expect(params).toEqual(['w1', hashToken(token)])
    expect(JSON.stringify(h.query.mock.calls)).not.toContain(token)
  })

  it('verifies in constant time against the stored hash', async () => {
    h.query.mockResolvedValue({ rows: [{ webhook_token_hash: hashToken('wfk_secret') }] })
    expect(await verifyWebhookToken('w1', 'wfk_secret')).toBe(true)
    expect(await verifyWebhookToken('w1', 'wfk_secreT')).toBe(false)
    expect(await verifyWebhookToken('w1', '')).toBe(false)
  })

  it('refuses when no token was ever set or the workflow is gone', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ webhook_token_hash: null }] })
    expect(await verifyWebhookToken('w1', 'x')).toBe(false)
    h.query.mockResolvedValueOnce({ rows: [] })
    expect(await verifyWebhookToken('w1', 'x')).toBe(false)
  })

  it('rotating an unknown workflow is a 404', async () => {
    await expect(rotateWebhookToken('nope', actor)).rejects.toMatchObject({ status: 404 })
  })
})

describe('cleanGraph', () => {
  it('keeps only nodes and edges, with the fields the engine reads', () => {
    const out = cleanGraph({ nodes: [{ id: 'a', type: 'end', label: ' Done ', config: 'bad', position: { x: '3', y: 'x' }, extra: 1 }], edges: [{ id: 'e', from: 'a', fromPort: 'out', to: 'b', junk: true }], other: 1 })
    expect(out).toEqual({ nodes: [{ id: 'a', type: 'end', label: 'Done', config: {}, position: { x: 3, y: 0 } }], edges: [{ id: 'e', from: 'a', fromPort: 'out', to: 'b' }] })
  })
  it('tolerates junk and bounds the size', () => {
    expect(cleanGraph(null)).toEqual({ nodes: [], edges: [] })
    expect(() => cleanGraph({ nodes: Array.from({ length: 201 }, (_, i) => ({ id: String(i), type: 'end' })) })).toThrow(WorkflowError)
  })
})

describe('cleanSettings test numbers', () => {
  it('normalizes and dedupes', () => {
    expect(cleanSettings({ testNumbers: ['+91 98765 43210', '+919876543210'] }).testNumbers).toEqual(['+919876543210'])
  })
  it('refuses a number without a country code and more than 20', () => {
    expect(() => cleanSettings({ testNumbers: ['12345'] })).toThrow(WorkflowError)
    expect(() => cleanSettings({ testNumbers: Array.from({ length: 21 }, (_, i) => `+91987654${String(1000 + i)}`) })).toThrow(/at most 20/)
  })
  it('omits an empty list', () => {
    expect(cleanSettings({ testNumbers: [] })).not.toHaveProperty('testNumbers')
  })
})

describe('createWorkflow', () => {
  it('needs a name and knows its templates', async () => {
    await expect(createWorkflow({ name: '  ' }, actor)).rejects.toThrow('A workflow needs a name')
    await expect(createWorkflow({ name: 'x', templateKey: 'nope' }, actor)).rejects.toMatchObject({ status: 404 })
  })

  it('clones a template with the stock showcase agent looked up now', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'agent-9' }] })
    h.query.mockResolvedValueOnce({ rows: [{ slug: 'showcase-offer', id: 'agent-9' }] })
    h.query.mockResolvedValueOnce({ rows: [row({ name: 'Mine', slug: 'mine' })] })
    const w = await createWorkflow({ name: 'Mine', templateKey: 'showcase-whatsapp' }, actor)
    expect(w.slug).toBe('mine')
    expect(sqls()[0]).toContain("slug = 'showcase-offer'")
    const insert = h.query.mock.calls[2]
    expect(insert[0]).toContain("INSERT INTO workflows (scope, slug, name, description, draft_graph, created_by)")
    expect(insert[0]).toContain("VALUES ('outreach'")
    expect(insert[0]).not.toContain('audience')
    expect(insert[1][0]).toBe('mine')
    expect(insert[1]).toHaveLength(5)
    expect(JSON.parse(insert[1][3]).nodes.find((n: any) => n.type === 'agent_handover').config.skillId).toBe('agent-9')
  })

  it('finds a free slug when the name is taken', async () => {
    h.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [row({ slug: 'mine-2' })] })
    await createWorkflow({ name: 'Mine' }, actor)
    expect(h.query.mock.calls[0][1][0]).toBe('mine')
    expect(h.query.mock.calls[1][1][0]).toBe('mine-2')
  })
})

describe('updateDraft', () => {
  it('saves a cleaned graph and returns its validation', async () => {
    h.query.mockResolvedValueOnce({ rows: [row()] }).mockResolvedValueOnce({ rows: [row({ draft_graph: GOOD })] })
    const r = await updateDraft('w1', { graph: GOOD }, actor)
    expect(r.validation.ok).toBe(true)
    expect(sqls()[1]).toContain('UPDATE workflows SET draft_graph = $2')
  })
  it('a step set up since the template left it out loses its mark on save', async () => {
    const marked = { ...GOOD, nodes: GOOD.nodes.map((n, i) => (i === 0 ? { ...n, label: 'Start (needs setup)' } : n)) }
    h.query.mockResolvedValueOnce({ rows: [row()] }).mockResolvedValueOnce({ rows: [row()] })
    await updateDraft('w1', { graph: marked }, actor)
    expect(JSON.parse(h.query.mock.calls[1][1][1]).nodes[0].label).toBe('Start')
  })
  it('ignores an audience in the patch, active or not', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ status: 'active' })] })
    const r = await updateDraft('w1', { audience: 'shopper' } as never, actor)
    expect(r.workflow.status).toBe('active')
    expect(sqls()).toHaveLength(1)
    expect(sqls().some(q => q.startsWith('UPDATE'))).toBe(false)
  })
  it('never selects or writes the audience column', async () => {
    h.query.mockResolvedValueOnce({ rows: [row()] }).mockResolvedValueOnce({ rows: [row()] })
    await updateDraft('w1', { name: 'N' }, actor)
    expect(sqls().join(' ')).not.toContain('audience')
  })
  it('404s an unknown workflow', async () => {
    await expect(updateDraft('nope', { name: 'x' }, actor)).rejects.toMatchObject({ status: 404 })
  })
  it('bumps the revision and guards on the one the caller edited', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ draft_rev: 4 })] }).mockResolvedValueOnce({ rows: [row({ draft_rev: 5 })] })
    const r = await updateDraft('w1', { name: 'N' }, actor, { rev: 4 })
    expect(r.workflow.draft_rev).toBe(5)
    expect(sqls()[1]).toContain('draft_rev = draft_rev + 1')
    expect(sqls()[1]).toContain('AND draft_rev = $')
  })
  it('a stale revision is a 409 naming who saved and when', async () => {
    const at = new Date('2026-12-04T10:00:00Z')
    h.query
      .mockResolvedValueOnce({ rows: [row({ draft_rev: 7 })] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [row({ draft_rev: 8, draft_saved_by: 'admin:b', updated_at: at })] })
    const err = await updateDraft('w1', { name: 'N' }, actor, { rev: 7 }).catch(e => e)
    expect(err).toBeInstanceOf(DraftConflict)
    expect(err.status).toBe(409)
    expect(err.conflict).toEqual({ rev: 8, saved_by: 'admin:b', saved_at: at.toISOString() })
  })
  it('a forced save skips the revision guard', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ draft_rev: 9 })] }).mockResolvedValueOnce({ rows: [row({ draft_rev: 10 })] })
    await updateDraft('w1', { name: 'N' }, actor, { rev: 3, force: true })
    expect(sqls()[1]).not.toContain('AND draft_rev = $')
  })
})

describe('publishWorkflow', () => {
  const vrow = (over: Record<string, unknown> = {}) => ({ id: 'v1', workflow_id: 'w1', version: 3, graph: GOOD, validation: { ok: true, errors: [], warnings: [] }, created_at: new Date(), note: null, ...over })

  it('refuses a graph that does not validate, handing back the problems', async () => {
    h.cq.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [row({ draft_graph: { nodes: [], edges: [] } })] })
    const err = await publishWorkflow('w1', actor).catch(e => e)
    expect(err).toBeInstanceOf(WorkflowError)
    expect(err.status).toBe(422)
    expect(err.validation.errors.length).toBeGreaterThan(0)
    expect(csqls().some(s => s.startsWith('INSERT INTO workflow_versions'))).toBe(false)
    expect(csqls()).toContain('ROLLBACK')
    expect(h.release).toHaveBeenCalled()
  })

  it('locks the row, freezes the draft as the next version with its note and points the workflow at it', async () => {
    h.cq
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [row()] })
      .mockResolvedValueOnce({ rows: [vrow({ note: 'first' })] })
      .mockResolvedValueOnce({ rows: [row({ current_version_id: 'v1' })] })
    const r = await publishWorkflow('w1', actor, { note: ' first ' })
    expect(r.version.version).toBe(3)
    expect(r.unchanged).toBeUndefined()
    expect(r.workflow.current_version_id).toBe('v1')
    const q = csqls()
    expect(q[0]).toBe('BEGIN')
    expect(q[1]).toContain('FOR UPDATE')
    expect(q[2]).toContain('COALESCE((SELECT max(version) FILTER (WHERE version > 0) FROM workflow_versions WHERE workflow_id = $1), 0) + 1')
    expect(h.cq.mock.calls[2][1][4]).toBe('first')
    expect(q).toContain('COMMIT')
  })

  it('an unchanged draft returns the current version and writes nothing', async () => {
    h.cq
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [row({ current_version_id: 'v1' })] })
      .mockResolvedValueOnce({ rows: [vrow({ version: 2 })] })
    const r = await publishWorkflow('w1', actor)
    expect(r.unchanged).toBe(true)
    expect(r.version.version).toBe(2)
    expect(csqls().some(s => s.startsWith('INSERT INTO workflow_versions'))).toBe(false)
    expect(csqls()).toContain('COMMIT')
  })

  it('404s a missing workflow and releases the connection', async () => {
    await expect(publishWorkflow('nope', actor)).rejects.toMatchObject({ status: 404 })
    expect(h.release).toHaveBeenCalled()
  })
})

describe('versions', () => {
  it('lists only published versions for the UI: test snapshots (negative) stay out', async () => {
    h.query.mockResolvedValueOnce({ rows: [row()] }).mockResolvedValueOnce({ rows: [{ id: 'v1', workflow_id: 'w1', version: 2, graph: GOOD, created_at: new Date(), note: null }] })
    const d = await getWorkflow('w1')
    expect(d!.versions.map(v => v.version)).toEqual([2])
    expect(sqls()[1]).toContain('FROM workflow_versions WHERE workflow_id = $1 AND version > 0 ORDER BY version DESC')
    expect(d!.workflow).not.toHaveProperty('audience')
  })

  it('loads any version by id, a negative test snapshot included', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'vt', workflow_id: 'w1', version: -3, graph: GOOD, created_at: new Date(), note: 'Draft test' }] })
    expect((await getVersion('vt'))!.version).toBe(-3)
    expect(sqls()[0]).toBe('SELECT * FROM workflow_versions WHERE id = $1')
  })
})

describe('setWorkflowStatus', () => {
  const published = (graph: unknown = GOOD) => {
    h.query.mockImplementation(async (sql: string) => {
      if (String(sql).includes('FROM workflows WHERE id')) return { rows: [row({ current_version_id: 'v1' })] }
      if (String(sql).includes('FROM workflow_versions WHERE id')) return { rows: [{ id: 'v1', workflow_id: 'w1', version: 1, graph, validation: {}, created_at: new Date() }] }
      if (String(sql).startsWith('UPDATE workflows SET status')) return { rows: [row({ status: 'active' })] }
      return { rows: [] }
    })
  }

  it('needs a published version to activate', async () => {
    h.query.mockResolvedValueOnce({ rows: [row()] })
    await expect(setWorkflowStatus('w1', 'active', actor)).rejects.toMatchObject({ status: 409 })
  })

  it('activates a valid published version', async () => {
    published()
    expect((await setWorkflowStatus('w1', 'active', actor)).status).toBe('active')
  })

  it('needs every agent the graph uses to be active', async () => {
    published({ nodes: [GOOD.nodes[0], { id: 'a', type: 'ai.agent', config: { skillId: 's1' }, position: { x: 0, y: 0 } }, GOOD.nodes[1]], edges: [{ id: '1', from: 't', fromPort: 'out', to: 'a' }, { id: '2', from: 'a', fromPort: 'done', to: 'e' }] })
    h.getAgent.mockResolvedValue({ archived: false, status: 'paused', resolved: { skill: { meta: { title: 'Showcase agent' } } } })
    await expect(setWorkflowStatus('w1', 'active', actor)).rejects.toThrow('Activate the agents this workflow uses first: Showcase agent (paused)')
    h.getAgent.mockResolvedValue({ archived: false, status: 'active', resolved: { skill: { meta: { title: 'Showcase agent' } } } })
    expect((await setWorkflowStatus('w1', 'active', actor)).status).toBe('active')
  })

  it('pausing needs nothing', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ status: 'active' })] }).mockResolvedValueOnce({ rows: [row({ status: 'paused' })] })
    expect((await setWorkflowStatus('w1', 'paused', actor)).status).toBe('paused')
  })

  it('rejects an unknown status', async () => {
    await expect(setWorkflowStatus('w1', 'weird' as never, actor)).rejects.toThrow('Unknown status')
  })
})

describe('archiveWorkflow', () => {
  it('archives and cancels the open runs', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'w1' }] })
    await archiveWorkflow('w1', actor)
    expect(sqls()[1]).toContain("UPDATE workflow_runs SET status = 'cancelled', outcome = 'workflow_archived'")
  })
  it('404s an unknown or archived workflow', async () => {
    await expect(archiveWorkflow('nope', actor)).rejects.toMatchObject({ status: 404 })
  })
})
