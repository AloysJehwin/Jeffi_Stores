import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

// React Flow needs a real layout engine; the mock draws each node through its registered component.
vi.mock('@xyflow/react', () => ({
  ReactFlow: ({ nodes, nodeTypes, children }: any) => (
    <div data-testid="canvas">
      {nodes.map((n: any) => {
        const C = nodeTypes[n.type]
        return <C key={n.id} id={n.id} data={n.data} selected={!!n.selected} />
      })}
      {children}
    </div>
  ),
  ReactFlowProvider: ({ children }: any) => children,
  Background: () => null,
  Controls: () => null,
  MiniMap: () => null,
  Handle: ({ id, type }: any) => <span data-handle={id} data-handle-type={type} />,
  Position: { Left: 'left', Right: 'right' },
  MarkerType: { ArrowClosed: 'arrowclosed' },
  applyNodeChanges: (_c: unknown, n: unknown) => n,
  applyEdgeChanges: (_c: unknown, e: unknown) => e,
  useReactFlow: () => ({ screenToFlowPosition: (p: unknown) => p, fitView: () => {} }),
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/workflows/w1',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/contexts/AdminScopesContext', () => ({ useCanWrite: () => true }))
vi.mock('@/components/admin/kit/toast', () => ({ useActionToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

vi.mock('@controller/components/outreach/workflows/TestRunForm', () => ({
  default: (p: { workflowId: string; inputs: { name: string }[]; subject: string | null }) => <div data-testid="test-run-form">{JSON.stringify({ workflowId: p.workflowId, inputs: p.inputs.map(i => i.name), subject: p.subject })}</div>,
}))

import WfNode from '@controller/components/outreach/workflows/WfNode'
import WorkflowEditorClient from '@controller/components/outreach/workflows/WorkflowEditorClient'

const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })

describe('WfNode', () => {
  it('draws one labelled source handle per port, dynamic ones included, and a target handle', () => {
    const { container } = render(<WfNode {...({ id: 'sw', data: { node: node('sw', 'logic.switch', { value: 'x', cases: ['yes', 'no'] }), summary: 'by x' }, selected: false } as any)} />)
    expect(screen.getByText('by x')).toBeTruthy()
    const sources = [...container.querySelectorAll('[data-handle-type="source"]')].map(h => h.getAttribute('data-handle'))
    expect(sources).toEqual(['yes', 'no', 'default'])
    expect(container.querySelector('[data-handle-type="target"]')).not.toBeNull()
  })

  it('gives a trigger no target handle and marks an invalid node', () => {
    const { container, rerender } = render(<WfNode {...({ id: 't', data: { node: node('t', 'trigger.manual') }, selected: false } as any)} />)
    expect(container.querySelector('[data-handle-type="target"]')).toBeNull()
    rerender(<WfNode {...({ id: 'w', data: { node: node('w', 'whatsapp.template'), invalid: true }, selected: false } as any)} />)
    expect(screen.getByTestId('wf-node-w').getAttribute('data-invalid')).toBe('true')
  })
})

describe('WorkflowEditorClient', () => {
  const detail = {
    workflow: {
      id: 'w1', name: 'Intro to leads', status: 'draft', scope: 'outreach', current_version_id: null, archived_at: null,
      draft_graph: { nodes: [node('t', 'trigger.manual'), node('w', 'whatsapp.template')], edges: [{ id: 'e1', from: 't', fromPort: 'out', to: 'w' }] },
    },
    versions: [],
  }
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = url.endsWith('/options') ? { agents: [], lists: [], templates: [], smsTemplates: [], tools: [] } : url.includes('/runs') ? { runs: [] } : detail
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
      })
    )
  })

  it('loads the draft onto the canvas and flags the node that is missing a required field', async () => {
    render(<WorkflowEditorClient workflowId="w1" />)
    expect(await screen.findByDisplayValue('Intro to leads')).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('wf-node-w')).toBeTruthy())
    expect(screen.getByTestId('wf-node-t')).toBeTruthy()
    await waitFor(() => expect(screen.getByTestId('wf-node-w').getAttribute('data-invalid')).toBe('true'))
    expect(screen.getByTestId('wf-node-t').getAttribute('data-invalid')).toBeNull()
  })

  it('draws sticky notes as their own nodes, shows issue badges and the canvas tools (WP3.3)', async () => {
    const withNote = { ...detail, workflow: { ...detail.workflow, draft_graph: { ...detail.workflow.draft_graph, notes: [{ id: 'note_1', text: 'Remember **this**', position: { x: 0, y: 200 } }] } } }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = url.endsWith('/options') ? { agents: [], lists: [], templates: [], smsTemplates: [], tools: [] } : url.includes('/runs') ? { runs: [] } : withNote
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
      })
    )
    render(<WorkflowEditorClient workflowId="w1" />)
    expect(await screen.findByTestId('wf-note-note_1')).toBeTruthy()
    expect(screen.getByText('this').tagName).toBe('STRONG')
    await waitFor(() => expect(screen.getByTestId('wf-errors-w')).toBeTruthy())
    expect(screen.getByRole('toolbar', { name: 'Canvas tools' })).toBeTruthy()
    expect((screen.getByLabelText('Undo') as HTMLButtonElement).disabled).toBe(true)
  })

  it('has no audience control, and Test run works on an unpublished draft with the trigger inputs', async () => {
    render(<WorkflowEditorClient workflowId="w1" />)
    await screen.findByDisplayValue('Intro to leads')
    expect(screen.queryByLabelText('Audience')).toBeNull()
    const test = screen.getByLabelText('Test run') as HTMLButtonElement
    expect(test.disabled).toBe(false)
    fireEvent.click(test)
    const form = await screen.findByTestId('test-run-form')
    expect(JSON.parse(form.textContent!).workflowId).toBe('w1')
    expect(JSON.parse(form.textContent!).inputs).toContain('phone')
  })

  it('offers to group a loose call with its parts, in one step that undo takes back', async () => {
    const graph = { nodes: [node('t', 'trigger.manual'), node('call', 'call.place'), node('agent', 'agent.voice')], edges: [{ id: 'a', from: 'agent', fromPort: 'agent', to: 'call', kind: 'agent' }] }
    const loose = { ...detail, workflow: { ...detail.workflow, draft_graph: graph } }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = url.endsWith('/options') ? { agents: [], lists: [], templates: [], smsTemplates: [], tools: [] } : url.includes('/runs') ? { runs: [] } : loose
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
      })
    )
    render(<WorkflowEditorClient workflowId="w1" />)
    const hint = await screen.findByTestId('group-calls-hint')
    fireEvent.click(hint.querySelector('button')!)
    await waitFor(() => expect(screen.queryByTestId('group-calls-hint')).toBeNull())
    fireEvent.click(screen.getByLabelText('Undo'))
    expect(await screen.findByTestId('group-calls-hint')).toBeTruthy()
  })
})
