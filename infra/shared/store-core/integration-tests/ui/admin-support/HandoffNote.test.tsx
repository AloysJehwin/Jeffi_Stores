import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import HandoffNote, { HandoffDetails } from '@/components/admin/support/HandoffNote'

const LONG = Array.from({ length: 8 }, (_, i) => `Line ${i + 1} of what the customer asked about a return.`).join(' ')

// happy-dom has no layout: a clamped text is as tall inside as `inside`, and shows two lines (32 px).
function layout(inside: number) {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get() { return this.tagName === 'P' ? inside : 0 } })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return this.tagName === 'P' ? 32 : 0 } })
}
afterEach(() => {
  delete (HTMLElement.prototype as any).scrollHeight
  delete (HTMLElement.prototype as any).clientHeight
})

describe('HandoffNote', () => {
  it('holds two lines at most; "more" opens the rest and "less" folds it again', () => {
    layout(96)
    render(<HandoffNote session={{ handoffReason: 'Refund', handoffSummary: LONG }} onClose={vi.fn()} />)
    const text = screen.getByRole('note').querySelector('p')!
    expect(text.className).toContain('line-clamp-2')
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(text.className).not.toContain('line-clamp-2')
    expect(screen.getByText(LONG)).toBeInTheDocument()
    const less = screen.getByRole('button', { name: 'Less' })
    expect(less).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(less)
    expect(text.className).toContain('line-clamp-2')
  })

  it('has no "more" when the text fits in two lines', () => {
    layout(32)
    render(<HandoffNote session={{ handoffReason: 'Refund', handoffSummary: 'Wants a refund' }} onClose={vi.fn()} />)
    expect(screen.getByText('Handed over by the assistant: Refund')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull()
  })

  it('closes with "×", on a phone as on a desktop', () => {
    layout(32)
    const onClose = vi.fn()
    render(<HandoffNote session={{ handoffReason: null, handoffSummary: 'Wants a refund' }} onClose={onClose} />)
    expect(screen.getByText('Handed over by the assistant')).toBeInTheDocument()
    const close = screen.getByRole('button', { name: 'Close note' })
    expect(close.className).toContain('h-control')
    fireEvent.click(close)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('HandoffDetails', () => {
  it('keeps the whole note in the customer panel', () => {
    render(<HandoffDetails session={{ handoffReason: 'Refund', handoffSummary: LONG }} />)
    expect(screen.getByText('Handover from the assistant')).toBeInTheDocument()
    expect(screen.getByText('Handed over by the assistant: Refund')).toBeInTheDocument()
    expect(screen.getByText(LONG).className).not.toContain('line-clamp')
  })

  it('shows nothing without a handover', () => {
    const { container } = render(<HandoffDetails session={{ handoffReason: null, handoffSummary: null }} />)
    expect(container).toBeEmptyDOMElement()
  })
})
