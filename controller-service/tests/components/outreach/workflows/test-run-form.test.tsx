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
const SHOWCASE: WorkflowInput[] = [
  { name: 'phone', type: 'phone', required: true, example: '+919000000012' },
  { name: 'business_name', type: 'text', required: true },
  { name: 'owner_name', type: 'text' },
  { name: 'category', type: 'text' },
  { name: 'city', type: 'text' },
  { name: 'source', type: 'select', options: ['google_maps', 'referral'] },
  { name: 'google_rating', type: 'number' },
  { name: 'review_count', type: 'number' },
  { name: 'years_running', type: 'number' },
  { name: 'language', type: 'select', options: ['en', 'ta'] },
  { name: 'notes', type: 'long_text' },
]
const LABELS = ['Phone', 'Business name', 'Owner name', 'Category', 'City', 'Source', 'Google rating', 'Review count', 'Years running', 'Language', 'Notes']
const SAMPLE = [{ phone: '+919000000012', business_name: 'Sri Ganesh Sweets', google_rating: 4.6 }]
const EXEC = { id: 'x1', workflowId: 'w1', workflowName: 'Intro', version: -1, dry: true, mode: 'test', status: 'running', source: { kind: 'rows' }, total: 1, started: 1, counts: { running: 1, waiting: 0, completed: 0, failed: 0, cancelled: 0 }, scheduledAt: null, repeat: null, createdBy: null, createdAt: '2026-12-02T10:00:00Z', startedAt: null, finishedAt: null, error: null }

import type { WorkflowInput } from '@controller/lib/outreach/workflows/inputs'
import TestRunForm from '@controller/components/outreach/workflows/TestRunForm'

describe('TestRunForm (a test of the draft)', () => {
  it('renders exactly the trigger inputs, typed, with no store or owner picker', () => {
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} />)
    for (const l of LABELS) expect(screen.getByLabelText(l)).toBeTruthy()
    expect(screen.getAllByTestId('test-row')).toHaveLength(1)
    expect((screen.getByLabelText('Google rating') as HTMLInputElement).type).toBe('number')
    expect((screen.getByLabelText('Phone') as HTMLInputElement).type).toBe('tel')
    expect(screen.queryByLabelText(/store/i)).toBeNull()
    expect(screen.queryByPlaceholderText(/Search stores/)).toBeNull()
    expect(screen.getByText('Run is about this number')).toBeTruthy()
    expect(calls).toHaveLength(0)
  })

  it('prefills from the sample; without one an example is only a placeholder', () => {
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} />)
    expect((screen.getByLabelText('Business name') as HTMLInputElement).value).toBe('Sri Ganesh Sweets')
    expect((screen.getByLabelText('Google rating') as HTMLInputElement).value).toBe('4.6')
    cleanup()
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" />)
    const phone = screen.getByLabelText('Phone') as HTMLInputElement
    expect(phone.value).toBe('')
    expect(phone.placeholder).toBe('+919000000012')
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('never sends an example: an empty field is left out of the row', async () => {
    routes = { [`POST ${API}/executions`]: () => ({ execution: EXEC }), [`GET ${API}/executions/x1`]: () => ({ execution: EXEC, runs: [] }) }
    const inputs: WorkflowInput[] = [
      { name: 'phone', type: 'phone', required: true, example: '+919000000012' },
      { name: 'business_name', type: 'text', example: 'Apple Store' },
      { name: 'city', type: 'text', example: 'Madurai' },
      { name: 'google_rating', type: 'number', example: '4.6' },
    ]
    render(<TestRunForm workflowId="w1" inputs={inputs} subject="phone" />)
    const name = screen.getByLabelText('Business name') as HTMLInputElement
    expect(name.value).toBe('')
    expect(name.placeholder).toBe('Apple Store')
    fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '9000000012' } })
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Whitefield' } })
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'POST')).toBe(true))
    expect(body('POST').source.rows).toEqual([{ phone: '9000000012', city: 'Whitefield' }])
  })

  it('adds up to 5 rows and removes one', () => {
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} />)
    expect(screen.queryByRole('button', { name: 'Remove row 1' })).toBeNull()
    for (let i = 0; i < 6; i++) if (!(screen.getByRole('button', { name: 'Add row' }) as HTMLButtonElement).disabled) fireEvent.click(screen.getByRole('button', { name: 'Add row' }))
    expect(screen.getAllByTestId('test-row')).toHaveLength(5)
    expect(screen.getByText('5 of 5 rows')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove row 5' }))
    expect(screen.getAllByTestId('test-row')).toHaveLength(4)
  })

  it('stays disabled until every required field has a value', () => {
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={[{ phone: '+919000000012' }]} />)
    const btn = screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Business name'), { target: { value: 'Acme' } })
    expect(btn.disabled).toBe(false)
  })

  it('posts the draft as a dry run with the rows, then shows the execution', async () => {
    routes = {
      [`POST ${API}/executions`]: () => ({ execution: EXEC }),
      [`GET ${API}/executions/x1`]: () => ({ execution: EXEC, runs: [] }),
    }
    const onStarted = vi.fn()
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} onStarted={onStarted} />)
    expect(screen.getByRole('switch', { name: 'Dry run' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(/Sends nothing; any number works/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith('x1'))
    expect(body('POST')).toEqual({ workflowId: 'w1', mode: 'test', dry: true, draft: true, source: { kind: 'rows', rows: SAMPLE } })
    expect(await screen.findByTestId('execution-detail')).toBeTruthy()
  })

  it('posts dry:false once the dry run is turned off', async () => {
    routes = { [`POST ${API}/executions`]: () => ({ execution: EXEC }), [`GET ${API}/executions/x1`]: () => ({ execution: EXEC, runs: [] }) }
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Dry run' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    await waitFor(() => expect(calls.some(c => c.init?.method === 'POST')).toBe(true))
    expect(body('POST').dry).toBe(false)
  })

  it('shows the per-field problems the server reports and does not report a start', async () => {
    routes = { [`POST ${API}/executions`]: () => ({ error: 'Some rows are not valid', rows: [{ row: 0, missing: [], problems: [{ field: 'phone', message: 'not a valid Indian mobile number' }] }] }) }
    const onStarted = vi.fn()
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} onStarted={onStarted} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(await screen.findByText('not a valid Indian mobile number')).toBeTruthy()
    expect(screen.getByText('Some rows are not valid')).toBeTruthy()
    expect(onStarted).not.toHaveBeenCalled()
  })

  it('lists the draft issues of a 409', async () => {
    routes = { [`POST ${API}/executions`]: () => ({ error: 'The draft has errors', issues: [{ message: 'Call node has no skill' }, 'No trigger'] }) }
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    const list = await screen.findByTestId('draft-issues')
    expect(list.textContent).toContain('Call node has no skill')
    expect(list.textContent).toContain('No trigger')
  })

  it('saves the rows as test data only when asked to', () => {
    const onSaveSample = vi.fn()
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} onSaveSample={onSaveSample} />)
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Madurai' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save as test data' }))
    expect(onSaveSample).toHaveBeenCalledWith([{ ...SAMPLE[0], city: 'Madurai' }])
    cleanup()
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} />)
    expect(screen.queryByRole('button', { name: 'Save as test data' })).toBeNull()
  })

  it('links to the started run once the execution has one', async () => {
    routes = {
      [`POST ${API}/executions`]: () => ({ execution: EXEC }),
      [`GET ${API}/executions/x1`]: () => ({ execution: EXEC, runs: [{ id: 'r1', workflow_id: 'w1', version_id: 'v1', status: 'running', started_at: '2026-12-02T10:00:00Z', outcome: null, error: null }] }),
    }
    render(<TestRunForm workflowId="w1" inputs={SHOWCASE} subject="phone" sample={SAMPLE} />)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    const links = await screen.findAllByRole('link', { name: 'Open run' }, { timeout: 4000 })
    expect(links.every(l => l.getAttribute('href') === '/workflows/runs/r1')).toBe(true)
    expect(screen.getByText('Test started')).toBeTruthy()
  })
})
