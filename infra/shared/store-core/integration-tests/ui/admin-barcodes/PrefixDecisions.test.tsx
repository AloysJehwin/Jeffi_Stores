import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import PrefixDecisions from '@/components/admin/barcodes/PrefixDecisions'

const p = { brandId: 'b1', brand: 'Taparia', prefix: '0840203', count: 120, samples: [{ outcome: 'prefix' as const, name: 'Ring Spanner', sku: 'TAP-1', ean: '0840203000012', brandId: 'b1', brand: 'Taparia' }] }

describe('PrefixDecisions', () => {
  it('asks once per brand and prefix and reports the choice', () => {
    const onDecide = vi.fn()
    render(<PrefixDecisions prefixes={[p]} canWrite onDecide={onDecide} />)
    expect(screen.getByText(/Amazon lists 120 Taparia items with codes starting 0840203/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Trust' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reject' }))
    expect(onDecide.mock.calls.map(c => c[1])).toEqual(['trusted', 'rejected'])
  })
  it('has no buttons without write access and renders nothing when empty', () => {
    const { rerender, container } = render(<PrefixDecisions prefixes={[p]} canWrite={false} onDecide={vi.fn()} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    rerender(<PrefixDecisions prefixes={[]} canWrite onDecide={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })
})
