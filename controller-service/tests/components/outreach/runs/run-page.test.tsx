import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const push = vi.fn()
vi.mock('next/navigation', () => ({ usePathname: () => '/workflows/runs/r1', useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }) }))
// The kit's header buttons ask through the confirm context; here they need no dialog of their own.
vi.mock('@/contexts/ConfirmContext', async orig => ({ ...(await orig<typeof import('@/contexts/ConfirmContext')>()), useConfirm: () => async () => true }))

import RunPage from '@controller/components/outreach/runs/RunPage'

const calls: { url: string; init?: RequestInit }[] = []
const graph = { nodes: [{ id: 'a', type: 'end', label: 'Send hello', config: {}, position: { x: 0, y: 0 } }], edges: [] }
const detail = {
  run: { id: 'r1', workflow_id: 'w1', version_id: 'v1', status: 'failed', error: 'Gateway timed out', outcome: null, source: 'manual', steps: 1, started_at: '2026-12-03T10:00:00Z', finished_at: '2026-12-03T10:00:05Z', admitted_at: null, is_test: true, wait: null, context: { trigger: { kind: 'trigger.manual', data: { city: 'Pune' } }, vars: {}, nodes: {} } },
  steps: [{ id: 's1', run_id: 'r1', node_id: 'a', node_type: 'message.whatsapp', status: 'error', port: null, input: null, output: null, error: 'boom', started_at: '2026-12-03T10:00:00Z', finished_at: '2026-12-03T10:00:02Z', seq: 1, attempt: 1 }],
  subject: { type: 'contact', id: 'c1', label: 'Ravi' },
  workflow: { id: 'w1', name: 'Welcome flow', audience: null, version: 1, graph, currentVersion: 1 },
}

const REFUSED = { status: 409, body: { error: 'This run already called them.', code: 'already_called' } }
const row = (id: string, node: string, type: string, port: string) => ({ id, run_id: 'r1', node_id: node, node_type: type, status: 'ok', port, input: null, output: null, error: null, started_at: '2026-12-03T10:00:00Z', finished_at: '2026-12-03T10:00:02Z', seq: Number(id), attempt: 1 })
/** A run that started, called them and stopped before `next`; a re-run from the start answers `refusal`. */
function refusing(status: string, next: { type: string; label: string }, refusal: { status: number; body: unknown } = REFUSED) {
  const nodes = [{ id: 't', type: 'trigger.manual', label: 'Start' }, { id: 'call', type: 'phone_call', label: 'First call' }, { id: 'next', ...next }].map((n, i) => ({ ...n, config: {}, position: { x: i * 200, y: 0 } }))
  const edges = [{ id: 'e1', from: 't', fromPort: 'out', to: 'call' }, { id: 'e2', from: 'call', fromPort: 'ended', to: 'next' }]
  const det = { ...detail, run: { ...detail.run, status }, steps: [row('1', 't', 'trigger.manual', 'out'), row('2', 'call', 'phone_call', 'ended')], workflow: { ...detail.workflow, graph: { nodes, edges } } }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const fromStart = url.endsWith('/rerun') && !JSON.parse(String(init?.body ?? '{}')).fromNodeId
    if (fromStart) return { ok: false, status: refusal.status, json: async () => refusal.body } as Response
    const body = url.endsWith('/rerun') ? { run: { id: 'r3' } } : url.endsWith('/logs') ? { logs: [] } : det
    return { ok: true, status: 200, json: async () => body } as Response
  }))
}
async function rerunRefused(alert: string) {
  render(<RunPage runId="r1" />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Re-run' })).toBeTruthy())
  fireEvent.click(screen.getByRole('button', { name: 'Re-run' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(alert))
}
const lastRerun = () => JSON.parse(String(calls.filter(c => c.url.endsWith('/rerun')).at(-1)!.init!.body))

beforeEach(() => {
  calls.length = 0
  push.mockClear()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const body = url.endsWith('/rerun') ? { run: { id: 'r2' } } : url.endsWith('/logs') ? { logs: [] } : detail
    return { ok: true, status: url.endsWith('/rerun') ? 201 : 200, json: async () => body } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('RunPage', () => {
  it('names the version of a test run as a draft test, never "v-16"', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const body = url.endsWith('/logs') ? { logs: [] } : { ...detail, workflow: { ...detail.workflow, version: -16, currentVersion: 3 } }
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    render(<RunPage runId="r1" />)
    await waitFor(() => expect(screen.getByText('draft test 16', { exact: false })).toBeTruthy())
    expect(document.body.textContent).not.toContain('v-16')
  })

  it('shows the summary, the error and the timeline of a failed run', async () => {
    render(<RunPage runId="r1" />)
    await waitFor(() => expect(screen.getByText('Welcome flow')).toBeTruthy())
    expect(screen.getByText('Test')).toBeTruthy()
    expect(screen.getAllByText('Gateway timed out').length).toBeGreaterThan(0)
    expect(screen.getByText('Pune')).toBeTruthy()
    // Once on the flow graph, once in the timeline; React Flow draws its nodes a tick later.
    await waitFor(() => expect(screen.getAllByText('Send hello')).toHaveLength(2))
    expect(screen.getByTestId('run-graph')).toBeTruthy()
    expect(screen.queryByTestId('run-graph-live')).toBeNull()
    expect(calls.map(c => c.url)).toContain('/api/admin/ecom/outreach/workflows/runs/r1/logs')
  })

  it('re-runs and navigates to the new run', async () => {
    render(<RunPage runId="r1" />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Re-run' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Re-run' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/runs/r2'))
    const post = calls.find(c => c.url.endsWith('/rerun'))!
    expect(post.init?.method).toBe('POST')
  })

  it('offers to go on from the step after the last one it finished when a re-run from the start would call them again', async () => {
    refusing('cancelled', { type: 'delay', label: 'Wait a day' })
    await rerunRefused('This run already called them.')
    expect(push).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Go on from Wait a day' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/runs/r3'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(lastRerun()).toEqual({ fromNodeId: 'next', version: 'original' })
  })

  it('asks first when the step it would go on from calls or messages them', async () => {
    refusing('failed', { type: 'whatsapp.text', label: 'Send hello' })
    await rerunRefused('This run already called them.')
    const goOn = screen.getByRole('button', { name: 'Go on from Send hello' })
    fireEvent.click(goOn)
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('This calls or messages them again.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(calls.filter(c => c.url.endsWith('/rerun'))).toHaveLength(1)
    fireEvent.click(goOn)
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Continue' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/runs/r3'))
    expect(lastRerun()).toEqual({ fromNodeId: 'next', version: 'original' })
  })

  it('offers no going on for a completed run, nor for a conflict that is not the refusal to call them again', async () => {
    refusing('completed', { type: 'delay', label: 'Wait a day' })
    await rerunRefused('This run already called them.')
    expect(screen.queryByRole('button', { name: /^Go on from/ })).toBeNull()
    cleanup()
    refusing('cancelled', { type: 'delay', label: 'Wait a day' }, { status: 409, body: { error: 'The run is still open; cancel it first' } })
    await rerunRefused('The run is still open; cancel it first')
    expect(screen.queryByRole('button', { name: /^Go on from/ })).toBeNull()
  })

  it('offers nothing more when a re-run fails for another reason', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (url.endsWith('/rerun')) return { ok: false, status: 500, json: async () => ({}) } as Response
      return { ok: true, status: 200, json: async () => (url.endsWith('/logs') ? { logs: [] } : detail) } as Response
    }))
    render(<RunPage runId="r1" />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Re-run' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Re-run' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Could not re-run'))
    expect(screen.queryByRole('button', { name: /^Go on from/ })).toBeNull()
  })

  it('keeps "Try again now" among its actions while the run is held, with the notice closed too', async () => {
    localStorage.clear()
    const held = { ...detail, run: { ...detail.run, status: 'waiting', finished_at: null, wake_at: '2026-12-01T00:00:00Z', current_node_id: 'a' }, steps: [{ ...detail.steps[0], status: 'blocked', output: { reason: 'outside_window', until: '2026-12-01T00:00:00Z' } }] }
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const body = url.endsWith('/logs') ? { logs: [] } : init?.method === 'POST' ? { status: 'running' } : held
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    try {
      render(<RunPage runId="r1" />)
      const notice = await screen.findByRole('status', { name: 'Why no call went out' })
      expect(screen.getAllByRole('button', { name: 'Try again now' })).toHaveLength(2)
      fireEvent.click(within(notice).getByRole('button', { name: 'Close' }))
      expect(screen.queryByRole('status', { name: 'Why no call went out' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Try again now' }))
      await waitFor(() => expect(calls.some(c => c.init?.method === 'POST' && c.url.endsWith('/runs/r1'))).toBe(true))
      expect(JSON.parse(String(calls.find(c => c.init?.method === 'POST' && c.url.endsWith('/runs/r1'))!.init!.body))).toEqual({ action: 'continue' })
    } finally {
      localStorage.clear()
    }
  })

  it('folds its actions behind "…" on a phone, Cancel last, and cancels only after asking', async () => {
    const real = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    const rects = vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{ width: 1, height: 1 }] as unknown as DOMRectList)
    try {
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        const body = url.endsWith('/logs') ? { logs: [] } : { ...detail, run: { ...detail.run, status: 'running', finished_at: null } }
        return { ok: true, status: 200, json: async () => body } as Response
      }))
      render(<RunPage runId="r1" />)
      await waitFor(() => expect(screen.getByText('Welcome flow')).toBeTruthy())
      expect(document.querySelector('.action-corner')!.getAttribute('data-fold')).toBe('menu')
      // The kit may add its own Details row after the page's actions.
      const rows = screen.getAllByRole('menuitem').filter(r => r.textContent !== 'Details')
      expect(rows.at(-1)!.getAttribute('aria-label')).toBe('Cancel run')
      fireEvent.click(rows.at(-1)!)
      const dialog = await screen.findByRole('dialog')
      expect(dialog.textContent).toContain('The run stops at the step it is on.')
      fireEvent.click(screen.getByRole('button', { name: 'Keep it running' }))
      expect(calls.some(c => c.init?.method === 'DELETE')).toBe(false)
      fireEvent.click(rows.at(-1)!)
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel run' }))
      await waitFor(() => expect(calls.some(c => c.init?.method === 'DELETE' && c.url.endsWith('/runs/r1'))).toBe(true))
    } finally {
      window.matchMedia = real
      rects.mockRestore()
    }
  })
})
