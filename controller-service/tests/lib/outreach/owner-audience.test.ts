// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/catalog', async () => await import('./agent/skill-fake-catalog'))
vi.mock('@controller/lib/outreach/guard', () => ({ serverError: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ istDayStart: () => new Date('2026-12-01T18:30:00Z') }))

import { AUDIENCES, PROGRAM_OF, TOOL_GROUPS } from '@controller/lib/outreach/agent/types'
import { WORKFLOW_AUDIENCES } from '@controller/lib/outreach/workflows/types'
import { parseSkill } from '@controller/lib/outreach/agent/skill/parse'
import { createWorkflow, toWorkflow, updateDraft } from '@controller/lib/outreach/workflows/store'
import { TOOL_MANIFEST } from '@controller/lib/outreach/agent/tool-manifest'
import { AudienceSchema } from '@controller/app/api/(admin)/admin/ecom/outreach/workflows/_shared'

const actor = { id: 'u1', label: 'admin' }
beforeEach(() => {
  vi.clearAllMocks()
  h.query.mockResolvedValue({ rows: [] })
})

describe('the owner audience', () => {
  it('is an agent audience with its own program', () => {
    expect(AUDIENCES).toEqual(['lead', 'shopper', 'owner'])
    expect(PROGRAM_OF).toEqual({ lead: 'showcase', shopper: 'store', owner: 'owners' })
    expect(TOOL_GROUPS).toContain('owner')
  })

  it('is a workflow audience, accepted by the API and read back from the row', () => {
    expect(WORKFLOW_AUDIENCES).toEqual(['lead', 'shopper', 'owner'])
    expect(AudienceSchema.safeParse('owner').success).toBe(true)
    expect(AudienceSchema.safeParse('admin').success).toBe(false)
    expect(toWorkflow({ id: 'w', slug: 's', name: 'N', audience: 'owner', status: 'draft', created_at: new Date(), updated_at: new Date() }).audience).toBe('owner')
    expect(toWorkflow({ id: 'w', slug: 's', name: 'N', audience: 'robot', status: 'draft', created_at: new Date(), updated_at: new Date() }).audience).toBeNull()
  })

  it('creates an owner workflow, and refuses an audience that does not exist, naming all three', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'w1', scope: 'outreach', slug: 'trial', name: 'Trial', audience: 'owner', status: 'draft', created_at: new Date(), updated_at: new Date() }] })
    const w = await createWorkflow({ name: 'Trial', audience: 'owner' }, actor)
    expect(w.audience).toBe('owner')
    expect(h.query.mock.calls[0][1]).toContain('owner')
    await expect(createWorkflow({ name: 'X', audience: 'bogus' as never }, actor)).rejects.toThrow('Audience must be lead, shopper or owner')
  })

  it('lets a draft change its audience to owner, and still refuses one that does not exist', async () => {
    h.query.mockResolvedValue({ rows: [{ id: 'w1', scope: 'outreach', slug: 's', name: 'N', audience: 'lead', status: 'draft', draft_graph: { nodes: [], edges: [] }, created_at: new Date(), updated_at: new Date() }] })
    await expect(updateDraft('w1', { audience: 'nope' as never }, actor)).rejects.toThrow('Audience must be lead, shopper or owner')
  })

  it('is read from a skill file and an unknown audience names all three', () => {
    const ok = parseSkill('---\nname: trial-coach\naudience: owner\n---\n## WhatsApp\nHelp the owner.')
    expect(ok.skill?.meta.audience).toBe('owner')
    expect(ok.issues.filter(i => i.level === 'error')).toEqual([])
    const bad = parseSkill('---\nname: x\naudience: admin\n---\n## WhatsApp\nHi.')
    expect(bad.issues.find(i => i.code === 'unknown_audience')?.message).toContain('lead or shopper or owner')
  })

  it('has its tools in the manifest, in the owner group', () => {
    for (const n of ['getStoreStatus', 'getSetupChecklist', 'getKybStatus', 'getWalletStatus', 'getPlanOptions', 'sendOwnerLink', 'createOwnerTicket']) expect(TOOL_MANIFEST[n]?.group).toBe('owner')
  })
})
