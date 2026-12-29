import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'

const m = vi.hoisted(() => ({
  handOff: vi.fn(),
  inApp: vi.fn(() => false),
  replaceWith: vi.fn(),
  takeHandoffs: vi.fn(),
  push: vi.fn(),
  unsaved: false,
  used: false,
}))
vi.mock('@/lib/client/open-handoff', () => ({ handOff: m.handOff, inApp: m.inApp, replaceWith: m.replaceWith, takeHandoffs: m.takeHandoffs }))
vi.mock('@/lib/client/live-refresh', () => ({ unsavedWork: () => m.unsaved, pageUsed: () => m.used }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: m.push }) }))

import OpenHandoff from '@/components/admin/pwa/OpenHandoff'
import AdminOpenHandoff from '@/components/admin/pwa/AdminOpenHandoff'

const realMatch = window.matchMedia
const phone = (coarse: boolean) => {
  window.matchMedia = vi.fn((q: string) => ({ matches: coarse && q.includes('coarse') }) as MediaQueryList)
}
const settle = () => act(async () => {})

beforeEach(() => {
  for (const f of [m.handOff, m.inApp, m.replaceWith, m.takeHandoffs, m.push]) f.mockReset()
  m.inApp.mockReturnValue(false)
  m.unsaved = false
  m.used = false
  phone(false)
})

afterEach(() => {
  cleanup()
  window.matchMedia = realMatch
  delete (window as unknown as { launchQueue?: unknown }).launchQueue
  vi.restoreAllMocks()
})

describe('OpenHandoff, the page a link from a mail opens', () => {
  it('opens the link right here when no admin is open to take it', async () => {
    m.handOff.mockResolvedValue(null)
    render(<OpenHandoff to="/orders/o1" />)
    expect(screen.getByRole('status').textContent).toBe('Opening…')
    await settle()
    expect(m.handOff).toHaveBeenCalledWith('/orders/o1', expect.objectContaining({ tabs: true }))
    expect(m.replaceWith).toHaveBeenCalledWith('/orders/o1')
  })

  it('says where the page went, closes itself when that page is on screen, and can still open it here', async () => {
    m.handOff.mockResolvedValue({ by: 'tab', visible: true })
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    render(<OpenHandoff to="/orders/o1" />)
    await settle()
    expect(screen.getByRole('heading', { name: 'Opened in your other tab' })).toBeTruthy()
    expect(screen.getByText('Switch to it to go on. You can close this tab.')).toBeTruthy()
    // Centred in what a phone shows, its address bar moving or not.
    expect(screen.getByRole('main').className).toContain('min-h-dvh')
    expect(close).toHaveBeenCalled()
    expect(m.replaceWith).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Open here instead' }))
    expect(m.replaceWith).toHaveBeenCalledWith('/orders/o1')
  })

  it('names the installed app, and stays open while the page that took it is out of sight', async () => {
    m.handOff.mockResolvedValue({ by: 'app', visible: false })
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    render(<OpenHandoff to="/orders/o1" />)
    await settle()
    expect(screen.getByRole('heading', { name: 'Opened in the app' })).toBeTruthy()
    expect(close).not.toHaveBeenCalled()
  })

  it('inside the installed app it simply goes to the page', async () => {
    m.inApp.mockReturnValue(true)
    render(<OpenHandoff to="/orders/o1" />)
    await settle()
    expect(m.replaceWith).toHaveBeenCalledWith('/orders/o1')
    expect(m.handOff).not.toHaveBeenCalled()
  })

  it('sends a link to another site home instead, and on a phone gives it to the app only', async () => {
    m.handOff.mockResolvedValue(null)
    phone(true)
    render(<OpenHandoff to="//evil.example/x" />)
    await settle()
    expect(m.handOff).toHaveBeenCalledWith('/admin/home', expect.objectContaining({ tabs: false }))
    expect(m.replaceWith).toHaveBeenCalledWith('/admin/home')
  })
})

describe('AdminOpenHandoff, in every admin page', () => {
  function launches() {
    const queue: { consumer?: (p: { targetURL?: string }) => void } = {}
    ;(window as unknown as { launchQueue?: unknown }).launchQueue = { setConsumer: (c: (p: { targetURL?: string }) => void) => (queue.consumer = c) }
    return (targetURL: string) => act(() => queue.consumer!({ targetURL }))
  }

  it('takes links from the hand-over page, and lets go when it leaves', () => {
    const stop = vi.fn()
    m.takeHandoffs.mockReturnValue(stop)
    const { unmount } = render(<AdminOpenHandoff />)
    const navigate = m.takeHandoffs.mock.calls[0][0] as (to: string) => void
    navigate('/orders/o1')
    expect(m.push).toHaveBeenCalledWith('/orders/o1')
    unmount()
    expect(stop).toHaveBeenCalled()
  })

  it('shows a link the installed app was launched with in this window', () => {
    m.takeHandoffs.mockReturnValue(() => {})
    const launch = launches()
    render(<AdminOpenHandoff />)
    launch(`${window.location.origin}/open?to=/orders/o1`)
    expect(m.push).toHaveBeenCalledWith('/orders/o1')
    launch(`${window.location.origin}/products?q=tap`)
    expect(m.push).toHaveBeenLastCalledWith('/products?q=tap')
  })

  it('ignores a launch of the page it shows already, of the app icon and of another site', () => {
    m.takeHandoffs.mockReturnValue(() => {})
    const launch = launches()
    render(<AdminOpenHandoff />)
    launch(window.location.href)
    launch('https://evil.example/orders')
    // The app's own icon: the window only comes forward.
    launch(`${window.location.origin}/home?source=pwa`)
    expect(m.push).not.toHaveBeenCalled()
  })

  it('asks first when the page has changes that are not saved', () => {
    m.takeHandoffs.mockReturnValue(() => {})
    m.unsaved = true
    const launch = launches()
    render(<AdminOpenHandoff />)
    launch(`${window.location.origin}/open?to=/orders/o1`)
    expect(m.push).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Open the link?' })).toBeTruthy()
    expect(screen.getByText('This page has changes that are not saved. They are lost if you open the link.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(m.push).not.toHaveBeenCalled()

    launch(`${window.location.origin}/open?to=/orders/o1`)
    fireEvent.click(screen.getByRole('button', { name: 'Open link' }))
    expect(m.push).toHaveBeenCalledWith('/orders/o1')
  })

  it('asks first when somebody worked on the page, though nothing guards it', () => {
    m.takeHandoffs.mockReturnValue(() => {})
    m.used = true
    const launch = launches()
    render(<AdminOpenHandoff />)
    launch(`${window.location.origin}/open?to=/orders/o1`)
    expect(m.push).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Open the link?' })).toBeTruthy()
  })

  it('stays out of the store previews', () => {
    const top = Object.getOwnPropertyDescriptor(window, 'top')
    Object.defineProperty(window, 'top', { value: {}, configurable: true })
    render(<AdminOpenHandoff />)
    expect(m.takeHandoffs).not.toHaveBeenCalled()
    if (top) Object.defineProperty(window, 'top', top)
    else delete (window as unknown as { top?: unknown }).top
  })
})
