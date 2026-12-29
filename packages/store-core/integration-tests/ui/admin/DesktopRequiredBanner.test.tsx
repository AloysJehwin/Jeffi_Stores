import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

let search = ''
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(search) }))

import DesktopRequiredBanner from '@/components/admin/DesktopRequiredBanner'
import { noteClosed } from '@/components/ui/ClosableNote'

describe('DesktopRequiredBanner', () => {
  beforeEach(() => {
    search = ''
  })

  it('renders nothing without the desktop_required param', () => {
    const { container } = render(<DesktopRequiredBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('explains that write actions need desktop when the param is set', () => {
    search = 'desktop_required=1'
    render(<DesktopRequiredBanner />)
    expect(screen.getByText('Open this on a computer')).toBeInTheDocument()
    expect(screen.getByText(/That form needs a larger screen/)).toBeInTheDocument()
  })

  it('closes by leaving the address, so the next form that needs a computer says it again', () => {
    search = 'tab=list&desktop_required=1'
    window.history.replaceState(null, '', `/admin/suppliers?${search}`)
    render(<DesktopRequiredBanner />)
    fireEvent.click(screen.getByRole('button', { name: 'Close note' }))
    expect(window.location.search).toBe('?tab=list')
    expect(noteClosed('desktop-required')).toBe(false)
  })
})
