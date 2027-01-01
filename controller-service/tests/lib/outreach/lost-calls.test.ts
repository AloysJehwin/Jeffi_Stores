import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({ query: vi.fn(), del: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))
vi.mock('@/lib/shared/s3', () => ({ deletePlatformObject: m.del }))

import { eraseLostCalls } from '@controller/lib/outreach/lost-calls'

const key = (n: number) => `outreach/recordings/0000000${n}-0000-4000-8000-000000000000.mp3`
const deleted = () => m.query.mock.calls.filter(c => String(c[0]).startsWith('DELETE')).map(c => c[1][0])

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('calls whose contact is gone', () => {
  it('removes the recording before the row, and keeps the row when the file could not go', async () => {
    m.query.mockResolvedValueOnce({ rows: [{ id: 'a', recording_key: key(1) }, { id: 'b', recording_key: key(2) }, { id: 'c', recording_key: 'invoices/1.pdf' }] }).mockResolvedValue({ rowCount: 1 })
    m.del.mockImplementation(async (k: string) => {
      expect(deleted()).toEqual([])
      if (k === key(1)) throw new Error('storage down')
    })
    expect(await eraseLostCalls()).toBe(1)
    expect(m.del.mock.calls.map(c => c[0])).toEqual([key(1), key(2)])
    expect(deleted()).toEqual(['b'])
  })

  it('does nothing when every call has its contact', async () => {
    m.query.mockResolvedValueOnce({ rows: [] })
    expect(await eraseLostCalls()).toBe(0)
    expect(m.del).not.toHaveBeenCalled()
  })
})
