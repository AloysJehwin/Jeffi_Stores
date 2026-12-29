// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fakeDb, CONTACT, type FakeDb } from './wa-fake-db'

const h = vi.hoisted(() => ({ db: null as any, owner: null as any, emit: vi.fn(), runAgentTurn: vi.fn(), markRead: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({
  emitWorkflowEvent: h.emit,
  findWaitingContactByPhone: vi.fn(async () => null),
}))
vi.mock('@/lib/tenant-registry', () => {
  const query = (sql: string, p: unknown[]) => (sql.includes('has_waiting_run') ? Promise.resolve({ rows: h.owner ? [h.owner(p)] : [] }) : h.db.query(sql, p))
  // connect(): the STOP path's status transition runs in a transaction.
  return { controlPlanePool: () => ({ query, connect: async () => ({ query, release: () => {} }) }) }
})
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ runAgentTurn: h.runAgentTurn }))
vi.mock('@/lib/shared/whatsapp', () => ({ markWhatsAppRead: h.markRead, sendWhatsAppDirect: vi.fn(async () => 'SM1'), sendSupportReplyWhatsApp: vi.fn(async () => true) }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: vi.fn() }))
vi.mock('@/lib/support/translate', () => ({ detectLang: (_t: string, fallback?: string | null) => fallback ?? 'en' }))
vi.mock('@controller/lib/team-whatsapp/timeline', () => import('./team-timeline-stub'))

import { routeOwnerOutreachReply } from '@controller/lib/outreach/inbound'

let db: FakeDb
const OWNER_ID = 'c0wner00-0000-4000-8000-000000000001'
const msg = (text: string, id = 'wamid.o1') => ({ from: 'whatsapp:+919876543210', text, providerMessageId: id, receivedAt: new Date() })
const ownerContact = { ...CONTACT, id: OWNER_ID, program: 'owners', kind: 'owner', status: 'interested', business_name: 'Asha Saris', tenant_id: 't1', owner_id: 'o1' }
const row = (flags: { run?: boolean; job?: boolean }) => (p: unknown[]) => ({ ...ownerContact, phone: p[1], has_waiting_run: !!flags.run, has_job: !!flags.job })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = fakeDb()
  h.db = db
  db.contact = { ...ownerContact }
  h.owner = row({ run: true })
  h.emit.mockResolvedValue({ resumed: 1 })
  h.runAgentTurn.mockResolvedValue({ action: 'replied', reply: 'ok', tools: [] })
  vi.stubEnv('OUTREACH_TEST_MODE', '1')
})
afterEach(() => vi.unstubAllEnvs())

describe('routeOwnerOutreachReply', () => {
  it("a workflow waiting for the owner's reply gets it as whatsapp.reply on the owner contact, and the message is stored", async () => {
    expect(await routeOwnerOutreachReply(msg('yes please'))).toBe(true)
    expect(h.emit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: OWNER_ID, data: expect.objectContaining({ text: 'yes please' }) }))
    expect(db.messages.filter(m => m.direction === 'in')).toHaveLength(1)
    expect(h.runAgentTurn).not.toHaveBeenCalled()
  })

  it('looks the owner up in the owners program by E.164 number', async () => {
    const seen: unknown[][] = []
    h.owner = (p: unknown[]) => (seen.push(p), row({ run: true })(p))
    await routeOwnerOutreachReply(msg('hi'))
    expect(seen[0]).toEqual(['owners', '+919876543210'])
  })

  it('a live agent conversation runs the agent turn when no workflow takes the reply', async () => {
    h.owner = row({ job: true })
    h.emit.mockResolvedValue({ resumed: 0 })
    expect(await routeOwnerOutreachReply(msg('how much is the growth plan?'))).toBe(true)
    expect(h.runAgentTurn).toHaveBeenCalledWith(expect.objectContaining({ channel: 'whatsapp', contact: expect.objectContaining({ id: OWNER_ID, kind: 'owner' }), trigger: expect.objectContaining({ kind: 'inbound' }) }))
  })

  it('a run waiting on a reply that no longer waits does not start an agent turn', async () => {
    h.emit.mockResolvedValue({ resumed: 0 })
    expect(await routeOwnerOutreachReply(msg('late reply'))).toBe(true)
    expect(h.runAgentTurn).not.toHaveBeenCalled()
  })

  it('an owner with nothing waiting is left to the inbox alone: nothing stored, no workflow, no agent', async () => {
    h.owner = row({})
    expect(await routeOwnerOutreachReply(msg('hello'))).toBe(false)
    expect(h.emit).not.toHaveBeenCalled()
    expect(h.runAgentTurn).not.toHaveBeenCalled()
    expect(db.messages).toHaveLength(0)
  })

  it('an unknown number, or one that is not an Indian mobile, is false', async () => {
    h.owner = null
    expect(await routeOwnerOutreachReply(msg('hello'))).toBe(false)
    expect(await routeOwnerOutreachReply({ ...msg('hello'), from: 'whatsapp:+15551234567' })).toBe(false)
  })

  it('a lookup failure is false and never throws into the webhook', async () => {
    h.owner = () => {
      throw new Error('db down')
    }
    expect(await routeOwnerOutreachReply(msg('hello'))).toBe(false)
  })

  it('a failure while handling still counts as handled and is recorded on the contact', async () => {
    h.emit.mockRejectedValue(new Error('boom'))
    h.owner = row({ job: true })
    h.runAgentTurn.mockRejectedValue(new Error('model down'))
    expect(await routeOwnerOutreachReply(msg('hello'))).toBe(true)
    expect(db.events.some(e => e.kind === 'whatsapp_inbound_failed')).toBe(true)
  })

  it('a duplicate delivery of the same message is not handled twice', async () => {
    await routeOwnerOutreachReply(msg('yes', 'wamid.same'))
    await routeOwnerOutreachReply(msg('yes', 'wamid.same'))
    expect(h.emit).toHaveBeenCalledTimes(1)
  })

  it('STOP from an owner opts the contact out, suppresses the number and ends their waiting questions', async () => {
    expect(await routeOwnerOutreachReply(msg('STOP'))).toBe(true)
    expect(db.contact?.status).toBe('opted_out')
    expect(db.suppressed.has('+919876543210')).toBe(true)
    // Not a reply for any workflow: only the stop that ends their waiting questions.
    expect(h.emit).toHaveBeenCalledTimes(1)
    expect(h.emit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'contact.stopped', subjectType: 'contact', data: { reason: 'opted_out' } }))
  })

  it("marks the message read on the ecom number it arrived on, not the customer number", async () => {
    vi.stubEnv('OUTREACH_TEST_MODE', '0')
    await routeOwnerOutreachReply(msg('yes', 'wamid.read'))
    expect(h.markRead).toHaveBeenCalledWith('wamid.read', 'ecom')
  })
})
