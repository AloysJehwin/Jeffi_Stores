import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))
const reg = vi.hoisted(() => ({ getIntegrationCredential: vi.fn(), saveIntegrationCredential: vi.fn(), deleteIntegrationCredential: vi.fn() }))
vi.mock('@/lib/tenant-registry', () => reg)
// A reversible stand-in for the AES-GCM cipher: enough to check what is stored, never a real key.
vi.mock('@/lib/crypto/token-cipher', () => ({ encryptToken: (s: string) => `enc:${s}`, decryptToken: (s: string) => s.replace(/^enc:/, '') }))

import { removeStockKey, resetStockKeysCache, saveStockKey, stockKeyHeaders, stockKeyStatus, testStockKey } from '@/lib/integrations/stock-keys'

const PLATFORM = '00000000-0000-0000-0000-000000000000'
const stored = (keys: Record<string, string>) => reg.getIntegrationCredential.mockResolvedValue({ config_enc: `enc:${JSON.stringify(keys)}` })

describe('stock keys (admin panel integration)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetStockKeysCache()
    reg.getIntegrationCredential.mockResolvedValue(null)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reports presence only, and nothing when no row or an unreadable one', async () => {
    expect(await stockKeyStatus()).toEqual({ pexels: false, pixabay: false })
    stored({ pixabay: 'px-1' })
    expect(await stockKeyStatus()).toEqual({ pexels: false, pixabay: true })
    reg.getIntegrationCredential.mockRejectedValue(new Error('db down'))
    expect(await stockKeyStatus()).toEqual({ pexels: false, pixabay: false })
  })

  it('sends only the keys that are set, as request headers', async () => {
    stored({ pixabay: 'px-1' })
    expect(await stockKeyHeaders()).toEqual({ 'x-stock-key-pixabay': 'px-1' })
    expect(reg.getIntegrationCredential).toHaveBeenCalledWith(PLATFORM, 'stock_images')
  })

  it('saves a key encrypted under the platform, keeping the other one', async () => {
    stored({ pixabay: 'px-1' })
    await saveStockKey('pexels', 'pe-2', 'ops@x')
    const c = reg.saveIntegrationCredential.mock.calls[0][0]
    expect(c).toMatchObject({ tenantId: PLATFORM, provider: 'stock_images', meta: { set: ['pexels', 'pixabay'], updated_by: 'ops@x' } })
    expect(JSON.parse(c.configEnc.replace(/^enc:/, ''))).toEqual({ pixabay: 'px-1', pexels: 'pe-2' })
    expect(JSON.stringify(c.meta)).not.toContain('pe-2')
  })

  it('removes one key, and the row once none is left', async () => {
    stored({ pixabay: 'px-1', pexels: 'pe-2' })
    await removeStockKey('pexels', null)
    expect(JSON.parse(reg.saveIntegrationCredential.mock.calls[0][0].configEnc.replace(/^enc:/, ''))).toEqual({ pixabay: 'px-1' })
    stored({ pixabay: 'px-1' })
    await removeStockKey('pixabay', null)
    expect(reg.deleteIntegrationCredential).toHaveBeenCalledWith(PLATFORM, 'stock_images')
  })

  it('checks a key with the provider: Pexels in a header, Pixabay in the query', async () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await testStockKey('pexels', 'pe-2')).toEqual({ ok: true, message: 'Pexels accepted the key.' })
    expect((fetchMock.mock.calls[0] as any[])[1].headers).toEqual({ Authorization: 'pe-2' })
    fetchMock.mockResolvedValueOnce(new Response('[ERROR 400] Invalid or missing API key', { status: 400 }))
    expect(await testStockKey('pixabay', 'px-1')).toEqual({ ok: false, message: 'Pixabay rejected the key.' })
    expect(String((fetchMock.mock.calls[1] as any[])[0])).toContain('key=px-1')
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    expect(await testStockKey('pixabay', 'px-1')).toEqual({ ok: false, message: 'Pixabay did not answer.' })
  })
})
