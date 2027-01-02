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

import ExecutionsClient from '@controller/components/outreach/executions/ExecutionsClient'
import ExecutionDetail from '@controller/components/outreach/executions/ExecutionDetail'
import { handToStartForm } from '@controller/lib/outreach/shops/start-form'

const row = (o: object = {}) => ({
  id: 'x1', workflowId: 'w1', workflowName: 'Intro', version: 2, dry: false, mode: 'production', status: 'running', source: { kind: 'list', listId: 'l1', listName: 'Pune leads' }, total: 40, started: 25,
  counts: { running: 3, waiting: 4, completed: 15, failed: 3, cancelled: 0 }, scheduledAt: '2026-12-05T04:30:00Z', repeat: 'daily', createdBy: 'asha@jeffi.in', createdAt: '2026-12-02T10:00:00Z',
  startedAt: '2026-12-02T10:01:00Z', finishedAt: null, error: null, ...o,
})
const run = { id: 'r1', workflow_id: 'w1', version_id: 'v1', status: 'running', current_node_id: 'n1', started_at: '2026-12-02T10:01:00Z', outcome: null, error: null, contact: { id: 'c1', name: 'Acme', phone: '••••3210' }, subject: { type: 'contact', id: 'c1', label: 'Acme' } }

describe('ExecutionsClient', () => {
  it('lists executions with mode, status, source, progress, schedule and who started it, and filters by workflow and status', async () => {
    routes = {
      [`GET ${API}/executions?`]: () => ({ executions: [row(), row({ id: 'x2', mode: 'test', status: 'completed', source: { kind: 'rows' }, total: 2, started: 2, counts: { running: 0, waiting: 0, completed: 2, failed: 0, cancelled: 0 }, scheduledAt: null, repeat: null })] }),
      [`GET ${API}/workflows`]: () => ({ workflows: [{ id: 'w1', name: 'Intro', scope: 'outreach', archived_at: null }] }),
    }
    render(<ExecutionsClient />)
    expect(await screen.findByText('Pune leads')).toBeTruthy()
    expect(screen.getByText('Production')).toBeTruthy()
    expect(screen.getByText('Test')).toBeTruthy()
    expect(screen.getByText('25 of 40 started')).toBeTruthy()
    expect(screen.getByText('3 running · 4 waiting · 15 completed · 3 failed')).toBeTruthy()
    expect(screen.getByText('2 rows')).toBeTruthy()
    expect(screen.getAllByText('asha@jeffi.in')).toHaveLength(2)
    await waitFor(() => expect(screen.getByRole('option', { name: 'Intro' })).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Filter by workflow'), { target: { value: 'w1' } })
    fireEvent.change(screen.getByLabelText('Filter by status'), { target: { value: 'failed' } })
    await waitFor(() => expect(calls.some(c => c.url.includes('workflowId=w1') && c.url.includes('status=failed'))).toBe(true))
  })

  it('opens the settings panel and the new-execution form inline, and an execution below the list', async () => {
    routes = {
      [`GET ${API}/executions/x1`]: () => ({ execution: row(), runs: [run] }),
      [`GET ${API}/executions?`]: () => ({ executions: [row()] }),
      [`GET ${API}/workflows`]: () => ({ workflows: [] }),
      [`GET ${API}/program`]: () => ({ state: { enabled: false, daily_cap: 1, concurrency: 1, window_start: '09:30', window_end: '20:30', test_numbers: [] } }),
    }
    render(<ExecutionsClient />)
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
    expect(await screen.findByTestId('execution-settings')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'New execution' }))
    expect(await screen.findByTestId('new-execution')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: /Intro/ })[0])
    expect(await screen.findByTestId('execution-detail')).toBeTruthy()
  })
})

describe('a lead handed over from another page', () => {
  const page = () => {
    routes = {
      [`GET ${API}/executions/inputs`]: () => ({ inputs: [{ name: 'phone', type: 'phone', required: true }, { name: 'business_name', type: 'text', required: true }], subject: 'phone', sample: [] }),
      [`GET ${API}/executions?`]: () => ({ executions: [] }),
      [`GET ${API}/workflows`]: () => ({ workflows: [{ id: 'w1', name: 'Intro', scope: 'outreach', archived_at: null, current_version_id: 'v1' }] }),
    }
    return render(<ExecutionsClient />)
  }
  afterEach(() => sessionStorage.clear())

  it('opens the form with its details, starts nothing, and forgets them when the form is closed', async () => {
    handToStartForm({ business_name: 'Test Silks', phone: '+910000000001' })
    page()
    expect(await screen.findByText('Pick a workflow: the details of Test Silks are filled in then.')).toBeTruthy()
    const form = screen.getByTestId('new-execution')
    await waitFor(() => expect(within(form).getByRole('option', { name: 'Intro' })).toBeTruthy())
    fireEvent.change(within(form).getByLabelText('Workflow'), { target: { value: 'w1' } })
    expect((await screen.findByLabelText('Phone row 1') as HTMLInputElement).value).toBe('+910000000001')
    expect((screen.getByLabelText('Business name row 1') as HTMLInputElement).value).toBe('Test Silks')
    expect(calls.some(c => c.init?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Close new execution' }))
    fireEvent.click(screen.getByRole('button', { name: 'New execution' }))
    expect(await screen.findByTestId('new-execution')).toBeTruthy()
    expect(screen.queryByText(/Test Silks/)).toBeNull()
  })

  it('leaves the form closed when nothing was handed over', async () => {
    page()
    expect(await screen.findByRole('button', { name: 'New execution' })).toBeTruthy()
    expect(screen.queryByTestId('new-execution')).toBeNull()
  })
})

describe('ExecutionDetail', () => {
  it('shows progress and runs, and cancels the execution after a confirm', async () => {
    routes = {
      [`GET ${API}/executions/x1`]: () => ({ execution: row(), runs: [run] }),
      [`GET ${API}/workflows/w1`]: () => ({ workflow: {}, versions: [] }),
      [`POST ${API}/executions/x1/cancel`]: () => ({ execution: row({ status: 'cancelled' }) }),
    }
    const onChanged = vi.fn()
    render(<ExecutionDetail executionId="x1" onClose={vi.fn()} onChanged={onChanged} />)
    expect(await screen.findByText('25 of 40')).toBeTruthy()
    expect(screen.getByText(/Acme/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel execution' }))
    expect(calls.some(c => c.init?.method === 'POST')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Confirm cancel' }))
    await waitFor(() => expect(onChanged).toHaveBeenCalled())
    expect(calls.some(c => c.url.endsWith('/executions/x1/cancel') && c.init?.method === 'POST')).toBe(true)
  })

  it('names the draft of a test execution, and the published version of a real one', async () => {
    routes = { [`GET ${API}/executions/x1`]: () => ({ execution: row({ mode: 'test', version: -3 }), runs: [] }), [`GET ${API}/workflows/w1`]: () => ({ versions: [] }) }
    const { unmount } = render(<ExecutionDetail executionId="x1" onClose={vi.fn()} />)
    expect(await screen.findByText(/Test execution · draft test 3 · started/)).toBeTruthy()
    unmount()
    routes = { [`GET ${API}/executions/x1`]: () => ({ execution: row(), runs: [] }), [`GET ${API}/workflows/w1`]: () => ({ versions: [] }) }
    render(<ExecutionDetail executionId="x1" onClose={vi.fn()} />)
    expect(await screen.findByText(/Production execution · v2 · started/)).toBeTruthy()
  })

  it('offers no cancel once the execution has finished, and shows an error when it cannot load', async () => {
    routes = { [`GET ${API}/executions/x1`]: () => ({ execution: row({ status: 'completed' }), runs: [] }), [`GET ${API}/workflows/w1`]: () => ({ versions: [] }) }
    const { unmount } = render(<ExecutionDetail executionId="x1" onClose={vi.fn()} />)
    await screen.findByText('25 of 40')
    expect(screen.queryByRole('button', { name: 'Cancel execution' })).toBeNull()
    unmount()
    routes = { [`GET ${API}/executions/x1`]: () => ({ error: 'Not found' }) }
    render(<ExecutionDetail executionId="x1" onClose={vi.fn()} />)
    expect(await screen.findByText('Not found')).toBeTruthy()
  })
})

describe('ExecutionDetail extras', () => {
  it('shows the dry badge, a runs-cap note, no version when null, and runs again', async () => {
    routes = {
      [`GET ${API}/executions/x1`]: () => ({ execution: row({ dry: true, version: null }), runs: [run], runsTotal: 350 }),
      [`POST ${API}/executions/x1/again`]: () => ({ execution: row({ id: 'x9' }) }),
    }
    const onOpen = vi.fn()
    render(<ExecutionDetail executionId="x1" onClose={vi.fn()} onOpen={onOpen} />)
    expect(await screen.findByText('Dry run')).toBeTruthy()
    expect(screen.getByText(/Showing the newest 1 of 350 runs/)).toBeTruthy()
    expect(screen.queryByText(/ · v2/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Run again' }))
    await waitFor(() => expect(onOpen).toHaveBeenCalledWith('x9'))
  })

  it('links a test with one run to it', async () => {
    routes = { [`GET ${API}/executions/x1`]: () => ({ execution: row({ mode: 'test', status: 'completed' }), runs: [run], runsTotal: 1 }) }
    render(<ExecutionDetail executionId="x1" onClose={vi.fn()} />)
    const links = await screen.findAllByRole('link', { name: 'Open run' })
    expect(links.some(l => l.getAttribute('href') === '/workflows/runs/r1')).toBe(true)
  })

  it('names the new skip reasons', async () => {
    routes = { [`GET ${API}/executions/x1`]: () => ({ execution: row({ status: 'completed', skippedCount: 1, skipped: [{ row: 0, reason: 'not_active' }] }), runs: [], runsTotal: 0 }) }
    render(<ExecutionDetail executionId="x1" onClose={vi.fn()} />)
    expect(await screen.findByText(/The workflow is paused/)).toBeTruthy()
  })

  it('keeps one status and Open run on a phone, folds the rest behind "…" and asks before deleting', async () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    const rects = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{ width: 1, height: 1 }] as unknown as DOMRectList)
    try {
      routes = {
        [`GET ${API}/executions/x1`]: () => ({ execution: row({ mode: 'test', dry: true }), runs: [run], runsTotal: 1 }),
        [`DELETE ${API}/executions/x1`]: () => ({ ok: true }),
      }
      const onClose = vi.fn()
      render(<ExecutionDetail executionId="x1" onClose={onClose} />)
      await screen.findByText('25 of 40')
      const corner = document.querySelector('.action-corner')!
      expect(corner.getAttribute('data-fold')).toBe('menu')
      expect(corner.querySelector('[data-fold-primary] a')!.textContent).toBe('Open run')
      expect(screen.getAllByRole('menuitem').map(i => i.getAttribute('aria-label') || i.textContent)).toEqual(['Send to Slack', 'Refresh execution', 'Cancel execution', 'Delete execution', 'Close execution'])
      expect(screen.getByText('Dry run').closest('.max-md\\:hidden')).toBeTruthy()
      fireEvent.click(screen.getByRole('menuitem', { name: 'Delete execution' }))
      const dialog = await screen.findByRole('dialog')
      expect(dialog.textContent).toContain('deleted for good')
      expect(calls.some(c => c.init?.method === 'DELETE')).toBe(false)
      fireEvent.click(within(dialog).getByRole('button', { name: 'Delete it and its runs' }))
      await waitFor(() => expect(onClose).toHaveBeenCalled())
    } finally {
      window.matchMedia = real
      rects.mockRestore()
    }
  })
})
