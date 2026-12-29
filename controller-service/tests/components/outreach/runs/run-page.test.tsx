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

  it('offers to go on from where it stopped when a re-run from the start would call them again', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      const fromStart = url.endsWith('/rerun') && !JSON.parse(String(init?.body ?? '{}')).fromNodeId
      if (fromStart) return { ok: false, status: 409, json: async () => ({ error: 'This run already called them.' }) } as Response
      const body = url.endsWith('/rerun') ? { run: { id: 'r3' } } : url.endsWith('/logs') ? { logs: [] } : detail
      return { ok: true, status: 200, json: async () => body } as Response
    }))
    render(<RunPage runId="r1" />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Re-run' })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Re-run' }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('This run already called them.'))
    expect(push).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Go on from Send hello' }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/workflows/runs/r3'))
    expect(JSON.parse(String(calls.filter(c => c.url.endsWith('/rerun')).at(-1)!.init!.body))).toEqual({ fromNodeId: 'a', version: 'original' })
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
