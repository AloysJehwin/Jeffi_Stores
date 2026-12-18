import { describe, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import PriorPriceNote from '@/components/shared/PriorPrice'

describe('PriorPriceNote', () => {
  it('shows the 30-day low', () => {
    render(<PriorPriceNote prior={{ price: 899, since: null }} />)
    expect(screen.getByText(/^Lowest price in the last 30 days: .*899/)).toBeInTheDocument()
  })

  it('says since when the history is shorter than 30 days', () => {
    render(<PriorPriceNote prior={{ price: 899, since: '2026-12-10T00:00:00.000Z' }} />)
    expect(screen.getByText(/^Lowest price since .*Dec.*899/)).toBeInTheDocument()
  })

  it('keeps the full sentence as the title of the compact form', () => {
    render(<PriorPriceNote compact prior={{ price: 899, since: null }} />)
    const note = screen.getByText(/^30-day low: .*899/)
    expect(note).toHaveAttribute('title', expect.stringMatching(/^Lowest price in the last 30 days/))
  })

  it('renders nothing without a prior price', () => {
    const { container } = render(<PriorPriceNote prior={null} />)
    expect(container).toBeEmptyDOMElement()
  })
})
