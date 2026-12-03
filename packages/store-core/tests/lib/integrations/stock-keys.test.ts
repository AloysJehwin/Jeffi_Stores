import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))

import { stockKeyStatus, testStockKey } from '@/lib/integrations/stock-keys'

describe('stock keys (platform secrets)', () => {
  beforeEach(() => {
    vi.stubEnv('PEXELS_API_KEY', '')
    vi.stubEnv('PIXABAY_API_KEY', '')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('reports presence from the env only', () => {
    expect(stockKeyStatus()).toEqual({ pexels: false, pixabay: false })
    vi.stubEnv('PIXABAY_API_KEY', 'px-1')
    expect(stockKeyStatus()).toEqual({ pexels: false, pixabay: true })
  })

  it('names the secret when it is not set, without calling out', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await testStockKey('pexels')).toEqual({ ok: false, message: 'PEXELS_API_KEY is not set in the platform secrets.' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('checks a key with the provider: Pexels in a header, Pixabay in the query', async () => {
    vi.stubEnv('PEXELS_API_KEY', 'pe-2')
    vi.stubEnv('PIXABAY_API_KEY', 'px-1')
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await testStockKey('pexels')).toEqual({ ok: true, message: 'Pexels accepted the key.' })
    expect((fetchMock.mock.calls[0] as any[])[1].headers).toEqual({ Authorization: 'pe-2' })
    fetchMock.mockResolvedValueOnce(new Response('[ERROR 400] Invalid or missing API key', { status: 400 }))
    expect(await testStockKey('pixabay')).toEqual({ ok: false, message: 'Pixabay rejected the key.' })
    expect(String((fetchMock.mock.calls[1] as any[])[0])).toContain('key=px-1')
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(await testStockKey('pixabay')).toEqual({ ok: false, message: 'Pixabay did not answer.' })
  })
})
