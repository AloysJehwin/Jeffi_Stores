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
const FIELDS = [
  { path: 'phone', label: 'Phone', required: true, source: 'contact' },
  { path: 'business_name', label: 'Business name', required: true, source: 'contact' },
]

import InputsGrid from '@controller/components/outreach/executions/InputsGrid'
import { csvToRows, filledRows, mapHeaders, missingIn, parseCsv } from '@controller/components/outreach/executions/types'
import { useState } from 'react'

function Harness({ max, issues }: { max?: number; issues?: { row: number; missing: string[] }[] }) {
  const [rows, setRows] = useState<Record<string, string>[]>([{}])
  return <InputsGrid fields={FIELDS} rows={rows} onChange={setRows} maxRows={max} issues={issues} />
}

describe('InputsGrid', () => {
  it('adds and removes rows, one column per field, and honours the cap', () => {
    render(<Harness max={2} />)
    expect(screen.getAllByText('Required')).toHaveLength(2)
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }))
    expect((screen.getByRole('button', { name: 'Add row' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Business name row 2'), { target: { value: 'Acme' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove row 1' }))
    expect((screen.getByLabelText('Business name row 1') as HTMLInputElement).value).toBe('Acme')
  })

  it('shows the server issues under the grid by field label', () => {
    render(<Harness issues={[{ row: 0, missing: ['phone', 'business_name'] }]} />)
    expect(screen.getByText('Row 1 is missing Phone, Business name')).toBeTruthy()
  })
})

describe('execution input helpers', () => {
  it('parses quoted CSV with CRLF and maps headers to fields by name', () => {
    const { headers, records } = parseCsv('﻿Phone,"Business Name",extra\r\n+91 1,"Acme, Inc",x\r\n+91 2,"Say ""hi""",y\r\n')
    expect(headers).toEqual(['Phone', 'Business Name', 'extra'])
    expect(records[0]['Business Name']).toBe('Acme, Inc')
    expect(records[1]['Business Name']).toBe('Say "hi"')
    const { map, unmatched } = mapHeaders(headers, FIELDS)
    expect(map).toEqual({ phone: 'Phone', business_name: 'Business Name' })
    expect(unmatched).toEqual([])
    expect(csvToRows(records, map)[0]).toEqual({ phone: '+91 1', business_name: 'Acme, Inc' })
    expect(mapHeaders(['Phone'], FIELDS).unmatched).toEqual(['business_name'])
  })

  it('finds missing required fields and ignores untouched rows', () => {
    expect(missingIn(FIELDS, { phone: '+91' })).toEqual(['business_name'])
    expect(filledRows([{}, { phone: ' ' }, { phone: '1' }])).toEqual([{ phone: '1' }])
  })
})
