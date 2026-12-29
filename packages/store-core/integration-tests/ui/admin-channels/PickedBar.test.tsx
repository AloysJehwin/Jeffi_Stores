import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import PickedBar from '@/components/admin/channels/PickedBar'

const onAll = vi.fn()
const onClear = vi.fn()
const bar = (more: object) => (
  <PickedBar all={false} number={3} total={1240} onAll={onAll} onClear={onClear} {...more}>
    <button type="button">Do it</button>
  </PickedBar>
)

describe('the bar over a list with ticked products', () => {
  it('counts them and offers everything the filters match', () => {
    const { rerender } = render(bar({}))
    expect(screen.getByText('3 selected')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Do it' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Select all 1,240 that match the filters' }))
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect([onAll.mock.calls.length, onClear.mock.calls.length]).toEqual([1, 1])

    rerender(bar({ all: true, number: 1240 }))
    expect(screen.getByText('All 1,240 that match the filters are selected')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Select all/ })).toBeNull()
    // Nothing more to select, and nothing to press while it works.
    rerender(bar({ number: 1240 }))
    expect(screen.queryByRole('button', { name: /^Select all/ })).toBeNull()
    rerender(bar({ busy: true }))
    expect(screen.getByRole('button', { name: 'Clear selection' })).toBeDisabled()
  })

  it('takes its own words for "all that match", for a list searched rather than filtered', () => {
    const words = { matching: 'Select all 1,240 on the list', all: 'All 1,240 on the list are selected' }
    const { rerender } = render(bar({ words }))
    fireEvent.click(screen.getByRole('button', { name: 'Select all 1,240 on the list' }))
    expect(onAll).toHaveBeenCalled()
    rerender(bar({ all: true, number: 1240, words }))
    expect(screen.getByText('All 1,240 on the list are selected')).toBeInTheDocument()
    expect(screen.queryByText(/match the filters/)).toBeNull()
  })
})
