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

import InputsSchemaField from '@controller/components/outreach/workflows/params/InputsSchemaField'

afterEach(cleanup)

const L = 'Inputs'
const rows = [
  { name: 'phone', type: 'phone', required: true },
  { name: 'business_name', type: 'text' },
]

describe('InputsSchemaField', () => {
  it('adds an input with the next free name', () => {
    const onPatch = vi.fn()
    render(<InputsSchemaField label={L} value={[{ name: 'input_2', type: 'text' }]} onPatch={onPatch} />)
    fireEvent.click(screen.getByText('Add input'))
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [{ name: 'input_2', type: 'text' }, { name: 'input_3', type: 'text' }] })
  })

  it('edits the name, the label and the type', () => {
    const onPatch = vi.fn()
    render(<InputsSchemaField label={L} value={rows} onPatch={onPatch} />)
    fireEvent.change(screen.getByLabelText('Inputs name 2'), { target: { value: 'shop' } })
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[0], { name: 'shop', type: 'text' }] })
    fireEvent.change(screen.getByLabelText('Inputs label 2'), { target: { value: 'Shop' } })
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[0], { name: 'business_name', type: 'text', label: 'Shop' }] })
    fireEvent.change(screen.getByLabelText('Inputs type 2'), { target: { value: 'number' } })
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[0], { name: 'business_name', type: 'number' }] })
  })

  it('sets a heading and the boxed look for the start form, and drops them when cleared', () => {
    const onPatch = vi.fn()
    const { rerender } = render(<InputsSchemaField label={L} value={rows} onPatch={onPatch} />)
    fireEvent.click(screen.getByLabelText('Inputs more options 2'))
    fireEvent.change(screen.getByLabelText('Inputs heading 2'), { target: { value: 'Makes the site better' } })
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[0], { name: 'business_name', type: 'text', group: 'Makes the site better' }] })
    fireEvent.click(screen.getByRole('switch', { name: /Show boxed in the start form/ }))
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[0], { name: 'business_name', type: 'text', highlight: true }] })
    const laid = [rows[0], { name: 'business_name', type: 'text', group: 'Better', highlight: true }]
    rerender(<InputsSchemaField label={L} value={laid} onPatch={onPatch} />)
    fireEvent.change(screen.getByLabelText('Inputs heading 2'), { target: { value: '' } })
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[0], { name: 'business_name', type: 'text', highlight: true }] })
    fireEvent.click(screen.getByRole('switch', { name: /Show boxed in the start form/ }))
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[0], { name: 'business_name', type: 'text', group: 'Better' }] })
  })

  it('toggles Required and drops the key when off', () => {
    const onPatch = vi.fn()
    render(<InputsSchemaField label={L} value={rows} onPatch={onPatch} />)
    const switches = screen.getAllByRole('switch', { name: /Required/ })
    fireEvent.click(switches[0])
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [{ name: 'phone', type: 'phone' }, rows[1]] })
    fireEvent.click(switches[1])
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[0], { name: 'business_name', type: 'text', required: true }] })
  })

  it('removes and moves inputs', () => {
    const onPatch = vi.fn()
    render(<InputsSchemaField label={L} value={rows} onPatch={onPatch} />)
    fireEvent.click(screen.getByLabelText('Remove input 1'))
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[1]] })
    fireEvent.click(screen.getByLabelText('Move input 1 down'))
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [rows[1], rows[0]] })
    expect((screen.getByLabelText('Move input 1 up') as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps select options in the More section and writes them as a list', () => {
    const onPatch = vi.fn()
    render(<InputsSchemaField label={L} value={[{ name: 'tier', type: 'select' }]} onPatch={onPatch} />)
    expect(screen.queryByLabelText('Inputs options 1')).toBeNull()
    fireEvent.click(screen.getByLabelText('Inputs more options 1'))
    fireEvent.change(screen.getByLabelText('Inputs options 1'), { target: { value: 'gold, silver' } })
    expect(onPatch).toHaveBeenLastCalledWith({ inputs: [{ name: 'tier', type: 'select', options: ['gold', 'silver'] }] })
  })

  it('offers no options for a non-select type', () => {
    render(<InputsSchemaField label={L} value={[{ name: 'a', type: 'text' }]} onPatch={() => {}} />)
    fireEvent.click(screen.getByLabelText('Inputs more options 1'))
    expect(screen.queryByLabelText('Inputs options 1')).toBeNull()
    expect(screen.getByLabelText('Inputs description 1')).toBeTruthy()
  })

  it('flags a bad or repeated name', () => {
    render(<InputsSchemaField label={L} value={[{ name: '1bad', type: 'text' }, { name: 'a', type: 'text' }, { name: 'a', type: 'text' }]} onPatch={() => {}} />)
    expect(screen.getByText('Use letters, numbers and _, starting with a letter')).toBeTruthy()
    expect(screen.getAllByText('This name is already used')).toHaveLength(2)
  })

  it('picks who the run is about, with Nobody stored as an empty subject', () => {
    const onPatch = vi.fn()
    render(<InputsSchemaField label={L} value={rows} config={{ subject: 'phone' }} onPatch={onPatch} />)
    const sel = screen.getByLabelText('Run is about (phone)') as HTMLSelectElement
    expect([...sel.options].map(o => o.textContent)).toEqual(['phone', 'Nobody (no phone)'])
    expect(sel.value).toBe('phone')
    fireEvent.change(sel, { target: { value: sel.options[1].value } })
    expect(onPatch).toHaveBeenLastCalledWith({ subject: '' })
  })

  it('suggests the inputs the graph uses and adds them', () => {
    const onPatch = vi.fn()
    const graph = { nodes: [{ id: 'a', type: 'whatsapp.text', config: { text: 'Hi {{input.shop}}' }, position: { x: 0, y: 0 } }], edges: [] }
    render(<InputsSchemaField label={L} value={[]} graph={graph as never} onPatch={onPatch} />)
    expect(screen.getByRole('status').textContent).toContain('This workflow has no declared inputs: review the suggested ones and save')
    fireEvent.click(screen.getByText('Use these'))
    const sent = onPatch.mock.calls.at(-1)![0].inputs as { name: string }[]
    expect(sent.map(i => i.name)).toContain('shop')
  })

  it('adds only the suggested inputs not declared yet', () => {
    const onPatch = vi.fn()
    const graph = { nodes: [{ id: 'a', type: 'whatsapp.text', config: { text: '{{input.shop}} {{input.city}}' }, position: { x: 0, y: 0 } }], edges: [] }
    render(<InputsSchemaField label={L} value={[{ name: 'shop', type: 'text' }]} graph={graph as never} onPatch={onPatch} />)
    expect(screen.queryByRole('status')).toBeNull()
    fireEvent.click(screen.getByText('Add inputs this workflow uses'))
    const names = (onPatch.mock.calls.at(-1)![0].inputs as { name: string }[]).map(i => i.name)
    expect(names).toEqual(['shop', 'phone', 'city'])
  })

  it('is read-only when disabled', () => {
    render(<InputsSchemaField label={L} value={rows} disabled onPatch={() => {}} />)
    expect(screen.queryByText('Add input')).toBeNull()
    expect(screen.queryByLabelText('Remove input 1')).toBeNull()
  })
})
