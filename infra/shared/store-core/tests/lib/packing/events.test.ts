import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ queryOne: vi.fn() }))
vi.mock('@/lib/packing/session-core', async importOriginal => ({ ...(await importOriginal<object>()), getSession: vi.fn() }))
vi.mock('@/lib/packing/sessions', () => ({ eventFromRow: (r: any) => r, sessionEvents: vi.fn() }))

import { queryOne } from '@/lib/shared/db'
import { getSession } from '@/lib/packing/session-core'
import { sessionEvents } from '@/lib/packing/sessions'
import { recordEvent, undoEvent } from '@/lib/packing/events'

const session = (status = 'packing') => ({ id: 's1', orderId: 'o1', status }) as any
const packed = (q: number) => ({ kind: 'pack', orderItemId: 'i1', quantity: q, undoneAt: null }) as any

describe('recordEvent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSession).mockResolvedValue(session())
    vi.mocked(sessionEvents).mockResolvedValue([])
  })

  it('records a pack against a line of this order', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ quantity: '2' }).mockResolvedValueOnce({ id: 'e1' })
    await recordEvent('s1', 'a1', { kind: 'pack', orderItemId: 'i1', code: 'X' })
    const [sql, params] = vi.mocked(queryOne).mock.calls[1]
    expect(sql).toContain('INSERT INTO pack_events')
    expect(params).toEqual(['s1', 'o1', 'i1', 'pack', 'X', 1, null, 'a1'])
  })

  it('refuses a pack past the ordered quantity', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ quantity: '2' })
    vi.mocked(sessionEvents).mockResolvedValue([packed(2)])
    await expect(recordEvent('s1', 'a1', { kind: 'pack', orderItemId: 'i1' })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/fully packed/) })
  })

  it('refuses an unpack of nothing and a line from another order', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ quantity: '2' })
    await expect(recordEvent('s1', 'a1', { kind: 'unpack', orderItemId: 'i1' })).rejects.toMatchObject({ status: 409 })
    vi.mocked(queryOne).mockResolvedValueOnce(null)
    await expect(recordEvent('s1', 'a1', { kind: 'pack', orderItemId: 'zz' })).rejects.toMatchObject({ status: 404 })
  })

  it('marks the whole open quantity short by default', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ quantity: '3' }).mockResolvedValueOnce({ id: 'e1' })
    vi.mocked(sessionEvents).mockResolvedValue([packed(1)])
    await recordEvent('s1', 'a1', { kind: 'short', orderItemId: 'i1' })
    expect(vi.mocked(queryOne).mock.calls[1][1]![5]).toBe(2)
  })

  it('records a wrong item without a line', async () => {
    vi.mocked(queryOne).mockResolvedValueOnce({ id: 'e1' })
    await recordEvent('s1', 'a1', { kind: 'wrong_item', code: 'ZZZ' })
    expect(vi.mocked(queryOne).mock.calls[0][1]![3]).toBe('wrong_item')
  })

  it('refuses on a held or sealed session, bad quantities and milestone kinds', async () => {
    vi.mocked(getSession).mockResolvedValue(session('on_hold'))
    await expect(recordEvent('s1', 'a1', { kind: 'pack', orderItemId: 'i1' })).rejects.toMatchObject({ message: 'Release the hold first' })
    vi.mocked(getSession).mockResolvedValue(session('packed'))
    await expect(recordEvent('s1', 'a1', { kind: 'pack', orderItemId: 'i1' })).rejects.toMatchObject({ status: 409 })
    vi.mocked(getSession).mockResolvedValue(session())
    await expect(recordEvent('s1', 'a1', { kind: 'pack', orderItemId: 'i1', quantity: 0 })).rejects.toMatchObject({ status: 400 })
    await expect(recordEvent('s1', 'a1', { kind: 'seal' })).rejects.toMatchObject({ status: 400 })
  })
})

describe('undoEvent', () => {
  beforeEach(() => vi.clearAllMocks())

  it('stamps undone_at on an undoable event of an open session', async () => {
    vi.mocked(getSession).mockResolvedValue(session())
    vi.mocked(queryOne).mockResolvedValue({ id: 'e1' })
    await undoEvent('s1', 'e1')
    expect(vi.mocked(queryOne).mock.calls[0][0]).toContain('SET undone_at = NOW()')
  })

  it('reports nothing to undo, and refuses after the seal', async () => {
    vi.mocked(getSession).mockResolvedValue(session())
    vi.mocked(queryOne).mockResolvedValue(null)
    await expect(undoEvent('s1', 'e1')).rejects.toMatchObject({ status: 404 })
    vi.mocked(getSession).mockResolvedValue(session('packed'))
    await expect(undoEvent('s1', 'e1')).rejects.toMatchObject({ status: 409 })
  })
})
