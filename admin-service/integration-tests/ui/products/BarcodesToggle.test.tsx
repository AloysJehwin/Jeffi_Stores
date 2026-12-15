import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/barcodes/CatalogBarcodesPanel', () => ({ default: () => <div>barcodes-panel</div> }))

import { BarcodesButton } from '@admin/app/(admin)/admin/products/_components/BarcodesToggle'

describe('BarcodesToggle', () => {
  it('the icon in the filter row opens the barcodes in a dialog', () => {
    render(<BarcodesButton />)
    const button = screen.getByRole('button')
    expect(button).toHaveAttribute('aria-expanded', 'false')
    expect(button.getAttribute('aria-label')).toBeTruthy()
    expect(screen.queryByText('barcodes-panel')).toBeNull()
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('barcodes-panel')).toBeInTheDocument()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(screen.queryByText('barcodes-panel')).toBeNull()
  })
})
