import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryOne: vi.fn(), publish: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: m.queryOne, queryMany: vi.fn() }))
vi.mock('@/lib/support/events', () => ({ publishSupportEvent: m.publish }))

import { toMessageDto, setReactions } from '@/lib/support/messages'

const row = (over: any = {}) => ({ id: 'm2', session_id: 's1', sender: 'customer', message: 'yes please', created_at: '2026-12-01T10:00:00Z', attachments: [], payload: null, ...over })

beforeEach(() => vi.clearAllMocks())

describe('toMessageDto reply and reactions', () => {
  it('maps the quoted message (joined as reply_to) with its text cut to 140 chars', () => {
    const long = 'x'.repeat(300)
    const dto = toMessageDto(row({ reply_to: { id: 'm1', sender: 'admin', text: long, admin: 'Asha', origin: null, kind: 'image' } }))
    expect(dto.replyTo).toMatchObject({ id: 'm1', sender: 'admin', senderName: 'Asha', kind: 'image' })
    expect(dto.replyTo!.text.length).toBe(140)
    expect(dto.replyTo!.text.endsWith('…')).toBe(true)
  })

  it('names a quote from the phone app, and a customer quote has no sender name', () => {
    expect(toMessageDto(row({ reply_to: { id: 'm1', sender: 'admin', text: 'a', admin: null, origin: 'phone', kind: null } })).replyTo!.senderName).toBe('WhatsApp app')
    expect(toMessageDto(row({ reply_to: { id: 'm1', sender: 'user', text: 'a', kind: null } })).replyTo).toMatchObject({ sender: 'customer', senderName: null })
  })

  it('has no replyTo or reactions when there are none, and keeps only non-empty reactions', () => {
    const none = toMessageDto(row({ reactions: {} }))
    expect(none.replyTo).toBeUndefined()
    expect(none.reactions).toBeUndefined()
    expect(toMessageDto(row({ reactions: { customer: '\u{1F44D}', business: '' } })).reactions).toEqual({ customer: '\u{1F44D}' })
  })

  it('passes location payloads through', () => {
    const loc = { type: 'location', lat: 1, lng: 2, name: 'Shop', address: null }
    expect(toMessageDto(row({ payload: [loc] })).payloads).toEqual([loc])
  })
})

describe('setReactions', () => {
  it('sets one side and publishes the resulting reactions', async () => {
    m.queryOne.mockResolvedValue({ session_id: 's1', reactions: { customer: '\u{1F44D}', business: '❤' } })
    const out = await setReactions('m1', 'business', '❤')
    expect(m.queryOne.mock.calls[0][1]).toEqual(['m1', 'business', '❤'])
    expect(out).toEqual({ sessionId: 's1', reactions: { customer: '\u{1F44D}', business: '❤' } })
    expect(m.publish).toHaveBeenCalledWith({ kind: 'message_update', sessionId: 's1', id: 'm1', reactions: { customer: '\u{1F44D}', business: '❤' } })
  })

  it('an empty emoji removes the key (SQL drops it) and the event carries what is left', async () => {
    m.queryOne.mockResolvedValue({ session_id: 's1', reactions: { customer: '\u{1F44D}' } })
    await setReactions('m1', 'business', '')
    expect(m.queryOne.mock.calls[0][0]).toContain('reactions - $2::text')
    expect(m.publish).toHaveBeenCalledWith(expect.objectContaining({ reactions: { customer: '\u{1F44D}' } }))
  })

  it('does nothing for an unknown message', async () => {
    m.queryOne.mockResolvedValue(null)
    expect(await setReactions('nope', 'customer', 'x')).toBeNull()
    expect(m.publish).not.toHaveBeenCalled()
  })
})
