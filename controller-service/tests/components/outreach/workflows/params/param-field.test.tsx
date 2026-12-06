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
vi.mock('@/components/ui/Select', () => ({
  MultiSelect: ({ value, onChange, options, ...rest }: { value: string[]; onChange: (v: string[]) => void; options: { value: string; label: string }[] }) => (
    <select multiple aria-label={(rest as Record<string, string>)['aria-label']} value={value} onChange={e => onChange([...e.target.selectedOptions].map(o => o.value))}>
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import ParamField from '@controller/components/outreach/workflows/params/ParamField'
import LabelsField from '@controller/components/outreach/workflows/params/LabelsField'
import { EMPTY_OPTIONS } from '@controller/components/outreach/workflows/types'
import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'

afterEach(cleanup)

const field = (o: Partial<FieldSpec> & Pick<FieldSpec, 'kind'>): FieldSpec => ({ key: 'k', label: 'Field', ...o }) as FieldSpec
const show = (spec: FieldSpec, value: unknown, onChange = vi.fn()) => {
  render(<ParamField spec={spec} value={value} onChange={onChange} options={EMPTY_OPTIONS} />)
  return onChange
}

describe('ParamField', () => {
  it('renders a text field and writes the typed value', () => {
    const onChange = show(field({ kind: 'text' }), 'a')
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: 'b' } })
    expect(onChange).toHaveBeenLastCalledWith('b')
  })

  it('switches a text field to an expression and back', () => {
    const onChange = show(field({ kind: 'text' }), 'hi')
    fireEvent.click(screen.getByRole('button', { name: 'Expression' }))
    expect(onChange.mock.calls.at(-1)![0]).toMatch(/^\{\{=/)
  })

  it('renders a select with its options', () => {
    const onChange = show(field({ kind: 'select', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }] }), 'a')
    const sel = screen.getByLabelText('Field') as HTMLSelectElement
    expect([...sel.options].map(o => o.textContent)).toEqual(['Choose…', 'Alpha', 'Beta'])
    fireEvent.change(sel, { target: { value: 'b' } })
    expect(onChange).toHaveBeenLastCalledWith('b')
  })

  it('renders a number and a boolean', () => {
    const num = show(field({ kind: 'number' }), 2)
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: '5' } })
    expect(num).toHaveBeenLastCalledWith(5)
    cleanup()
    const flag = show(field({ kind: 'boolean' }), false)
    fireEvent.click(screen.getByRole('switch'))
    expect(flag).toHaveBeenLastCalledWith(true)
  })

  it('renders a phone field with the input placeholder', () => {
    show(field({ kind: 'phone' as FieldSpec['kind'] }), '')
    expect(screen.getByLabelText('Field').getAttribute('placeholder')).toBe('{{input.phone}}')
  })

  it('renders args with Fill from inputs when the spec asks for it', () => {
    render(<ParamField spec={field({ kind: 'args', fillFromInputs: true } as never)} value={{}} onChange={() => {}} options={EMPTY_OPTIONS} inputs={[{ name: 'shop', type: 'text' }]} />)
    expect(screen.getByText('Fill from inputs')).toBeTruthy()
  })

  it('renders the multiselect through MultiSelectField', () => {
    const onChange = show(field({ kind: 'multiselect', options: [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }] }), ['a'])
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: 'b' } })
    expect(onChange).toHaveBeenCalled()
  })

  it('shows the declared inputs of the inputs kind', () => {
    const onPatchConfig = vi.fn()
    render(<ParamField spec={field({ key: 'inputs', kind: 'inputs' } as never)} value={[]} onChange={() => {}} options={EMPTY_OPTIONS} onPatchConfig={onPatchConfig} />)
    fireEvent.click(screen.getByText('Add input'))
    expect(onPatchConfig).toHaveBeenCalledWith({ inputs: [{ name: 'input_1', type: 'text' }] })
  })
})

describe('LabelsField', () => {
  it('adds a label on Enter and removes one', () => {
    const onChange = vi.fn()
    render(<LabelsField label="Labels" value={['a']} onChange={onChange} />)
    const box = screen.getByLabelText('Add to Labels')
    fireEvent.change(box, { target: { value: 'b' } })
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b'])
    fireEvent.click(screen.getByLabelText('Remove a'))
    expect(onChange).toHaveBeenLastCalledWith([])
  })
})
