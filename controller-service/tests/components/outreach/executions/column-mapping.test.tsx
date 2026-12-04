import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-</option>
      {options.filter(o => o.value !== '').map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import ColumnMapping from '@controller/components/outreach/executions/ColumnMapping'
import { autoMap, csvToRows, normName, unmappedRequired } from '@controller/components/outreach/executions/types'
import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'

afterEach(cleanup)

const INPUTS: WorkflowInput[] = [
  { name: 'phone', type: 'phone', required: true },
  { name: 'business_name', type: 'text', required: true },
  { name: 'google_rating', type: 'number' },
]

describe('autoMap', () => {
  it('matches columns by normalised name or label, ignoring case, spaces and dashes', () => {
    expect(normName(' Business-Name ')).toBe('business_name')
    expect(autoMap(['Phone', 'Business Name', 'google-rating', 'other'], INPUTS)).toEqual({ phone: 'Phone', business_name: 'Business Name', google_rating: 'google-rating' })
  })

  it('leaves an input without a column unmapped and reports the required ones', () => {
    const map = autoMap(['Phone'], INPUTS)
    expect(map).toEqual({ phone: 'Phone' })
    expect(unmappedRequired(INPUTS, map)).toEqual(['business_name'])
  })

  it('re-keys CSV records through the mapping and skips unmapped inputs', () => {
    expect(csvToRows([{ Phone: '98', Name: 'Acme', x: 'y' }], { phone: 'Phone', business_name: 'Name', google_rating: '' })).toEqual([{ phone: '98', business_name: 'Acme' }])
  })
})

describe('ColumnMapping', () => {
  it('shows one select per input with the auto-matched column chosen', () => {
    render(<ColumnMapping inputs={INPUTS} columns={['Phone', 'Business Name']} mapping={autoMap(['Phone', 'Business Name'], INPUTS)} onChange={() => {}} />)
    expect((screen.getByLabelText('Column for Phone') as HTMLSelectElement).value).toBe('Phone')
    expect((screen.getByLabelText('Column for Business name') as HTMLSelectElement).value).toBe('Business Name')
    expect((screen.getByLabelText('Column for Google rating') as HTMLSelectElement).value).toBe('')
    expect(screen.queryByText('Required: pick a column')).toBeNull()
  })

  it('flags a required input that has no column, and reports a change', () => {
    const onChange = vi.fn()
    render(<ColumnMapping inputs={INPUTS} columns={['Phone', 'Name']} mapping={{ phone: 'Phone' }} onChange={onChange} />)
    expect(screen.getAllByText('Required: pick a column')).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('Column for Business name'), { target: { value: 'Name' } })
    expect(onChange).toHaveBeenCalledWith({ phone: 'Phone', business_name: 'Name' })
  })
})
