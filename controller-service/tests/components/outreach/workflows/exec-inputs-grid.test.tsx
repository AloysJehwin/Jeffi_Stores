import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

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
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@xyflow/react', () => ({
  ReactFlow: () => null, ReactFlowProvider: ({ children }: { children?: unknown }) => children, Background: () => null, Handle: () => null, Position: { Left: 'left', Right: 'right' },
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))

const calls: { url: string; init?: RequestInit }[] = []
let routes: Record<string, (init?: RequestInit) => unknown> = {}

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const key = Object.keys(routes).find(k => `${init?.method ?? 'GET'} ${url}`.startsWith(k))
      const body = key ? routes[key](init) : { error: 'no route' }
      return { ok: !(body && typeof body === 'object' && 'error' in (body as object)), json: async () => body } as Response
    }),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const body = (method: string) => JSON.parse([...calls].reverse().find(c => c.init?.method === method)!.init!.body as string)

const API = '/api/admin/ecom/outreach'
const INPUTS: WorkflowInput[] = [
  { name: 'phone', type: 'phone', required: true },
  { name: 'business_name', type: 'text', required: true },
  { name: 'google_rating', type: 'number' },
]

import { useState } from 'react'
import InputsGrid from '@controller/components/outreach/executions/InputsGrid'
import { cleanRow, csvToRows, filledRows, missingIn, parseCsv, type InputRow, type RowIssue } from '@controller/components/outreach/executions/types'
import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'

function Harness({ max, issues }: { max?: number; issues?: RowIssue[] }) {
  const [rows, setRows] = useState<InputRow[]>([{}])
  return <InputsGrid inputs={INPUTS} rows={rows} onChange={setRows} maxRows={max} issues={issues} />
}

describe('InputsGrid', () => {
  it('adds and removes rows, one typed column per input, and honours the cap', () => {
    render(<Harness max={2} />)
    expect(screen.getAllByText('*')).toHaveLength(2)
    expect((screen.getByLabelText('Google rating row 1') as HTMLInputElement).type).toBe('number')
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }))
    expect((screen.getByRole('button', { name: 'Add row' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Business name row 2'), { target: { value: 'Acme' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove row 1' }))
    expect((screen.getByLabelText('Business name row 1') as HTMLInputElement).value).toBe('Acme')
  })

  it('keeps a typed number as a number in the row', () => {
    const onChange = vi.fn()
    render(<InputsGrid inputs={INPUTS} rows={[{}]} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Google rating row 1'), { target: { value: '4.5' } })
    expect(onChange).toHaveBeenCalledWith([{ google_rating: 4.5 }])
  })

  it('shows per-field problems under their field and row errors under the table', () => {
    render(<Harness issues={[{ row: 0, missing: ['business_name'], problems: [{ field: 'phone', message: 'not a valid Indian mobile number' }], error: 'Not a test number' }]} />)
    expect(screen.getByText('not a valid Indian mobile number')).toBeTruthy()
    expect(screen.getByText('is required')).toBeTruthy()
    expect(screen.getByText('Row 1: Not a test number (missing Business name)')).toBeTruthy()
  })
})

describe('execution input helpers', () => {
  it('parses quoted CSV with CRLF', () => {
    const { headers, records } = parseCsv('\uFEFFPhone,"Business Name",extra\r\n+91 1,"Acme, Inc",x\r\n+91 2,"Say ""hi""",y\r\n')
    expect(headers).toEqual(['Phone', 'Business Name', 'extra'])
    expect(records[0]['Business Name']).toBe('Acme, Inc')
    expect(records[1]['Business Name']).toBe('Say "hi"')
    expect(csvToRows(records, { phone: 'Phone', business_name: 'Business Name' })[0]).toEqual({ phone: '+91 1', business_name: 'Acme, Inc' })
  })

  it('finds missing required inputs and ignores untouched rows', () => {
    expect(missingIn(INPUTS, { phone: '+91' })).toEqual(['business_name'])
    expect(missingIn([{ name: 'vip', type: 'boolean', required: true }], {})).toEqual([])
    expect(filledRows([{}, { phone: ' ' }, { vip: false }, { phone: '1' }])).toEqual([{ phone: '1' }])
    expect(cleanRow({ phone: '1', city: ' ', n: 0, ok: false })).toEqual({ phone: '1', n: 0, ok: false })
  })
})
