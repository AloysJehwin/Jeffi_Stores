import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">-</option>
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

import CollectionField, { type RenderChild } from '@controller/components/outreach/workflows/params/CollectionField'
import FixedCollectionField from '@controller/components/outreach/workflows/params/FixedCollectionField'
import JsonField from '@controller/components/outreach/workflows/params/JsonField'
import LoadedSelect from '@controller/components/outreach/workflows/params/LoadedSelect'
import OutputFieldsField from '@controller/components/outreach/workflows/params/OutputFieldsField'
import ParamsField from '@controller/components/outreach/workflows/params/ParamsField'
import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const spec = (o: Partial<FieldSpec>): FieldSpec => ({ key: 'k', label: 'Field', kind: 'text', ...o }) as FieldSpec
// A child drawn as a plain text box labelled with its field.
const renderChild: RenderChild = (f, v, onChange) => (
  <input aria-label={f.label} value={typeof v === 'string' ? v : ''} onChange={e => onChange(e.target.value)} />
)

const stubFetch = (body: unknown, ok = true) => {
  const fn = vi.fn(async () => ({ ok, json: async () => body }))
  vi.stubGlobal('fetch', fn)
  return fn
}
const urlOf = (fn: ReturnType<typeof stubFetch>, i = 0) => (fn.mock.calls[i] as unknown as [string])[0]

describe('CollectionField', () => {
  const fields = [spec({ key: 'a', label: 'Alpha' }), spec({ key: 'b', label: 'Beta' })]

  it('shows set options as rows and writes an edit into the object', () => {
    const onChange = vi.fn()
    render(<CollectionField spec={spec({ kind: 'collection', fields })} value={{ a: 'x' }} onChange={onChange} renderChild={renderChild} />)
    expect((screen.getByLabelText('Alpha') as HTMLInputElement).value).toBe('x')
    expect(screen.queryByLabelText('Beta')).toBeNull()
    fireEvent.change(screen.getByLabelText('Alpha'), { target: { value: 'y' } })
    expect(onChange).toHaveBeenLastCalledWith({ a: 'y' })
  })

  it('adds an absent option with its empty value and removes one', () => {
    const onChange = vi.fn()
    render(<CollectionField spec={spec({ kind: 'collection', fields })} value={{ a: 'x' }} onChange={onChange} renderChild={renderChild} />)
    fireEvent.change(screen.getByLabelText('Add option'), { target: { value: 'b' } })
    expect(onChange).toHaveBeenLastCalledWith({ a: 'x', b: '' })
    fireEvent.click(screen.getByLabelText('Remove Alpha'))
    expect(onChange).toHaveBeenLastCalledWith({})
  })

  it('says nothing is set when empty, and offers no edits when disabled', () => {
    render(<CollectionField spec={spec({ kind: 'collection', fields })} value={undefined} onChange={vi.fn()} disabled renderChild={renderChild} />)
    expect(screen.getByText('No options set. Add one below.')).toBeTruthy()
    expect(screen.queryByLabelText('Add option')).toBeNull()
  })
})

describe('FixedCollectionField', () => {
  const fields = [spec({ key: 'name', label: 'Name' }), spec({ key: 'note', label: 'Note', default: 'n/a' })]
  const fixed = spec({ kind: 'fixed_collection', label: 'Items', fields })

  it('renders a row per object with its fields and edits only that row', () => {
    const onChange = vi.fn()
    render(<FixedCollectionField spec={fixed} value={[{ name: 'a', note: '1' }, { name: 'b', note: '2' }]} onChange={onChange} renderChild={renderChild} />)
    expect(screen.getByText('Items 1')).toBeTruthy()
    expect(screen.getByText('Items 2')).toBeTruthy()
    fireEvent.change(screen.getAllByLabelText('Name')[1], { target: { value: 'z' } })
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'a', note: '1' }, { name: 'z', note: '2' }])
  })

  it('adds a row seeded with defaults and removes a row', () => {
    const onChange = vi.fn()
    render(<FixedCollectionField spec={fixed} value={[{ name: 'a', note: '1' }, { name: 'b', note: '2' }]} onChange={onChange} renderChild={renderChild} />)
    fireEvent.click(screen.getByText('Add row'))
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'a', note: '1' }, { name: 'b', note: '2' }, { name: '', note: 'n/a' }])
    fireEvent.click(screen.getAllByLabelText('Remove row')[0])
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'b', note: '2' }])
  })

  it('treats a non-array value as no rows', () => {
    render(<FixedCollectionField spec={fixed} value="oops" onChange={vi.fn()} renderChild={renderChild} />)
    expect(screen.queryByText('Items 1')).toBeNull()
  })
})

describe('JsonField', () => {
  it('prints an object value as JSON', () => {
    render(<JsonField label="Payload" value={{ a: 1 }} onChange={vi.fn()} />)
    expect((screen.getByLabelText('Payload') as HTMLTextAreaElement).value).toBe(JSON.stringify({ a: 1 }, null, 2))
  })

  it('writes the parsed object or list once the text is valid JSON', () => {
    const onChange = vi.fn()
    render(<JsonField label="Payload" value="" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Payload'), { target: { value: '{"a":1}' } })
    expect(onChange).toHaveBeenLastCalledWith({ a: 1 })
    fireEvent.change(screen.getByLabelText('Payload'), { target: { value: '[1,2]' } })
    expect(onChange).toHaveBeenLastCalledWith([1, 2])
  })

  it('shows an error and does not call onChange for invalid JSON or a bare scalar', () => {
    const onChange = vi.fn()
    render(<JsonField label="Payload" value="" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Payload'), { target: { value: '{bad' } })
    expect(screen.getByRole('alert').textContent).toBe('Not valid JSON: use an object or a list.')
    fireEvent.change(screen.getByLabelText('Payload'), { target: { value: '42' } })
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Payload'), { target: { value: '{}' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(onChange).toHaveBeenLastCalledWith({})
  })

  it('clears the value when the text is emptied', () => {
    const onChange = vi.fn()
    render(<JsonField label="Payload" value={{ a: 1 }} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Payload'), { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith('')
  })
})

describe('LoadedSelect', () => {
  const rows = { options: [{ value: 'a1', label: 'Alpha' }, { value: 'b2', label: 'Beta', hint: 'second' }] }

  it('fetches the named options, lists them and writes the pick', async () => {
    const fetchFn = stubFetch(rows)
    const onChange = vi.fn()
    render(<LoadedSelect spec={spec({ kind: 'select', label: 'Agent', loadOptions: 'agents-pick' })} value="" onChange={onChange} />)
    await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1))
    expect(urlOf(fetchFn)).toBe('/api/admin/ecom/outreach/workflows/options?load=agents-pick')
    const box = screen.getByRole('combobox', { name: 'Agent' })
    await waitFor(() => expect((box as HTMLInputElement).placeholder).toBe('Choose…'))
    fireEvent.focus(box)
    expect(screen.getAllByRole('option')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: /^Beta/ }))
    expect(onChange).toHaveBeenCalledWith('b2')
  })

  it('shows the saved choice by its label once loaded', async () => {
    stubFetch(rows)
    render(<LoadedSelect spec={spec({ kind: 'select', label: 'Agent', loadOptions: 'agents-saved' })} value="a1" onChange={vi.fn()} />)
    await waitFor(() => expect((screen.getByRole('combobox', { name: 'Agent' }) as HTMLInputElement).value).toBe('Alpha'))
  })

  it('waits for its dependsOn value, then asks, and asks again when it changes', async () => {
    const fetchFn = stubFetch(rows)
    const s = spec({ kind: 'select', label: 'Template', loadOptions: 'templates-dep', dependsOn: ['channel'] })
    const { rerender } = render(<LoadedSelect spec={s} value="" onChange={vi.fn()} config={{ channel: '' }} />)
    const box = screen.getByRole('combobox', { name: 'Template' }) as HTMLInputElement
    expect(box.disabled).toBe(true)
    expect(box.placeholder).toBe('Choose the field above first.')
    expect(fetchFn).not.toHaveBeenCalled()
    rerender(<LoadedSelect spec={s} value="" onChange={vi.fn()} config={{ channel: 'wa' }} />)
    await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(1))
    expect(urlOf(fetchFn, 0)).toBe('/api/admin/ecom/outreach/workflows/options?load=templates-dep&channel=wa')
    rerender(<LoadedSelect spec={s} value="" onChange={vi.fn()} config={{ channel: 'sms' }} />)
    await waitFor(() => expect(fetchFn).toHaveBeenCalledTimes(2))
    expect(urlOf(fetchFn, 1)).toContain('channel=sms')
  })

  it('reports a failed load', async () => {
    stubFetch({}, false)
    render(<LoadedSelect spec={spec({ kind: 'select', label: 'Agent', loadOptions: 'agents-fail' })} value="" onChange={vi.fn()} />)
    expect((await screen.findByRole('alert')).textContent).toBe('Could not load the choices. Fill in the rows by hand.')
  })
})

describe('OutputFieldsField', () => {
  const rows = [{ name: 'mood', type: 'string', description: 'How they feel', values: ['good', 'bad'] }]

  it('renders a row with its name, description and allowed values', () => {
    render(<OutputFieldsField label="Out" value={rows} onChange={vi.fn()} />)
    expect((screen.getByLabelText('Out 1 name') as HTMLInputElement).value).toBe('mood')
    expect((screen.getByLabelText('Out 1 description') as HTMLInputElement).value).toBe('How they feel')
    expect((screen.getByLabelText('Out 1 allowed values') as HTMLInputElement).value).toBe('good, bad')
  })

  it('writes edits to name and allowed values', () => {
    const onChange = vi.fn()
    render(<OutputFieldsField label="Out" value={rows} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Out 1 name'), { target: { value: 'tone' } })
    expect(onChange).toHaveBeenLastCalledWith([{ ...rows[0], name: 'tone' }])
    fireEvent.change(screen.getByLabelText('Out 1 allowed values'), { target: { value: 'a, b,, c' } })
    expect(onChange).toHaveBeenLastCalledWith([{ ...rows[0], values: ['a', 'b', 'c'] }])
  })

  it('drops the allowed values when the type leaves string', () => {
    const onChange = vi.fn()
    render(<OutputFieldsField label="Out" value={rows} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Out 1 type'), { target: { value: 'number' } })
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'mood', type: 'number', description: 'How they feel', values: [] }])
  })

  it('hides allowed values for a non-string row, normalises odd input, adds and removes rows', () => {
    const onChange = vi.fn()
    render(<OutputFieldsField label="Out" value={[{ name: 'n', type: 'number' }, { name: 'x', type: 'bogus', values: [1, 'ok'] }, 'junk']} onChange={onChange} />)
    expect(screen.queryByLabelText('Out 1 allowed values')).toBeNull()
    expect((screen.getByLabelText('Out 2 type') as HTMLSelectElement).value).toBe('string')
    expect((screen.getByLabelText('Out 2 allowed values') as HTMLInputElement).value).toBe('ok')
    fireEvent.click(screen.getByText('Add row'))
    expect(onChange).toHaveBeenLastCalledWith([
      { name: 'n', type: 'number', description: '', values: [] },
      { name: 'x', type: 'string', description: '', values: ['ok'] },
      { name: '', type: 'string', description: '', values: [] },
    ])
    fireEvent.click(screen.getAllByLabelText('Remove row')[0])
    expect(onChange).toHaveBeenLastCalledWith([{ name: 'x', type: 'string', description: '', values: ['ok'] }])
  })
})

describe('OutputFieldsField: ready-made flags', () => {
  it('offers the flags not yet in the rows and adds one whole, leaving the other rows as saved', () => {
    const onChange = vi.fn()
    const saved = [{ name: 'callbackAt', type: 'date', description: 'When' }, { name: 'mood', type: 'string', description: '', values: ['a'] }]
    render(<OutputFieldsField label="Out" value={saved} onChange={onChange} />)
    expect(screen.queryByRole('button', { name: 'Add the flag Mood' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add the flag Interest' }))
    const next = onChange.mock.calls[0][0]
    expect(next.slice(0, 2)).toEqual(saved)
    expect(next[2]).toMatchObject({ name: 'interest', type: 'string', values: ['interested', 'partially_interested', 'not_interested', 'unclear'] })
  })
})

describe('ParamsField', () => {
  const rows = { options: [{ value: 'body', label: 'Body', type: 'text', description: 'Main text' }, { value: 'header', label: 'Header' }] }
  const params = (o: Partial<FieldSpec> = {}) => spec({ kind: 'params', label: 'Params', loadOptions: 'tpl-params', dependsOn: ['template'], ...o })

  it('waits until the template is chosen', () => {
    const fetchFn = stubFetch(rows)
    render(<ParamsField spec={params()} value={{}} onChange={vi.fn()} config={{ template: '' }} renderChild={renderChild} />)
    expect(screen.getByTestId('params-waiting').textContent).toBe('Choose the field above first.')
    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('draws a row per loaded parameter and writes a typed value, keeping the others', async () => {
    const fetchFn = stubFetch(rows)
    const onChange = vi.fn()
    render(<ParamsField spec={params()} value={{ header: 'H' }} onChange={onChange} config={{ template: 't1' }} renderChild={renderChild} />)
    expect(await screen.findByTestId('params-field')).toBeTruthy()
    expect(urlOf(fetchFn)).toBe('/api/admin/ecom/outreach/workflows/options?load=tpl-params&template=t1')
    expect(screen.getByText('Main text')).toBeTruthy()
    expect((screen.getByLabelText('Header') as HTMLInputElement).value).toBe('H')
    fireEvent.change(screen.getByLabelText('Body'), { target: { value: 'hi' } })
    expect(onChange).toHaveBeenLastCalledWith({ body: 'hi', header: 'H' })
  })

  it('omits a parameter whose value is cleared', async () => {
    stubFetch(rows)
    const onChange = vi.fn()
    render(<ParamsField spec={params({ dependsOn: ['template'], loadOptions: 'tpl-params-clear' })} value={{ body: 'a', header: 'H' }} onChange={onChange} config={{ template: 't2' }} renderChild={renderChild} />)
    fireEvent.change(await screen.findByLabelText('Body'), { target: { value: '' } })
    expect(onChange).toHaveBeenLastCalledWith({ header: 'H' })
  })

  it('says so when the template has no parameters', async () => {
    stubFetch({ options: [] })
    render(<ParamsField spec={params({ loadOptions: 'tpl-params-none' })} value={{}} onChange={vi.fn()} config={{ template: 't3' }} renderChild={renderChild} />)
    expect(await screen.findByText('Nothing to fill in here.')).toBeTruthy()
  })

  it('falls back to hand-typed rows when the load fails', async () => {
    stubFetch({}, false)
    render(<ParamsField spec={params({ loadOptions: 'tpl-params-fail' })} value={{}} onChange={vi.fn()} config={{ template: 't4' }} renderChild={renderChild} />)
    expect((await screen.findByRole('alert')).textContent).toContain('Could not load the choices')
    expect(screen.getByText('Add row')).toBeTruthy()
  })

  it('is a plain name/value editor when the spec loads nothing', () => {
    const onChange = vi.fn()
    render(<ParamsField spec={spec({ kind: 'params', label: 'Params' })} value={{}} onChange={onChange} renderChild={renderChild} />)
    fireEvent.click(screen.getByText('Add row'))
    fireEvent.change(screen.getByLabelText('Params name 1'), { target: { value: 'city' } })
    expect(onChange).toHaveBeenLastCalledWith({ city: '' })
  })
})
