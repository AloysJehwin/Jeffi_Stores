// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), getAgent: vi.fn(), resolve: vi.fn(), suppressed: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/state', () => ({ InvalidTransitionError: class extends Error {}, transition: vi.fn() }))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: h.suppressed }))
vi.mock('@controller/lib/outreach/agent/runs', () => ({}))
vi.mock('@controller/lib/outreach/agent/skill/store', () => ({ getAgent: h.getAgent }))
vi.mock('@controller/lib/outreach/agent/store/refs', () => ({ resolveRefs: vi.fn() }))
vi.mock('@controller/lib/outreach/owners/contacts', () => ({
  resolveOwnerContact: h.resolve,
  OWNER_REFUSAL_TEXT: { tenant_not_found: 'No store matches that slug or id', no_verified_phone: 'The owner has no verified phone number' },
}))

import { contactProgram, createJob } from '@controller/lib/outreach/agent/jobs'

const spec = (type: string, required: boolean, role: string | null = null) => ({ type, required, role, description: null, enum: null })
const agent = (inputs: Record<string, unknown>) => ({
  archived: false,
  status: 'active',
  resolved: { versionId: 'v1', skill: { meta: { audience: 'owner', inputs, trigger: { dedupe: null } } } },
})
const actor = { id: 'u1', label: 'admin:u1' }
const CONTACT = { id: 'k1', kind: 'owner', status: 'new', opted_out_at: null, phone: '+919876543210' }

beforeEach(() => {
  vi.clearAllMocks()
  h.suppressed.mockResolvedValue(false)
  h.getAgent.mockResolvedValue(agent({ phone: spec('phone', true, 'contact'), tenant: spec('text', false) }))
  h.resolve.mockResolvedValue({ ok: true, contact: CONTACT })
  h.query.mockImplementation(async (sql: string) => {
    if (sql.includes('INSERT INTO outreach_jobs')) return { rows: [{ id: 'j1', skill_id: 's1', source: 'manual', inputs: {}, refs: {}, due_at: new Date(), created_at: new Date(), updated_at: new Date() }] }
    return { rows: [] }
  })
})

describe('contactProgram', () => {
  it('puts owner jobs in the owners program', () => {
    expect(contactProgram('owner')).toBe('owners')
    expect(contactProgram('shopper')).toBe('store')
    expect(contactProgram('lead')).toBe('showcase-offer')
  })
})

describe('createJob for an owner agent', () => {
  it("reaches the owner through the owner module with the job's store input, not a bare phone contact", async () => {
    const r = await createJob({ skillId: 's1', inputs: { phone: '98765 43210', tenant: 'asha-saris' }, source: 'test', actor })
    expect(r.errors).toEqual([])
    expect(r.created).toBe(true)
    expect(h.resolve).toHaveBeenCalledWith({ tenant: 'asha-saris', owner: undefined, phone: '+919876543210' })
    expect(h.query.mock.calls.some(c => String(c[0]).includes('INSERT INTO outreach_contacts'))).toBe(false)
    expect(h.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO outreach_jobs'))![1][2]).toBe('k1')
  })

  it("falls back to the store the number's owner contact is already about", async () => {
    h.query.mockImplementation(async (sql: string) => {
      if (sql.includes('SELECT tenant_id FROM outreach_contacts')) return { rows: [{ tenant_id: 'tenant-uuid' }] }
      if (sql.includes('INSERT INTO outreach_jobs')) return { rows: [{ id: 'j1', skill_id: 's1', source: 'manual', inputs: {}, refs: {}, due_at: new Date(), created_at: new Date(), updated_at: new Date() }] }
      return { rows: [] }
    })
    await createJob({ skillId: 's1', inputs: { phone: '9876543210' }, source: 'test', actor })
    expect(h.resolve).toHaveBeenCalledWith(expect.objectContaining({ tenant: 'tenant-uuid' }))
  })

  it('says why an owner cannot be reached and makes no job', async () => {
    h.resolve.mockResolvedValue({ ok: false, reason: 'no_verified_phone' })
    const r = await createJob({ skillId: 's1', inputs: { phone: '9876543210', tenant: 'asha-saris' }, source: 'test', actor })
    expect(r).toEqual({ job: null, created: false, errors: ['The owner has no verified phone number'] })
    expect(h.query.mock.calls.some(c => String(c[0]).includes('INSERT INTO outreach_jobs'))).toBe(false)
  })

  it('refuses an owner who has opted out', async () => {
    h.resolve.mockResolvedValue({ ok: true, contact: { ...CONTACT, status: 'opted_out' } })
    const r = await createJob({ skillId: 's1', inputs: { phone: '9876543210', tenant: 'asha-saris' }, source: 'test', actor })
    expect(r.errors).toEqual(['This person has opted out'])
  })
})

describe('createJob with an explicit recipient', () => {
  const lead = () => h.getAgent.mockResolvedValue({ ...agent({}), resolved: { versionId: 'v1', skill: { meta: { audience: 'lead', inputs: {}, trigger: { dedupe: null } } } } })
  const insert = () => h.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO outreach_jobs'))!

  it('needs no role: contact input, skips the owner lookup and uses the contact it is given', async () => {
    lead()
    h.query.mockImplementation(async (sql: string) => {
      if (sql.startsWith('SELECT * FROM outreach_contacts')) return { rows: [{ id: 'k9', kind: 'lead', status: 'new', opted_out_at: null, phone: '+919000000012' }] }
      if (sql.includes('INSERT INTO outreach_jobs')) return { rows: [{ id: 'j1', skill_id: 's1', source: 'api', inputs: {}, refs: {}, context: { facts: { rating: 4.6 } }, due_at: new Date(), created_at: new Date(), updated_at: new Date() }] }
      return { rows: [] }
    })
    const r = await createJob({ skillId: 's1', inputs: {}, source: 'api', actor, phone: '+919000000012', contactId: 'k9', context: { facts: { rating: 4.6 }, instruction: 'Hi' } })
    expect(r.errors).toEqual([])
    expect(h.resolve).not.toHaveBeenCalled()
    expect(h.suppressed).toHaveBeenCalledWith('+919000000012')
    const [, params] = insert()
    expect(params[2]).toBe('k9')
    expect(JSON.parse(params[5])).toEqual({ facts: { rating: 4.6 }, instruction: 'Hi' })
    expect(r.job?.context).toEqual({ facts: { rating: 4.6 } })
  })

  it('still refuses a suppressed number and an unknown contact', async () => {
    lead()
    h.suppressed.mockResolvedValue(true)
    h.query.mockImplementation(async () => ({ rows: [{ id: 'k9', phone: '+919000000012' }] }))
    expect((await createJob({ skillId: 's1', inputs: {}, source: 'api', actor, phone: '+919000000012', contactId: 'k9' })).errors).toEqual(['This number is on the suppression list'])
    h.suppressed.mockResolvedValue(false)
    h.query.mockImplementation(async () => ({ rows: [] }))
    expect((await createJob({ skillId: 's1', inputs: {}, source: 'api', actor, phone: '+919000000012', contactId: 'gone' })).errors).toEqual(['Contact not found'])
  })
})
