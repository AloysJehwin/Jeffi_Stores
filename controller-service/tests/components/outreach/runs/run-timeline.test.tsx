import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import RunTimeline from '@controller/components/outreach/runs/RunTimeline'

const calls: { url: string; init?: RequestInit }[] = []
const graph = { nodes: [{ id: 'a', type: 'end', label: 'Send hello', config: {}, position: { x: 0, y: 0 } }], edges: [] } as any
const step = { id: 's1', run_id: 'r1', node_id: 'a', node_type: 'message.whatsapp', status: 'ok', port: 'ok', input: { to: 'x' }, output: { sent: true }, error: null, started_at: '2026-12-03T10:00:00Z', finished_at: '2026-12-03T10:00:02Z', seq: 1, attempt: 2 } as any
const log = (id: string, seq: number | null, message: string) => ({ id, run_id: 'r1', seq, node_id: 'a', level: 'info', kind: 'node', message, data: null, duration_ms: null, created_at: '2026-12-03T10:00:00Z' }) as any

beforeEach(() => {
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    const body = init?.method === 'PATCH' ? { workflow: {} } : { workflow: { draft_graph: graph } }
    return { ok: true, json: async () => body } as Response
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('RunTimeline', () => {
  it('expands a step and shows the log lines with its seq', () => {
    render(<RunTimeline steps={[step]} logs={[log('1', 1, 'mine'), log('2', 2, 'other step')]} graph={graph} workflowId="w1" runId="r1" />)
    expect(screen.getByText('Send hello')).toBeTruthy()
    expect(screen.getByText('attempt 2')).toBeTruthy()
    expect(screen.queryByText(/mine/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Expand Send hello' }))
    expect(screen.getByText(/mine/)).toBeTruthy()
    expect(screen.queryByText(/other step/)).toBeNull()
  })

  it('shows a wait the finished run never came back to as stopped', () => {
    render(<RunTimeline steps={[{ ...step, status: 'waiting', finished_at: null }]} logs={[]} graph={graph} workflowId="w1" runId="r1" finished />)
    expect(screen.getByText('stopped')).toBeTruthy()
    expect(screen.queryByText('waiting')).toBeNull()
  })

  it('opens a call step with its transcript, once per call, and keeps call lines out of the step log', () => {
    const waiting = { ...step, id: 's1', node_type: 'call.place', status: 'waiting', output: { callId: 'k1' }, attempt: 1 }
    const resumed = { ...waiting, id: 's2', status: 'ok', seq: 2 }
    const turn = { ...log('5', 1, 'Agent: Namaste'), kind: 'call', data: { call: 'turn', callId: 'k1', role: 'agent', text: 'Namaste' } }
    render(<RunTimeline steps={[waiting, resumed]} logs={[turn]} graph={graph} workflowId="w1" runId="r1" finished />)
    expect(screen.getAllByTestId('call-transcript')).toHaveLength(1)
    expect(screen.getByText('Namaste')).toBeTruthy()
    expect(screen.queryByText('Log')).toBeNull()
  })

  it('pins the output into the draft with a PATCH', async () => {
    render(<RunTimeline steps={[step]} logs={[]} graph={graph} workflowId="w1" runId="r1" />)
    fireEvent.click(screen.getByRole('button', { name: 'Expand Send hello' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pin this output' }))
    await waitFor(() => expect(screen.getByText(/Pinned: test runs use this output/)).toBeTruthy())
    const patch = calls.find(c => c.init?.method === 'PATCH')!
    expect(patch.url).toBe('/api/admin/ecom/outreach/workflows/w1')
    const sent = JSON.parse(patch.init!.body as string)
    expect(sent.graph.nodes[0].pinned).toMatchObject({ port: 'ok', output: { sent: true }, runId: 'r1' })
  })
})
