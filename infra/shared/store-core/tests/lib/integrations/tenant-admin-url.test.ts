import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { NextRequest } from 'next/server'
vi.mock('@/lib/tenant-registry', () => ({ getTenant: vi.fn() }))
import { getTenant } from '@/lib/tenant-registry'
import { adminReturnBase, tenantAdminBase, tenantAdminOrigins, tenantAdminUrl } from '@/lib/integrations/oauth'

const PLATFORM = '00000000-0000-0000-0000-000000000000'
const FLAGSHIP_ROW = { id: PLATFORM, slug: 'platform', kind: 'flagship', custom_domain: null }
const ACME = { id: 't-acme', slug: 'acme', kind: 'store', custom_domain: null }
const state = (tenantId: string, returnBase?: string) => ({ tenantId, provider: 'google_sheets', nonce: 'n', returnBase })

const orig = process.env.ADMIN_BASE_URL
beforeEach(() => {
  process.env.ADMIN_BASE_URL = 'https://admin.jeffistores.in'
  vi.mocked(getTenant).mockImplementation(async (id: string) => ((({ [PLATFORM]: FLAGSHIP_ROW, 't-acme': ACME }) as any)[id] ?? null))
})
afterEach(() => { process.env.ADMIN_BASE_URL = orig })

describe('tenantAdminUrl', () => {
  it('is admin-{slug} on the production root', () => {
    expect(tenantAdminUrl('acme')).toBe('https://admin-acme.jeffistores.in')
  })
  it('follows a local dev host', () => {
    process.env.ADMIN_BASE_URL = 'http://localhost:3000'
    expect(tenantAdminUrl('testco')).toBe('http://admin-testco.localhost:3000')
  })
})

describe('tenantAdminOrigins', () => {
  it('is the platform panel for Jeffi Stores, never admin-platform', async () => {
    expect(await tenantAdminOrigins(PLATFORM)).toEqual(['https://admin.jeffistores.in'])
    vi.mocked(getTenant).mockResolvedValue({ ...FLAGSHIP_ROW, id: 'other-flagship-id' } as any)
    expect(await tenantAdminOrigins('other-flagship-id')).toEqual(['https://admin.jeffistores.in'])
  })
  it('puts a verified admin.<bought domain> ahead of admin-{slug} and ignores the store hosts', async () => {
    vi.mocked(getTenant).mockResolvedValue({ ...ACME, custom_domain: 'acme.com, www.acme.com, admin.acme.com, invoice.acme.com' } as any)
    expect(await tenantAdminOrigins('t-acme')).toEqual(['https://admin.acme.com', 'https://admin-acme.jeffistores.in'])
  })
  it('is empty for an unknown tenant or a registry error', async () => {
    expect(await tenantAdminOrigins('t-gone')).toEqual([])
    vi.mocked(getTenant).mockRejectedValue(new Error('down'))
    expect(await tenantAdminOrigins('t-acme')).toEqual([])
  })
})

describe('tenantAdminBase', () => {
  it('returns the flagship admin to admin.<root> and a store to admin-{slug}.<root>', async () => {
    expect(await tenantAdminBase(state(PLATFORM, 'https://admin.jeffistores.in'))).toBe('https://admin.jeffistores.in')
    expect(await tenantAdminBase(state(PLATFORM))).toBe('https://admin.jeffistores.in')
    expect(await tenantAdminBase(state('t-acme', 'https://admin-acme.jeffistores.in'))).toBe('https://admin-acme.jeffistores.in')
    expect(await tenantAdminBase(state('t-acme'))).toBe('https://admin-acme.jeffistores.in')
  })
  it('does the same on local dev hosts', async () => {
    process.env.ADMIN_BASE_URL = 'http://localhost:3000'
    expect(await tenantAdminBase(state(PLATFORM, 'http://admin.localhost:3000'))).toBe('http://admin.localhost:3000')
    expect(await tenantAdminBase(state('t-acme', 'http://admin-acme.localhost:3000'))).toBe('http://admin-acme.localhost:3000')
    expect(await tenantAdminBase(state('t-acme'))).toBe('http://admin-acme.localhost:3000')
  })
  it('returns to the host the connect started on when the store is served there', async () => {
    vi.mocked(getTenant).mockResolvedValue({ ...ACME, custom_domain: 'admin.acme.com' } as any)
    expect(await tenantAdminBase(state('t-acme', 'https://admin-acme.jeffistores.in'))).toBe('https://admin-acme.jeffistores.in')
    expect(await tenantAdminBase(state('t-acme', 'https://admin.acme.com'))).toBe('https://admin.acme.com')
    expect(await tenantAdminBase(state('t-acme'))).toBe('https://admin.acme.com')
  })
  it('never follows a returnBase outside the verified tenant hosts', async () => {
    expect(await tenantAdminBase(state('t-acme', 'https://admin-evil.jeffistores.in'))).toBe('https://admin-acme.jeffistores.in')
    expect(await tenantAdminBase(state('t-acme', 'https://admin.jeffistores.in'))).toBe('https://admin-acme.jeffistores.in')
    expect(await tenantAdminBase(state(PLATFORM, 'https://admin-acme.jeffistores.in'))).toBe('https://admin.jeffistores.in')
  })
  it('falls back to the platform admin without a state or a known tenant', async () => {
    expect(await tenantAdminBase(null)).toBe('https://admin.jeffistores.in')
    expect(await tenantAdminBase(state('t-gone', 'https://admin-gone.jeffistores.in'))).toBe('https://admin.jeffistores.in')
  })
})

describe('adminReturnBase', () => {
  // The test DOM drops a raw Host header, so the public host comes in as x-forwarded-host, as behind the proxy.
  const req = (url: string, host: string) => new NextRequest(url, { headers: { 'x-forwarded-host': host } })
  it('stamps the store admin host the connect came in on', async () => {
    expect(await adminReturnBase(req('http://x/connect', 'admin-acme.jeffistores.in'))).toBe('https://admin-acme.jeffistores.in')
    expect(await adminReturnBase(req('http://x/connect', 'admin.acme.com'))).toBe('https://admin.acme.com')
    expect(await adminReturnBase(req('http://admin-acme.localhost:3000/connect', 'admin-acme.localhost:3000'))).toBe('http://admin-acme.localhost:3000')
  })
  it('is the platform admin on the flagship host', async () => {
    expect(await adminReturnBase(req('https://admin.jeffistores.in/connect', 'admin.jeffistores.in'))).toBe('https://admin.jeffistores.in')
    process.env.ADMIN_BASE_URL = 'http://localhost:3000'
    expect(await adminReturnBase(req('http://admin.localhost:3000/connect', 'admin.localhost:3000'))).toBe('http://admin.localhost:3000')
  })
})
