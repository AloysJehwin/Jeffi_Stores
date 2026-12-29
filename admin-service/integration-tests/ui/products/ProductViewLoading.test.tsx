// The product page while it loads: the page's shape, with what this person will see on it.
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import ProductViewLoading from '@admin/app/(admin)/admin/products/[id]/view/_components/ProductViewLoading'

describe('the product page while it loads', () => {
  it('draws the summary, the groups and the history, closed', () => {
    render(<ProductViewLoading />)
    for (const label of ['Selling Price', 'Inventory Stock', 'On shelves', 'Category', 'Details', 'Shipping', 'Stock Movements', 'Change log']) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }
  })

  it('leaves out the shelves and the ledger where the page leaves them out', () => {
    render(<ProductViewLoading shelves={false} movements={false} />)
    expect(screen.queryByText('On shelves')).toBeNull()
    expect(screen.queryByText('Stock Movements')).toBeNull()
    expect(screen.getByText('Change log')).toBeInTheDocument()
  })
})
