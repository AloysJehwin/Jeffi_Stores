import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'

const nav = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }))

import NavigationProgress from '@/components/visitor/NavigationProgress'
import { announceNavigation } from '@/lib/shared/navigation-start'

const bar = () => document.querySelector('[data-navigation-progress]')

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  nav.pathname = '/'
})

describe('NavigationProgress', () => {
  it('shows while a link loads another page and hides when the path changes', () => {
    const { rerender } = render(<NavigationProgress />)
    expect(bar()).toBeNull()

    act(() => announceNavigation(window.location.pathname))
    expect(bar()).toBeNull()

    act(() => announceNavigation('/products/some-bolt'))
    expect(bar()).not.toBeNull()

    nav.pathname = '/products/some-bolt'
    rerender(<NavigationProgress />)
    expect(bar()).toBeNull()
  })

  it('gives up after a while if the page never lands', () => {
    vi.useFakeTimers()
    render(<NavigationProgress />)
    act(() => announceNavigation('/brands'))
    expect(bar()).not.toBeNull()
    act(() => vi.advanceTimersByTime(15000))
    expect(bar()).toBeNull()
  })
})
