// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), resolve: vi.fn() }))

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: vi.fn() }))
vi.mock('@controller/lib/outreach/lists', () => ({ getList: vi.fn() }))
vi.mock('@controller/lib/outreach/import', () => ({ validateRow: vi.fn() }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: vi.fn() }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: vi.fn(), suppressedAmong: async () => new Set() }))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/guards', () => ({ maskPhone: (p: string) => p }))
vi.mock('@controller/lib/outreach/agent/jobs', () => ({ contactProgram: () => 'owners', SHOWCASE_PROGRAM: 'showcase-offer' }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ settingsProgram: () => 'showcase-offer' }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ advanceRun: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/store', () => {
  class WorkflowError extends Error {
    constructor(message: string, public status = 400) {
      super(message)
    }
  }
  return { WorkflowError, getWorkflowRow: vi.fn(), getVersion: vi.fn() }
})
vi.mock('@controller/lib/outreach/owners/contacts', () => ({
  resolveOwnerContact: h.resolve,
  OWNER_REFUSAL_TEXT: { tenant_not_found: 'No store matches that slug or id', owner_not_found: 'No owner matches that email or phone' },
}))

import { upsertWorkflowContact } from '@controller/lib/outreach/workflows/runs'

beforeEach(() => vi.clearAllMocks())

describe('upsertWorkflowContact: an owner', () => {
  it("is resolved from the row's store and owner, never from a typed phone or business", async () => {
    h.resolve.mockResolvedValue({ ok: true, contact: { id: 'k1', kind: 'owner' } })
    const c = await upsertWorkflowContact('owner', { phone: '', extra: { tenant: 'asha-saris', owner: 'asha@example.com' } })
    expect(c).toEqual({ id: 'k1', kind: 'owner' })
    expect(h.resolve).toHaveBeenCalledWith({ tenant: 'asha-saris', owner: 'asha@example.com', phone: '' })
    expect(h.query).not.toHaveBeenCalled()
  })

  it('throws the readable reason when the store or owner cannot be resolved', async () => {
    h.resolve.mockResolvedValue({ ok: false, reason: 'tenant_not_found' })
    await expect(upsertWorkflowContact('owner', { phone: '', extra: { tenant: 'ghost' } })).rejects.toThrow('No store matches that slug or id')
    h.resolve.mockResolvedValue({ ok: false, reason: 'owner_not_found' })
    await expect(upsertWorkflowContact('owner', { phone: '', extra: { tenant: 'asha-saris', owner: 'nobody@example.com' } })).rejects.toThrow('No owner matches')
  })
})
