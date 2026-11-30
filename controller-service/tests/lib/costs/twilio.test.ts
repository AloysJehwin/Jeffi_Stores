import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Pool } from 'pg'
import { twilioFetcher } from '@controller/lib/costs/twilio'

const ctx = { pool: {} as Pool }
const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response
const rec = (start_date: string, price: string | null, price_unit = 'usd') => ({ start_date, price, price_unit })

const fetchMock = vi.fn()
beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  process.env.TWILIO_ACCOUNT_SID = 'ACtest'
  process.env.TWILIO_AUTH_TOKEN = 'tok'
})
afterEach(() => vi.unstubAllGlobals())

describe('twilioFetcher', () => {
  it('reports missing credentials', () => {
    delete process.env.TWILIO_ACCOUNT_SID
    delete process.env.TWILIO_AUTH_TOKEN
    expect(twilioFetcher.status()).toMatchObject({ configured: false, missing: ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN'] })
    process.env.TWILIO_ACCOUNT_SID = 'ACtest'
    process.env.TWILIO_AUTH_TOKEN = 'tok'
    expect(twilioFetcher.status()).toMatchObject({ configured: true, missing: [] })
  })

  it('queries the daily usage records with basic auth and maps rows', async () => {
    fetchMock.mockResolvedValue(json({ usage_records: [rec('2026-11-01', '12.50'), rec('2026-11-02', '0.00'), rec('2026-11-03', null), rec('2026-11-04', '3.2', 'inr')], next_page_uri: null }))
    const rows = await twilioFetcher.fetch({ from: '2026-11-01', to: '2026-11-30' }, ctx)
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain('https://api.twilio.com/2010-04-01/Accounts/ACtest/Usage/Records/Daily.json?')
    expect(url).toContain('Category=totalprice')
    expect(url).toContain('StartDate=2026-11-01')
    expect(url).toContain('EndDate=2026-11-30')
    expect(url).toContain('IncludeSubaccounts=true')
    expect(url).toContain('PageSize=1000')
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from('ACtest:tok').toString('base64')}`)
    expect(rows).toEqual([
      { provider: 'twilio', service: 'All Twilio usage', category: 'messaging', day: '2026-11-01', amount: 12.5, currency: 'USD' },
      { provider: 'twilio', service: 'All Twilio usage', category: 'messaging', day: '2026-11-04', amount: 3.2, currency: 'INR' },
    ])
  })

  it('follows next_page_uri until it is null', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ usage_records: [rec('2026-11-01', '1')], next_page_uri: '/2010-04-01/Accounts/ACtest/Usage/Records/Daily.json?Page=1' }))
      .mockResolvedValueOnce(json({ usage_records: [rec('2026-11-02', '2')], next_page_uri: null }))
    const rows = await twilioFetcher.fetch({ from: '2026-11-01', to: '2026-11-02' }, ctx)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.twilio.com/2010-04-01/Accounts/ACtest/Usage/Records/Daily.json?Page=1')
    expect(rows.map(r => r.amount)).toEqual([1, 2])
  })

  it('throws with Twilio\'s message on a non-2xx', async () => {
    fetchMock.mockResolvedValue(json({ message: 'Authenticate' }, 401))
    await expect(twilioFetcher.fetch({ from: '2026-11-01', to: '2026-11-02' }, ctx)).rejects.toThrow('Authenticate')
  })

  it('falls back to the HTTP status when the error body has no message', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => { throw new Error('bad json') } } as unknown as Response)
    await expect(twilioFetcher.fetch({ from: '2026-11-01', to: '2026-11-02' }, ctx)).rejects.toThrow('HTTP 500')
  })

  it('throws without credentials', async () => {
    delete process.env.TWILIO_AUTH_TOKEN
    await expect(twilioFetcher.fetch({ from: '2026-11-01', to: '2026-11-02' }, ctx)).rejects.toThrow(/TWILIO_AUTH_TOKEN/)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
