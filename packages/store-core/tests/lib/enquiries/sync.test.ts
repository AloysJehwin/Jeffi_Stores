import { beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => ({ creds: vi.fn(), indiamart: vi.fn(), tradeindia: vi.fn(), process: vi.fn(), tell: vi.fn() }))
vi.mock('@/lib/enquiries/creds', () => ({ enquiryCreds: m.creds }))
vi.mock('@/lib/enquiries/pull', () => ({ pullIndiamart: m.indiamart, pullTradeindia: m.tradeindia }))
vi.mock('@/lib/enquiries/store', () => ({ processEnquiries: m.process }))
vi.mock('@/lib/enquiries/notify', () => ({ tellOfProblem: m.tell }))

import { syncEnquiries } from '@/lib/enquiries/sync'

const KEYS = { indiamart: { fields: { crm_key: 'k1' } }, tradeindia: { fields: { userid: '1', profile_id: '2', key: 'k2' } } }

beforeEach(() => {
  vi.resetAllMocks()
  m.creds.mockImplementation(async (s: keyof typeof KEYS) => KEYS[s])
  m.process.mockImplementation(async (ids: string[] | null) => ids?.length ?? 1)
})

describe('the scheduled reading of enquiries', () => {
  it('asks each connected source, and matches what came in and what was left behind', async () => {
    m.indiamart.mockResolvedValue({ state: 'read', read: 3, added: ['a', 'b'] })
    m.tradeindia.mockResolvedValue({ state: 'waiting', read: 0, added: [] })
    expect(await syncEnquiries()).toEqual({ sources: { indiamart: { state: 'read', read: 3, added: 2 }, tradeindia: { state: 'waiting', read: 0, added: 0 } }, matched: 3 })
    expect(m.tradeindia).toHaveBeenCalledWith({ userid: '1', profile_id: '2', key: 'k2' }, { force: false })
  })

  it('goes on with the next source when one breaks, and writes no enquiry into the log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.indiamart.mockRejectedValue(new Error('Test Buyer, 9000000001'))
    m.tradeindia.mockResolvedValue({ state: 'read', read: 1, added: ['c'] })
    const out = await syncEnquiries()
    expect(out.sources).toMatchObject({ indiamart: { state: 'failed', problem: 'Error' }, tradeindia: { state: 'read', added: 1 } })
    expect(JSON.stringify([out, log.mock.calls])).not.toMatch(/Test Buyer|9000000001/)
    log.mockRestore()
  })

  it('tells the staff once when a site stops taking the key, not when it is only down', async () => {
    const report = (problem: string, first: boolean) => ({ state: 'failed', read: 0, added: [], problem, first })
    m.indiamart.mockResolvedValue(report('key', true))
    m.tradeindia.mockResolvedValue(report('down', true))
    await syncEnquiries()
    expect(m.tell.mock.calls).toEqual([['indiamart']])
    m.indiamart.mockResolvedValue(report('key', false))
    await syncEnquiries()
    expect(m.tell).toHaveBeenCalledTimes(1)
  })

  it('does not call IndiaMART for a store that only gave it an address', async () => {
    m.creds.mockImplementation(async (s: string) => (s === 'indiamart' ? { fields: {}, token: 't' } : null))
    expect((await syncEnquiries()).sources).toEqual({})
    expect(m.indiamart).not.toHaveBeenCalled()
  })
})
