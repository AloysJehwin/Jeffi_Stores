import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/barcodes/CatalogBarcodesPanel', () => ({ default: () => <div>barcodes-panel</div> }))

import { BarcodesButton, BarcodesPanel, BarcodesProvider } from '@admin/app/(admin)/admin/products/_components/BarcodesToggle'

describe('BarcodesToggle', () => {
  it('the icon in the filter row opens and closes the panel above the table', () => {
    render(
      <BarcodesProvider>
        <BarcodesButton />
        <BarcodesPanel />
      </BarcodesProvider>,
    )
    const button = screen.getByRole('button')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button.getAttribute('aria-label')).toBeTruthy()
    expect(screen.queryByText('barcodes-panel')).toBeNull()
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('barcodes-panel')).toBeInTheDocument()
    fireEvent.click(button)
    expect(screen.queryByText('barcodes-panel')).toBeNull()
  })

  it('renders nothing outside the products list', () => {
    const { container } = render(<><BarcodesButton /><BarcodesPanel /></>)
    expect(container).toBeEmptyDOMElement()
  })
})
