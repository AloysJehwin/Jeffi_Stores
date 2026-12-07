import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import FirstItems, { FoldedCard } from '@admin/app/(admin)/admin/orders/[id]/_components/Folding'

const rows = (n: number) => Array.from({ length: n }, (_, i) => <p key={i}>{`line ${i + 1}`}</p>)

describe('FirstItems', () => {
  it('shows ten or fewer lines as they are', () => {
    render(<FirstItems>{rows(10)}</FirstItems>)
    expect(screen.getByText('line 10')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('holds back the rest of a long order until asked', () => {
    render(<FirstItems>{rows(12)}</FirstItems>)
    expect(screen.queryByText('line 11')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12 items' }))
    expect(screen.getByText('line 12')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer items' }))
    expect(screen.queryByText('line 11')).not.toBeInTheDocument()
  })
})

describe('FoldedCard', () => {
  it('starts closed, under a header that names it', () => {
    const { container } = render(
      <FoldedCard title="Inventory Status">
        <p>stock rows</p>
      </FoldedCard>
    )
    expect(screen.getByRole('heading', { name: 'Inventory Status' })).toBeInTheDocument()
    expect(container.querySelector('details')).not.toHaveAttribute('open')
  })
})
