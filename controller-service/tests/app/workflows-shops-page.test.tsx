import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const h = vi.hoisted(() => ({ tenant: null as string | null, area: vi.fn(), regions: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(h.tenant ? { 'x-tenant-id': h.tenant } : {}) }))
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND') },
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/workflows/shops',
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/lib/controller-auth/page', () => ({ controllerPageArea: h.area }))
vi.mock('@controller/lib/outreach/shops/store', () => ({ shopRegions: h.regions }))
vi.mock('@controller/app/(controller)/controller/workflows/shops/ShopsClient', () => ({ default: ({ states }: { states: string[] }) => <p>the list of {states.join(' and ') || 'no state'}</p> }))

import ShopsPage from '@controller/app/(controller)/controller/workflows/shops/page'
import Loading from '@controller/app/(controller)/controller/workflows/shops/loading'

beforeEach(() => {
  h.tenant = null
  h.area.mockReset()
  h.regions.mockReset().mockResolvedValue(['IN-TN', 'IN-KL'])
})

describe('controller/workflows/shops', () => {
  it('asks for the outreach area before it shows the list', async () => {
    const html = renderToStaticMarkup(await ShopsPage())
    expect(h.area).toHaveBeenCalledWith('outreach')
    expect(html).toContain('the list of IN-TN and IN-KL')
    expect(html).toContain('/workflows?tab=lists')
    expect(html).toContain('/workflows/previews')
    expect(html).toContain('/workflows/mails')
  })

  it('shows the list without its states when they cannot be read, and its shape while it loads', async () => {
    h.regions.mockRejectedValue(new Error('db down'))
    expect(renderToStaticMarkup(await ShopsPage())).toContain('the list of no state')
    expect(renderToStaticMarkup(<Loading />)).toContain('Shops')
  })

  it('shows nothing to somebody without the area, or on a store host', async () => {
    h.area.mockRejectedValue(new Error('REDIRECT'))
    await expect(ShopsPage()).rejects.toThrow('REDIRECT')
    h.tenant = 't1'
    await expect(ShopsPage()).rejects.toThrow('NOT_FOUND')
    expect(h.regions).not.toHaveBeenCalled()
  })
})
