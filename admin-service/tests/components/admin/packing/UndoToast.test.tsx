import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'

import UndoToast from '@admin/app/(admin)/admin/orders/packing/UndoToast'

describe('UndoToast', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('renders nothing without a toast', () => {
    const { container } = render(<UndoToast toast={null} onClose={() => {}} />)
    expect(container.textContent).toBe('')
  })

  it('undoes and closes', () => {
    const undo = vi.fn()
    const onClose = vi.fn()
    render(<UndoToast toast={{ id: 1, title: 'Packed Pouch', sub: '2 of 3', undo }} onClose={onClose} />)
    expect(screen.getByText('2 of 3')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }))
    expect(undo).toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  it('offers no undo for a plain notice, and clears itself', () => {
    vi.useFakeTimers()
    const onClose = vi.fn()
    render(<UndoToast toast={{ id: 2, title: 'Sealed' }} onClose={onClose} />)
    expect(screen.queryByRole('button', { name: /Undo/ })).toBeNull()
    vi.advanceTimersByTime(5000)
    expect(onClose).toHaveBeenCalled()
  })
})
