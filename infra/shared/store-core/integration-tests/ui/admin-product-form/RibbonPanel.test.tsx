import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import RibbonPanel from '@/components/admin/product-form/RibbonPanel'

afterEach(() => cleanup())

const hidden = (container: HTMLElement, name: string) => container.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value

describe('RibbonPanel', () => {
  it('starts on Automatic and posts it', () => {
    const { container } = render(<RibbonPanel product={null} onEdit={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Automatic' })).toHaveAttribute('aria-pressed', 'true')
    expect(hidden(container, 'ribbon_mode')).toBe('auto')
    expect(screen.queryByLabelText(/Ribbon text/)).toBeNull()
  })

  it('shows the owner\'s text and a preview when custom', () => {
    render(<RibbonPanel product={{ ribbon_mode: 'custom', ribbon_text: 'Bestseller', ribbon_tone: 'success' }} onEdit={vi.fn()} />)
    expect(screen.getByLabelText(/Ribbon text/)).toHaveValue('Bestseller')
    expect(screen.getAllByText('Bestseller')).toHaveLength(2)
    expect(screen.getByText('Product page')).toBeInTheDocument()
  })

  it('switches to None, keeps the text for later and tells autosave', () => {
    const onEdit = vi.fn()
    const { container } = render(<RibbonPanel product={{ ribbon_mode: 'custom', ribbon_text: 'Hot', ribbon_tone: 'dark' }} onEdit={onEdit} />)
    fireEvent.click(screen.getByRole('button', { name: 'None' }))
    expect(onEdit).toHaveBeenCalled()
    expect(hidden(container, 'ribbon_mode')).toBe('none')
    expect(hidden(container, 'ribbon_text')).toBe('Hot')
    expect(screen.getByText(/No ribbon on this product/)).toBeInTheDocument()
    expect(screen.queryByText('Preview')).toBeNull()
  })
})
