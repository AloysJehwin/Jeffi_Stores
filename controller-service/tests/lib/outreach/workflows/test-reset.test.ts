import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  query: vi.fn(), erase: vi.fn(), isTest: vi.fn(),
  EraseRefusedError: class EraseRefusedError extends Error {},
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: m.query }) }))
vi.mock('@controller/lib/outreach/erase', () => ({ eraseContact: m.erase, EraseRefusedError: m.EraseRefusedError }))
vi.mock('@controller/lib/outreach/workflows/store', () => ({
  WorkflowError: class WorkflowError extends Error { constructor(msg: string, public status = 400) { super(msg) } },
}))
vi.mock('@controller/lib/outreach/workflows/test-numbers', () => ({ isTestRecipient: m.isTest }))

import { resetTestNumber } from '@controller/lib/outreach/workflows/test-reset'

const PHONE = '+919876543210'

beforeEach(() => {
  vi.clearAllMocks()
  m.isTest.mockResolvedValue(true)
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

describe('resetTestNumber', () => {
  it('400s a number that is not a test number and deletes nothing', async () => {
    m.isTest.mockResolvedValue(false)
    await expect(resetTestNumber(PHONE, {}, 'admin:a1')).rejects.toMatchObject({ status: 400 })
    expect(m.query).not.toHaveBeenCalled()
    expect(m.erase).not.toHaveBeenCalled()
  })

  it('erases every contact with the number, lifts the suppression and returns the counts', async () => {
    m.query
      .mockResolvedValueOnce({ rows: [{ id: 'c1' }, { id: 'c2' }] })
      .mockResolvedValueOnce({ rows: [{ n: 3 }] })
      .mockResolvedValueOnce({ rowCount: 1 })
    m.erase.mockResolvedValueOnce({ siteDeleted: true, recordings: 2, images: 1 }).mockResolvedValueOnce({ siteDeleted: false, recordings: 0, images: 4 })
    const out = await resetTestNumber(PHONE, { testNumbers: [PHONE] }, 'admin:a1')
    expect(m.erase).toHaveBeenCalledWith('c1', 'admin:a1')
    expect(m.erase).toHaveBeenCalledWith('c2', 'admin:a1')
    expect(out).toEqual({ phone: PHONE, contacts: 2, runs: 3, sitesDeleted: 1, recordings: 2, images: 5, suppressionLifted: true })
    expect(m.query.mock.calls[2][0]).toContain('outreach_suppressions')
  })

  it('reports zero when the number has no lead and no suppression', async () => {
    m.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rowCount: 0 })
    expect(await resetTestNumber(PHONE, {}, 'a')).toEqual({ phone: PHONE, contacts: 0, runs: 0, sitesDeleted: 0, recordings: 0, images: 0, suppressionLifted: false })
    expect(m.erase).not.toHaveBeenCalled()
  })

  it('lets a refusal propagate and keeps the suppression', async () => {
    m.query.mockResolvedValueOnce({ rows: [{ id: 'c1' }] }).mockResolvedValueOnce({ rows: [{ n: 0 }] })
    m.erase.mockRejectedValueOnce(new m.EraseRefusedError('A call to this contact is live.'))
    await expect(resetTestNumber(PHONE, {}, 'a')).rejects.toBeInstanceOf(m.EraseRefusedError)
    expect(m.query).toHaveBeenCalledTimes(2)
  })
})
