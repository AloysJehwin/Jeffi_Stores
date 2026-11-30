import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const nav = vi.hoisted(() => ({ push: vi.fn<(...a: any[]) => any>() }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push }),
  useSearchParams: () => new URLSearchParams('from=2026-11-01&to=2026-11-07'),
}))

import StorePicker from '@controller/app/(controller)/controller/billing/_components/profitability/StorePicker'
import { STORE_A, STORE_B, storeOptions } from './fixtures'

const PERIOD = 'from=2026-11-01&to=2026-11-07'
const combo = () => screen.getByRole('combobox', { name: 'Store' }) as HTMLInputElement
const open = () => fireEvent.focus(combo())
const option = (name: RegExp) => screen.getAllByRole('option').find(o => name.test(o.textContent ?? '')) as HTMLElement

describe('StorePicker', () => {
  it('shows All stores when nothing is selected, without the store links', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    expect(combo().value).toBe('All stores')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.queryByRole('button', { name: /All stores/ })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Store billing' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Store details' })).toBeNull()
  })

  it('shows the store name and its clear button and links when one is selected', () => {
    render(<StorePicker stores={storeOptions} selected={storeOptions[0]} />)
    expect(combo().value).toBe('Halo Audio')
    expect(screen.getByRole('button', { name: /All stores/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Store billing' })).toHaveAttribute('href', `/billing/${STORE_A}`)
    expect(screen.getByRole('link', { name: 'Store details' })).toHaveAttribute('href', `/tenants/${STORE_A}`)
  })

  it('opens the listbox on focus with All stores first, then every store', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    open()
    expect(screen.getByRole('listbox', { name: 'Stores' })).toBeInTheDocument()
    const options = screen.getAllByRole('option')
    expect(options).toHaveLength(4)
    expect(options[0]).toHaveTextContent('All stores')
    expect(options[0]).toHaveAttribute('aria-selected', 'true')
    expect(options[1]).toHaveTextContent('Halo Audio')
    expect(options[1]).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByText('suspended')).toBeInTheDocument()
    expect(combo()).toHaveAttribute('aria-expanded', 'true')
  })

  it('marks the selected store in the list', () => {
    render(<StorePicker stores={storeOptions} selected={storeOptions[1]} />)
    open()
    expect(option(/Glass Mint/)).toHaveAttribute('aria-selected', 'true')
    expect(option(/All stores/)).toHaveAttribute('aria-selected', 'false')
  })

  it('filters by name and by slug', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    open()
    fireEvent.change(combo(), { target: { value: 'glass' } })
    expect(screen.getAllByRole('option')).toHaveLength(2)
    expect(option(/Glass Mint/)).toBeInTheDocument()
    fireEvent.change(combo(), { target: { value: 'old-' } })
    expect(screen.getAllByRole('option')).toHaveLength(2)
    expect(option(/Old Store/)).toBeInTheDocument()
  })

  it('says so when nothing matches', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    open()
    fireEvent.change(combo(), { target: { value: 'zzz' } })
    expect(screen.getByText('No store matches “zzz”')).toBeInTheDocument()
    expect(screen.getAllByRole('option')).toHaveLength(1)
  })

  it('pushes the store href with the period kept when an option is picked', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    open()
    fireEvent.mouseDown(option(/Glass Mint/))
    expect(nav.push).toHaveBeenCalledWith(`/billing/profitability?tenant=${STORE_B}&${PERIOD}`, { scroll: false })
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('pushes the all-stores href when All stores is picked', () => {
    render(<StorePicker stores={storeOptions} selected={storeOptions[0]} />)
    open()
    fireEvent.mouseDown(option(/All stores/))
    expect(nav.push).toHaveBeenCalledWith(`/billing/profitability?${PERIOD}`, { scroll: false })
  })

  it('picks with the keyboard: ArrowDown then Enter', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    open()
    fireEvent.keyDown(combo(), { key: 'ArrowDown' })
    expect(combo()).toHaveAttribute('aria-activedescendant', expect.stringMatching(/-1$/))
    fireEvent.keyDown(combo(), { key: 'Enter' })
    expect(nav.push).toHaveBeenCalledWith(`/billing/profitability?tenant=${STORE_A}&${PERIOD}`, { scroll: false })
  })

  it('moves back up with ArrowUp and picks All stores', () => {
    render(<StorePicker stores={storeOptions} selected={storeOptions[0]} />)
    open()
    fireEvent.keyDown(combo(), { key: 'ArrowDown' })
    fireEvent.keyDown(combo(), { key: 'ArrowUp' })
    fireEvent.keyDown(combo(), { key: 'Enter' })
    expect(nav.push).toHaveBeenCalledWith(`/billing/profitability?${PERIOD}`, { scroll: false })
  })

  it('opens on ArrowDown when closed', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    fireEvent.keyDown(combo(), { key: 'ArrowDown' })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })

  it('does nothing on Enter while closed', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    fireEvent.keyDown(combo(), { key: 'Enter' })
    expect(nav.push).not.toHaveBeenCalled()
  })

  it('closes on Escape without navigating', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    open()
    fireEvent.keyDown(combo(), { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(nav.push).not.toHaveBeenCalled()
  })

  it('closes when the mouse goes down outside', () => {
    render(<StorePicker stores={storeOptions} selected={null} />)
    open()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('clears the store with the All stores button', () => {
    render(<StorePicker stores={storeOptions} selected={storeOptions[0]} />)
    fireEvent.click(screen.getByRole('button', { name: /All stores/ }))
    expect(nav.push).toHaveBeenCalledWith(`/billing/profitability?${PERIOD}`, { scroll: false })
  })
})
