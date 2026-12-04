// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/catalog', () => ({ TOOL_NAMES: [] }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ istDayStart: () => new Date('2026-12-01T18:30:00Z') }))

import { cleanFolder, cleanTags, listFacets, listWorkflows, restoreWorkflow, setWorkflowMeta } from '@controller/lib/outreach/workflows/store'

// WP4.3: tags, folders, list filters, the archive view and restore.

const actor = { id: 'u1', label: 'admin' }
const GOOD = { nodes: [{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }], edges: [] }
const row = (over: Record<string, unknown> = {}) => ({ id: 'w1', scope: 'outreach', slug: 'w', name: 'W', audience: 'lead', status: 'draft', draft_graph: GOOD, current_version_id: null, webhook_token_hash: null, created_at: new Date(), updated_at: new Date(), archived_at: null, ...over })
const sqls = () => h.query.mock.calls.map(c => String(c[0]).replace(/\s+/g, ' '))

beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('cleanTags / cleanFolder', () => {
  it('lowercases, strips odd characters, drops repeats and empties, caps the length and the count', () => {
    expect(cleanTags([' Sales ', 'sales', 'On-Boarding!', '', '  ', 'a'.repeat(50), 7])).toEqual(['sales', 'on-boarding', 'a'.repeat(32), '7'])
    expect(cleanTags(Array.from({ length: 40 }, (_, i) => `t${i}`))).toHaveLength(20)
    expect(cleanTags('nope')).toEqual([])
  })

  it('trims a folder, caps it at 60 and turns an empty one into null', () => {
    expect(cleanFolder('  Sales   team ')).toBe('Sales team')
    expect(cleanFolder('x'.repeat(90))).toHaveLength(60)
    expect(cleanFolder('  ')).toBeNull()
    expect(cleanFolder(null)).toBeNull()
  })
})

describe('listWorkflows filters', () => {
  it('lists the live ones with no filter and carries tags and folder', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ tags: ['sales'], folder: 'Q1' })] }).mockResolvedValue({ rows: [] })
    const out = await listWorkflows()
    expect(out[0]).toMatchObject({ id: 'w1', tags: ['sales'], folder: 'Q1', archived_at: null })
    expect(sqls()[0]).toContain('w.archived_at IS NULL')
    expect(sqls()[0]).not.toContain('@>')
    expect(h.query.mock.calls[0][1]).toEqual([])
  })

  it('filters by every tag, a folder and a search text, with the same filter on the run counts', async () => {
    await listWorkflows({ tags: ['Sales', 'whatsapp'], folder: 'Q1', q: '50%_off' })
    const [first, counts, today] = h.query.mock.calls
    expect(first[0]).toContain('w.tags @> $1::text[]')
    expect(first[0]).toContain('w.folder = $2')
    expect(first[0]).toContain('w.name ILIKE $3')
    expect(first[1]).toEqual([['sales', 'whatsapp'], 'Q1', '%50\\%\\_off%'])
    expect(String(counts[0])).toContain('w.tags @> $1::text[]')
    expect(counts[1]).toEqual(first[1])
    expect(today[1]).toHaveLength(4)
  })

  it('an empty folder means no folder', async () => {
    await listWorkflows({ folder: '' })
    expect(sqls()[0]).toContain('w.folder IS NULL')
    expect(h.query.mock.calls[0][1]).toEqual([])
  })

  it('the archive view reads only archived workflows', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ archived_at: new Date('2026-12-01T00:00:00Z') })] }).mockResolvedValue({ rows: [] })
    const out = await listWorkflows({ archived: true })
    expect(sqls()[0]).toContain('w.archived_at IS NOT NULL')
    expect(out[0].archived_at).toBe('2026-12-01T00:00:00.000Z')
  })
})

describe('setWorkflowMeta', () => {
  it('cleans and writes tags and folder without touching the draft revision', async () => {
    h.query.mockResolvedValueOnce({ rows: [row({ tags: ['a'], folder: 'F' })] })
    const w = await setWorkflowMeta('w1', { tags: [' A ', 'a'], folder: ' F ' }, actor)
    expect(sqls()[0]).toContain('SET tags = $2, folder = $3, updated_at = now()')
    // RETURNING reads draft_rev back; the SET part must not write it.
    expect(sqls()[0].split(' RETURNING ')[0]).not.toContain('draft_rev')
    expect(h.query.mock.calls[0][1]).toEqual(['w1', ['a'], 'F'])
    expect(w.tags).toEqual(['a'])
  })

  it('refuses an empty patch and 404s an unknown or archived workflow', async () => {
    await expect(setWorkflowMeta('w1', {}, actor)).rejects.toMatchObject({ status: 400 })
    await expect(setWorkflowMeta('w1', { folder: 'x' }, actor)).rejects.toMatchObject({ status: 404 })
  })
})

describe('restoreWorkflow', () => {
  it('brings an archived workflow back paused', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ slug: 'old' }] }).mockResolvedValueOnce({ rows: [row({ slug: 'old', status: 'paused' })] })
    const w = await restoreWorkflow('w1', actor)
    expect(sqls()[1]).toContain("SET archived_at = NULL, status = 'paused'")
    expect(w.status).toBe('paused')
  })

  it('takes a free slug when the old one is in use', async () => {
    h.query
      .mockResolvedValueOnce({ rows: [{ slug: 'old' }] })
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }))
      .mockResolvedValueOnce({ rows: [row({ slug: 'old-2' })] })
    const w = await restoreWorkflow('w1', actor)
    expect(h.query.mock.calls[2][1]).toEqual(['w1', 'old-2'])
    expect(w.slug).toBe('old-2')
  })

  it('404s a workflow that is not archived and rethrows other errors', async () => {
    await expect(restoreWorkflow('w1', actor)).rejects.toMatchObject({ status: 404 })
    h.query.mockResolvedValueOnce({ rows: [{ slug: 'old' }] }).mockRejectedValueOnce(new Error('db down'))
    await expect(restoreWorkflow('w1', actor)).rejects.toThrow('db down')
  })
})

describe('listFacets', () => {
  it('returns the tags and folders in use', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ tag: 'a' }, { tag: 'b' }] }).mockResolvedValueOnce({ rows: [{ folder: 'Q1' }] })
    expect(await listFacets()).toEqual({ tags: ['a', 'b'], folders: ['Q1'] })
    expect(sqls()[0]).toContain('archived_at IS NULL')
  })
})
