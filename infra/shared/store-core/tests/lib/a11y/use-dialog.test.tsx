import { describe, it, expect, vi } from 'vitest'
import { useRef, useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { useDialogA11y } from '@/lib/a11y/use-dialog'

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useDialogA11y(open, ref, () => {
    onClose?.()
    setOpen(false)
  })
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      {open && (
        <div ref={ref} role="dialog" aria-modal="true" aria-label="Demo">
          <button>first</button>
          <button>last</button>
        </div>
      )}
    </>
  )
}

describe('useDialogA11y', () => {
  it('focuses the first control, traps Tab at both ends, closes on Escape and returns focus to the opener', () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    const opener = screen.getByText('opener')
    opener.focus()
    fireEvent.click(opener)
    const first = screen.getByText('first')
    const last = screen.getByText('last')
    expect(document.activeElement).toBe(first)
    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})
