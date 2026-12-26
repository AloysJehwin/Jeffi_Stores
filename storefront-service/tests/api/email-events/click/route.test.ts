import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
  queryMany: vi.fn(),
  withTransaction: vi.fn(),
}))
vi.mock('@/lib/tenant-registry', () => ({ routedCustomDomains: vi.fn() }))

import { GET } from '@storefront/app/api/(public)/email-events/click/route'
import { query } from '@/lib/shared/db'
import { buildClickTrackingUrl } from '@/lib/shared/marketing'
import { routedCustomDomains } from '@/lib/tenant-registry'
import { runWithTenantContext } from '@/lib/tenancy/tenant-context'

const mockQuery = vi.mocked(query)

const STORE = 'https://store.example'
const HOME = `${STORE}/`
const PARTNER = 'https://partner.example/sale?a=1&b=2'

function makeRequest(params: Record<string, string> = {}) {
  const url = new URL('http://localhost/api/email-events/click')
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  // Provide nextUrl by extending the Request
  const req = new Request(url.toString())
  // Vitest happy-dom provides URL from request, but Next uses nextUrl
  Object.defineProperty(req, 'nextUrl', { value: url, writable: false })
  return req
}

/** Where a visitor who opens the link ends up. */
async function landing(params: Record<string, string> = {}): Promise<string | null> {
  const res = await GET(makeRequest(params) as any)
  expect(res.status).toBe(302)
  return res.headers.get('location')
}

/** The parameters of the link a campaign puts in a message. */
const signed = (id: string, url: string, base = STORE): Record<string, string> =>
  Object.fromEntries(new URL(buildClickTrackingUrl(id, url, base)).searchParams)

describe('GET /api/email-events/click', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.APP_URL = STORE
    mockQuery.mockResolvedValue(undefined as any)
    vi.mocked(routedCustomDomains).mockResolvedValue([])
  })
  afterEach(() => vi.unstubAllEnvs())

  it('follows a signed link to another site', async () => {
    expect(await landing(signed('sent-1', PARTNER))).toBe(PARTNER)
  })

  it('sends an unsigned link to another site home', async () => {
    expect(await landing({ id: 'sent-1', url: PARTNER })).toBe(HOME)
  })

  it.each([
    ['url', 'https://evil.com/'],
    ['id', 'sent-2'],
    ['s', 'AAAAAAAAAAAAAAAA'],
    ['s', 'A'],
  ])('sends a signed link home once its %s is changed to %s', async (param, value) => {
    expect(await landing({ ...signed('sent-1', PARTNER), [param]: value })).toBe(HOME)
  })

  it('sends a link another store signed home', async () => {
    expect(await landing(signed('sent-1', PARTNER, 'https://other.example'))).toBe(HOME)
  })

  it('trusts no signature when there is no key', async () => {
    const link = signed('sent-1', PARTNER)
    vi.stubEnv('CRON_SECRET', '')
    expect(await landing(link)).toBe(HOME)
  })

  it("follows an unsigned link to the store's own host", async () => {
    expect(await landing({ id: 'sent-1', url: `${STORE}/products/bolt` })).toBe(`${STORE}/products/bolt`)
  })

  it.each([
    'https://store.example.evil.com/',
    'https://evil.com/store.example',
    'https://store.example@evil.com/',
    'https://evil.com\\@store.example/',
    'https://mystore.example/',
    'https://store.example:8443/',
  ])('sends %s home: only its text looks like the store', async url => {
    expect(await landing({ id: 'sent-1', url })).toBe(HOME)
  })

  it("follows unsigned links to a tenant's business portal and custom domain, not to another store", async () => {
    vi.mocked(routedCustomDomains).mockResolvedValue(['shop.acme.example'])
    const acme = { tenantId: 't-acme', slug: 'acme', displayName: 'Acme', plan: 'pro', infra: null }
    const at = (url: string) => runWithTenantContext(acme, () => landing({ id: 'sent-1', url }))
    const own = ['https://acme.jeffistores.in/cart', 'https://acme.business.jeffistores.in/quotes', 'https://shop.acme.example/sale']
    for (const url of own) expect(await at(url)).toBe(url)
    expect(await at('https://other.jeffistores.in/cart')).toBe('https://acme.jeffistores.in/')
  })

  it('counts the click, also when it sends the visitor home', async () => {
    expect(await landing({ id: 'sent-123', url: 'https://evil.com/' })).toBe(HOME)
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('clicked_at'), ['sent-123'])
  })

  it('does not call DB when id is absent', async () => {
    await GET(makeRequest({ url: 'https://jeffistores.com' }) as any)
    expect(mockQuery).not.toHaveBeenCalled()
  })

  it('falls back to APP_URL when no url param', async () => {
    expect(await landing()).toBe(HOME)
  })

  it.each(['/relative/path', '//evil.com', 'https://', 'ftp://store.example/', 'javascript:alert(1)'])(
    'falls back to APP_URL when the url param is no web address: %s',
    async url => {
      expect(await landing({ id: 'sent-1', url })).toBe(HOME)
    }
  )

  it('ignores DB errors (fire-and-forget)', async () => {
    mockQuery.mockRejectedValueOnce(new Error('db error'))
    // Should not throw — error is caught with .catch(() => {})
    const res = await GET(makeRequest({ id: 'bad-id', url: 'https://jeffistores.com' }) as any)
    expect(res.status).toBe(302)
  })
})
