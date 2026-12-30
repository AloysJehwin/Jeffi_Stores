import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import AdminSelect from '@/components/admin/AdminSelect'

describe('AdminSelect', () => {
  it('does not clamp a list of two-line options below its content', () => {
    const options = [
      { value: 'k1', label: 'Key one', hint: 'messages:send · active' },
      { value: 'k2', label: 'Key two', hint: 'documents:render · active' },
    ]
    render(<AdminSelect value="k1" options={options} onChange={() => {}} />)
    fireEvent.click(screen.getByRole('combobox'))
    const list = screen.getByRole('listbox')
    const dropdown = list.closest('[data-adminselect-dropdown]') as HTMLElement
    // The dropdown is capped by the room left in the viewport, never below the list.
    expect(parseFloat(dropdown.style.maxHeight || 'Infinity')).toBeGreaterThan(280)
    expect(list.style.maxHeight).toBe('')
    expect(list.className).toContain('max-h-[280px]')
    expect(screen.getAllByRole('option')).toHaveLength(2)
    expect(screen.getByText('documents:render · active')).toBeTruthy()
  })

  it('is named by its visible label, with or without an id', () => {
    const options = [{ value: 'a', label: 'A' }]
    render(<><AdminSelect label="Industry" options={options} /><AdminSelect id="size" label="Size" options={options} /></>)
    expect(screen.getByRole('combobox', { name: 'Industry' }).id).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Size' }).id).toBe('size')
  })

  it('keeps the selected option apart from the highlight', () => {
    render(<AdminSelect value="b" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} onChange={() => {}} />)
    fireEvent.click(screen.getByRole('combobox'))
    const b = screen.getByRole('option', { name: 'B' })
    expect(b.getAttribute('aria-selected')).toBe('true')
    expect(b.hasAttribute('data-highlighted')).toBe(false)
    fireEvent.mouseMove(screen.getByRole('option', { name: 'A' }))
    expect(screen.getByRole('option', { name: 'A' }).hasAttribute('data-highlighted')).toBe(true)
  })

  it('goes to what is typed, and to its ends with Home and End', () => {
    const onChange = vi.fn()
    const shortcut = vi.fn()
    const options = ['Morning', 'Noon', 'Night', 'Never'].map(label => ({ value: label, label, disabled: label === 'Never' }))
    render(<AdminSelect options={options} onChange={onChange} />)
    const box = screen.getByRole('combobox')
    const at = () => document.querySelector('[data-highlighted]')?.textContent
    const press = (key: string) => fireEvent.keyDown(box, { key })
    press('Enter')
    document.addEventListener('keydown', shortcut)
    press('n')
    expect(at()).toBe('Noon')
    press('i')
    expect(at()).toBe('Night')
    document.removeEventListener('keydown', shortcut)
    expect(shortcut).not.toHaveBeenCalled()
    press('Home')
    expect(at()).toBe('Morning')
    press('End')
    expect(at()).toBe('Night')
    // A row that comes to lie under a resting mouse leaves the highlight where the keys put it.
    fireEvent.mouseEnter(screen.getByRole('option', { name: 'Morning' }))
    expect(at()).toBe('Night')
    press('Enter')
    expect(onChange.mock.calls).toEqual([['Night']])
  })
})
