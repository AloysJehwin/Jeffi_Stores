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

import TestRunForm from '@controller/components/outreach/workflows/TestRunForm'

describe('TestRunForm (a test execution)', () => {
  it('shows the inputs grid for the workflow and says a test really calls and messages', async () => {
    routes = { [`GET ${API}/executions/inputs?workflowId=w1`]: () => ({ fields: FIELDS }) }
    render(<TestRunForm workflowId="w1" />)
    expect(await screen.findByLabelText('Phone row 1')).toBeTruthy()
    expect(screen.getByLabelText('Business name row 1')).toBeTruthy()
    expect(screen.getByText(/really calls and messages it/)).toBeTruthy()
    expect(screen.getByText('1 of 5 rows')).toBeTruthy()
  })

  it('notes that unpublished edits are not tested', async () => {
    routes = { [`GET ${API}/executions/inputs`]: () => ({ fields: FIELDS }) }
    render(<TestRunForm workflowId="w1" changed publishedVersion={3} />)
    expect(await screen.findByText('Runs published v3, not your unpublished edits. Publish to test them.')).toBeTruthy()
  })

  it('caps the grid at 5 rows', async () => {
    routes = { [`GET ${API}/executions/inputs`]: () => ({ fields: FIELDS }) }
    render(<TestRunForm workflowId="w1" />)
    await screen.findByLabelText('Phone row 1')
    for (let i = 0; i < 6; i++) if (!(screen.getByRole('button', { name: 'Add row' }) as HTMLButtonElement).disabled) fireEvent.click(screen.getByRole('button', { name: 'Add row' }))
    expect(screen.getByLabelText('Phone row 5')).toBeTruthy()
    expect(screen.queryByLabelText('Phone row 6')).toBeNull()
  })

  it('stays disabled until every field is filled, then posts a test execution and shows its runs', async () => {
    const exec = { id: 'x1', workflowId: 'w1', workflowName: 'Intro', version: 1, dry: false, mode: 'test', status: 'running', source: { kind: 'rows' }, total: 1, started: 1, counts: { running: 1, waiting: 0, completed: 0, failed: 0, cancelled: 0 }, scheduledAt: null, repeat: null, createdBy: null, createdAt: '2026-12-02T10:00:00Z', startedAt: null, finishedAt: null, error: null }
    routes = {
      [`GET ${API}/executions/inputs`]: () => ({ fields: FIELDS }),
      [`POST ${API}/executions`]: () => ({ execution: exec }),
      [`GET ${API}/executions/x1`]: () => ({ execution: exec, runs: [] }),
      [`GET ${API}/workflows/w1`]: () => ({ workflow: {}, versions: [] }),
    }
    const onStarted = vi.fn()
    render(<TestRunForm workflowId="w1" onStarted={onStarted} />)
    const btn = (await screen.findByRole('button', { name: 'Start test execution' })) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: '+919876543210' } })
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'Acme' } })
    expect(btn.disabled).toBe(false)
    fireEvent.click(btn)
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('x1'))
    expect(body('POST')).toEqual({ workflowId: 'w1', mode: 'test', source: { kind: 'rows', rows: [{ phone: '+919876543210', business_name: 'Acme' }] } })
    expect(await screen.findByTestId('execution-detail')).toBeTruthy()
  })

  it('shows the missing fields the server reports per row and does not report a start', async () => {
    routes = {
      [`GET ${API}/executions/inputs`]: () => ({ fields: FIELDS }),
      [`POST ${API}/executions`]: () => ({ error: 'Some rows are incomplete', rows: [{ row: 0, missing: ['business_name'] }] }),
    }
    const onStarted = vi.fn()
    render(<TestRunForm workflowId="w1" onStarted={onStarted} />)
    await screen.findByLabelText('Phone row 1')
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: '+919876543210' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    expect(await screen.findByText('Row 1 is missing Business name')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Some rows are incomplete')
    expect(onStarted).not.toHaveBeenCalled()
  })

  it('links to the started run once the execution has one', async () => {
    const exec = { id: 'x1', workflowId: 'w1', workflowName: 'Intro', version: 1, dry: false, mode: 'test', status: 'running', source: { kind: 'rows' }, total: 1, started: 1, counts: { running: 1, waiting: 0, completed: 0, failed: 0, cancelled: 0 }, scheduledAt: null, repeat: null, createdBy: null, createdAt: '2026-12-02T10:00:00Z', startedAt: null, finishedAt: null, error: null }
    routes = {
      [`GET ${API}/executions/inputs`]: () => ({ fields: FIELDS }),
      [`POST ${API}/executions`]: () => ({ execution: exec }),
      [`GET ${API}/executions/x1`]: () => ({ execution: exec, runs: [{ id: 'r1', workflow_id: 'w1', version_id: 'v1', status: 'running', started_at: '2026-12-02T10:00:00Z', outcome: null, error: null }] }),
      [`GET ${API}/workflows/w1`]: () => ({ workflow: {}, versions: [] }),
    }
    render(<TestRunForm workflowId="w1" />)
    await screen.findByLabelText('Phone row 1')
    fireEvent.change(screen.getByLabelText('Phone row 1'), { target: { value: '+919876543210' } })
    fireEvent.change(screen.getByLabelText('Business name row 1'), { target: { value: 'Acme' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start test execution' }))
    const links = await screen.findAllByRole('link', { name: 'Open run' }, { timeout: 4000 })
    expect(links.every(l => l.getAttribute('href') === '/workflows/runs/r1')).toBe(true)
    expect(screen.getByText('Test started')).toBeTruthy()
  })
})
