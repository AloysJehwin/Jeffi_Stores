import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import RunGraph from '@controller/components/outreach/runs/RunGraph'
import type { WorkflowGraph, WorkflowStepRow } from '@controller/lib/outreach/workflows/types'

const graph = {
  nodes: [
    { id: 't', type: 'trigger.manual', label: 'Start', config: {}, position: { x: 0, y: 0 } },
    { id: 'w', type: 'delay', label: 'Pause', config: { minutes: 5 }, position: { x: 300, y: 0 } },
    { id: 'e', type: 'end', label: 'Done here', config: {}, position: { x: 600, y: 0 } },
  ],
  edges: [
    { id: 'e1', from: 't', fromPort: 'out', to: 'w' },
    { id: 'e2', from: 'w', fromPort: 'out', to: 'e' },
  ],
} as unknown as WorkflowGraph

const step = (node_id: string, status: WorkflowStepRow['status'], port: string | null, finished_at: string | null): WorkflowStepRow => ({
  id: node_id, run_id: 'r1', node_id, node_type: 'x', status, port, input: null, output: null, error: null, started_at: '2026-12-03T10:00:00Z', finished_at, seq: 1, attempt: 1,
})
const steps = [step('t', 'ok', 'out', '2026-12-03T10:00:00.040Z'), step('w', 'waiting', null, null)]

afterEach(cleanup)

describe('RunGraph', () => {
  it('marks where an open run is, dims nodes it has not reached and says it is live', () => {
    render(<RunGraph graph={graph} steps={steps} run={{ status: 'waiting', current_node_id: 'w' }} />)
    expect(screen.getByTestId('wf-live-w')).toBeTruthy()
    expect(screen.getByTestId('wf-node-e').className).toContain('opacity-50')
    expect(screen.getByTestId('wf-node-t').className).not.toContain('opacity-50')
    expect(screen.getByTestId('wf-run-t').textContent).toBe('ok · 40 ms')
    expect(screen.getByTestId('wf-run-w').textContent).toBe('waiting')
    expect(screen.getByTestId('run-graph-live')).toBeTruthy()
  })

  it('shows no live marker once the run is finished', () => {
    render(<RunGraph graph={graph} steps={steps} run={{ status: 'completed', current_node_id: 'w' }} />)
    expect(screen.queryByTestId('wf-live-w')).toBeNull()
    expect(screen.queryByTestId('run-graph-live')).toBeNull()
  })
})
