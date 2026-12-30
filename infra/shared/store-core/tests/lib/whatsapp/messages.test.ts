import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  queryMany: vi.fn(),
  queryOne: vi.fn(),
  listMessages: vi.fn(),
  markReceipts: vi.fn(),
  markWhatsAppRead: vi.fn(),
  emitSession: vi.fn(),
  clearWaAlerts: vi.fn(),
  threadSessionIds: vi.fn(),
  contactSessionIds: vi.fn(),
}))
vi.mock('@/lib/shared/db', () => ({ queryMany: m.queryMany, queryOne: m.queryOne }))
vi.mock('@/lib/shared/whatsapp', () => ({ markWhatsAppRead: m.markWhatsAppRead }))
vi.mock('@/lib/support/messages', () => ({ listMessages: m.listMessages, markReceipts: m.markReceipts }))
vi.mock('@/lib/support/sessions', () => ({ emitSession: m.emitSession }))
vi.mock('@/lib/support/translate', () => ({ detectLang: () => 'en' }))
vi.mock('@/lib/whatsapp/alerts', () => ({ clearWaAlerts: m.clearWaAlerts }))
vi.mock('@/lib/whatsapp/thread', () => ({ threadSessionIds: m.threadSessionIds, contactSessionIds: m.contactSessionIds }))

import { listChatMessages, markChatRead, messageInChat } from '@/lib/whatsapp/messages'

const listed = (id: string) => ({ message: { id, text: 'hi', lang: 'en' }, translations: {} })

beforeEach(() => {
  Object.values(m).forEach(f => f.mockReset())
  m.clearWaAlerts.mockResolvedValue(undefined)
  m.markWhatsAppRead.mockResolvedValue(undefined)
})

describe('listChatMessages', () => {
  it('one session: pages through listMessages', async () => {
    m.threadSessionIds.mockResolvedValue(['s1'])
    m.listMessages.mockResolvedValue([listed('a'), listed('b'), listed('c')])
    const out = await listChatMessages('s1', { limit: 2, lang: 'en' })
    expect(m.listMessages).toHaveBeenCalledWith('s1', { before: null, limit: 3, brand: undefined })
    expect(out.hasMore).toBe(true)
    expect(out.messages.map(x => x.id)).toEqual(['b', 'c'])
  })

  it('several sessions: one listMessages call across all of them', async () => {
    m.threadSessionIds.mockResolvedValue(['s1', 's2'])
    m.listMessages.mockResolvedValue([listed('n1'), listed('n2')])
    const out = await listChatMessages('s2', { before: 'cur', limit: 5, lang: 'en' })
    expect(m.listMessages).toHaveBeenCalledWith('s2', { before: 'cur', limit: 6, brand: undefined, sessionIds: ['s1', 's2'] })
    expect(out.messages.map(x => x.id)).toEqual(['n1', 'n2'])
    expect(out.hasMore).toBe(false)
  })
})

describe('messageInChat', () => {
  it('accepts a message from any session of the thread', async () => {
    m.threadSessionIds.mockResolvedValue(['s1', 's2'])
    m.queryOne.mockResolvedValue({ ok: 1 })
    expect(await messageInChat('s2', 'x')).toBe(true)
    expect(m.queryOne.mock.calls[0][1]).toEqual(['x', ['s1', 's2']])
    m.queryOne.mockResolvedValue(null)
    expect(await messageInChat('s2', 'y')).toBe(false)
  })
})

describe('markChatRead', () => {
  const session: any = { id: 's2', user_id: 'u1', contact_phone: '+919810000000', wa_audience: null }

  it('reads every session of the thread, clears the unread mark and the bell alerts', async () => {
    m.contactSessionIds.mockResolvedValue(['s1', 's2'])
    m.queryMany.mockImplementation(async (sql: string) => {
      if (sql.includes('marked_unread_at = NULL')) return [{ id: 's2' }]
      if (sql.includes('DISTINCT ON')) return [{ id: 'm1', session_id: 's1' }, { id: 'm2', session_id: 's2' }]
      return [{ provider_sid: 'wamid.1', created_at: '2026-12-01T08:00:00Z' }, { provider_sid: 'wamid.2', created_at: '2026-12-01T09:00:00Z' }]
    })
    m.markReceipts.mockResolvedValue(1)
    const n = await markChatRead(session)
    expect(m.clearWaAlerts).toHaveBeenCalledWith('s2')
    expect(m.markReceipts).toHaveBeenCalledWith('s1', 'admin', 'read', 'm1')
    expect(m.markReceipts).toHaveBeenCalledWith('s2', 'admin', 'read', 'm2')
    expect(m.markWhatsAppRead).toHaveBeenCalledWith('wamid.2', 'customer')
    expect(m.emitSession).toHaveBeenCalledWith('s2')
    expect(n).toBe(4)
  })

  it('with no customer messages it still clears the mark and the alerts', async () => {
    m.contactSessionIds.mockResolvedValue(['s2'])
    m.queryMany.mockImplementation(async (sql: string) => (sql.includes('marked_unread_at = NULL') ? [{ id: 's2' }] : []))
    expect(await markChatRead(session)).toBe(0)
    expect(m.clearWaAlerts).toHaveBeenCalledWith('s2')
    expect(m.emitSession).toHaveBeenCalledWith('s2')
    expect(m.markWhatsAppRead).not.toHaveBeenCalled()
  })
})
