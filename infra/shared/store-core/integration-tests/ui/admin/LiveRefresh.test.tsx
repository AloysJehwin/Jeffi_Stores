import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act } from '@testing-library/react'

let pathname = '/orders/7/view'
const refresh = vi.fn()
vi.mock('next/navigation', () => ({ usePathname: () => pathname, useRouter: () => ({ refresh }) }))

let onFrame: (f: any) => void = () => {}
const unsubscribe = vi.fn()
vi.mock('@/lib/client/admin-events-client', () => ({
  subscribeAdminEvents: (frame: any) => {
    onFrame = frame
    return unsubscribe
  },
}))

vi.mock('@/lib/client/keep-place', async importOriginal => ({ ...(await importOriginal<object>()), reloadInPlace: vi.fn() }))

import LiveRefresh from '@/components/admin/LiveRefresh'
import { reloadInPlace, restorePlace, savePlace } from '@/lib/client/keep-place'
import { LIVE_EVENT } from '@/lib/client/live-refresh'

const frame = (tables: string[]) => act(() => onFrame({ kind: 'live', tables, at: 1 }))
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

describe('LiveRefresh', () => {
  const heard: string[][] = []
  const listen = (e: Event) => heard.push((e as CustomEvent).detail.tables)
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') })
    refresh.mockClear()
    heard.length = 0
    pathname = '/orders/7/view'
    window.addEventListener(LIVE_EVENT, listen)
  })
  afterEach(() => {
    window.removeEventListener(LIVE_EVENT, listen)
    vi.useRealTimers()
  })

  it('refreshes the page in place for a change to what it shows, at most once per gap', async () => {
    const { unmount } = render(<LiveRefresh app="admin" />)
    await frame(['orders'])
    await tick(0)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(heard).toEqual([['orders']])
    await frame(['order_items'])
    await frame(['shipments'])
    await tick(1000)
    expect(refresh).toHaveBeenCalledTimes(1)
    await tick(3000)
    expect(refresh).toHaveBeenCalledTimes(2)
    expect(heard[1].sort()).toEqual(['order_items', 'shipments'])
    unmount()
    expect(unsubscribe).toHaveBeenCalled()
  })

  it('leaves the page alone for tables it does not show', async () => {
    render(<LiveRefresh app="admin" />)
    await frame(['categories', 'cart_items'])
    await tick(5000)
    expect(refresh).not.toHaveBeenCalled()
    pathname = '/settings'
    render(<LiveRefresh app="admin" />)
    await frame(['cart_items'])
    await tick(5000)
    expect(refresh).not.toHaveBeenCalled()
  })

  it('redraws the product list, which filters by sales channel, when products go on a channel', async () => {
    pathname = '/products'
    render(<LiveRefresh app="admin" />)
    await frame(['channel_products'])
    await tick(0)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('waits for a hidden tab to come back', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    render(<LiveRefresh app="admin" />)
    await frame(['orders'])
    await tick(5000)
    expect(refresh).not.toHaveBeenCalled()
    hidden.mockReturnValue(false)
    await act(() => void document.dispatchEvent(new Event('visibilitychange')))
    await tick(0)
    expect(refresh).toHaveBeenCalledTimes(1)
    hidden.mockRestore()
  })

  it('waits while the person is mid-gesture, then updates without a word', async () => {
    const { container } = render(<LiveRefresh app="admin" />)
    // A pan or zoom on a canvas starts with the pointer going down.
    await act(() => void window.dispatchEvent(new Event('pointerdown')))
    await frame(['orders'])
    await tick(20_000)
    expect(refresh).not.toHaveBeenCalled()
    expect(container).toBeEmptyDOMElement()
    await act(() => void window.dispatchEvent(new Event('pointerup')))
    await tick(3000)
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(heard).toEqual([['orders']])
    expect(container).toBeEmptyDOMElement()
  })

  it('leaves the server-drawn parts alone over unsaved work, and catches up once it is saved', async () => {
    const guard = (e: Event) => e.preventDefault()
    window.addEventListener('beforeunload', guard)
    render(<LiveRefresh app="admin" />)
    await frame(['orders'])
    await tick(10_000)
    expect(heard).toEqual([['orders']])
    expect(refresh).not.toHaveBeenCalled()
    window.removeEventListener('beforeunload', guard)
    await tick(1000)
    expect(refresh).toHaveBeenCalledTimes(1)
    await tick(10_000)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  describe('after a release', () => {
    const hello = (release?: string) => act(() => onFrame({ kind: 'session', type: 'hello', release }))
    beforeEach(() => {
      vi.stubEnv('NEXT_PUBLIC_GIT_SHA', 'old')
      vi.mocked(reloadInPlace).mockClear()
      sessionStorage.clear()
    })
    afterEach(() => vi.unstubAllEnvs())

    it('goes on as usual while the server runs the page\'s own release', async () => {
      render(<LiveRefresh app="admin" />)
      await hello('old')
      await hello(undefined)
      await frame(['orders'])
      await tick(10 * 60_000)
      expect(refresh).toHaveBeenCalledTimes(1)
      expect(reloadInPlace).not.toHaveBeenCalled()
    })

    it('loads the page anew once nobody has touched it for a while, and only once', async () => {
      render(<LiveRefresh app="admin" />)
      await hello('new')
      await frame(['orders'])
      await tick(4 * 60_000)
      // What client components loaded stays current; router.refresh would load the page at a bad moment.
      expect(heard).toEqual([['orders']])
      expect(refresh).not.toHaveBeenCalled()
      expect(reloadInPlace).not.toHaveBeenCalled()
      await tick(2 * 60_000)
      expect(reloadInPlace).toHaveBeenCalledTimes(1)
      await hello('new')
      await tick(10 * 60_000)
      expect(reloadInPlace).toHaveBeenCalledTimes(1)
    })

    it('does it at once in a hidden tab, but never where somebody worked', async () => {
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      const { unmount } = render(<><LiveRefresh app="admin" /><button>Open</button><a href="#x">Go</a><input type="search" /></>)
      const [button, link, search] = ['button', 'a', 'input'].map(s => document.querySelector(s)!)
      await act(() => void button.dispatchEvent(new MouseEvent('click', { bubbles: true })))
      await hello('new')
      await tick(60 * 60_000)
      expect(reloadInPlace).not.toHaveBeenCalled()
      unmount()
      render(<LiveRefresh app="admin" />)
      document.body.append(link, search)
      await act(() => void link.dispatchEvent(new MouseEvent('click', { bubbles: true })))
      await act(() => void search.dispatchEvent(new Event('input', { bubbles: true })))
      await hello('new')
      await tick(0)
      expect(reloadInPlace).toHaveBeenCalledTimes(1)
      expect([...vi.mocked(reloadInPlace).mock.calls[0][0]]).toEqual([search])
      link.remove()
      search.remove()
      hidden.mockRestore()
    })
  })
})

describe('keep-place', () => {
  const page = '<main><div class="overflow-auto"><p>rows</p></div><input name="q" placeholder="Search"><textarea aria-label="Note"></textarea><input type="password" name="pw"></main>'
  const el = (s: string) => document.querySelector(s) as HTMLElement & { value: string }
  beforeEach(() => {
    vi.useFakeTimers()
    sessionStorage.clear()
    document.body.innerHTML = page
  })
  afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('puts scroll, typed text and the cursor back after a full load, also into parts that come later', async () => {
    el('.overflow-auto').scrollTop = 420
    el('[name=q]').value = 'drill'
    el('textarea').value = 'call back'
    el('[name=pw]').value = 'secret'
    el('textarea').focus()
    savePlace([el('[name=q]'), el('textarea'), el('[name=pw]')])
    expect(sessionStorage.getItem('live:place')).not.toContain('secret')

    document.body.innerHTML = '<main></main>'
    restorePlace()
    const typed: string[] = []
    document.body.addEventListener('input', e => typed.push((e.target as HTMLInputElement).value))
    document.body.innerHTML = page
    await vi.advanceTimersByTimeAsync(200)
    expect(el('.overflow-auto').scrollTop).toBe(420)
    expect(el('[name=q]').value).toBe('drill')
    expect(el('textarea').value).toBe('call back')
    expect(typed.sort()).toEqual(['call back', 'drill'])
    expect(document.activeElement).toBe(el('textarea'))
    expect(el('[name=pw]').value).toBe('')
    expect(sessionStorage.getItem('live:place')).toBeNull()
  })

  it('stops as soon as the person takes over, and leaves other pages and old places alone', async () => {
    const keep = () => {
      document.body.innerHTML = page
      el('.overflow-auto').scrollTop = 420
      savePlace([])
      document.body.innerHTML = '<main></main>'
    }
    keep()
    restorePlace()
    window.dispatchEvent(new Event('wheel'))
    document.body.innerHTML = page
    await vi.advanceTimersByTimeAsync(7000)
    expect(el('.overflow-auto').scrollTop).toBe(0)

    keep()
    await vi.advanceTimersByTimeAsync(30_000)
    document.body.innerHTML = page
    restorePlace()
    expect(el('.overflow-auto').scrollTop).toBe(0)

    keep()
    sessionStorage.setItem('live:place', sessionStorage.getItem('live:place')!.replace(/"path":"[^"]*"/, '"path":"/elsewhere"'))
    document.body.innerHTML = page
    restorePlace()
    expect(el('.overflow-auto').scrollTop).toBe(0)
  })
})
