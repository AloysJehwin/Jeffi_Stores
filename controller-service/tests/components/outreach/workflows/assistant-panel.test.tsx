import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AssistantPanel from '@controller/components/outreach/workflows/AssistantPanel'
import type { WorkflowGraph } from '@controller/lib/outreach/workflows/types'

afterEach(cleanup)

const graph: WorkflowGraph = {
  nodes: [
    { id: 'start', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } },
    { id: 'gen', type: 'ai.generate', label: 'Writer', config: { prompt: 'Hi' }, position: { x: 320, y: 0 } },
  ],
  edges: [{ id: 'e1', from: 'start', fromPort: 'out', to: 'gen' }],
}
const next: WorkflowGraph = { ...graph, nodes: [graph.nodes[0], { ...graph.nodes[1], config: { prompt: 'Hello there' } }] }
const empty = { addedNodes: [], removedNodes: [], updatedNodes: [], addedEdges: [], removedEdges: [] }
const validation = { ok: true, errors: [], warnings: [] }

const answerWith = (proposal: unknown) => vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ proposal }) }))

describe('AssistantPanel', () => {
  let fetchMock: ReturnType<typeof vi.fn>
  beforeEach(() => vi.unstubAllGlobals())

  it('asks, shows the summary and the diff, and Apply hands the graph over', async () => {
    fetchMock = answerWith({
      answer: null,
      summary: 'Warmer greeting',
      rejected: [{ op: {}, reason: 'No node ghost' }],
      graph: next,
      validation,
      diff: { ...empty, updatedNodes: [{ id: 'gen', label: 'Writer', fields: [{ field: 'config.prompt', before: 'Hi', after: 'Hello there' }] }] },
    })
    vi.stubGlobal('fetch', fetchMock)
    const onApply = vi.fn()
    render(<AssistantPanel workflowId="w1" graph={graph} selected={graph.nodes[1]} onApply={onApply} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: 'This node: Writer' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('What should change?'), { target: { value: 'Make it warmer' } })
    fireEvent.click(screen.getByRole('button', { name: /^Ask$/ }))
    await screen.findByText('Warmer greeting')
    expect(screen.getByText('Change: Writer')).toBeTruthy()
    expect(screen.getByText('config.prompt: Hi → Hello there')).toBeTruthy()
    expect(screen.getByText('No node ghost')).toBeTruthy()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/admin/ecom/outreach/workflows/w1/assistant')
    expect(JSON.parse(init.body as string)).toMatchObject({ request: 'Make it warmer', selectedNodeId: 'gen', graph })
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(onApply).toHaveBeenCalledWith(next)
    expect(screen.getByText('Applied — use Undo to revert')).toBeTruthy()
  })

  it('shows an answer to a question and offers no Apply', async () => {
    fetchMock = answerWith({ answer: 'It writes the greeting.', summary: '', rejected: [], graph, validation, diff: empty })
    vi.stubGlobal('fetch', fetchMock)
    render(<AssistantPanel workflowId="w1" graph={graph} onApply={() => {}} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('What should change?'), { target: { value: 'What does it do?' } })
    fireEvent.click(screen.getByRole('button', { name: /^Ask$/ }))
    await screen.findByText('It writes the greeting.')
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string).selectedNodeId).toBeUndefined()
  })

  it('shows the error when the assistant fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 502, json: async () => ({ error: 'Gateway down' }) })))
    render(<AssistantPanel workflowId="w1" graph={graph} onApply={() => {}} onClose={() => {}} />)
    fireEvent.change(screen.getByLabelText('What should change?'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: /^Ask$/ }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Gateway down'))
  })
})
