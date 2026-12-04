import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))

import { stockKeyStatus, testStockKey } from '@/lib/integrations/stock-keys'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe('stock keys (held by the AI gateway)', () => {
  const fetchMock = vi.fn()
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubEnv('AI_GATEWAY_URL', 'http://gateway.test')
    vi.stubEnv('AI_GATEWAY_TOKEN', 'test-token')
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('takes presence from the gateway, not from this process', async () => {
    vi.stubEnv('PEXELS_API_KEY', 'pe-here-only')
    fetchMock.mockResolvedValueOnce(json({ stock: [{ name: 'pexels', configured: false }, { name: 'pixabay', configured: true }] }))
    expect(await stockKeyStatus()).toEqual({ keys: { pexels: false, pixabay: true } })
    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway.test/v1/providers')
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ Authorization: 'Bearer test-token' })
  })

  it('says when the gateway cannot tell', async () => {
    fetchMock.mockResolvedValueOnce(json({}, 503))
    expect(await stockKeyStatus()).toEqual({ error: 'AI gateway answered HTTP 503' })
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(await stockKeyStatus()).toEqual({ error: 'The AI gateway did not answer.' })
  })

  it('tests through the gateway and words the answer', async () => {
    fetchMock.mockResolvedValueOnce(json({ ok: true, configured: true }))
    expect(await testStockKey('pexels')).toEqual({ ok: true, message: 'Pexels accepted the key.' })
    expect(fetchMock.mock.calls[0][0]).toBe('http://gateway.test/v1/images/stock/test')
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ provider: 'pexels' })

    fetchMock.mockResolvedValueOnce(json({ ok: false, configured: false }))
    expect(await testStockKey('pexels')).toEqual({ ok: false, message: "PEXELS_API_KEY is not set in the AI gateway's secret." })
    fetchMock.mockResolvedValueOnce(json({ ok: false, configured: true, status: 400 }))
    expect(await testStockKey('pixabay')).toEqual({ ok: false, message: 'Pixabay rejected the key.' })
    fetchMock.mockResolvedValueOnce(json({ error: 'not found' }, 404))
    expect(await testStockKey('pixabay')).toEqual({ ok: false, message: 'The AI gateway cannot test keys yet; release it first.' })
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(await testStockKey('pixabay')).toEqual({ ok: false, message: 'The AI gateway did not answer.' })
  })
})
