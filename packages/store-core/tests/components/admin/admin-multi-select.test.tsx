import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const nav = vi.hoisted(() => ({ push: vi.fn(), query: 'status=confirmed&tab=list' }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  usePathname: () => '/admin/orders',
  useSearchParams: () => new URLSearchParams(nav.query),
}))

import AdminMultiSelect, { normalizeTicks } from '@/components/admin/AdminMultiSelect'
import { DataToolbar } from '@/components/admin/kit/data-toolbar'

const STATUS = [
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'processing', label: 'Processing' },
]

describe('normalizeTicks', () => {
  it('keeps the options order, keeps every tick when all options are ticked, and keeps a value no option knows', () => {
    expect(normalizeTicks(['processing', 'confirmed'], STATUS)).toEqual(['confirmed', 'processing'])
    expect(normalizeTicks(['processing', 'confirmed', 'pending'], STATUS)).toEqual(['pending', 'confirmed', 'processing'])
    expect(normalizeTicks(['gone', 'pending'], STATUS)).toEqual(['pending', 'gone'])
  })
})

describe('AdminMultiSelect', () => {
  it('names the choice as "Confirmed +1" and hands it over once, when the list closes', () => {
    const onChange = vi.fn()
    render(<AdminMultiSelect label="Status" values={['confirmed']} options={STATUS} onChange={onChange} />)
    const button = screen.getByRole('combobox')
    expect(button.textContent).toBe('Status: Confirmed')
    fireEvent.click(button)
    expect(screen.getByRole('listbox').getAttribute('aria-multiselectable')).toBe('true')
    fireEvent.click(screen.getByRole('option', { name: 'Processing' }))
    expect(screen.getByRole('option', { name: 'Processing' }).getAttribute('aria-selected')).toBe('true')
    expect(button.textContent).toBe('Status: Confirmed +1')
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith(['confirmed', 'processing'])
  })

  it('All ticks every value and hands them all over as the filter; Clear unticks them; nothing changed hands nothing over', () => {
    const onChange = vi.fn()
    render(<AdminMultiSelect label="Status" emptyLabel="All" values={[]} options={STATUS} onChange={onChange} />)
    const button = screen.getByRole('combobox')
    expect(button.textContent).toBe('Status: All')
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(screen.getAllByRole('option').every(o => o.getAttribute('aria-selected') === 'true')).toBe(true)
    expect(button.textContent).toBe('Status: Pending +2')
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getAllByRole('option').some(o => o.getAttribute('aria-selected') === 'true')).toBe(false)
    fireEvent.click(button)
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    fireEvent.click(button)
    expect(onChange).toHaveBeenCalledWith(['pending', 'confirmed', 'processing'])
  })

  it('searches a long list, and live mode hands over every tick', () => {
    const onChange = vi.fn()
    const many = Array.from({ length: 9 }, (_, i) => ({ value: `b${i}`, label: i === 4 ? 'Bosch' : `Brand ${i}` }))
    render(<AdminMultiSelect commit="live" values={[]} options={many} onChange={onChange} />)
    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'bos' } })
    expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual(['Bosch'])
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['b4'])
  })
})

describe('DataToolbar with a filter of several values', () => {
  it('reads one value (an old link) and writes the ticked ones pipe-joined, back on the first page', () => {
    nav.push.mockClear()
    render(<DataToolbar filters={[{ name: 'status', label: 'Status', options: STATUS, multi: true }]} />)
    const button = screen.getByRole('combobox')
    expect(button.textContent).toBe('Status: Confirmed')
    fireEvent.click(button)
    fireEvent.click(screen.getByRole('option', { name: 'Pending' }))
    fireEvent.click(button)
    expect(nav.push).toHaveBeenCalledTimes(1)
    const url = new URL(nav.push.mock.calls[0][0], 'https://shop.test')
    expect(url.pathname).toBe('/admin/orders')
    expect(url.searchParams.get('status')).toBe('pending|confirmed')
    expect(url.searchParams.get('tab')).toBe('list')
  })
})
