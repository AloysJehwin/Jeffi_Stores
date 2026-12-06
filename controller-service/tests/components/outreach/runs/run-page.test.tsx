import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }) }))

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
})
