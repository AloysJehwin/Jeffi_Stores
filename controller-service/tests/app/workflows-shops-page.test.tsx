import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const h = vi.hoisted(() => ({ tenant: null as string | null, area: vi.fn() }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(h.tenant ? { 'x-tenant-id': h.tenant } : {}) }))
vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('NOT_FOUND') },
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/workflows/shops',
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('@/lib/controller-auth/page', () => ({ controllerPageArea: h.area }))
vi.mock('@controller/app/(controller)/controller/workflows/shops/ShopsClient', () => ({ default: () => <p>the list</p> }))

import ShopsPage from '@controller/app/(controller)/controller/workflows/shops/page'

beforeEach(() => {
  h.tenant = null
  h.area.mockReset()
})

describe('controller/workflows/shops', () => {
  it('asks for the outreach area before it shows the list', async () => {
    const html = renderToStaticMarkup(await ShopsPage())
    expect(h.area).toHaveBeenCalledWith('outreach')
    expect(html).toContain('the list')
    expect(html).toContain('/workflows?tab=lists')
  })

  it('shows nothing to somebody without the area, or on a store host', async () => {
    h.area.mockRejectedValue(new Error('REDIRECT'))
    await expect(ShopsPage()).rejects.toThrow('REDIRECT')
    h.tenant = 't1'
    await expect(ShopsPage()).rejects.toThrow('NOT_FOUND')
  })
})
