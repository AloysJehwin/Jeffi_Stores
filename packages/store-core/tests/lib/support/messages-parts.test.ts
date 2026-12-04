import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ queryOne: vi.fn(), queryMany: vi.fn(), publish: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: m.queryOne, queryMany: m.queryMany }))
vi.mock('@/lib/support/events', () => ({ publishSupportEvent: m.publish }))

import { listMessages, setStatusByProviderSid, messageIdByProviderSid, editMessageByProviderSid, revokeMessageByProviderSid, toMessageDto } from '@/lib/support/messages'

beforeEach(() => vi.resetAllMocks())

const updated = (status: string) => ({ session_id: 's1', status, delivered_at: null, read_at: null })

describe('setStatusByProviderSid with parts', () => {
  it('a delivered part while another is only sent keeps the message at sent', async () => {
    m.queryOne.mockResolvedValueOnce({ message_id: 'm1' }).mockResolvedValueOnce({ status: 'sent' }).mockResolvedValueOnce(updated('sent'))
    m.queryMany.mockResolvedValue([{ status: 'delivered', error: null }, { status: 'sent', error: null }])
    expect(await setStatusByProviderSid('wamid.a', 'delivered')).toBe(true)
    expect(m.queryOne.mock.calls[2][1]).toEqual(['m1', 'sent', null])
  })

  it('all parts read makes the message read', async () => {
    m.queryOne.mockResolvedValueOnce({ message_id: 'm1' }).mockResolvedValueOnce({ status: 'delivered' }).mockResolvedValueOnce(updated('read'))
    m.queryMany.mockResolvedValue([{ status: 'read', error: null }, { status: 'read', error: null }])
    await setStatusByProviderSid('wamid.b', 'read')
    expect(m.queryOne.mock.calls[2][1]).toEqual(['m1', 'read', null])
  })

  it('any failed part fails the message with its error', async () => {
    m.queryOne.mockResolvedValueOnce({ message_id: 'm1' }).mockResolvedValueOnce({ status: 'read' }).mockResolvedValueOnce(updated('failed'))
    m.queryMany.mockResolvedValue([{ status: 'read', error: null }, { status: 'failed', error: 'bad media' }])
    await setStatusByProviderSid('wamid.b', 'failed', 'bad media')
    expect(m.queryOne.mock.calls[2][1]).toEqual(['m1', 'failed', 'bad media'])
  })

  it('a message failed by a part that never went out keeps failed when another part is delivered', async () => {
    m.queryOne.mockResolvedValueOnce({ message_id: 'm1' }).mockResolvedValueOnce({ status: 'failed' })
    expect(await setStatusByProviderSid('wamid.a', 'delivered')).toBe(true)
    expect(m.queryOne).toHaveBeenCalledTimes(2)
    expect(m.queryMany).not.toHaveBeenCalled()
  })

  it('a sid that is no part falls back to the message sid, and unknown sids return false', async () => {
    m.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'm9' }).mockResolvedValueOnce(updated('read'))
    expect(await setStatusByProviderSid('SM1', 'read')).toBe(true)
    expect(m.queryOne.mock.calls[2][1]).toEqual(['m9', 'read', null])
    m.queryOne.mockReset()
    m.queryOne.mockResolvedValue(null)
    expect(await setStatusByProviderSid('nope', 'read')).toBe(false)
  })
})

describe('messageIdByProviderSid', () => {
  it('prefers the message sid, then a part', async () => {
    m.queryOne.mockResolvedValueOnce({ id: 'm1', session_id: 's1' })
    expect(await messageIdByProviderSid('w1')).toEqual({ id: 'm1', sessionId: 's1' })
    m.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'm2', session_id: 's2' })
    expect(await messageIdByProviderSid('w2')).toEqual({ id: 'm2', sessionId: 's2' })
    m.queryOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null)
    expect(await messageIdByProviderSid('w3')).toBeNull()
  })
})

const listedRow = (over: any = {}) => ({ id: 'm1', session_id: 's1', sender: 'customer', message: 'new', created_at: '2026-12-01T10:00:00Z', attachments: [], ...over })

describe('edit and revoke', () => {
  it('edit updates the text and publishes message_update', async () => {
    m.queryOne.mockResolvedValueOnce({ id: 'm1', session_id: 's1' }).mockResolvedValueOnce({ id: 'm1' }).mockResolvedValueOnce(listedRow({ edited_at: '2026-12-01T10:05:00Z' }))
    const out = await editMessageByProviderSid('w1', 'new', '2026-12-01T10:05:00Z')
    expect(m.queryOne.mock.calls[1][1]).toEqual(['m1', 'new', '2026-12-01T10:05:00Z'])
    expect(out!.editedAt).toBe('2026-12-01T10:05:00.000Z')
    expect(m.publish).toHaveBeenCalledWith({ kind: 'message_update', sessionId: 's1', id: 'm1', text: 'new', editedAt: '2026-12-01T10:05:00.000Z' })
  })

  it('revoke blanks the text and publishes deletedAt', async () => {
    m.queryOne.mockResolvedValueOnce({ id: 'm1', session_id: 's1' }).mockResolvedValueOnce({ id: 'm1' }).mockResolvedValueOnce(listedRow({ message: '', deleted_at: '2026-12-01T10:06:00Z' }))
    const out = await revokeMessageByProviderSid('w1')
    expect(out!.text).toBe('')
    expect(m.publish).toHaveBeenCalledWith({ kind: 'message_update', sessionId: 's1', id: 'm1', text: '', deletedAt: '2026-12-01T10:06:00.000Z' })
  })

  it('both return null for an unknown sid, with no event', async () => {
    m.queryOne.mockResolvedValue(null)
    expect(await editMessageByProviderSid('x', 't')).toBeNull()
    expect(await revokeMessageByProviderSid('x')).toBeNull()
    expect(m.publish).not.toHaveBeenCalled()
  })

  it('a deleted message DTO has no text or attachments', () => {
    const dto = toMessageDto(listedRow({ message: 'secret', deleted_at: '2026-12-01T10:06:00Z', attachments: [{ id: 'a1', kind: 'image', mime: 'image/png', name: 'x', size: 1 }] }))
    expect(dto.text).toBe('')
    expect(dto.attachments).toEqual([])
    expect(dto.deletedAt).toBeTruthy()
  })
})

describe('listMessages across sessions', () => {
  it('sessionIds pages the whole thread in one query', async () => {
    m.queryMany.mockResolvedValue([])
    await listMessages('s2', { before: 'm9', limit: 6, sessionIds: ['s1', 's2'] })
    const [sql, params] = m.queryMany.mock.calls[0]
    expect(params).toEqual([['s1', 's2'], 'm9'])
    expect(sql).toContain('m.session_id = ANY($1::uuid[])')
    expect(sql).toContain('WHERE id = $2 AND session_id = ANY($1::uuid[])')
    expect(sql).toContain('LIMIT 6')
  })

  it('without sessionIds keeps the single-session query', async () => {
    m.queryMany.mockResolvedValue([])
    await listMessages('s2', { limit: 3 })
    expect(m.queryMany.mock.calls[0][1]).toEqual(['s2'])
    expect(m.queryMany.mock.calls[0][0]).toContain('m.session_id = $1')
  })
})
