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

import NewExecution from '@controller/components/outreach/executions/NewExecution'

const wf = (o: object = {}) => ({ id: 'w1', name: 'Intro', scope: 'outreach', archived_at: null, current_version_id: 'v1', ...o })
const exec = { id: 'x1', workflowId: 'w1', workflowName: 'Intro', version: 1, mode: 'production', status: 'scheduled', source: { kind: 'rows' }, total: 2, started: 0, counts: { running: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 }, scheduledAt: null, repeat: null, createdBy: null, createdAt: '', startedAt: null, finishedAt: null, error: null }
const baseRoutes = () => ({
  [`GET ${API}/workflows`]: () => ({ workflows: [wf(), wf({ id: 'w2', name: 'Unpublished', current_version_id: null }), wf({ id: 'w3', name: 'Old', archived_at: '2026-01-01' })] }),
  [`GET ${API}/executions/inputs`]: () => ({ fields: FIELDS, listColumns: ['phone', 'business_name'] }),
  [`GET ${API}/lists`]: () => ({ lists: [{ id: 'l1', name: 'Pune', row_count: 40 }] }),
})
const pick = async () => {
  await waitFor(() => expect(screen.getByRole('option', { name: 'Intro' })).toBeTruthy())
  fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'w1' } })
  await screen.findByLabelText('Phone row 1')
}

describe('NewExecution', () => {
  it('lists only published workflows and says test and production run the same way', async () => {
    routes = baseRoutes()
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Intro' })).toBeTruthy())
    expect(screen.queryByRole('option', { name: 'Unpublished' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'Old' })).toBeNull()
    expect(screen.getByText(/Test and production run the same way/)).toBeTruthy()
    expect(screen.getByText(/really calls and messages it/)).toBeTruthy()
  })

  it('posts a test with typed rows, capped at 5', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ execution: { ...exec, mode: 'test' } }) }
    const onCreated = vi.fn()
    render(<NewExecution onCreated={onCreated} onClose={vi.fn()} />)
    await pick()
    expect(screen.getByText('1 of 5 rows')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: '+919876543210' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'Acme' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(body('POST')).toEqual({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [{ phone: '+919876543210', business_name: 'Acme' }] } })
  })

  it('production: confirms first, reads a CSV into rows by header name and sends the schedule and repeat', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ execution: exec }) }
    const onCreated = vi.fn()
    render(<NewExecution onCreated={onCreated} onClose={vi.fn()} />)
    await pick()
    fireEvent.click(screen.getByRole('radio', { name: /Production/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Upload a CSV' }))
    const file = new File(['phone,Business Name\n+911,Acme\n+912,Beta\n'], 'leads.csv', { type: 'text/csv' })
    fireEvent.change(screen.getByLabelText('CSV file'), { target: { files: [file] } })
    expect(await screen.findByText(/leads.csv: 2 rows read/)).toBeTruthy()
    expect((screen.getByLabelText('Business name row 2') as HTMLInputElement).value).toBe('Beta')
    fireEvent.click(screen.getByRole('radio', { name: 'At a time' }))
    fireEvent.change(screen.getByLabelText('Start at'), { target: { value: '2026-12-05T10:00' } })
    fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: 'weekly' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start production execution' }))
    expect(calls.some(c => c.init?.method === 'POST')).toBe(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm: start production execution' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(body('POST')).toEqual({
      workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [{ phone: '+911', business_name: 'Acme' }, { phone: '+912', business_name: 'Beta' }] },
      schedule: { at: '2026-12-05T04:30:00.000Z', repeat: 'weekly' },
    })
  })

  it('production: sends a list as the source', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ execution: exec }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    fireEvent.click(screen.getByRole('radio', { name: /Production/ }))
    fireEvent.click(screen.getByRole('radio', { name: 'Pick a list' }))
    await waitFor(() => expect(screen.getByRole('option', { name: 'Pune (40)' })).toBeTruthy())
    fireEvent.change(screen.getByLabelText('List'), { target: { value: 'l1' } })
    expect(screen.getByText(/The list's columns are the inputs: phone, business_name/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start production execution' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm: start production execution' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'POST')).toBe(true))
    expect(body('POST')).toEqual({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'l1' } })
  })

  it('shows the server missing-per-row errors inline', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ error: 'Rows are missing fields', rows: [{ row: 0, missing: ['phone'] }] }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'y' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    expect(await screen.findByText('Row 1 is missing Phone')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe('Rows are missing fields')
  })

  it('hides Repeat in test mode and resets it when switching to test', async () => {
    routes = baseRoutes()
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    fireEvent.click(screen.getByRole('radio', { name: /Production/ }))
    fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: 'weekly' } })
    fireEvent.click(screen.getByRole('radio', { name: /Test/ }))
    expect(screen.queryByLabelText('Repeat')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Production/ }))
    expect((screen.getByLabelText('Repeat') as HTMLSelectElement).value).toBe('none')
  })

  it('shows a per-row error from the server next to the row', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ error: 'Some rows are refused', rows: [{ row: 0, missing: [], error: 'Not a customer number' }] }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'y' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    expect(await screen.findByText('Row 1: Not a customer number')).toBeTruthy()
  })
})
