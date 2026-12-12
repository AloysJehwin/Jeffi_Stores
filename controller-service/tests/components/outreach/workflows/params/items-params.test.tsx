import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import AssignmentsField from '@controller/components/outreach/workflows/params/AssignmentsField'
import CodeField from '@controller/components/outreach/workflows/params/CodeField'
import ColorField from '@controller/components/outreach/workflows/params/ColorField'
import FilterField from '@controller/components/outreach/workflows/params/FilterField'
import NoticeField from '@controller/components/outreach/workflows/params/NoticeField'

afterEach(cleanup)

describe('AssignmentsField', () => {
  const value = { assignments: [{ id: 'a1', name: 'city', value: 'Pune', type: 'string' }] }

  it('shows a row per assignment and writes a renamed field back', () => {
    const onChange = vi.fn()
    render(<AssignmentsField label="Fields" value={value} onChange={onChange} />)
    const name = screen.getByLabelText('Fields: Name') as HTMLInputElement
    expect(name.value).toBe('city')
    fireEvent.change(name, { target: { value: 'town' } })
    expect(onChange).toHaveBeenCalledWith({ assignments: [{ id: 'a1', name: 'town', value: 'Pune', type: 'string' }] })
  })

  it('adds and removes rows', () => {
    const onChange = vi.fn()
    render(<AssignmentsField label="Fields" value={value} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /Add field/ }))
    expect(onChange.mock.calls[0][0].assignments).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Remove field' }))
    expect(onChange).toHaveBeenLastCalledWith({ assignments: [] })
  })

  it('shows the drop hint when empty and no add button when disabled', () => {
    render(<AssignmentsField label="Fields" value={undefined} onChange={() => {}} disabled />)
    expect(screen.getByText('Drop a field here')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Add field/ })).toBeNull()
  })
})

describe('CodeField', () => {
  it('shows a line number per row and reports edits', () => {
    const onChange = vi.fn()
    const { container } = render(<CodeField spec={{ language: 'json', rows: 4 }} label="Code" value={'a\nb'} onChange={onChange} />)
    expect(screen.getByTestId('code-field').getAttribute('data-language')).toBe('json')
    expect(container.querySelectorAll('[aria-hidden] > div')).toHaveLength(4)
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: 'c' } })
    expect(onChange).toHaveBeenCalledWith('c')
  })

  it('inserts two spaces on Tab and ignores it when disabled', () => {
    const onChange = vi.fn()
    const { rerender } = render(<CodeField spec={{}} label="Code" value="x" onChange={onChange} />)
    fireEvent.keyDown(screen.getByLabelText('Code'), { key: 'Tab' })
    expect(onChange).toHaveBeenCalledWith(expect.stringContaining('  '))
    onChange.mockClear()
    rerender(<CodeField spec={{}} label="Code" value="x" onChange={onChange} disabled />)
    fireEvent.keyDown(screen.getByLabelText('Code'), { key: 'Tab' })
    expect(onChange).not.toHaveBeenCalled()
  })
})

describe('ColorField', () => {
  it('shows the hex text and reports a typed colour', () => {
    const onChange = vi.fn()
    render(<ColorField label="Colour" value="#ff8800" onChange={onChange} />)
    expect((screen.getByLabelText('Colour hex') as HTMLInputElement).value).toBe('#ff8800')
    fireEvent.change(screen.getByLabelText('Colour hex'), { target: { value: '#00ff00' } })
    expect(onChange).toHaveBeenCalledWith('#00ff00')
  })

  it('keeps the alpha part when the picker changes an 8-digit colour', () => {
    const onChange = vi.fn()
    render(<ColorField label="Colour" value="#ff880080" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Colour', { selector: 'input[type="color"]' }), { target: { value: '#112233' } })
    expect(onChange).toHaveBeenCalledWith('#11223380')
  })
})

describe('FilterField', () => {
  const value = {
    combinator: 'and',
    conditions: [
      { id: 'c1', leftValue: '{{ $json.age }}', rightValue: '18', operator: { type: 'string', operation: 'equals' } },
      { id: 'c2', leftValue: 'x', rightValue: 'y', operator: { type: 'string', operation: 'equals' } },
    ],
  }

  it('shows each condition and the combinator between them', () => {
    render(<FilterField label="If" value={value} onChange={() => {}} />)
    expect(screen.getAllByLabelText('If: Choose operator')).toHaveLength(2)
    expect(screen.getAllByText('AND').some(e => e.tagName === 'P')).toBe(true)
  })

  it('switches the combinator to OR', () => {
    const onChange = vi.fn()
    render(<FilterField label="If" value={value} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'OR' }))
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ combinator: 'or' }))
  })

  it('adds a condition and removes one', () => {
    const onChange = vi.fn()
    render(<FilterField label="If" value={value} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: /Add condition/ }))
    expect(onChange.mock.calls[0][0].conditions).toHaveLength(3)
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove condition' })[0])
    expect(onChange.mock.calls[1][0].conditions.map((c: { id: string }) => c.id)).toEqual(['c2'])
  })
})

describe('NoticeField', () => {
  it('shows its text as a note', () => {
    render(<NoticeField text="Heads up" />)
    expect(screen.getByRole('note').textContent).toBe('Heads up')
  })
})
