import { beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), path: '/ta/cart' }))
const link = vi.hoisted(() => ({ prefetch: [] as unknown[] }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, prefetch: nav.prefetch }),
  usePathname: () => nav.path,
}))
vi.mock('next/link', async () => {
  const React = await import('react')
  return {
    default: React.forwardRef(function MockLink({ href, children, prefetch, ...rest }: any, ref: any) {
      link.prefetch.push(prefetch)
      return <a ref={ref} href={typeof href === 'string' ? href : `${href.pathname}`} {...rest}>{children}</a>
    }),
  }
})

import LocaleLink from '@/components/i18n/LocaleLink'
import { LocaleRoutingProvider, useBarePathname, useLocaleRouter, type LocaleRoutingValue } from '@/components/i18n/LocaleRouting'

const TAMIL: LocaleRoutingValue = { locale: 'ta', defaultLocale: 'en', enabled: ['en', 'ta'], prefixed: true }
const wrapper = ({ children }: { children: ReactNode }) => <LocaleRoutingProvider value={TAMIL}>{children}</LocaleRoutingProvider>

describe('locale-aware navigation', () => {
  beforeEach(() => void (link.prefetch.length = 0))

  it('prefixes same-site links and leaves the rest', () => {
    render(
      <>
        <LocaleLink href="/cart">cart</LocaleLink>
        <LocaleLink href={{ pathname: '/products' }}>products</LocaleLink>
        <LocaleLink href="https://example.com/x">away</LocaleLink>
      </>,
      { wrapper },
    )
    expect(screen.getByRole('link', { name: 'cart' })).toHaveAttribute('href', '/ta/cart')
    expect(screen.getByRole('link', { name: 'products' })).toHaveAttribute('href', '/ta/products')
    expect(screen.getByRole('link', { name: 'away' })).toHaveAttribute('href', 'https://example.com/x')
  })

  it('behaves like next/link without a provider', () => {
    render(<LocaleLink href="/cart">cart</LocaleLink>)
    expect(screen.getByRole('link')).toHaveAttribute('href', '/cart')
  })

  it('leads to the path a store is shown at inside another site, and fetches nothing ahead', () => {
    const base = '/shown/abc'
    render(
      <LocaleRoutingProvider value={{ locale: 'en', defaultLocale: 'en', enabled: ['en'], prefixed: false, base }}>
        {['/', '/products?sort=new', `${base}/cart`, '//example.com', 'https://example.com/x', '#top'].map(href => (
          <LocaleLink key={href} href={href}>{href}</LocaleLink>
        ))}
      </LocaleRoutingProvider>,
    )
    expect(screen.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual([base, `${base}/products?sort=new`, `${base}/cart`, '//example.com', 'https://example.com/x', '#top'])
    expect(link.prefetch).toEqual(Array(6).fill(false))
  })

  it('leaves fetching ahead to next/link elsewhere', () => {
    render(<LocaleLink href="/cart">cart</LocaleLink>, { wrapper })
    expect(link.prefetch).toEqual([undefined])
  })

  it('keeps the language through the router and hides it from the pathname', () => {
    const { result } = renderHook(() => ({ router: useLocaleRouter(), path: useBarePathname() }), { wrapper })
    expect(result.current.path).toBe('/cart')
    result.current.router.push('/login')
    result.current.router.replace('/account')
    result.current.router.prefetch('/')
    expect(nav.push).toHaveBeenCalledWith('/ta/login')
    expect(nav.replace).toHaveBeenCalledWith('/ta/account')
    expect(nav.prefetch).toHaveBeenCalledWith('/ta')
  })
})
