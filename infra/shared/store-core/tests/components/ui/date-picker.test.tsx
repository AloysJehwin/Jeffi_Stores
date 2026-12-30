import { describe, it, expect, vi, beforeEach } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'

const store = vi.hoisted(() => ({ region: undefined as any, locale: 'en' }))
vi.mock('@/contexts/StoreConfigContext', () => ({ useStoreConfig: () => ({ region: store.region }) }))
vi.mock('next-intl', async () => ({ ...(await import('../../helpers/next-intl')).client, useLocale: () => store.locale }))

import DatePicker from '@/components/ui/DatePicker'

const open = async () => { fireEvent.click(screen.getByRole('button', { expanded: false })); return screen.findByText('Clear') }

/** The popup's rows: the weekday names, then the days as they stand under them. */
const grid = () => {
  const seven = [...document.querySelectorAll('[data-datepicker-popup] .grid-cols-7')].flatMap(row => [...row.children].map(c => c.textContent))
  return { names: seven.slice(0, 7), firstRow: seven.slice(7, 14) }
}

describe('DatePicker', () => {
  it('marks the chosen day and picks another', async () => {
    const onChange = vi.fn()
    render(<DatePicker value="2026-10-15" onChange={onChange} clearable />)
    await open()
    expect(screen.getByRole('button', { name: '15', pressed: true })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '20' }))
    expect(onChange).toHaveBeenCalledWith('2026-10-20')
  })
  it('clears the value', async () => {
    const onChange = vi.fn()
    render(<DatePicker value="2026-10-15" onChange={onChange} clearable />)
    fireEvent.click(await open())
    expect(onChange).toHaveBeenCalledWith('')
  })
  it('respects min', async () => {
    const onChange = vi.fn()
    render(<DatePicker value="2026-10-15" onChange={onChange} min="2026-10-10" clearable />)
    await open()
    expect((screen.getByRole('button', { name: '5' }) as HTMLButtonElement).disabled).toBe(true)
  })
  it("is named by a form's label, and the date it shows describes it", () => {
    render(
      <>
        <label htmlFor="paid">Date paid</label>
        <DatePicker id="paid" value="2026-10-15" onChange={vi.fn()} aria-describedby="hint" />
        <p id="hint">The day you paid</p>
        <DatePicker value="2026-10-20" onChange={vi.fn()} />
      </>
    )
    expect(screen.getByRole('button', { name: 'Date paid', description: 'The day you paid 15 Oct 2026' })).toBeTruthy()
    // Without a label the date is its name.
    expect(screen.getByRole('button', { name: '20 Oct 2026' }).hasAttribute('aria-describedby')).toBe(false)
  })
})

// 1 October 2026 is a Thursday.
describe("DatePicker by the store's country", () => {
  beforeEach(() => {
    store.region = undefined
    store.locale = 'en'
  })
  const show = async (country?: string) => {
    store.region = country && { country }
    render(<DatePicker value="2026-10-15" onChange={vi.fn()} clearable />)
    await open()
    return grid()
  }

  it('starts on Sunday in India, in the US and where no country is known', async () => {
    for (const country of [undefined, 'IN', 'US']) {
      const { names, firstRow } = await show(country)
      expect(names.map(n => n!.slice(0, 2))).toEqual(['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'])
      expect(firstRow).toEqual(['', '', '', '', '1', '2', '3'])
      cleanup()
    }
  })

  it('starts on Monday in Germany and on Saturday in Egypt', async () => {
    const de = await show('DE')
    expect(de.names.map(n => n!.slice(0, 2))).toEqual(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'])
    expect(de.firstRow).toEqual(['', '', '', '1', '2', '3', '4'])
    cleanup()
    const eg = await show('EG')
    expect(eg.names[0]!.slice(0, 2)).toBe('Sa')
    expect(eg.firstRow).toEqual(['', '', '', '', '', '1', '2'])
  })

  it('Home and End go to the ends of the row', async () => {
    const press = (key: string) => {
      fireEvent.keyDown(document.activeElement!, { key })
      return document.activeElement!.textContent
    }
    await show('IN')
    expect([press('Home'), press('End')]).toEqual(['11', '17'])
    cleanup()
    await show('DE')
    expect([press('Home'), press('End')]).toEqual(['12', '18'])
  })

  it("says how a date is written in the reader's language where asked to", () => {
    const { rerender } = render(<DatePicker value="" onChange={vi.fn()} showFormat />)
    expect(screen.getByText('dd/mm/yyyy')).toBeTruthy()
    store.locale = 'de'
    rerender(<DatePicker value="" onChange={vi.fn()} showFormat clearable />)
    expect(screen.getByText('TT.MM.JJJJ')).toBeTruthy()
    rerender(<DatePicker value="" onChange={vi.fn()} />)
    expect(screen.getByText('Select date')).toBeTruthy()
  })
})
