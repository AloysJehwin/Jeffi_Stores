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

import ConditionsField, { toConditionRows } from '@controller/components/outreach/workflows/fields/ConditionsField'
import ParamField from '@controller/components/outreach/workflows/params/ParamField'
import { EMPTY_OPTIONS } from '@controller/components/outreach/workflows/types'
import { nodeSpec, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'

afterEach(cleanup)

describe('ConditionsField', () => {
  it('reads anything but a list of rows as no rows', () => {
    expect(toConditionRows(undefined)).toEqual([])
    expect(toConditionRows('x')).toEqual([])
    expect(toConditionRows([{ field: 'total', op: 'gt', value: 500 }, { field: 'a', op: 'nope' }, null])).toEqual([
      { field: 'total', op: 'gt', value: '500' },
      { field: 'a', op: 'equals', value: '' },
    ])
  })

  it('adds a row, edits it and removes it', () => {
    const onChange = vi.fn()
    const { rerender } = render(<ConditionsField label="Conditions" value={[]} onChange={onChange} />)
    fireEvent.click(screen.getByText('Add condition'))
    expect(onChange).toHaveBeenLastCalledWith([{ field: '', op: 'equals', value: '' }])

    rerender(<ConditionsField label="Conditions" value={[{ field: '', op: 'equals', value: '' }]} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Conditions field 1'), { target: { value: 'total' } })
    expect(onChange).toHaveBeenLastCalledWith([{ field: 'total', op: 'equals', value: '' }])
    fireEvent.change(screen.getByLabelText('Conditions operator 1'), { target: { value: 'gt' } })
    expect(onChange).toHaveBeenLastCalledWith([{ field: '', op: 'gt', value: '' }])
    fireEvent.change(screen.getByLabelText('Conditions value 1'), { target: { value: '500' } })
    expect(onChange).toHaveBeenLastCalledWith([{ field: '', op: 'equals', value: '500' }])

    fireEvent.click(screen.getByLabelText('Remove condition'))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  it('hides the value for an operator that takes none, and is read-only when disabled', () => {
    const { rerender } = render(<ConditionsField label="C" value={[{ field: 'a', op: 'exists', value: '' }]} onChange={() => {}} />)
    expect(screen.queryByLabelText('C value 1')).toBeNull()
    rerender(<ConditionsField label="C" value={[{ field: 'a', op: 'equals', value: 'x' }]} onChange={() => {}} disabled />)
    expect(screen.queryByText('Add condition')).toBeNull()
    expect(screen.queryByLabelText('Remove condition')).toBeNull()
    expect((screen.getByLabelText('C field 1') as HTMLInputElement).disabled).toBe(true)
  })

  it('is what the inspector renders for a conditions field', () => {
    const spec = nodeSpec('list.filter')!.fields.find(f => f.key === 'conditions') as FieldSpec
    render(<ParamField spec={spec} value={[{ field: 'total', op: 'gt', value: '500' }]} onChange={() => {}} options={EMPTY_OPTIONS} />)
    expect((screen.getByLabelText('Conditions field 1') as HTMLInputElement).value).toBe('total')
  })
})
