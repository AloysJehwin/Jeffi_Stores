import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

vi.mock('@admin/app/(admin)/admin/financial/_components/bank/BankSearch', () => ({ BankSearch: () => null }))

import { BankFilterRow, EMPTY_FILTERS, filterQuery, statesOf, statusOf } from '@admin/app/(admin)/admin/financial/_components/bank/BankFilterRow'

describe('the bank lines filter row', () => {
  it('reads Open as its three states and ticking exactly those as Open again', () => {
    expect(statesOf('all')).toEqual([])
    expect(statesOf('open')).toEqual(['unmatched', 'suggested', 'partial'])
    expect(statesOf('matched|ignored')).toEqual(['matched', 'ignored'])
    expect(statusOf([])).toBe('all')
    expect(statusOf(['partial', 'unmatched', 'suggested'])).toBe('open')
    expect(statusOf(['matched', 'ignored'])).toBe('matched|ignored')
  })

  it('applies several states and channels from the dialog and asks the list for them', () => {
    const onChange = vi.fn()
    render(<BankFilterRow value={EMPTY_FILTERS} onChange={onChange} accounts={[]} onTools={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Status' }))
    fireEvent.click(screen.getByRole('option', { name: 'Matched' }))
    fireEvent.click(screen.getByRole('option', { name: 'Ignored' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'Channel' }))
    fireEvent.click(screen.getByRole('option', { name: 'UPI' }))
    fireEvent.click(screen.getByRole('option', { name: 'NEFT' }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    const f = onChange.mock.calls.at(-1)![0]
    expect(f).toMatchObject({ status: 'matched|ignored', channel: 'upi|neft' })
    expect(new URLSearchParams(filterQuery(f, 1, 50)).get('status')).toBe('matched|ignored')
    expect(new URLSearchParams(filterQuery(f, 1, 50)).get('channel')).toBe('upi|neft')
  })
})
