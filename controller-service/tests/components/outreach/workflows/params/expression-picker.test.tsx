import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import ExpressionInput from '@controller/components/outreach/workflows/ndv/ExpressionInput'

afterEach(cleanup)

const paths = [
  { label: 'Google rating', path: '{{input.google_rating}}' },
  { label: 'Business name', path: '{{input.business_name}}' },
]

describe('ExpressionInput value picker', () => {
  it('has no picker button without paths', () => {
    render(<ExpressionInput label="Text" value="" onChange={() => {}} />)
    expect(screen.queryByLabelText('Insert a value')).toBeNull()
  })

  it('inserts a {{path}} into a text field', () => {
    const onChange = vi.fn()
    render(<ExpressionInput label="Text" value="" onChange={onChange} paths={paths} />)
    fireEvent.click(screen.getByRole('button', { name: 'Insert a value' }))
    fireEvent.click(screen.getByRole('button', { name: /Google rating/ }))
    expect(onChange).toHaveBeenLastCalledWith('{{input.google_rating}}')
    expect(screen.queryByRole('listbox', { name: 'Insert a value' })).toBeNull()
  })

  it('inserts the path as $input.x in expression mode', () => {
    const onChange = vi.fn()
    render(<ExpressionInput label="Text" value="{{= 1 }}" onChange={onChange} paths={paths} />)
    fireEvent.click(screen.getByRole('button', { name: 'Insert a value' }))
    fireEvent.click(screen.getByRole('button', { name: /Business name/ }))
    expect(onChange.mock.calls.at(-1)![0]).toContain('$input.business_name')
  })

  it('switches a field with its own control to an expression', () => {
    const onChange = vi.fn()
    render(
      <ExpressionInput label="Count" value={3} onChange={onChange} paths={paths}>
        <input aria-label="own control" />
      </ExpressionInput>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Insert a value' }))
    fireEvent.click(screen.getByRole('button', { name: /Google rating/ }))
    expect(onChange).toHaveBeenLastCalledWith('{{= $input.google_rating }}')
  })
})
