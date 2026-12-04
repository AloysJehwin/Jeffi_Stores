import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/db', () => m)

import { createQuickReply, deleteQuickReply, listQuickReplies, quickReplyCreateSchema, quickReplyUpdateSchema, updateQuickReply } from '@/lib/whatsapp/quick-replies'

const row = { id: 'r1', shortcut: 'hello', body: 'Hi there', created_by: 'a1', updated_at: '2026-12-01T10:00:00.000Z' }
const dto = { id: 'r1', shortcut: 'hello', body: 'Hi there', createdBy: 'a1', updatedAt: '2026-12-01T10:00:00.000Z' }
const dup = Object.assign(new Error('duplicate'), { code: '23505' })

beforeEach(() => vi.resetAllMocks())

describe('schemas', () => {
  it('normalises the shortcut to lowercase and bounds both fields', () => {
    expect(quickReplyCreateSchema.parse({ shortcut: ' Hello_1 ', body: ' hi ' })).toEqual({ shortcut: 'hello_1', body: 'hi' })
    expect(quickReplyCreateSchema.safeParse({ shortcut: 'has space', body: 'x' }).success).toBe(false)
    expect(quickReplyCreateSchema.safeParse({ shortcut: '/slash', body: 'x' }).success).toBe(false)
    expect(quickReplyCreateSchema.safeParse({ shortcut: '', body: 'x' }).success).toBe(false)
    expect(quickReplyCreateSchema.safeParse({ shortcut: 'a'.repeat(33), body: 'x' }).success).toBe(false)
    expect(quickReplyCreateSchema.safeParse({ shortcut: 'ok', body: '' }).success).toBe(false)
    expect(quickReplyCreateSchema.safeParse({ shortcut: 'ok', body: 'x'.repeat(4097) }).success).toBe(false)
    expect(quickReplyCreateSchema.safeParse({ shortcut: 'ok', body: 'x'.repeat(4096) }).success).toBe(true)
  })

  it('an update needs at least one field', () => {
    expect(quickReplyUpdateSchema.safeParse({}).success).toBe(false)
    expect(quickReplyUpdateSchema.safeParse({ body: 'new' }).success).toBe(true)
  })
})

describe('quick replies store', () => {
  it('lists sorted by shortcut, capped at 200', async () => {
    m.queryMany.mockResolvedValue([row])
    expect(await listQuickReplies()).toEqual([dto])
    expect(m.queryMany.mock.calls[0][0]).toMatch(/ORDER BY lower\(shortcut\) LIMIT 200/)
  })

  it('creates with the admin as owner', async () => {
    m.queryOne.mockResolvedValue(row)
    expect(await createQuickReply({ shortcut: 'hello', body: 'Hi there' }, 'a1')).toEqual(dto)
    expect(m.queryOne.mock.calls[0][1]).toEqual(['hello', 'Hi there', 'a1'])
  })

  it('a taken shortcut is a 409 on create and update', async () => {
    m.queryOne.mockRejectedValue(dup)
    await expect(createQuickReply({ shortcut: 'hello', body: 'x' }, 'a1')).rejects.toMatchObject({ status: 409, message: 'That shortcut is taken' })
    await expect(updateQuickReply('r1', { shortcut: 'hello' })).rejects.toMatchObject({ status: 409 })
  })

  it('other database errors pass through', async () => {
    m.queryOne.mockRejectedValue(new Error('down'))
    await expect(createQuickReply({ shortcut: 'a', body: 'b' }, null)).rejects.toThrow('down')
  })

  it('updates only what is sent; unknown id is a 404', async () => {
    m.queryOne.mockResolvedValue(row)
    await updateQuickReply('r1', { body: 'new' })
    expect(m.queryOne.mock.calls[0][1]).toEqual(['r1', null, 'new'])
    m.queryOne.mockResolvedValue(null)
    await expect(updateQuickReply('r2', { body: 'x' })).rejects.toMatchObject({ status: 404 })
  })

  it('deletes; unknown id is a 404', async () => {
    m.query.mockResolvedValue({ rowCount: 1 })
    await deleteQuickReply('r1')
    m.query.mockResolvedValue({ rowCount: 0 })
    await expect(deleteQuickReply('r2')).rejects.toMatchObject({ status: 404 })
  })
})
