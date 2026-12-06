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
import { parseSkill } from '@controller/lib/outreach/agent/skill/parse'
import { createWorkflow } from '@controller/lib/outreach/workflows/store'
import { TOOL_MANIFEST } from '@controller/lib/outreach/agent/tool-manifest'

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

  it('is not a workflow setting: a workflow is generic and takes no audience', async () => {
    h.query.mockResolvedValueOnce({ rows: [{ id: 'w1', scope: 'outreach', slug: 'trial', name: 'Trial', status: 'draft', created_at: new Date(), updated_at: new Date() }] })
    const w = await createWorkflow({ name: 'Trial' }, actor)
    expect(w).not.toHaveProperty('audience')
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
