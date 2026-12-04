import { describe, it, expect, vi } from 'vitest'
import { render, screen, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), path: '/ta/cart' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, prefetch: nav.prefetch }),
  usePathname: () => nav.path,
}))
vi.mock('next/link', async () => {
  const React = await import('react')
  return {
    default: React.forwardRef(function MockLink({ href, children, ...rest }: any, ref: any) {
      return <a ref={ref} href={typeof href === 'string' ? href : `${href.pathname}`} {...rest}>{children}</a>
    }),
  }
})

import LocaleLink from '@/components/i18n/LocaleLink'
import { LocaleRoutingProvider, useBarePathname, useLocaleRouter, type LocaleRoutingValue } from '@/components/i18n/LocaleRouting'

const TAMIL: LocaleRoutingValue = { locale: 'ta', defaultLocale: 'en', enabled: ['en', 'ta'], prefixed: true }
const wrapper = ({ children }: { children: ReactNode }) => <LocaleRoutingProvider value={TAMIL}>{children}</LocaleRoutingProvider>

describe('locale-aware navigation', () => {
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

  it('keeps the language through the router and hides it from the pathname', () => {
    const { result } = renderHook(() => ({ router: useLocaleRouter(), path: useBarePathname() }), { wrapper })
    expect(result.current.path).toBe('/cart')
    result.current.router.push('/login')
    result.current.router.replace('/account')
    result.current.router.prefetch('/')
    expect(nav.push).toHaveBeenCalledWith('/ta/login', undefined)
    expect(nav.replace).toHaveBeenCalledWith('/ta/account', undefined)
    expect(nav.prefetch).toHaveBeenCalledWith('/ta')
  })
})
