import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ loadUsdInr: vi.fn(), usdInr: vi.fn(() => 85) }))
vi.mock('@/lib/billing/fx', () => ({ loadUsdInr: mocks.loadUsdInr }))
vi.mock('@jeffi/pricing', () => ({ usdInr: mocks.usdInr }))

import { exotelPricePaise, fillCallPrices, twilioPricePaise } from '@controller/lib/costs/call-prices'

const call = (id: string, provider = 'exotel', sid = `sid-${id}`) => ({ id, provider, provider_call_id: sid })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** A pool answering the calls SELECT, the voice_config settings query and recording UPDATEs. */
function fakePool(calls: ReturnType<typeof call>[], settings: unknown = { exotel: { accountSid: 'acc1' } }, updateCount = 1) {
  const updates: unknown[][] = []
  const selects: unknown[][] = []
  const query = vi.fn(async (text: string, params: unknown[] = []) => {
    if (/FROM outreach_calls/.test(text)) {
      selects.push(params)
      return { rows: calls }
    }
    if (/platform_provider_settings/.test(text)) return { rows: settings === null ? [] : [{ value: settings }] }
    if (/UPDATE outreach_calls/.test(text)) {
      updates.push(params)
      return { rows: [], rowCount: updateCount }
    }
    throw new Error(`unexpected query ${text}`)
  })
  return { pool: { query }, updates, selects, query }
}

beforeEach(() => {
  vi.stubEnv('EXOTEL_API_KEY', 'ek')
  vi.stubEnv('EXOTEL_API_TOKEN', 'et')
  vi.stubEnv('TWILIO_ACCOUNT_SID', 'ACtw')
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'tt')
  mocks.loadUsdInr.mockResolvedValue({ rate: 90 })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('exotelPricePaise', () => {
  it('reads a string or number Price as rupees', () => {
    expect(exotelPricePaise({ Call: { Price: '1.500' } })).toBe(150)
    expect(exotelPricePaise({ Call: { Price: 2.25 } })).toBe(225)
    expect(exotelPricePaise({ Call: { Price: '0' } })).toBe(0)
  })
  it('rounds to whole paise', () => {
    expect(exotelPricePaise({ Call: { Price: '0.6666' } })).toBe(67)
  })
  it.each([[{ Call: {} }], [{ Call: { Price: '' } }], [{ Call: { Price: null } }], [{ Call: { Price: 'abc' } }], [{}], [null]])('is null without a price %#', j => {
    expect(exotelPricePaise(j)).toBeNull()
  })
})

describe('twilioPricePaise', () => {
  it('converts a negative USD price at the rate', () => {
    expect(twilioPricePaise({ price: '-0.0140', price_unit: 'USD' }, 90)).toBe(Math.round(0.014 * 90 * 100))
  })
  it('takes INR as is', () => {
    expect(twilioPricePaise({ price: '-1.25', price_unit: 'INR' }, 90)).toBe(125)
  })
  it('is null until priced', () => {
    expect(twilioPricePaise({ price: null, price_unit: 'USD' }, 90)).toBeNull()
    expect(twilioPricePaise({}, 90)).toBeNull()
  })
  it('refuses an unknown unit', () => {
    expect(() => twilioPricePaise({ price: '-1', price_unit: 'EUR' }, 90)).toThrow('Unsupported Twilio price unit EUR')
  })
})

describe('fillCallPrices', () => {
  it('selects with the default limit and does nothing when no calls are due', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const { pool, selects } = fakePool([])
    expect(await fillCallPrices(pool)).toEqual({ filled: 0, pending: 0, failed: [], skipped: [] })
    expect(selects).toEqual([[200]])
    expect(f).not.toHaveBeenCalled()
  })

  it('passes a custom limit', async () => {
    const { pool, selects } = fakePool([])
    await fillCallPrices(pool, { limit: 5 })
    expect(selects).toEqual([[5]])
  })

  it('prices Exotel calls from the account API with basic auth', async () => {
    const f = vi.fn(async () => json({ Call: { Price: '1.500' } }))
    vi.stubGlobal('fetch', f)
    const { pool, updates } = fakePool([call('c1', 'exotel', 'CA1')], { exotel: { accountSid: 'acc1', subdomain: 'api.exotel.com' } })
    const res = await fillCallPrices(pool)
    expect(res).toEqual({ filled: 1, pending: 0, failed: [], skipped: [] })
    expect(updates).toEqual([['c1', 150]])
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.exotel.com/v1/Accounts/acc1/Calls/CA1.json')
    expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('ek:et').toString('base64')}`)
    expect((init.headers as Record<string, string>).accept).toBe('application/json')
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('defaults the Exotel host to the India subdomain', async () => {
    const f = vi.fn(async () => json({ Call: { Price: 1 } }))
    vi.stubGlobal('fetch', f)
    await fillCallPrices(fakePool([call('c1')]).pool)
    expect((f.mock.calls[0] as unknown[])[0]).toBe('https://api.in.exotel.com/v1/Accounts/acc1/Calls/sid-c1.json')
  })

  it('prices Twilio calls and converts USD to INR', async () => {
    const f = vi.fn(async () => json({ price: '-0.0140', price_unit: 'USD' }))
    vi.stubGlobal('fetch', f)
    const { pool, updates } = fakePool([call('t1', 'twilio_test', 'CAt1')])
    const res = await fillCallPrices(pool)
    expect(res.filled).toBe(1)
    expect(updates).toEqual([['t1', Math.round(0.014 * 90 * 100)]])
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/ACtw/Calls/CAt1.json')
    expect((init.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('ACtw:tt').toString('base64')}`)
  })

  it('falls back to the pricing default rate when the live rate fails', async () => {
    mocks.loadUsdInr.mockRejectedValue(new Error('fx down'))
    vi.stubGlobal('fetch', vi.fn(async () => json({ price: '-1', price_unit: 'USD' })))
    const { pool, updates } = fakePool([call('t1', 'twilio_test')])
    await fillCallPrices(pool)
    expect(updates).toEqual([['t1', 8500]])
  })

  it('leaves unpriced calls for the next run and counts them pending', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u: string) => (new URL(u).hostname === 'api.twilio.com' ? json({ price: null, price_unit: null }) : json({ Call: { Price: '' } }))))
    const { pool, updates } = fakePool([call('c1'), call('t1', 'twilio_test')])
    expect(await fillCallPrices(pool)).toEqual({ filled: 0, pending: 2, failed: [], skipped: [] })
    expect(updates).toEqual([])
  })

  it('writes a zero price (a free call) rather than leaving it null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ Call: { Price: '0.000' } })))
    const { pool, updates } = fakePool([call('c1')])
    expect((await fillCallPrices(pool)).filled).toBe(1)
    expect(updates).toEqual([['c1', 0]])
  })

  it('does not count an update that matched no row', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ Call: { Price: '1' } })))
    const { pool } = fakePool([call('c1')], undefined, 0)
    expect((await fillCallPrices(pool)).filled).toBe(0)
  })

  it('skips a provider with missing credentials and still prices the other', async () => {
    vi.stubEnv('EXOTEL_API_TOKEN', '')
    const f = vi.fn(async () => json({ price: '-1', price_unit: 'USD' }))
    vi.stubGlobal('fetch', f)
    const { pool, updates } = fakePool([call('c1'), call('t1', 'twilio_test')])
    const res = await fillCallPrices(pool)
    expect(res.filled).toBe(1)
    expect(res.skipped).toEqual([expect.stringContaining('exotel')])
    expect(updates).toEqual([['t1', 9000]])
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('skips Exotel when the account SID is not set', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const res = await fillCallPrices(fakePool([call('c1')], null).pool)
    expect(res.skipped).toEqual([expect.stringContaining('account SID')])
    expect(f).not.toHaveBeenCalled()
  })

  it('skips Twilio when its secrets are missing', async () => {
    vi.stubEnv('TWILIO_AUTH_TOKEN', '')
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const res = await fillCallPrices(fakePool([call('t1', 'twilio_test')]).pool)
    expect(res.skipped).toEqual([expect.stringContaining('twilio_test')])
    expect(f).not.toHaveBeenCalled()
  })

  it('reports a 404 as failed and leaves the call null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({}, 404)))
    const { pool, updates } = fakePool([call('c1')])
    const res = await fillCallPrices(pool)
    expect(res.filled).toBe(0)
    expect(res.failed).toEqual([{ id: 'c1', error: 'Exotel answered 404' }])
    expect(updates).toEqual([])
  })

  it('reports a network error and a failed UPDATE per call without stopping the rest', async () => {
    const f = vi.fn(async (u: string) => {
      if (u.includes('sid-c1')) throw new Error('timeout')
      return json({ Call: { Price: '1' } })
    })
    vi.stubGlobal('fetch', f)
    const { pool, updates } = fakePool([call('c1'), call('c2')])
    const res = await fillCallPrices(pool)
    expect(res.filled).toBe(1)
    expect(res.failed).toEqual([{ id: 'c1', error: 'timeout' }])
    expect(updates).toEqual([['c2', 100]])
  })

  it('has at most 4 requests in flight', async () => {
    let inflight = 0
    let peak = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        inflight++
        peak = Math.max(peak, inflight)
        await new Promise(r => setTimeout(r, 5))
        inflight--
        return json({ Call: { Price: '1' } })
      })
    )
    const calls = Array.from({ length: 12 }, (_, i) => call(`c${i}`))
    const { pool, updates } = fakePool(calls)
    const res = await fillCallPrices(pool)
    expect(res.filled).toBe(12)
    expect(updates).toHaveLength(12)
    expect(peak).toBe(4)
  })
})
