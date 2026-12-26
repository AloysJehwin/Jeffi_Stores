import { describe, it, expect, vi } from 'vitest'

let host = 'shop.example.com'
vi.mock('next-intl/server', () => ({ getTranslations: async (ns: string) => (key: string) => `${ns}.${key}` }))
vi.mock('@/lib/tenancy/get-host', async importOriginal => ({ ...(await importOriginal<object>()), getHost: async () => host }))

import NotFound from '@business/app/not-found'

describe('portal not-found', () => {
  it('says the page is missing, in the shared words, and leads home', async () => {
    const page = JSON.stringify(await NotFound())
    expect(page).toContain('storefront.notFound.pageTitle')
    expect(page).toContain('business.nav.home')
    expect(page).toContain('"href":"/business"')
  })

  it('leads home at the root on the portal host', async () => {
    host = 'business.example.com'
    expect(JSON.stringify(await NotFound())).toContain('"href":"/"')
  })
})
