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

import LiveRefresh from '@/components/admin/LiveRefresh'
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

  it('waits while the person is mid-gesture, then offers to update now', async () => {
    const { getByRole, queryByRole } = render(<LiveRefresh app="admin" />)
    // A pan or zoom on a canvas starts with the pointer going down.
    await act(() => void window.dispatchEvent(new Event('pointerdown')))
    await frame(['orders'])
    await tick(3000)
    expect(refresh).not.toHaveBeenCalled()
    expect(queryByRole('status')).toBeNull()
    await tick(2000)
    expect(refresh).not.toHaveBeenCalled()
    await act(() => void getByRole('button', { name: 'Update now' }).click())
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(heard).toEqual([['orders']])
    expect(queryByRole('status')).toBeNull()
  })
})
