import { describe, it, expect, vi, beforeEach } from 'vitest'
import { viaOpen, viaOpenLinks, viaOpenText, viaOpenVars, openTarget, launchTarget, isOpenPage, takesLinks } from '@/lib/admin/open-link'

const A = 'https://admin-acme.example.in'

beforeEach(() => {
  vi.unstubAllEnvs()
  vi.stubEnv('PLATFORM_ROOT_DOMAIN', 'example.in')
  vi.stubEnv('PLATFORM_DOMAIN', '')
})

describe('viaOpen', () => {
  it('sends a link to an admin page through the hand-over page, readable and whole', () => {
    expect(viaOpen(`${A}/orders/o1`)).toBe(`${A}/open?to=/orders/o1`)
    expect(viaOpen(`${A}/support?s=abc&tab=chat#last`)).toBe(`${A}/open?to=/support%3Fs%3Dabc%26tab%3Dchat%23last`)
    expect(viaOpen('https://admin.example.in/reviews')).toBe('https://admin.example.in/open?to=/reviews')
    expect(viaOpen('http://admin.localhost:3001/orders/o1')).toBe('http://admin.localhost:3001/open?to=/orders/o1')
  })

  it('leaves every other link as it is', () => {
    for (const href of [
      'https://acme.example.in/orders/o1', // the storefront
      'https://certificate.example.in/', // the certificate portal
      'https://controller.example.in/stores/acme',
      `${A}`, // the bare panel
      `${A}/`,
      `${A}/admin`,
      `${A}/login?next=/orders`,
      `${A}/api/admin/invoices/1/pdf`,
      `${A}/orders/o1?token=abc`, // one-time links
      `${A}/team?invite=abc`,
      `${A}/open?to=/orders/o1`, // already through it
      'https://user:pw@admin-acme.example.in/orders',
      'mailto:owner@acme.example',
      'not a link',
    ])
      expect(viaOpen(href)).toBe(href)
  })

  it("leaves the admin sites of other companies and a shop's own admin- domain alone", () => {
    for (const href of [
      'https://admin.google.com/ac/users',
      'https://admin.shopify.com/store/acme/orders',
      'https://admin-tools-shop.in/products/drill',
      'https://admin-acme.example.in.evil.example/orders/o1',
      'https://admin-acme.shop.example.in/orders/o1',
    ])
      expect(viaOpen(href)).toBe(href)
    expect(viaOpenText('Users: https://admin.google.com/ac/users')).toBe('Users: https://admin.google.com/ac/users')
  })

  it('knows the store admins on the domain mail links are built with', () => {
    vi.stubEnv('PLATFORM_ROOT_DOMAIN', '')
    vi.stubEnv('PLATFORM_DOMAIN', 'other.in')
    expect(viaOpen('https://admin-acme.other.in/orders/o1')).toBe('https://admin-acme.other.in/open?to=/orders/o1')
    expect(viaOpen(`${A}/orders/o1`)).toBe(`${A}/orders/o1`)
  })
})

describe('viaOpenLinks', () => {
  it("changes only the hrefs that lead into the admin, never the text people read", () => {
    const html = `<p><a href="${A}/orders/o1">${A}/orders/o1</a> · <a href='https://acme.example.in/'>Shop</a> · <a class="button" href="${A}/orders?status=new&amp;page=2">All</a></p>`
    expect(viaOpenLinks(html)).toBe(
      `<p><a href="${A}/open?to=/orders/o1">${A}/orders/o1</a> · <a href='https://acme.example.in/'>Shop</a> · <a class="button" href="${A}/open?to=/orders%3Fstatus%3Dnew%26page%3D2">All</a></p>`
    )
  })

  it('returns a mail without admin links unchanged', () => {
    const html = '<p>Hello <a href="https://acme.example.in/account">account</a></p>'
    expect(viaOpenLinks(html)).toBe(html)
  })
})

describe('viaOpenText', () => {
  it('changes bare admin links, a full stop after one staying outside it', () => {
    expect(viaOpenText(`Open ${A}/orders/o1. Or the shop: https://acme.example.in/`)).toBe(`Open ${A}/open?to=/orders/o1. Or the shop: https://acme.example.in/`)
    expect(viaOpenText(`Sign in: ${A}/login`)).toBe(`Sign in: ${A}/login`)
  })
})

describe('viaOpenVars', () => {
  it('changes the link variables only, and hands back the same object when there is none', () => {
    const vars = { order_number: 'A-12', order_url: `${A}/orders/o1`, total: 1200 }
    expect(viaOpenVars(vars)).toEqual({ order_number: 'A-12', order_url: `${A}/open?to=/orders/o1`, total: 1200 })
    const plain = { name: 'Lena' }
    expect(viaOpenVars(plain)).toBe(plain)
    expect(viaOpenVars(undefined)).toBeUndefined()
  })
})

describe('openTarget', () => {
  const origin = A
  it('takes a path on this site', () => {
    expect(openTarget('/orders/o1', origin)).toBe('/orders/o1')
    expect(openTarget('/support?s=abc#last', origin)).toBe('/support?s=abc#last')
  })

  it('refuses another site, a scheme, the hand-over page itself and nothing', () => {
    for (const raw of ['//evil.example/x', 'https://evil.example/x', '/\\evil.example', 'javascript:alert(1)', 'orders', '/open?to=/x', '/admin/open', '', null, undefined])
      expect(openTarget(raw, origin)).toBeNull()
  })
})

describe('launchTarget', () => {
  it("unwraps a hand-over link, takes this site's own pages and refuses the rest", () => {
    expect(launchTarget(`${A}/open?to=/orders/o1`, A)).toBe('/orders/o1')
    expect(launchTarget(`${A}/products?q=tap`, A)).toBe('/products?q=tap')
    expect(launchTarget(`${A}/open?to=//evil.example`, A)).toBeNull()
    expect(launchTarget('https://evil.example/orders', A)).toBeNull()
    expect(launchTarget(undefined, A)).toBeNull()
  })
})

describe('which pages take part', () => {
  it('knows the hand-over page, and keeps it, sign-in and offline out of taking links', () => {
    expect(isOpenPage('/open')).toBe(true)
    expect(isOpenPage('/admin/open')).toBe(true)
    expect(isOpenPage('/orders/open')).toBe(false)
    for (const p of ['/open', '/admin/open', '/login', '/admin/login', '/offline']) expect(takesLinks(p)).toBe(false)
    for (const p of ['/home', '/admin/orders/o1', '/products']) expect(takesLinks(p)).toBe(true)
  })
})
