import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

const push = vi.fn()
const replace = vi.fn()
let search = ''
let spCache: { s: string; v: URLSearchParams } = { s: '', v: new URLSearchParams() }
const stableSp = () => (spCache.s === search ? spCache.v : (spCache = { s: search, v: new URLSearchParams(search) }).v)
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => stableSp(),
  usePathname: () => '/admin/orders',
}))

import { ListBusy, useHoldListBusy, useListLinkPending, useListNav } from '@/components/admin/kit/list-busy'

function Hold({ on }: { on: boolean }) {
  useHoldListBusy(on)
  return null
}
const rows = (id: string) => <ul data-testid={id}><li>row</li></ul>
const busyOf = (id: string) => screen.getByTestId(id).parentElement!.getAttribute('aria-busy')
const announced = (c: HTMLElement) => [...c.querySelectorAll('[aria-live="polite"]')].map(n => n.textContent).filter(Boolean)

beforeEach(() => {
  search = ''
  push.mockReset()
  replace.mockReset()
})
afterEach(() => vi.useRealTimers())

describe('ListBusy', () => {
  it('stays quiet while nothing loads', () => {
    const { container } = render(<ListBusy>{rows('a')}</ListBusy>)
    expect(busyOf('a')).toBeNull()
    expect(container.querySelector('[data-list-busy-bar]')).toBeNull()
    expect(announced(container)).toEqual([])
  })

  it('marks its own fetch busy: dimmed, a bar and a polite Loading', () => {
    const { container } = render(<ListBusy busy>{rows('a')}</ListBusy>)
    expect(busyOf('a')).toBe('true')
    expect(screen.getByTestId('a').parentElement!.className).toContain('opacity-60')
    expect(container.querySelector('[data-list-busy-bar]')).not.toBeNull()
    expect(announced(container)).toEqual(['Loading...'])
  })

  it('leaves a skeleton undimmed with dim={false}', () => {
    render(<ListBusy busy dim={false}>{rows('a')}</ListBusy>)
    expect(busyOf('a')).toBe('true')
    expect(screen.getByTestId('a').parentElement!.className).not.toContain('opacity-60')
  })

  it('follows a list navigation elsewhere on the page and announces it once', () => {
    const page = (on: boolean) => (
      <>
        <Hold on={on} />
        <ListBusy>{rows('a')}</ListBusy>
        <ListBusy>{rows('b')}</ListBusy>
      </>
    )
    const { container, rerender } = render(page(true))
    expect(busyOf('a')).toBe('true')
    expect(busyOf('b')).toBe('true')
    expect(announced(container)).toEqual(['Loading...'])
    rerender(page(false))
    expect(busyOf('a')).toBeNull()
    expect(busyOf('b')).toBeNull()
    expect(announced(container)).toEqual([])
  })

  it('ignores page navigations with nav={false}', () => {
    render(<><Hold on /><ListBusy nav={false}>{rows('a')}</ListBusy></>)
    expect(busyOf('a')).toBeNull()
  })

  it('lets a busy outer region speak for the lists inside it', () => {
    const { container } = render(
      <>
        <Hold on />
        <ListBusy><ListBusy>{rows('inner')}</ListBusy></ListBusy>
      </>
    )
    expect(busyOf('inner')).toBeNull()
    expect(container.querySelectorAll('[aria-busy="true"]')).toHaveLength(1)
  })
})

describe('useListNav', () => {
  it('sends push and replace to the router', () => {
    function Nav() {
      const nav = useListNav()
      return (
        <>
          <button onClick={() => nav.push('/admin/orders?status=paid')}>push</button>
          <button onClick={() => nav.replace('/admin/orders?tab=b', { scroll: false })}>replace</button>
        </>
      )
    }
    render(<Nav />)
    fireEvent.click(screen.getByText('push'))
    fireEvent.click(screen.getByText('replace'))
    expect(push).toHaveBeenCalledWith('/admin/orders?status=paid')
    expect(replace).toHaveBeenCalledWith('/admin/orders?tab=b', { scroll: false })
  })
})

describe('useListLinkPending', () => {
  function Tabs() {
    const link = useListLinkPending()
    return (
      <>
        <button onClick={link.onClick}>tab</button>
        <span>{link.pending ? 'pending' : 'idle'}</span>
        <ListBusy>{rows('list')}</ListBusy>
      </>
    )
  }

  it('is busy from the click until the URL changes', () => {
    const { rerender } = render(<Tabs />)
    fireEvent.click(screen.getByText('tab'))
    expect(screen.getByText('pending')).toBeTruthy()
    expect(busyOf('list')).toBe('true')
    search = 'tab=b'
    rerender(<Tabs />)
    expect(screen.getByText('idle')).toBeTruthy()
    expect(busyOf('list')).toBeNull()
  })

  it('skips modified clicks that open a new tab', () => {
    render(<Tabs />)
    fireEvent.click(screen.getByText('tab'), { metaKey: true })
    expect(screen.getByText('idle')).toBeTruthy()
  })

  it('gives up after 8 seconds', () => {
    vi.useFakeTimers()
    render(<Tabs />)
    fireEvent.click(screen.getByText('tab'))
    expect(screen.getByText('pending')).toBeTruthy()
    act(() => { vi.advanceTimersByTime(8000) })
    expect(screen.getByText('idle')).toBeTruthy()
  })
})
