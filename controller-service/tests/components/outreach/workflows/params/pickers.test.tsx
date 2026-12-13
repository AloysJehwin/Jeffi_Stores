import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'

import DateTimeField from '@controller/components/outreach/workflows/params/DateTimeField'
import SearchPicker from '@controller/components/outreach/workflows/params/SearchPicker'
import WorkflowInputsField from '@controller/components/outreach/workflows/params/WorkflowInputsField'
import { EMPTY_OPTIONS } from '@controller/components/outreach/workflows/types'

vi.mock('@/components/ui/DateTimePicker', () => ({
  default: ({ value, onChange, placeholder, disabled }: { value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean }) => (
    <input aria-label={placeholder} disabled={disabled} value={value} onChange={e => onChange(e.target.value)} />
  ),
}))

afterEach(cleanup)

describe('DateTimeField', () => {
  it('takes a typed template, and fills the picker only for a plain date and time', () => {
    const onChange = vi.fn()
    const { rerender } = render(<DateTimeField label="When" value="{{vars.when}}" onChange={onChange} />)
    expect((screen.getByLabelText('When picker') as HTMLInputElement).value).toBe('')
    fireEvent.change(screen.getByLabelText('When'), { target: { value: '2026-12-25T10:00' } })
    expect(onChange).toHaveBeenLastCalledWith('2026-12-25T10:00')
    rerender(<DateTimeField label="When" value="2026-12-25T10:00" onChange={onChange} />)
    expect((screen.getByLabelText('When picker') as HTMLInputElement).value).toBe('2026-12-25T10:00')
  })
})

describe('SearchPicker', () => {
  const options = [
    { value: 'a1', label: 'Showcase call', hint: 'agent' },
    { value: 'b2', label: 'Order follow-up' },
  ]

  it('shows the chosen label, filters as you type and sets the picked value', () => {
    const onChange = vi.fn()
    render(<SearchPicker label="Agent" value="a1" options={options} onChange={onChange} />)
    const box = screen.getByRole('combobox', { name: 'Agent' }) as HTMLInputElement
    expect(box.value).toBe('Showcase call')
    fireEvent.focus(box)
    expect(screen.getAllByRole('option')).toHaveLength(2)
    fireEvent.change(box, { target: { value: 'order' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Order follow-up' }))
    expect(onChange).toHaveBeenCalledWith('b2')
  })

  it('says so when nothing matches, marks a value that is gone, and clears', () => {
    const onChange = vi.fn()
    render(<SearchPicker label="Agent" value="zz" options={options} onChange={onChange} clearable />)
    expect((screen.getByRole('combobox', { name: 'Agent' }) as HTMLInputElement).value).toBe('zz (not available)')
    fireEvent.focus(screen.getByRole('combobox', { name: 'Agent' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Agent' }), { target: { value: 'nope' } })
    expect(screen.getByText('Nothing matches')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear Agent' }))
    expect(onChange).toHaveBeenCalledWith('')
  })
})

describe('WorkflowInputsField', () => {
  const options = {
    ...EMPTY_OPTIONS,
    workflows: [
      { id: 'w1', name: 'Child', status: 'active', inputs: [{ name: 'business_name', type: 'text' as const, required: true, description: 'As on Google' }, { name: 'rating', type: 'number' as const }] },
      { id: 'w2', name: 'Bare', status: 'active', inputs: [] },
    ],
  }

  it('asks to pick a workflow first, and says a workflow with no inputs gets this run’s input', () => {
    const { rerender } = render(<WorkflowInputsField label="Inputs" value={{}} onChange={() => {}} options={options} workflowId="" />)
    expect(screen.getByText('Pick a workflow first.')).toBeTruthy()
    rerender(<WorkflowInputsField label="Inputs" value={{}} onChange={() => {}} options={options} workflowId="w2" />)
    expect(screen.getByText(/does not declare inputs/)).toBeTruthy()
  })

  it('has one field per declared input, marks the required ones and drops a cleared value', () => {
    const onChange = vi.fn()
    render(<WorkflowInputsField label="Inputs" value={{ rating: '{{input.rating}}' }} onChange={onChange} options={options} workflowId="w1" />)
    expect(screen.getByText('Required')).toBeTruthy()
    expect(screen.getByText('As on Google')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Inputs business_name'), { target: { value: '{{input.name}}' } })
    expect(onChange).toHaveBeenLastCalledWith({ rating: '{{input.rating}}', business_name: '{{input.name}}' })
    fireEvent.change(screen.getByLabelText('Inputs rating'), { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith({})
  })
})
