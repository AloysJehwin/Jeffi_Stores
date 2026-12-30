import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/messaging/library', () => ({
  messagingTenant: vi.fn(async () => ({ tenantId: 't-1', slug: 'acme' })),
  serviceToken: vi.fn(() => 'svc-token'),
}))

const fetchMock = vi.fn()

async function load(env: Record<string, string> = {}) {
  vi.resetModules()
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
  return import('@/lib/messaging/short-links')
}

describe('short-links', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('asks messaging-service for a page link as the current tenant', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ code: 'Ab3dE9xY' }) })
    const { createShortLinkCode } = await load({ MESSAGING_URL: 'http://msg:3101/' })
    expect(await createShortLinkCode('https://acme.test/o/1')).toBe('Ab3dE9xY')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('http://msg:3101/short-links')
    expect(init.headers.authorization).toBe('Bearer svc-token')
    expect(JSON.parse(init.body)).toEqual({ destination_url: 'https://acme.test/o/1', kind: 'page' })
  })

  it('wraps an SMS link in the JEFFIS prefix on the img host', async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ code: 'Ab3dE9xY' }) })
    const { smsShortUrl } = await load({ SHORT_LINK_BASE: 'https://img.jeffistores.in' })
    expect(await smsShortUrl('https://acme.test/o/1')).toBe('https://img.jeffistores.in/JEFFIS/Ab3dE9xY')
  })

  it('keeps the full link when no code can be made', async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({}) }).mockRejectedValueOnce(new Error('down'))
    const { smsShortUrl } = await load()
    expect(await smsShortUrl('https://acme.test/o/1')).toBe('https://acme.test/o/1')
    expect(await smsShortUrl('https://acme.test/o/2')).toBe('https://acme.test/o/2')
  })
})
