import { describe, it, expect, vi, beforeEach } from 'vitest'

// postMessage's AI-timer hook: a customer message arms it, staff/AI/phone-echo messages cancel it, history and
// quiet imports and non-Meta chats never touch it.
const m = vi.hoisted(() => ({ queryOne: vi.fn(), query: vi.fn(), hook: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: m.query, queryOne: m.queryOne, queryMany: vi.fn() }))
vi.mock('@/lib/support/events', () => ({ publishSupportEvent: vi.fn() }))
vi.mock('@/lib/whatsapp/timers', () => ({ onWaMessagePosted: m.hook }))

import { postMessage } from '@/lib/support/messages'

const session = (over: Record<string, unknown> = {}) => ({ id: 's1', channel: 'whatsapp', wa_provider: 'meta', ...over }) as any
const post = (input: Record<string, unknown> = {}) => postMessage({ session: session(), sender: 'customer', text: 'hi', inbound: true, ...input } as any)

beforeEach(() => {
  vi.resetAllMocks()
  m.query.mockResolvedValue({ rowCount: 1 })
  m.queryOne.mockImplementation(async (sql: string) =>
    sql.includes('INSERT INTO support_messages') ? { id: 'm1', inserted: true } : { id: 'm1', session_id: 's1', sender: 'customer', message: 'hi', created_at: '2026-12-01T10:00:00Z', attachments: [] }
  )
})

describe('postMessage timer hook', () => {
  it('a customer message goes to the timer hook', async () => {
    await post()
    expect(m.hook).toHaveBeenCalledWith(expect.objectContaining({ id: 's1' }), 'customer')
  })

  it('a staff message, a phone echo and an AI message go to it too (they cancel the pending answer)', async () => {
    await post({ sender: 'admin' })
    await post({ sender: 'admin', origin: 'phone' })
    await post({ sender: 'ai', origin: 'auto' })
    expect(m.hook.mock.calls.map(c => c[1])).toEqual(['admin', 'admin', 'ai'])
  })

  it('history imports, quiet messages, replays and other chats never touch it', async () => {
    await post({ origin: 'history' })
    await post({ quiet: true })
    await post({ session: session({ wa_provider: 'twilio' }) })
    await post({ session: session({ channel: 'web' }), channel: 'web' })
    m.queryOne.mockImplementation(async (sql: string) => (sql.includes('INSERT INTO support_messages') ? { id: 'm1', inserted: false } : { id: 'm1', session_id: 's1', sender: 'customer', message: 'hi', created_at: '2026-12-01T10:00:00Z', attachments: [] }))
    await post()
    expect(m.hook).not.toHaveBeenCalled()
  })

  it('a failing hook never fails the message', async () => {
    m.hook.mockRejectedValue(new Error('redis'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(post()).resolves.toMatchObject({ id: 'm1' })
  })
})
