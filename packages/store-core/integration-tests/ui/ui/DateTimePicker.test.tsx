import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

const store = vi.hoisted(() => ({ region: undefined as any }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: store.region }) }))

import DateTimePicker from '@/components/ui/DateTimePicker'

const open = () => fireEvent.click(screen.getAllByRole('button')[0])
const day = (n: number) => screen.getByRole('button', { name: String(n) })

describe('DateTimePicker', () => {
  it('shows the placeholder, or the formatted value, and a hidden form field when named', () => {
    const { container, rerender } = render(<DateTimePicker value="" onChange={() => {}} name="when" placeholder="Pick one" />)
    expect(screen.getByText('Pick one')).toBeInTheDocument()
    expect((container.querySelector('input[name="when"]') as HTMLInputElement).value).toBe('')
    rerender(<DateTimePicker value="2026-03-05T14:30" onChange={() => {}} name="when" />)
    expect(screen.getByText('05 Mar 2026, 14:30')).toBeInTheDocument()
    expect((container.querySelector('input[name="when"]') as HTMLInputElement).value).toBe('2026-03-05T14:30')
  })

  it('does not open when disabled', () => {
    render(<DateTimePicker value="" onChange={() => {}} disabled />)
    open()
    expect(document.querySelector('[data-datepicker-popup]')).toBeNull()
  })

  it('picks a day, then a time, and reports the combined value', () => {
    const onChange = vi.fn()
    render(<DateTimePicker value="2026-03-05T14:30" onChange={onChange} />)
    open()
    expect(screen.getByRole('button', { name: 'March 2026' })).toBeInTheDocument()
    fireEvent.click(day(18))
    expect(screen.getByText('18 Mar 2026')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '09' }))
    fireEvent.click(screen.getByRole('button', { name: ':45' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(onChange).toHaveBeenCalledWith('2026-03-18T09:45')
    expect(document.querySelector('[data-datepicker-popup]')).toBeNull()
  })

  it('takes a picked day at once, at its time of day, when the field holds a time; an empty one waits for Confirm', () => {
    const onChange = vi.fn()
    const { unmount } = render(<DateTimePicker value="2026-03-05T14:30" onChange={onChange} />)
    open()
    fireEvent.click(day(18))
    expect(onChange).toHaveBeenCalledWith('2026-03-18T14:30')
    unmount()
    onChange.mockClear()
    render(<DateTimePicker value="" onChange={onChange} />)
    open()
    fireEvent.click(screen.getAllByRole('button', { name: '18' })[0])
    expect(onChange).not.toHaveBeenCalled()
  })

  it('goes back from the time step to the days', () => {
    render(<DateTimePicker value="2026-03-05T14:30" onChange={() => {}} />)
    open()
    fireEvent.click(day(7))
    fireEvent.click(screen.getByRole('button', { name: /Back/ }))
    expect(screen.getByRole('button', { name: 'March 2026' })).toBeInTheDocument()
  })

  it('moves between months, rolling the year over', () => {
    render(<DateTimePicker value="2026-01-15T00:00" onChange={() => {}} />)
    open()
    const [prev, , next] = Array.from(document.querySelectorAll('[data-datepicker-popup] > div:first-child button')) as HTMLElement[]
    fireEvent.click(prev)
    expect(screen.getByRole('button', { name: 'December 2025' })).toBeInTheDocument()
    fireEvent.click(next)
    fireEvent.click(next)
    expect(screen.getByRole('button', { name: 'February 2026' })).toBeInTheDocument()
  })

  it('jumps through the month and year grids', () => {
    render(<DateTimePicker value="2026-03-05T14:30" onChange={() => {}} />)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'March 2026' }))
    fireEvent.click(screen.getByRole('button', { name: '2026' }))
    expect(screen.getByText('2016–2027')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '2024' }))
    fireEvent.click(screen.getByRole('button', { name: 'Nov' }))
    expect(screen.getByRole('button', { name: 'November 2024' })).toBeInTheDocument()
  })

  it("starts the week as the store's country does", () => {
    const rows = (country: string) => {
      store.region = { country }
      const { unmount } = render(<DateTimePicker value="2026-10-15T09:00" onChange={() => {}} />)
      open()
      const cells = [...document.querySelectorAll('[data-datepicker-popup] .grid-cols-7')].flatMap(row => [...row.children].map(c => c.textContent))
      unmount()
      return [cells.slice(0, 7).map(n => n!.slice(0, 2)).join(' '), cells.slice(7, 14).join(' ').trim()]
    }
    // 1 October 2026 is a Thursday.
    expect(rows('IN')).toEqual(['Su Mo Tu We Th Fr Sa', '1 2 3'])
    expect(rows('DE')).toEqual(['Mo Tu We Th Fr Sa Su', '1 2 3 4'])
    store.region = undefined
  })

  it('disables days outside min and max', () => {
    render(<DateTimePicker value="2026-03-15T00:00" onChange={() => {}} min="2026-03-10T00:00" max="2026-03-20" />)
    open()
    expect(day(9)).toBeDisabled()
    expect(day(10)).toBeEnabled()
    expect(day(20)).toBeEnabled()
    expect(day(21)).toBeDisabled()
  })

  it('limits the hours of the first and the last day too, when min and max name a time', () => {
    const onChange = vi.fn()
    const { unmount } = render(<DateTimePicker value="2026-03-20T08:30" onChange={onChange} min="2026-03-18T14:20" max="2026-03-25T16:10" />)
    open()
    expect(day(17)).toBeDisabled()
    // 08:30 is over on the 18th: the first quarter left is offered.
    fireEvent.click(day(18))
    expect(onChange).toHaveBeenLastCalledWith('2026-03-18T14:30')
    expect(screen.getByRole('button', { name: '13' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '14' })).toBeEnabled()
    expect(screen.getByRole('button', { name: ':15' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '20' }))
    expect(screen.getByRole('button', { name: ':15' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: /Back/ }))
    expect(day(26)).toBeDisabled()
    fireEvent.click(day(25))
    expect(onChange).toHaveBeenLastCalledWith('2026-03-25T16:00')
    expect(screen.getByRole('button', { name: '17' })).toBeDisabled()
    unmount()
    // No quarter of the day is left.
    render(<DateTimePicker value="2026-03-20T08:30" onChange={onChange} min="2026-03-18T23:50" />)
    open()
    expect(day(18)).toBeDisabled()
    expect(day(19)).toBeEnabled()
  })

  it('offers an empty field the time it is given', () => {
    const onChange = vi.fn()
    render(<DateTimePicker value="" onChange={onChange} defaultTime="10:00" />)
    open()
    fireEvent.click(screen.getAllByRole('button', { name: '18' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(onChange).toHaveBeenCalledWith(expect.stringMatching(/-18T10:00$/))
  })

  it('clears the value', () => {
    const onChange = vi.fn()
    render(<DateTimePicker value="2026-03-05T14:30" onChange={onChange} />)
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(onChange).toHaveBeenCalledWith('')
    expect(document.querySelector('[data-datepicker-popup]')).toBeNull()
  })

  it('has no Clear without a value, and closes on an outside click', () => {
    render(<DateTimePicker value="" onChange={() => {}} />)
    open()
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull()
    expect(document.querySelector('[data-datepicker-popup]')).toBeTruthy()
    fireEvent.pointerDown(document.body)
    expect(document.querySelector('[data-datepicker-popup]')).toBeNull()
  })

  it('treats a malformed value as empty', () => {
    render(<DateTimePicker value="garbage" onChange={() => {}} placeholder="Pick one" />)
    expect(screen.getByText('Pick one')).toBeInTheDocument()
  })
})
