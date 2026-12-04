import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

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
vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ value, onChange, options, ...rest }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => (
    <select aria-label={(rest as { ariaLabel?: string }).ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map(o => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
}))

// The dropdown multi-select's popup needs a layout engine; the stub lists its options as pressable buttons.
vi.mock('@/components/ui/Select', () => ({
  MultiSelect: ({ value, onChange, options, disabled, 'aria-label': label }: any) => (
    <div role="group" aria-label={label}>
      {options.map((o: any) => (
        <button key={o.value} type="button" aria-pressed={value.includes(o.value)} disabled={disabled} onClick={() => onChange(value.includes(o.value) ? value.filter((v: string) => v !== o.value) : [...value, o.value])}>
          {o.label}
        </button>
      ))}
    </div>
  ),
}))

import ApprovalBar, { pendingApproval } from '@controller/components/outreach/workflows/ApprovalBar'
import Inspector from '@controller/components/outreach/workflows/Inspector'
import MultiSelectField from '@controller/components/outreach/workflows/params/MultiSelectField'
import ParamField from '@controller/components/outreach/workflows/params/ParamField'
import WfNode from '@controller/components/outreach/workflows/WfNode'
import WorkflowEditorClient from '@controller/components/outreach/workflows/WorkflowEditorClient'
import { nodeSummary } from '@controller/components/outreach/workflows/graph-utils'
import { NODE_MANIFEST, nodeSpec, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { EMPTY_OPTIONS } from '@controller/components/outreach/workflows/types'

afterEach(cleanup)

const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, config, position: { x: 0, y: 0 } })
const field = (key: string, type: string) => nodeSpec(type)!.fields.find(f => f.key === key) as FieldSpec

describe('the multi-select field', () => {
  const options = [
    { value: 'mon', label: 'Monday' },
    { value: 'tue', label: 'Tuesday' },
    { value: 'wed', label: 'Wednesday' },
  ]

  it('shows which options are chosen and toggles one on, keeping the options’ order', () => {
    const onChange = vi.fn()
    render(<MultiSelectField label="Days" value={['wed']} options={options} onChange={onChange} />)
    expect(screen.getByRole('button', { name: 'Wednesday' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Monday' }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Monday' }))
    expect(onChange).toHaveBeenCalledWith(['mon', 'wed'])
  })

  it('toggles one off, and starts from nothing for a value that is not a list', () => {
    const onChange = vi.fn()
    const { rerender } = render(<MultiSelectField label="Days" value={['mon', 'tue']} options={options} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: 'Monday' }))
    expect(onChange).toHaveBeenLastCalledWith(['tue'])
    rerender(<MultiSelectField label="Days" value={undefined} options={options} onChange={onChange} />)
    expect(screen.getAllByRole('button').every(b => b.getAttribute('aria-pressed') === 'false')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Tuesday' }))
    expect(onChange).toHaveBeenLastCalledWith(['tue'])
  })

  it('does not change anything when disabled', () => {
    const onChange = vi.fn()
    render(<MultiSelectField label="Days" value={[]} options={options} onChange={onChange} disabled />)
    fireEvent.click(screen.getByRole('button', { name: 'Monday' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('ParamField draws a multiselect field from the manifest, and the Inspector saves it on the node', () => {
    const onField = vi.fn()
    render(<ParamField spec={field('events', 'wait.any')} value={['whatsapp.reply']} onChange={onField} options={EMPTY_OPTIONS} />)
    expect(screen.getByRole('button', { name: 'WhatsApp reply' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('button', { name: 'Approval decided' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Call ended' }))
    expect(onField).toHaveBeenCalledWith(['whatsapp.reply', 'call.ended'])
    cleanup()

    const onChange = vi.fn()
    render(<Inspector node={node('w', 'wait.any', { events: ['whatsapp.reply'], timeoutMinutes: 60 })} nodeIds={['t']} options={EMPTY_OPTIONS} onChange={onChange} onDelete={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Custom event (by name)' }))
    expect(onChange).toHaveBeenCalledWith({ config: { events: ['whatsapp.reply', 'custom'], timeoutMinutes: 60 } })
  })
})

describe('canvas summaries for the second wave', () => {
  const s = (type: string, config: Record<string, unknown>) => nodeSummary(node('n', type, config))

  it('has a line for every new node', () => {
    expect(s('flow.dedupe', { window: 30, key: 'order' })).toBe('Once per 30 days · order')
    expect(s('flow.dedupe', { window: 0 })).toBe('Once per contact, ever')
    expect(s('flow.business_hours', { days: ['mon', 'tue'], start: '09:30', end: '18:00' })).toBe('09:30–18:00 IST · 2 days')
    expect(s('wait.any', { events: ['whatsapp.reply', 'custom'], timeoutMinutes: 60 })).toBe('whatsapp.reply / custom · 60 min')
    expect(s('event.emit', { name: 'helpdesk.closed' })).toBe('helpdesk.closed')
    expect(s('data.math', { name: 'total', expression: '1 + 2' })).toBe('total = 1 + 2')
    expect(s('data.random', { mode: 'integer', min: 1, max: 6 })).toBe('1 to 6')
    expect(s('data.random', { mode: 'pick', values: ['a', 'b'] })).toBe('a, b')
    expect(s('data.json', { mode: 'stringify', name: 'payload' })).toBe('stringify → payload')
    expect(s('ai.score', { rubric: 'Wants a site' })).toBe('Wants a site')
    expect(s('ai.decide', { question: 'Is it a refund?' })).toBe('Is it a refund?')
    expect(s('ai.answer', { question: '{{nodes.last_reply.text}}' })).toBe('{{nodes.last_reply.text}}')
    expect(s('ai.moderate', { text: '{{nodes.last_reply.text}}' })).toBe('{{nodes.last_reply.text}}')
    expect(s('contact.check', { channel: 'call' })).toBe('Can we reach them: call')
    expect(s('store.review_request', {})).toBe('First unreviewed product')
    expect(s('store.product_link', { product: 'mug' })).toBe('mug')
    expect(s('store.track_shipment', {})).toBe('This run’s order')
    expect(s('store.product_search', { query: 'steel mug' })).toBe('steel mug')
    expect(s('store.checkout_link', { via: 'sms' })).toBe('sms')
    expect(s('store.cod_confirm', { confirmed: 'no' })).toBe('Refused')
    expect(s('support.ticket', { summary: 'Parcel late' })).toBe('Parcel late')
    expect(s('human.task', { title: 'Call Ravi' })).toBe('Call Ravi')
  })

  it('says what is missing for the nodes that cannot work empty', () => {
    expect(s('event.emit', {})).toBe('Name the event')
    expect(s('data.random', { mode: 'pick' })).toBe('Add values')
    expect(s('ai.decide', {})).toBe('Ask a question')
    expect(s('human.task', {})).toBe('Name the task')
    expect(s('wait.any', {})).toContain('pick events')
  })

  it('every node in the manifest has a summary function that does not throw on an empty config', () => {
    for (const type of Object.keys(NODE_MANIFEST)) expect(typeof nodeSummary(node('n', type, {})), type).toBe('string')
  })
})

describe('a wait.any node on the canvas', () => {
  it('draws one exit per chosen event and the timeout', () => {
    const { container } = render(<WfNode {...({ id: 'w', data: { node: node('w', 'wait.any', { events: ['whatsapp.reply', 'custom'] }) }, selected: false } as any)} />)
    const sources = [...container.querySelectorAll('[data-handle-type="source"]')].map(h => h.getAttribute('data-handle'))
    expect(sources).toEqual(['whatsapp.reply', 'custom', 'timeout'])
  })
})

describe('the editor shows another workflow’s name on a Run workflow node', () => {
  beforeEach(() => {
    const detail = {
      workflow: {
        id: 'w1', name: 'Parent', status: 'draft', scope: 'outreach', current_version_id: null, archived_at: null,
        draft_graph: { nodes: [node('t', 'trigger.manual'), node('sub', 'flow.subworkflow', { workflowId: 'w2', wait: true, timeoutMinutes: 60 })], edges: [{ id: 'e1', from: 't', fromPort: 'out', to: 'sub' }] },
      },
      versions: [],
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = url.endsWith('/options')
          ? { agents: [], workflows: [{ id: 'w2', name: 'Follow-up flow', status: 'active' }], lists: [], whatsappTemplates: [], smsTemplates: [], tools: [] }
          : url.includes('/runs')
            ? { runs: [] }
            : detail
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
      })
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('instead of "Workflow selected"', async () => {
    render(<WorkflowEditorClient workflowId="w1" />)
    await waitFor(() => expect(screen.getByTestId('wf-node-sub')).toBeTruthy())
    await waitFor(() => expect(screen.getByText('Follow-up flow')).toBeTruthy())
    expect(screen.queryByText('Workflow selected')).toBeNull()
  })
})

describe('the run view lets staff mark a task done', () => {
  const calls: { url: string; init?: RequestInit }[] = []
  const run = (nodes: Record<string, unknown>, over: Record<string, unknown> = {}) =>
    ({ id: 'r1', status: 'waiting', wait: { event: 'approval.decided', nodeId: 'task', match: {}, timeoutAt: null }, context: { trigger: { kind: 'x', data: {} }, vars: {}, nodes }, ...over }) as any
  const TASK = { status: 'pending', task: true, title: 'Call Ravi', details: 'Parcel late', assignee: 'Support' }

  beforeEach(() => {
    calls.length = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return { ok: true, json: async () => ({ ok: true }) } as Response
      })
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  it('reads a task from the node’s output, with its assignee', () => {
    expect(pendingApproval(run({ task: TASK }))).toEqual({ nodeId: 'task', title: 'Call Ravi', details: 'Parcel late', needed: 1, given: 0, task: true, assignee: 'Support' })
    expect(pendingApproval(run({ task: { task: true } }))).toMatchObject({ title: 'Task for the team', task: true })
  })

  it('an approval has no task marker', () => {
    expect(pendingApproval(run({ task: { title: 'Refund', approvalsNeeded: 1, approvals: [] } }))).not.toHaveProperty('task')
  })

  it('shows "Mark done" and not approve or reject for a task', () => {
    render(<ApprovalBar run={run({ task: TASK })} onDecided={() => {}} />)
    expect(screen.getByRole('group', { name: 'Task for the team' })).toBeTruthy()
    expect(screen.getByText('Call Ravi')).toBeTruthy()
    expect(screen.getByText('For Support')).toBeTruthy()
    expect(screen.getByText('Parcel late')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Mark done/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Approve/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /Reject/ })).toBeNull()
  })

  it('posts the done decision with the note, then tells its parent to reload', async () => {
    const onDecided = vi.fn()
    render(<ApprovalBar run={run({ task: TASK })} onDecided={onDecided} />)
    fireEvent.change(screen.getByLabelText('Note for the decision'), { target: { value: ' called him ' } })
    fireEvent.click(screen.getByRole('button', { name: /Mark done/ }))
    await waitFor(() => expect(onDecided).toHaveBeenCalled())
    expect(calls[0].url).toBe('/api/admin/ecom/outreach/workflows/runs/r1/decision')
    expect(JSON.parse(calls[0].init!.body as string)).toEqual({ nodeId: 'task', decision: 'done', note: 'called him' })
  })

  it('an approval keeps its two buttons and no "Mark done"', () => {
    render(<ApprovalBar run={run({ task: { title: 'Refund', approvalsNeeded: 2, approvals: [{ by: 'a' }] } })} onDecided={() => {}} />)
    expect(screen.getByRole('group', { name: 'Approval needed' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Approve/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Reject/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Mark done/ })).toBeNull()
    expect(screen.getByText('1 of 2 approvals so far')).toBeTruthy()
  })
})
