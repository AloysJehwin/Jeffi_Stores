// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fakeDb, CONTACT, type FakeDb } from '../wa-fake-db'

const h = vi.hoisted(() => ({ db: null as any, runAgentTurn: vi.fn(), emit: vi.fn(), waiting: vi.fn(), startMsg: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => h.db.pool }))
vi.mock('@controller/lib/outreach/agent/runtime', () => ({ runAgentTurn: h.runAgentTurn }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitWorkflowEvent: (...a: unknown[]) => h.emit(...a), findWaitingContactByPhone: (...a: unknown[]) => h.waiting(...a) }))
// Mocked so no test pulls the whole engine in through its `import('../runs')` (that took 8 s and timed out).
vi.mock('@controller/lib/outreach/workflows/nodes/triggers', () => ({ startMessageTriggeredRuns: (...a: unknown[]) => h.startMsg(...a) }))
vi.mock('@/lib/shared/whatsapp', () => ({ markWhatsAppRead: vi.fn(), sendWhatsAppDirect: vi.fn() }))
vi.mock('@/lib/shared/send-by-template', () => ({ sendByTemplate: vi.fn() }))
vi.mock('@/lib/support/translate', () => ({ detectLang: (_t: string, fallback?: string | null) => fallback ?? 'en' }))

import { handleOutreachInbound, routeOutreachWhatsApp } from '@controller/lib/outreach/inbound'

let db: FakeDb
const msg = (text: string, id = 'wamid.1', extra: Record<string, unknown> = {}) => ({ from: 'whatsapp:+919876543210', text, providerMessageId: id, receivedAt: new Date(), ...extra })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  db = fakeDb()
  h.db = db
  db.contact = { ...CONTACT }
  vi.stubEnv('OUTREACH_TEST_MODE', '1')
  h.runAgentTurn.mockResolvedValue({ action: 'no_reply', tools: [] })
  h.emit.mockResolvedValue({ resumed: 0 })
  h.waiting.mockResolvedValue(null)
  h.startMsg.mockResolvedValue(0)
})

describe('the workflow hook in handleOutreachInbound', () => {
  it('emits whatsapp.reply with the text, message id and media flag, once the message is stored', async () => {
    await handleOutreachInbound(db.contact as any, msg('Yes please', 'wamid.9', { hasMedia: true }))
    expect(h.emit).toHaveBeenCalledWith({ kind: 'whatsapp.reply', subjectType: 'contact', subjectId: CONTACT.id, data: { text: 'Yes please', messageId: 'm1', hasMedia: true, media: [], mediaUrl: '', mediaKind: '', buttonId: null, answer: 'yes please' }, dedupeKey: 'wa:m1' })
  })

  it('hands the tapped button id to the workflow (null for typed text)', async () => {
    await handleOutreachInbound(db.contact as any, msg('Great', 'wamid.10', { buttonId: 'b1' }))
    expect(h.emit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ text: 'Great', buttonId: 'b1' }) }))
    h.emit.mockClear()
    await handleOutreachInbound(db.contact as any, msg('typed', 'wamid.11'))
    expect(h.emit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ buttonId: null }) }))
  })

  it('names the question a tapped option of an Ask step belongs to, so the answer reaches that question', async () => {
    await handleOutreachInbound(db.contact as any, msg('Mornings', 'wamid.12', { buttonId: 'qa1b2c3d4e5f6.2' }))
    expect(h.emit).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ buttonId: 'qa1b2c3d4e5f6.2', ask: 'a1b2c3d4e5f6', answer: 'mornings' }) }))
  })

  it('skips the legacy agent turn when a workflow took the reply', async () => {
    h.emit.mockResolvedValue({ resumed: 1 })
    expect(await handleOutreachInbound(db.contact as any, msg('Yes'))).toEqual({ action: 'workflow', resumed: 1 })
    expect(h.runAgentTurn).not.toHaveBeenCalled()
    expect(db.messages.map(m => m.direction)).toEqual(['in'])
  })

  it('changes nothing when no workflow waits: the legacy agent turn runs as before', async () => {
    h.runAgentTurn.mockResolvedValue({ action: 'replied', reply: 'Thanks!', tools: [] })
    expect(await handleOutreachInbound(db.contact as any, msg('Hello'))).toEqual({ action: 'replied', reply: 'Thanks!', tools: [] })
    expect(h.runAgentTurn).toHaveBeenCalledTimes(1)
  })

  it('does not hand STOP to a workflow as a reply: it only ends their waiting questions', async () => {
    await handleOutreachInbound(db.contact as any, msg('STOP'))
    expect(h.emit).toHaveBeenCalledTimes(1)
    expect(h.emit).toHaveBeenCalledWith(expect.objectContaining({ kind: 'contact.stopped', subjectId: CONTACT.id }))
    expect(h.runAgentTurn).not.toHaveBeenCalled()
  })

  it('does not emit for a duplicate delivery', async () => {
    await handleOutreachInbound(db.contact as any, msg('Hi', 'same'))
    h.emit.mockClear()
    expect(await handleOutreachInbound(db.contact as any, msg('Hi', 'same'))).toEqual({ action: 'duplicate' })
    expect(h.emit).not.toHaveBeenCalled()
  })

  it('a workflow error never reaches the caller', async () => {
    h.emit.mockRejectedValue(new Error('engine down'))
    expect(await handleOutreachInbound(db.contact as any, msg('Hello'))).toMatchObject({ action: 'no_reply' })
    expect(h.runAgentTurn).toHaveBeenCalledTimes(1)
  })
})

describe('routing a number only a workflow knows', () => {
  it('claims a reply for a contact the router would not take when a workflow waits for it, and gives the legacy agent nothing', async () => {
    db.contact = null
    h.waiting.mockResolvedValue({ ...CONTACT, status: 'new' })
    db.query.mockImplementation(async (sql: string, p: any[] = []) => {
      if (sql.includes("direction = 'in' AND provider_message_id")) return { rows: [] }
      if (sql.includes('INSERT INTO outreach_messages')) return { rows: [{ id: 'm1' }] }
      if (sql.includes('UPDATE outreach_contacts SET wa_window_expires_at')) return { rows: [], rowCount: 1 }
      if (sql.includes('FROM outreach_contacts c WHERE c.phone')) return { rows: [] }
      if (sql.includes('INSERT INTO outreach_events')) return { rows: [] }
      return { rows: [] }
    })
    h.emit.mockResolvedValue({ resumed: 1 })
    expect(await routeOutreachWhatsApp(msg('Yes'))).toBe(true)
    expect(h.waiting).toHaveBeenCalledWith('whatsapp:+919876543210')
    expect(h.emit).toHaveBeenCalledTimes(1)
    expect(h.runAgentTurn).not.toHaveBeenCalled()
  })

  it('still lets the message go on when the wait is gone by the time it is handled', async () => {
    db.contact = null
    h.waiting.mockResolvedValue({ ...CONTACT, status: 'new' })
    db.query.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO outreach_messages')) return { rows: [{ id: 'm1' }] }
      return { rows: [], rowCount: 1 }
    })
    expect(await routeOutreachWhatsApp(msg('late'))).toBe(true)
    expect(h.startMsg).toHaveBeenCalledTimes(1)
    expect(h.runAgentTurn).not.toHaveBeenCalled()
  })

  it('does not claim a number nobody is waiting on', async () => {
    db.contact = null
    expect(await routeOutreachWhatsApp(msg('hi'))).toBe(false)
    expect(h.emit).not.toHaveBeenCalled()
  })

  it('a STOP nobody is waiting for still stops outreach, and goes on to the usual routing for its answer', async () => {
    db.contact = { ...CONTACT, status: 'new' }
    db.query.mockImplementationOnce(async () => ({ rows: [] })) // not an engaged lead
    expect(await routeOutreachWhatsApp(msg('STOP'))).toBe(false)
    expect(db.contact!.status).toBe('opted_out')
    expect(db.suppressed.has(CONTACT.phone)).toBe(true)
    expect(db.messages).toEqual([]) // the confirmation is the usual routing's
    const lead = db.query.mock.calls.map(c => String(c[0])).find(q => q.includes("w.direction = 'out'")) // only a lead we wrote to
    expect(lead).toContain("c.kind IS DISTINCT FROM 'shopper'")
  })

  it('leaves a STOP on the team number to the team inbox, which records and answers it', async () => {
    db.contact = { ...CONTACT, status: 'new' }
    db.query.mockImplementationOnce(async () => ({ rows: [] }))
    expect(await routeOutreachWhatsApp(msg('STOP', 'wamid.1', { audience: 'team' }))).toBe(false)
    expect(db.contact!.status).toBe('new')
    expect(db.suppressed.size).toBe(0)
  })

  it('a STOP that cannot be recorded still reaches the usual routing', async () => {
    const none = async () => ({ rows: [] })
    db.query.mockImplementationOnce(none).mockImplementationOnce(none).mockImplementationOnce(async () => {
      throw new Error('db down')
    })
    expect(await routeOutreachWhatsApp(msg('STOP'))).toBe(false)
    expect(db.contact!.status).toBe(CONTACT.status)
  })

  it('a reply sent again when its run has moved on is still ours, so the shop does not answer it too', async () => {
    db.messages.push({ id: 'm1', direction: 'in', template_slug: null, body: 'Yes', provider_message_id: 'wamid.1', status: 'received' })
    const again = (m = msg('Yes')) => {
      db.query.mockImplementationOnce(async () => ({ rows: [] })) // not an engaged lead
      return routeOutreachWhatsApp(m)
    }
    expect(await again()).toBe(true)
    expect(h.emit).not.toHaveBeenCalled()
    expect(db.messages).toHaveLength(1)
    // Another message, another person's, and one on the team's number go on as before.
    expect(await again(msg('Yes', 'wamid.2'))).toBe(false)
    expect(await again({ ...msg('Yes'), from: 'whatsapp:+919876500001' })).toBe(false)
    expect(await again(msg('Yes', 'wamid.1', { audience: 'team' }))).toBe(false)
  })

  it('a message goes on to the usual routing when nobody can tell whether it is a repeated one', async () => {
    db.query.mockImplementationOnce(async () => ({ rows: [] })).mockImplementationOnce(async () => {
      throw new Error('db down')
    })
    expect(await routeOutreachWhatsApp(msg('Yes'))).toBe(false)
  })

  it('does not claim anything when the workflow lookup fails', async () => {
    db.contact = null
    h.waiting.mockRejectedValue(new Error('down'))
    expect(await routeOutreachWhatsApp(msg('hi'))).toBe(false)
  })

  it('an active contact is routed as before, with the workflow hook in front of the agent', async () => {
    h.emit.mockResolvedValue({ resumed: 1 })
    expect(await routeOutreachWhatsApp(msg('Yes'))).toBe(true)
    expect(h.waiting).not.toHaveBeenCalled()
    expect(h.runAgentTurn).not.toHaveBeenCalled()
  })
})
