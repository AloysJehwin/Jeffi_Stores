import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryOne: vi.fn(), query: vi.fn(), postMessage: vi.fn(), settings: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: m.queryOne, queryMany: vi.fn() }))
vi.mock('@/lib/support/messages', () => ({ postMessage: m.postMessage }))
vi.mock('@/lib/support/inbox-settings', async () => {
  const real = await vi.importActual<typeof import('@/lib/support/inbox-settings')>('@/lib/support/inbox-settings')
  return { ...real, getInboxSettings: m.settings }
})

import { sendAutoMessages, shouldGreet, shouldSendAway } from '@/lib/whatsapp/auto-messages'

const greeting = { enabled: true, text: 'Hello!', idleDays: 14 }
const away = { enabled: true, text: 'We are closed.', cooldownHours: 12 }
const hours = { days: [1, 2, 3, 4, 5, 6], start: '09:00', end: '20:00' }
// 2026-12-02 is a Wednesday; 04:30Z = 10:00 IST, 16:00Z = 21:30 IST
const open = new Date('2026-12-02T04:30:00Z')
const closed = new Date('2026-12-02T16:00:00Z')

describe('shouldGreet', () => {
  it('first message, or an idle gap longer than idleDays', () => {
    expect(shouldGreet(greeting, null)).toBe(true)
    expect(shouldGreet(greeting, '2026-11-01T00:00:00Z', open)).toBe(true)
    expect(shouldGreet(greeting, '2026-11-25T00:00:00Z', open)).toBe(false)
  })
  it('off, or with no text', () => {
    expect(shouldGreet(undefined, null)).toBe(false)
    expect(shouldGreet({ ...greeting, enabled: false }, null)).toBe(false)
    expect(shouldGreet({ ...greeting, text: ' ' }, null)).toBe(false)
  })
})

describe('shouldSendAway', () => {
  it('only outside the IST hours', () => {
    expect(shouldSendAway(away, hours, null, closed)).toBe(true)
    expect(shouldSendAway(away, hours, null, open)).toBe(false)
  })
  it('a closed day (Sunday) counts as outside', () => {
    expect(shouldSendAway(away, hours, null, new Date('2026-12-06T06:00:00Z'))).toBe(true)
  })
  it('respects the cooldown', () => {
    expect(shouldSendAway(away, hours, '2026-12-02T10:00:00Z', closed)).toBe(false)
    expect(shouldSendAway(away, hours, '2026-12-01T10:00:00Z', closed)).toBe(true)
  })
  it('needs hours, text and the switch', () => {
    expect(shouldSendAway(away, null, null, closed)).toBe(false)
    expect(shouldSendAway(undefined, hours, null, closed)).toBe(false)
    expect(shouldSendAway({ ...away, text: '' }, hours, null, closed)).toBe(false)
  })
})

describe('sendAutoMessages', () => {
  const session = { id: 's1' } as any
  const message = { id: 'm2' } as any
  beforeEach(() => {
    vi.resetAllMocks()
    m.postMessage.mockResolvedValue({})
  })

  it('does nothing when both are off or undefined (old data)', async () => {
    m.settings.mockResolvedValue({ hours })
    await sendAutoMessages(session, message)
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('greets a new contact as the bot', async () => {
    m.settings.mockResolvedValue({ hours: null, greeting })
    m.queryOne.mockResolvedValue(null)
    await sendAutoMessages(session, message)
    expect(m.postMessage).toHaveBeenCalledWith({ session, sender: 'bot', text: 'Hello!', channel: 'whatsapp' })
  })

  it('does not greet a chat that was active recently', async () => {
    m.settings.mockResolvedValue({ hours: null, greeting })
    m.queryOne.mockResolvedValue({ created_at: new Date().toISOString() })
    await sendAutoMessages(session, message)
    expect(m.postMessage).not.toHaveBeenCalled()
  })

  it('sends the away message only when it claims the cooldown', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(closed)
    m.settings.mockResolvedValue({ hours, away })
    m.queryOne.mockResolvedValueOnce({ id: 's1' })
    await sendAutoMessages(session, message)
    expect(m.postMessage).toHaveBeenCalledWith({ session, sender: 'bot', text: 'We are closed.', channel: 'whatsapp' })
    m.postMessage.mockClear()
    m.queryOne.mockResolvedValueOnce(null)
    await sendAutoMessages(session, message)
    expect(m.postMessage).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})
