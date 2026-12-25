import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'

let path = '/admin/orders'
vi.mock('next/navigation', () => ({ usePathname: () => path }))
vi.mock('@/contexts/AdminScopesContext', () => ({ useHasScopes: (list: string[]) => Object.fromEntries(list.map(s => [s, true])) }))

import TourHelpButton from '@/components/admin/tour/TourHelpButton'
import { TOUR_START_EVENT, TOUR_RESET_EVENT } from '@/components/admin/tour/tour-client'

beforeEach(() => {
  path = '/admin/orders'
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('TourHelpButton', () => {
  it('is hidden on a page without a tour', () => {
    path = '/admin/nothing-here'
    const { container } = render(<TourHelpButton />)
    expect(container.firstChild).toBeNull()
  })

  it('starts the page tour', () => {
    const start = vi.fn()
    window.addEventListener(TOUR_START_EVENT, start)
    render(<TourHelpButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Page tour' }))
    expect(start).toHaveBeenCalledTimes(1)
    window.removeEventListener(TOUR_START_EVENT, start)
  })

  // Phones show one 44px "Tour options" button; the page tour is the menu's first row there (md:hidden).
  it('starts the page tour from the options menu', async () => {
    const start = vi.fn()
    window.addEventListener(TOUR_START_EVENT, start)
    render(<TourHelpButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Tour options' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Page tour' }))
    expect(start).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('menu')).toBeNull()
    window.removeEventListener(TOUR_START_EVENT, start)
  })

  it('Restart all tours calls DELETE, tells the tour and starts this page again', async () => {
    const start = vi.fn()
    const reset = vi.fn()
    window.addEventListener(TOUR_START_EVENT, start)
    window.addEventListener(TOUR_RESET_EVENT, reset)
    render(<TourHelpButton />)
    fireEvent.click(screen.getByRole('button', { name: 'Tour options' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Restart all tours' }))
    await waitFor(() => expect(start).toHaveBeenCalledTimes(1))
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/admin/tours', expect.objectContaining({ method: 'DELETE' }))
    expect(reset).toHaveBeenCalledTimes(1)
    window.removeEventListener(TOUR_START_EVENT, start)
    window.removeEventListener(TOUR_RESET_EVENT, reset)
  })
})
