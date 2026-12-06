import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import ArgsField from '@controller/components/outreach/workflows/params/ArgsField'

afterEach(cleanup)

describe('ArgsField', () => {
  it('adds, edits and removes a row', () => {
    const onChange = vi.fn()
    render(<ArgsField label="Args" value={{}} onChange={onChange} />)
    fireEvent.click(screen.getByText('Add row'))
    fireEvent.change(screen.getByLabelText('Args name 1'), { target: { value: 'city' } })
    fireEvent.change(screen.getByLabelText('Args value 1'), { target: { value: '{{input.city}}' } })
    expect(onChange).toHaveBeenLastCalledWith({ city: '{{input.city}}' })
    fireEvent.click(screen.getByLabelText('Remove row'))
    expect(onChange).toHaveBeenLastCalledWith({})
  })

  it('shows the help while empty', () => {
    render(<ArgsField label="Args" value={{}} onChange={() => {}} help="Sent to the callee." />)
    expect(screen.getByTestId('args-empty').textContent).toBe('Sent to the callee.')
  })

  it('fills a row per declared input that is not there yet', () => {
    const onChange = vi.fn()
    render(<ArgsField label="Args" value={{ shop: 'x' }} onChange={onChange} fillFromInputs inputs={[{ name: 'shop', type: 'text' }, { name: 'phone', type: 'phone' }]} />)
    fireEvent.click(screen.getByText('Fill from inputs'))
    expect(onChange).toHaveBeenLastCalledWith({ shop: 'x', phone: '{{input.phone}}' })
  })

  it('hides Fill from inputs when nothing is missing or it is not asked for', () => {
    const { rerender } = render(<ArgsField label="Args" value={{ shop: 'x' }} onChange={() => {}} fillFromInputs inputs={[{ name: 'shop', type: 'text' }]} />)
    expect(screen.queryByText('Fill from inputs')).toBeNull()
    rerender(<ArgsField label="Args" value={{}} onChange={() => {}} inputs={[{ name: 'shop', type: 'text' }]} />)
    expect(screen.queryByText('Fill from inputs')).toBeNull()
  })
})
