import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const cp = vi.hoisted(() => ({ query: vi.fn() }))

vi.mock('@jeffi/tenancy', () => ({
  currentTenant: vi.fn(),
  queryOne: vi.fn(),
  controlPlanePool: () => cp,
  PLATFORM_TENANT_ID: '00000000-0000-0000-0000-000000000000',
}))

import { invoicePoweredBy, invoicePoweredByHref, showPoweredBy } from '../../src/lib/powered-by.js'
import { currentTenant, queryOne } from '@jeffi/tenancy'

const tenant = (plan: string | null) => {
  vi.mocked(currentTenant).mockReturnValue({ tenantId: 't-1', slug: 'halo', displayName: 'Halo', plan, infra: null })
  cp.query.mockResolvedValue({ rows: plan ? [{ plan }] : [] })
}
const storeSwitch = (value: string | null) => vi.mocked(queryOne).mockResolvedValue(value === null ? null : { value })

beforeEach(() => {
  vi.resetAllMocks()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('invoicePoweredByHref', () => {
  it('keeps the shared ?ref and UTM shape, with the invoice source', () => {
    expect(invoicePoweredByHref('halo', 'en', {})).toBe('https://ecom.jeffistores.in/?ref=halo&utm_source=jeffi_invoice&utm_medium=powered_by&utm_campaign=halo')
  })

  it('prefixes a non-English locale and honours the ecom URL override', () => {
    expect(invoicePoweredByHref('a b', 'hi', { NEXT_PUBLIC_ECOM_URL: 'https://ecom.test/' })).toBe('https://ecom.test/hi/?ref=a%20b&utm_source=jeffi_invoice&utm_medium=powered_by&utm_campaign=a%20b')
  })

  it('builds the ecom host from the platform root domain', () => {
    expect(invoicePoweredByHref('halo', null, { PLATFORM_ROOT_DOMAIN: 'example.in' })).toMatch(/^https:\/\/ecom\.example\.in\/\?ref=halo&/)
  })
})

describe('showPoweredBy', () => {
  it('always shows on Basic or no plan, and on paid plans unless hidden', () => {
    expect(showPoweredBy({ plan: null, hidden: true })).toBe(true)
    expect(showPoweredBy({ plan: 'basic', hidden: true })).toBe(true)
    expect(showPoweredBy({ plan: 'growth', hidden: false })).toBe(true)
    expect(showPoweredBy({ plan: 'growth', hidden: true })).toBe(false)
  })
})

describe('invoicePoweredBy', () => {
  it('gives the translated label and the store credit link', async () => {
    tenant('basic')
    storeSwitch('false')
    const line = await invoicePoweredBy('en')
    expect(line?.label).toBe('Made with Jeffi Commerce · Create your store')
    expect(line?.href).toContain('?ref=halo&utm_source=jeffi_invoice&utm_medium=powered_by&utm_campaign=halo')
  })

  it('is null on a paid plan whose store turned the link off', async () => {
    tenant('growth')
    storeSwitch('false')
    expect(await invoicePoweredBy('en')).toBeNull()
  })

  it('shows on a paid plan when the switch is on or unset', async () => {
    tenant('growth')
    storeSwitch(null)
    expect(await invoicePoweredBy('en')).not.toBeNull()
    storeSwitch('true')
    expect(await invoicePoweredBy('en')).not.toBeNull()
  })

  it('credits the flagship on the platform scope, Enterprise when its row is missing', async () => {
    vi.mocked(currentTenant).mockReturnValue(null)
    cp.query.mockResolvedValue({ rows: [] })
    storeSwitch('false')
    expect(await invoicePoweredBy('en')).toBeNull()
    expect(cp.query.mock.calls[0][1]).toEqual(['00000000-0000-0000-0000-000000000000'])
    storeSwitch(null)
    expect((await invoicePoweredBy('en'))?.href).toContain('?ref=flagship&')
  })

  it('treats a missing tenant row as Basic', async () => {
    tenant(null)
    storeSwitch('false')
    expect(await invoicePoweredBy('en')).not.toBeNull()
  })

  it('shows when the control plane cannot answer', async () => {
    tenant('growth')
    cp.query.mockRejectedValue(new Error('down'))
    storeSwitch('false')
    expect(await invoicePoweredBy('en')).not.toBeNull()
  })

  it('is null when the store settings cannot be read', async () => {
    tenant('basic')
    vi.mocked(queryOne).mockRejectedValue(new Error('db down'))
    expect(await invoicePoweredBy('en')).toBeNull()
  })

  it('never holds up the invoice: a slow lookup gives no line', async () => {
    vi.useFakeTimers()
    tenant('basic')
    vi.mocked(queryOne).mockReturnValue(new Promise(() => {}))
    const pending = invoicePoweredBy('en', 'en', 50)
    await vi.advanceTimersByTimeAsync(60)
    expect(await pending).toBeNull()
  })

  it('links in the reader language and labels in the one the PDF can draw', async () => {
    tenant('basic')
    storeSwitch(null)
    const line = await invoicePoweredBy('ta', 'en')
    expect(line?.href).toContain('/ta/?ref=halo&')
    expect(line?.label).toBe('Made with Jeffi Commerce · Create your store')
  })
})
