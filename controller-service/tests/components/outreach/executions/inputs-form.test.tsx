import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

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
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))

const calls: { url: string; init?: RequestInit }[] = []
let answer: () => { ok: boolean; body: unknown } = () => ({ ok: true, body: { found: {}, dropped: [] } })
beforeEach(() => {
  calls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const a = answer()
      return { ok: a.ok, status: a.ok ? 200 : 500, json: async () => a.body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

import { useState } from 'react'
import InputsForm from '@controller/components/outreach/executions/InputsForm'
import type { InputRow } from '@controller/components/outreach/executions/types'
import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'

const NEED = 'Needed for the call'
const BETTER = 'Makes the site better'
const INPUTS: WorkflowInput[] = [
  { name: 'business_name', type: 'text', required: true, group: NEED },
  { name: 'phone', type: 'phone', required: true, group: NEED },
  { name: 'google_maps_url', type: 'url', label: 'Google Maps link', group: BETTER, highlight: true },
  { name: 'notes', type: 'long_text', group: BETTER },
  { name: 'city', type: 'text', group: BETTER },
  { name: 'hours', type: 'text', group: BETTER },
]

function Harness({ inputs = INPUTS, start = {} }: { inputs?: WorkflowInput[]; start?: InputRow }) {
  const [row, setRow] = useState<InputRow>(start)
  return (
    <>
      <InputsForm inputs={inputs} row={row} onChange={setRow} subject="phone" />
      <output data-testid="row">{JSON.stringify(row)}</output>
    </>
  )
}
const row = () => JSON.parse(screen.getByTestId('row').textContent || '{}')

describe('InputsForm', () => {
  it('puts the inputs under their headings, the boxed one boxed, required ones starred', () => {
    render(<Harness />)
    const headings = screen.getAllByRole('heading').map(h => h.textContent)
    expect(headings).toEqual([NEED, BETTER])
    expect(screen.getByLabelText('Google Maps link').closest('[data-highlight]')).toBeTruthy()
    expect(screen.getByLabelText('City').closest('[data-highlight]')).toBeNull()
    expect(screen.getAllByText('*')).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Testpur' } })
    expect(row()).toEqual({ city: 'Testpur' })
  })

  it('reads the notes into the empty fields only and shows what it read and left out', async () => {
    answer = () => ({ ok: true, body: { found: { city: 'Elsewhere', hours: '9 to 9' }, dropped: [{ name: 'google_maps_url', value: 'not a link' }] } })
    render(<Harness start={{ city: 'Testpur' }} />)
    const read = screen.getByRole('button', { name: /Read the notes/ }) as HTMLButtonElement
    expect(read.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'open 9 to 9' } })
    fireEvent.click(read)
    await waitFor(() => expect(row()).toEqual({ city: 'Testpur', notes: 'open 9 to 9', hours: '9 to 9' }))
    const c = calls.find(x => x.url.endsWith('/executions/read-notes'))!
    expect(c.init?.method).toBe('POST')
    expect(JSON.parse(c.init!.body as string)).toEqual({ notes: 'open 9 to 9', names: INPUTS.map(i => i.name), values: { city: 'Testpur', notes: 'open 9 to 9' } })
    const shown = screen.getByTestId('notes-read').textContent ?? ''
    expect(shown).toContain('Read from the notes')
    expect(shown).toContain('Hours: 9 to 9')
    expect(shown).not.toContain('Elsewhere')
    expect(shown).toContain('Google Maps link: not a link')
  })

  it('closes what it read with ×', async () => {
    answer = () => ({ ok: true, body: { found: { hours: '9 to 9' }, dropped: [] } })
    render(<Harness start={{ notes: 'open 9 to 9' }} />)
    fireEvent.click(screen.getByRole('button', { name: /Read the notes/ }))
    await screen.findByTestId('notes-read')
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByTestId('notes-read')).toBeNull()
    expect(row().hours).toBe('9 to 9')
  })

  it('brings the first field left out into view when the start is refused', () => {
    const seen = vi.fn()
    Element.prototype.scrollIntoView = seen
    const { rerender } = render(<InputsForm inputs={INPUTS} row={{}} onChange={() => {}} />)
    expect(seen).not.toHaveBeenCalled()
    rerender(<InputsForm inputs={INPUTS} row={{}} onChange={() => {}} issue={{ row: 0, missing: ['business_name'] }} />)
    expect(seen).toHaveBeenCalledTimes(1)
    expect((seen.mock.contexts[0] as Element).textContent).toBeTruthy()
  })

  it('says when the notes could not be read', async () => {
    answer = () => ({ ok: false, body: { error: 'down' } })
    render(<Harness start={{ notes: 'x' }} />)
    fireEvent.click(screen.getByRole('button', { name: /Read the notes/ }))
    await waitFor(() => expect(screen.getByTestId('notes-read').textContent).toContain('could not be read'))
  })

  it('no notes input, or nothing the notes can fill: no reading', () => {
    render(<Harness inputs={INPUTS.filter(i => i.name !== 'notes')} />)
    expect(screen.queryByRole('button', { name: /Read the notes/ })).toBeNull()
  })
})
