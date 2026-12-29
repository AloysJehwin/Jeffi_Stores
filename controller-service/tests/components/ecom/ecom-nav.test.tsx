import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const nav = vi.hoisted(() => ({ pathname: '/', push: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname, useRouter: () => ({ push: nav.push, refresh: nav.refresh }) }))

import EcomNav from '@controller/app/(ecom)/ecom/EcomNav'

const bar = () => screen.getByRole('banner')
const linkTo = (name: string) => within(bar()).getByRole('link', { name }).getAttribute('href')

describe('EcomNav', () => {
  afterEach(() => {
    nav.pathname = '/'
    vi.unstubAllGlobals()
  })

  it('has three entries, sign in and one start button', () => {
    render(<EcomNav owner={null} />)
    expect(linkTo('Apps')).toBe('/apps')
    expect(linkTo('Pricing')).toBe('/pricing')
    expect(linkTo('Help')).toBe('/help')
    expect(linkTo('Sign in')).toBe('/signin')
    expect(linkTo('Get started')).toBe('/signup')
    // The rest lives in the footer and on /help; the language too.
    expect(within(bar()).queryByRole('link', { name: 'APIs' })).toBeNull()
    expect(within(bar()).queryByRole('link', { name: 'Free tools' })).toBeNull()
    expect(bar().querySelector('a[hreflang]')).toBeNull()
  })

  it('marks the page it is on', () => {
    nav.pathname = '/help'
    render(<EcomNav owner={null} />)
    expect(within(bar()).getByRole('link', { name: 'Help' }).getAttribute('aria-current')).toBe('page')
    expect(within(bar()).getByRole('link', { name: 'Pricing' }).getAttribute('aria-current')).toBeNull()
  })

  it('offers the language in the phone menu', () => {
    render(<EcomNav owner={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    const menu = screen.getByRole('navigation', { name: 'Menu' })
    expect(within(menu).getByRole('link', { name: 'Help' }).getAttribute('href')).toBe('/help')
    expect(menu.querySelector('a[hreflang="hi"]')?.getAttribute('href')).toBe('/hi')
  })

  it('gives a signed-in owner the dashboard as the one button, and signs out', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    render(<EcomNav owner={{ email: 'owner@example.com', name: 'Test Owner' }} />)
    expect(linkTo('Dashboard')).toBe('/dashboard')
    expect(within(bar()).queryByRole('link', { name: 'Get started' })).toBeNull()
    expect(within(bar()).queryByText('Test Owner')).toBeNull()
    fireEvent.click(within(bar()).getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/'))
    expect(fetchMock).toHaveBeenCalledWith('/api/ecom/auth/signout', { method: 'POST' })
  })

  it('stays off the sign-in pages and the dashboard', () => {
    for (const path of ['/signin', '/hi/signup', '/dashboard/billing']) {
      nav.pathname = path
      const { container, unmount } = render(<EcomNav owner={null} />)
      expect(container.innerHTML).toBe('')
      unmount()
    }
  })
})
