import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

const m = vi.hoisted(() => ({ host: '' }))
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: any) => <a href={href} {...rest}>{children}</a> }))
vi.mock('@/lib/tenancy/get-host', () => ({ getHost: async () => m.host }))
vi.mock('@/lib/site/data', () => ({ siteData: () => ({ categories: async () => [{ id: 'c1', name: 'Tools', url: '/categories/tools' }] }) }))

import BusinessNotFound, { generateMetadata } from '@business/app/(business)/business/not-found'
import MissingPage from '@business/app/(business)/business/[...missing]/page'

// The page hands over to the shop's view, a server component too: both are awaited.
const page = async (host: string) => {
  m.host = host
  const view = (await BusinessNotFound()) as any
  return renderToStaticMarkup(await view.type(view.props))
}
const addresses = (html: string) => [...html.matchAll(/(?:href|action)="([^"]+)"/g)].map(x => x[1])

describe('the portal, at an address it does not have', () => {
  it('answers 404', () => {
    expect(() => MissingPage()).toThrow(expect.objectContaining({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' }))
  })

  it("leads back to the portal's own pages, on its own host and under /business", async () => {
    expect(addresses(await page('acme.business.shop.test'))).toEqual(['/products', '/categories/tools', '/', '/products', '/categories', '/support'])
    expect(addresses(await page('localhost'))).toEqual(['/business/products', '/business/categories/tools', '/business', '/business/products', '/business/categories', '/business/support'])
  })

  it('says what happened, in the tab too', async () => {
    expect(await page('acme.business.shop.test')).toContain('We couldn&#x27;t find that page')
    expect(await generateMetadata()).toEqual({ title: 'Page not found' })
  })
})
