import { describe, it, expect } from 'vitest'
import { isLocalizablePath, localizeHref, splitLocalePrefix } from '../src'

describe('language prefixes', () => {
  it('splits a prefix off the path', () => {
    expect(splitLocalePrefix('/ta/products')).toEqual({ locale: 'ta', pathname: '/products' })
    expect(splitLocalePrefix('/hi')).toEqual({ locale: 'hi', pathname: '/' })
    expect(splitLocalePrefix('/products')).toEqual({ locale: null, pathname: '/products' })
    expect(splitLocalePrefix('/tax/rates')).toEqual({ locale: null, pathname: '/tax/rates' })
  })

  it('leaves APIs, staff surfaces and files unprefixed', () => {
    for (const path of ['/api/cart', '/admin', '/business/orders', '/sitemap.xml', '/_next/static/x', '/.well-known/a']) {
      expect(isLocalizablePath(path)).toBe(false)
    }
    expect(isLocalizablePath('/')).toBe(true)
    expect(isLocalizablePath('/products/drill-2.5')).toBe(true)
  })

  it('writes a same-site href in a language', () => {
    expect(localizeHref('/', 'ta', 'en')).toBe('/ta')
    expect(localizeHref('/products?q=a#top', 'ta', 'en')).toBe('/ta/products?q=a#top')
    expect(localizeHref('/hi/cart', 'ta', 'en')).toBe('/ta/cart')
    expect(localizeHref('/ta/cart', 'en', 'en')).toBe('/cart')
    expect(localizeHref('/cart', 'hi', 'hi')).toBe('/cart')
  })

  it('does not touch external, relative or unlocalized hrefs', () => {
    for (const href of ['https://example.com/x', '//cdn.example.com/x', 'cart', '#top', '/api/cart', 'mailto:a@b.c']) {
      expect(localizeHref(href, 'ta', 'en')).toBe(href)
    }
  })
})
