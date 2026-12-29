import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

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
vi.mock('@/components/ui/DateTimePicker', () => ({
  default: ({ value, onChange, placeholder, disabled }: { value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean }) => (
    <input aria-label={placeholder} disabled={disabled} value={value} onChange={e => onChange(e.target.value)} />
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
const INPUTS = [
  { name: 'phone', type: 'phone', required: true },
  { name: 'business_name', type: 'text', required: true },
]

import NewExecution from '@controller/components/outreach/executions/NewExecution'

const wf = (o: object = {}) => ({ id: 'w1', name: 'Intro', scope: 'outreach', archived_at: null, current_version_id: 'v1', ...o })
const exec = { id: 'x1', workflowId: 'w1', workflowName: 'Intro', version: 1, mode: 'production', status: 'scheduled', source: { kind: 'rows' }, total: 2, started: 0, counts: { running: 0, waiting: 0, completed: 0, failed: 0, cancelled: 0 }, scheduledAt: null, repeat: null, createdBy: null, createdAt: '', startedAt: null, finishedAt: null, error: null }
const baseRoutes = () => ({
  [`GET ${API}/workflows`]: () => ({ workflows: [wf(), wf({ id: 'w2', name: 'Unpublished', current_version_id: null }), wf({ id: 'w3', name: 'Old', archived_at: '2026-01-01' })] }),
  [`GET ${API}/executions/inputs`]: () => ({ inputs: INPUTS, subject: 'phone', sample: [] }),
  [`GET ${API}/lists`]: () => ({ lists: [{ id: 'l1', name: 'Pune', row_count: 40, mapping: { rating: 'Rating' } }] }),
})
const pick = async () => {
  await waitFor(() => expect(screen.getByRole('option', { name: 'Intro' })).toBeTruthy())
  fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'w1' } })
  await screen.findByLabelText('Phone row 1')
}
const upload = async (text: string) => {
  fireEvent.change(screen.getByLabelText('CSV file'), { target: { files: [new File([text], 'leads.csv', { type: 'text/csv' })] } })
  await screen.findByText(/leads.csv: \d+ rows? read/)
}
const goProduction = () => fireEvent.click(screen.getByRole('button', { name: 'Production (any number)' }))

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

  it('fills the first row with a lead handed over, only what the workflow asks for', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ execution: { ...exec, mode: 'test' } }) }
    const onCreated = vi.fn()
    render(<NewExecution start={{ business_name: 'Test Silks', phone: '+910000000001', hours: 'Mon–Sat: 10:00 am–8:00 pm' }} onCreated={onCreated} onClose={vi.fn()} />)
    expect(await screen.findByText('Pick a workflow: the details of Test Silks are filled in then.')).toBeTruthy()
    await pick()
    await waitFor(() => expect((screen.getByLabelText('Business name row 1') as HTMLInputElement).value).toBe('Test Silks'))
    expect(screen.queryByText(/are filled in then/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(body('POST').source.rows).toEqual([{ phone: '+910000000001', business_name: 'Test Silks' }])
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

  it('production CSV: maps the columns to the inputs, confirms first, and sends rows with the schedule and repeat', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ execution: exec }) }
    const onCreated = vi.fn()
    render(<NewExecution onCreated={onCreated} onClose={vi.fn()} />)
    await pick()
    goProduction()
    fireEvent.click(screen.getByRole('button', { name: 'Upload a CSV' }))
    await upload('phone,Business Name\n+911,Acme\n+912,Beta\n')
    expect(screen.getByText(/leads.csv: 2 rows read/)).toBeTruthy()
    expect((screen.getByLabelText('Column for Phone') as HTMLSelectElement).value).toBe('phone')
    expect((screen.getByLabelText('Column for Business name') as HTMLSelectElement).value).toBe('Business Name')
    fireEvent.click(screen.getByRole('button', { name: 'At a time' }))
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

  it('production CSV: a required input without a column blocks Start until one is mapped', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ execution: exec }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    goProduction()
    fireEvent.click(screen.getByRole('button', { name: 'Upload a CSV' }))
    await upload('phone,Name\n+911,Acme\n')
    const start = screen.getByRole('button', { name: 'Start production execution' }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    expect(screen.getByText('Map a column to: Business name')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Column for Business name'), { target: { value: 'Name' } })
    expect(start.disabled).toBe(false)
    expect(screen.queryByText(/Map a column to/)).toBeNull()
  })

  it('production list: maps the list columns to the inputs and sends the mapping', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ execution: exec }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    goProduction()
    fireEvent.click(screen.getByRole('button', { name: 'Pick a list' }))
    await waitFor(() => expect(screen.getByRole('option', { name: 'Pune (40)' })).toBeTruthy())
    fireEvent.change(screen.getByLabelText('List'), { target: { value: 'l1' } })
    expect((screen.getByLabelText('Column for Phone') as HTMLSelectElement).value).toBe('phone')
    expect(within(screen.getByLabelText('Column for Phone')).getByRole('option', { name: 'rating' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Column for Business name'), { target: { value: 'owner_name' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start production execution' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm: start production execution' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'POST')).toBe(true))
    expect(body('POST')).toEqual({ workflowId: 'w1', mode: 'production', source: { kind: 'list', listId: 'l1', mapping: { phone: 'phone', business_name: 'owner_name' } } })
  })

  it('shows what the server says is missing, on the field', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ error: 'Rows are missing fields', rows: [{ row: 0, missing: ['phone'] }] }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'y' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    expect(await screen.findByText('is required')).toBeTruthy()
    expect(screen.getByText('Rows are missing fields')).toBeTruthy()
  })

  it('hides Repeat in test mode and resets it when switching to test', async () => {
    routes = baseRoutes()
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    goProduction()
    fireEvent.change(screen.getByLabelText('Repeat'), { target: { value: 'weekly' } })
    fireEvent.click(screen.getByRole('button', { name: 'Test (1 to 5 rows)' }))
    expect(screen.queryByLabelText('Repeat')).toBeNull()
    goProduction()
    expect((screen.getByLabelText('Repeat') as HTMLSelectElement).value).toBe('none')
  })

  it('shows a per-row error from the server next to the rows', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ error: 'Some rows are refused', rows: [{ row: 0, missing: [], error: 'Not a customer number' }] }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: 'x' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'y' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    expect(await screen.findByText('Row 1: Not a customer number')).toBeTruthy()
  })

  it('production rows of an advertising call: an unchecked number needs the person to tick how it was cleared, and the tick is sent', async () => {
    const lookups: { workflowId: string; phones: string[] }[] = []
    routes = {
      ...baseRoutes(),
      [`POST ${API}/executions/dnd`]: init => {
        const b = JSON.parse(String(init!.body))
        lookups.push(b)
        return { advertises: true, numbers: Object.fromEntries(b.phones.map((p: string) => [p, 'unknown'])) }
      },
      [`POST ${API}/executions`]: () => ({ execution: exec }),
    }
    const onCreated = vi.fn()
    render(<NewExecution onCreated={onCreated} onClose={vi.fn()} />)
    await pick()
    goProduction()
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: '9876543210' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'Acme' } })
    const tick = await screen.findByTestId('dnd-tick')
    expect(within(tick).getByText('Not checked against the do-not-disturb list yet')).toBeTruthy()
    expect(lookups.at(-1)).toEqual({ workflowId: 'w1', phones: ['+919876543210'] })
    const start = screen.getByRole('button', { name: 'Start production execution' }) as HTMLButtonElement
    expect(start.disabled).toBe(true)
    expect(screen.getByText('1 number is not checked against the do-not-disturb list yet: tick that the shop agreed to a call or that you checked it')).toBeTruthy()
    fireEvent.click(within(tick).getByLabelText('I checked this number'))
    expect(start.disabled).toBe(false)
    fireEvent.click(start)
    fireEvent.click(await screen.findByRole('button', { name: 'Confirm: start production execution' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(body('POST')).toEqual({ workflowId: 'w1', mode: 'production', source: { kind: 'rows', rows: [{ phone: '9876543210', business_name: 'Acme' }] }, dnd: [{ phone: '+919876543210', evidence: 'checked' }] })
  })

  it('production rows: a number on the DND list gets its line and no tick, and Start says why', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions/dnd`]: () => ({ advertises: true, numbers: { '+919876543210': 'dnd' } }), [`POST ${API}/executions`]: () => ({ execution: exec }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    goProduction()
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: '+919876543210' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'Acme' } })
    expect((await screen.findByTestId('dnd-listed')).textContent).toBe('On the do-not-disturb list: this number is not called')
    expect(screen.queryByTestId('dnd-tick')).toBeNull()
    expect((screen.getByRole('button', { name: 'Start production execution' }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('1 number is on the do-not-disturb list and cannot be called')).toBeTruthy()
  })

  it('dry run is a switch that posts dry:true for a test', async () => {
    routes = { ...baseRoutes(), [`POST ${API}/executions`]: () => ({ execution: { ...exec, mode: 'test' } }) }
    render(<NewExecution onCreated={vi.fn()} onClose={vi.fn()} />)
    await pick()
    fireEvent.click(screen.getByRole('switch', { name: 'Dry run (sends nothing)' }))
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: '+919876543210' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'Acme' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'POST')).toBe(true))
    expect(body('POST').dry).toBe(true)
  })
})
