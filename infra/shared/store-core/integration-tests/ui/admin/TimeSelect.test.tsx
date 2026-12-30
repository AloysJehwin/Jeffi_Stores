import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import TimeSelect, { timeOptions } from '@/components/admin/TimeSelect'

describe('timeOptions', () => {
  it('steps through the day', () => {
    const opts = timeOptions(30)
    expect(opts).toHaveLength(48)
    expect(opts[0].value).toBe('00:00')
    expect(opts[19].value).toBe('09:30')
  })

  it('keeps a saved value that falls between steps', () => {
    const opts = timeOptions(60, '09:45:00')
    expect(opts.map(o => o.value)).toContain('09:45')
    expect(opts.findIndex(o => o.value === '09:45')).toBe(10)
  })
})

describe('TimeSelect', () => {
  it('shows the value and reports the picked time', () => {
    const onChange = vi.fn()
    render(<TimeSelect value="09:00:00" onChange={onChange} step={60} ariaLabel="Opens" />)
    const box = screen.getByRole('combobox')
    expect(box.textContent).toContain('09:00')
    fireEvent.click(box)
    fireEvent.click(screen.getByRole('option', { name: '14:00' }))
    expect(onChange).toHaveBeenCalledWith('14:00')
  })

  it('goes to a time that is typed', () => {
    const onChange = vi.fn()
    render(<TimeSelect value="" onChange={onChange} step={15} clearable ariaLabel="Cut-off" />)
    const box = screen.getByRole('combobox')
    for (const key of ['Enter', '1', '7', ':', '3']) fireEvent.keyDown(box, { key })
    expect(document.querySelector('[data-highlighted]')).toHaveTextContent('17:30')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('17:30')
  })

  it('takes a time back only where it may stay empty', () => {
    const onChange = vi.fn()
    const { rerender } = render(<TimeSelect value="09:00" onChange={onChange} step={60} ariaLabel="Opens" />)
    fireEvent.click(screen.getByRole('combobox'))
    expect(screen.queryByRole('option', { name: '—' })).toBeNull()
    rerender(<TimeSelect value="09:00" onChange={onChange} step={60} clearable ariaLabel="Opens" />)
    fireEvent.click(screen.getByRole('option', { name: '—' }))
    expect(onChange).toHaveBeenCalledWith('')
  })
})
