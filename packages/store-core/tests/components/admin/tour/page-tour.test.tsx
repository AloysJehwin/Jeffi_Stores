import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

let path = '/admin/orders'
vi.mock('next/navigation', () => ({ usePathname: () => path }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useHasScopes: (list: string[]) => Object.fromEntries(list.map(s => [s, true])) }))
let region: Record<string, unknown> | undefined
vi.mock('@/contexts/StoreConfigContext', async importOriginal => {
  const actual = await importOriginal<typeof import('@/contexts/StoreConfigContext')>()
  return { ...actual, useStoreConfig: () => ({ ...actual.useStoreConfig(), region }) }
})

import PageTour from '@/components/admin/tour/PageTour'
import { startPageTour } from '@/components/admin/tour/tour-client'

const rect = { top: 100, left: 50, width: 200, height: 40, right: 250, bottom: 140, x: 50, y: 100, toJSON() {} }
let present: string[]
let calls: { url: string; init?: RequestInit }[]
let meta: { progress: Record<string, unknown>; autoStart: boolean } | 'fail'

beforeEach(() => {
  region = undefined
  path = '/admin/orders'
  present = ['orders.tabs', 'orders.filters', 'orders.table']
  calls = []
  meta = { progress: {}, autoStart: true }
  // jsdom has no layout: every data-tour element counts as visible and 200x40.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect)
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([rect] as unknown as DOMRectList)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    if (init?.method === 'POST') return new Response('{}', { status: 200 })
    if (meta === 'fail') throw new Error('down')
    return new Response(JSON.stringify(meta), { status: 200 })
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const page = () => render(<><div>{present.map(p => <div key={p} data-tour={p}>{p}</div>)}</div><PageTour /></>)
const posts = () => calls.filter(c => c.init?.method === 'POST').map(c => JSON.parse(String(c.init!.body)))

describe('PageTour', () => {
  it('opens by itself on a first visit and shows the intro with a step count', async () => {
    page()
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 })
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy()
    expect(screen.getAllByText('Your orders').length).toBeGreaterThan(0)
    expect(screen.getByText('1 of 4')).toBeTruthy()
  })

  it('opens once a slow page shows its parts, even after the first two seconds', async () => {
    present = []
    const tree = () => <><div>{present.map(p => <div key={p} data-tour={p}>{p}</div>)}</div><PageTour /></>
    const { rerender } = render(tree())
    await new Promise(r => setTimeout(r, 2400))
    expect(screen.queryByRole('dialog')).toBeNull()
    present = ['orders.tabs', 'orders.filters', 'orders.table']
    rerender(tree())
    expect(await screen.findByRole('dialog', {}, { timeout: 3000 })).toBeTruthy()
  }, 10000)

  it('tries again on the next visit when the admin left before the page showed its parts', async () => {
    present = []
    const tree = () => <><div>{present.map(p => <div key={p} data-tour={p}>{p}</div>)}</div><PageTour /></>
    const { rerender } = render(tree())
    await new Promise(r => setTimeout(r, 2400))
    expect(screen.queryByRole('dialog')).toBeNull()
    path = '/admin/dashboard'
    rerender(tree())
    path = '/admin/orders'
    present = ['orders.tabs', 'orders.filters', 'orders.table']
    rerender(tree())
    expect(await screen.findByRole('dialog', {}, { timeout: 3000 })).toBeTruthy()
  }, 10000)

  it('does not open when auto-start does not apply, and never errors when the API fails', async () => {
    meta = { progress: {}, autoStart: false }
    const { unmount } = page()
    await new Promise(r => setTimeout(r, 700))
    expect(screen.queryByRole('dialog')).toBeNull()
    unmount()
    meta = 'fail'
    page()
    await new Promise(r => setTimeout(r, 700))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not open for a tour already finished at its version', async () => {
    meta = { progress: { orders: { version: 1, status: 'completed' } }, autoStart: true }
    page()
    await new Promise(r => setTimeout(r, 700))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Next moves on, Back returns, and the last step offers Done which saves completed', async () => {
    page()
    await screen.findByRole('dialog', {}, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(await screen.findByText('2 of 4')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByText('1 of 4')).toBeTruthy()
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(posts()).toEqual([{ tourId: 'orders', version: 2, status: 'completed' }])
  })

  it('arrow keys move between steps', async () => {
    page()
    await screen.findByRole('dialog', {}, { timeout: 3000 })
    // The dialog is on screen a moment before it listens to the keys.
    await waitFor(() => {
      fireEvent.keyDown(document, { key: 'ArrowRight' })
      expect(screen.getByText('2 of 4')).toBeTruthy()
    })
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(await screen.findByText('1 of 4')).toBeTruthy()
  })

  it('Skip tour writes dismissed', async () => {
    page()
    await screen.findByRole('dialog', {}, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: 'Skip tour' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(posts()).toEqual([{ tourId: 'orders', version: 2, status: 'dismissed' }])
  })

  it("Don't show tours writes the '*' dismissal", async () => {
    page()
    await screen.findByRole('dialog', {}, { timeout: 3000 })
    fireEvent.click(screen.getByRole('button', { name: "Don't show tours" }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(posts()).toContainEqual({ tourId: '*', version: 1, status: 'dismissed' })
  })

  it('Esc closes and dismisses', async () => {
    page()
    await screen.findByRole('dialog', {}, { timeout: 3000 })
    await waitFor(() => {
      fireEvent.keyDown(document, { key: 'Escape' })
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(posts()).toEqual([{ tourId: 'orders', version: 2, status: 'dismissed' }])
  })

  it('skips a step whose target is missing', async () => {
    present = ['orders.tabs', 'orders.table']
    page()
    await screen.findByRole('dialog', {}, { timeout: 3000 })
    expect(screen.getByText('1 of 3')).toBeTruthy()
  })

  it('leaves out the channel tabs of the message templates abroad, where email is the only one', async () => {
    path = '/admin/marketing/messaging-templates'
    present = ['templates.tabs', 'templates.filter', 'templates.list', 'templates.editor', 'templates.new']
    const secondStep = async (count: string, title: string) => {
      const { unmount } = page()
      await screen.findByRole('dialog', {}, { timeout: 3000 })
      fireEvent.click(screen.getByRole('button', { name: 'Next' }))
      expect(await screen.findByText(count)).toBeTruthy()
      expect(screen.getByRole('heading', { name: title })).toBeTruthy()
      unmount()
    }
    await secondStep('2 of 6', 'Channels')
    region = { country: 'DE', currency: 'EUR', timeZone: 'Europe/Berlin', isIndia: false }
    await secondStep('2 of 5', 'Find a template')
  })

  it('a manual start works even when the API is down', async () => {
    meta = 'fail'
    page()
    startPageTour()
    expect(await screen.findByRole('dialog', {}, { timeout: 3000 })).toBeTruthy()
  })

  it('shows nothing on a page without a tour', async () => {
    path = '/admin/nothing-here'
    page()
    startPageTour()
    await new Promise(r => setTimeout(r, 500))
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
