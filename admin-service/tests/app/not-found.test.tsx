import { describe, it, expect, vi } from 'vitest'

let host = 'shop.example.com'
vi.mock('next-intl/server', () => ({ getTranslations: async (ns: string) => (key: string) => `${ns}.${key}` }))
vi.mock('@/lib/tenancy/get-host', async importOriginal => ({ ...(await importOriginal<object>()), getHost: async () => host }))

import NotFound from '@admin/app/not-found'

describe('admin not-found', () => {
  it('says the page is missing, in the shared words, and leads home', async () => {
    const page = JSON.stringify(await NotFound())
    expect(page).toContain('storefront.notFound.pageTitle')
    expect(page).toContain('storefront.notFound.pageBody')
    expect(page).toContain('admin.core.access.backToHome')
    expect(page).toContain('"href":"/admin/home"')
  })

  it('leads home at the root on the admin host', async () => {
    host = 'admin-acme.example.com'
    expect(JSON.stringify(await NotFound())).toContain('"href":"/home"')
  })
})
