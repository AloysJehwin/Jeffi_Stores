import { useRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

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

import DataTree from '@controller/components/outreach/workflows/ndv/DataTree'
import ExpressionInput from '@controller/components/outreach/workflows/ndv/ExpressionInput'
import JsonView from '@controller/components/outreach/workflows/ndv/JsonView'
import NodeDataPanel from '@controller/components/outreach/workflows/ndv/NodeDataPanel'
import RunPicker from '@controller/components/outreach/workflows/ndv/RunPicker'
import SchemaView from '@controller/components/outreach/workflows/ndv/SchemaView'
import TableView from '@controller/components/outreach/workflows/ndv/TableView'
import { completionsFor, fallbackInput, NDV_MIME, NdvContext, pinnedInput, scopeOfSample, schemaRows, tokenFor, type NdvTarget, type Sample } from '@controller/components/outreach/workflows/ndv/data'
import Inspector from '@controller/components/outreach/workflows/Inspector'
import { nodeSpec } from '@controller/lib/outreach/workflows/node-manifest'

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ runs: [{ id: 'r1', status: 'completed', source: 'manual', startedAt: '2026-12-01T10:00:00Z', test: true }] }) }) as Response),
  )
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const sample: Sample = {
  run: { id: 'r1', status: 'completed', source: 'manual', startedAt: '2026-12-01T10:00:00Z', test: true },
  context: { trigger: { kind: 'manual', data: { city: 'Pune' } }, vars: { n: 2 }, nodes: { call_api: { ok: true, status: 200, items: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] } } },
  contact: { name: 'Asha' },
  steps: [{ id: '1', node_id: 'call_api', node_type: 'http.request', status: 'ok', port: 'ok', attempt: 1, seq: 1, started_at: '', finished_at: '', error: null, output: { ok: true, status: 200, items: [{ id: 1, name: 'A' }, { id: 2, name: 'B' }] } }],
}

const panel = (over: Partial<React.ComponentProps<typeof NodeDataPanel>> = {}) => (
  <NodeDataPanel nodeId="call_api" spec={nodeSpec('http.request')!} nodeIds={['call_api', 'prev']} nodeTypes={{ prev: 'ai.classify' }} sample={null} runId={null} onRunChange={() => {}} onPick={() => {}} {...over} />
)

describe('schema view', () => {
  it('lists the fields a node type declares when there is no run', () => {
    render(panel())
    expect(screen.getByLabelText('Insert {{nodes.call_api.status}}')).toBeTruthy()
    expect(screen.getByLabelText('Insert {{nodes.call_api.body}}')).toBeTruthy()
  })

  it('lists the fields of a node that has not run in the input tree, from its manifest', () => {
    render(panel())
    fireEvent.click(screen.getByRole('button', { name: 'Input' }))
    expect(screen.getByLabelText('Insert {{nodes.prev.label}}')).toBeTruthy()
  })

  it('shows the real output, a table for a list of objects, and the picked run', async () => {
    render(panel({ sample, workflowId: 'w1' }))
    expect(screen.getByLabelText('Insert {{nodes.call_api.items.0.name}}')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }))
    expect(screen.getByTestId('json-view')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Table' })).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('option', { name: /completed/ })).toBeTruthy())
  })

  it('shows the error code and the failed request without headers, and copies it as JSON', () => {
    const writeText = vi.fn()
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    const failed = { ...sample, steps: [{ ...sample.steps[0], status: 'error', error: 'http_500', output: { ok: false, status: 500, error: 'http_500' }, http: [{ message: 'POST x → 500', data: { method: 'POST', url: 'https://x.test/a?token=abc', status: 500, request: { headers: { authorization: 'Bearer z' } }, response: { body: { oops: true } } } }] }] }
    render(panel({ sample: failed }))
    const err = screen.getByTestId('ndv-error')
    expect(within(err).getByText('http_500')).toBeTruthy()
    const req = screen.getByTestId('ndv-error-request').textContent ?? ''
    expect(req).toContain('POST https://x.test/a → 500')
    expect(req).not.toContain('token=abc')
    expect(req).not.toContain('Bearer')
    fireEvent.click(within(err).getByText('Copy as JSON'))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('"code": "http_500"'))
  })

  it('keeps an output over a megabyte behind show', () => {
    const big = { ...sample, steps: [{ ...sample.steps[0], output: { blob: 'x'.repeat(1_100_000) } }] }
    render(panel({ sample: big }))
    expect(screen.getByText(/Large output/)).toBeTruthy()
    fireEvent.click(screen.getByText('show'))
    expect(screen.getByLabelText('Insert {{nodes.call_api.blob}}')).toBeTruthy()
  })

  it('renders the other views on their own', () => {
    render(
      <>
        <JsonView value={{ a: { b: 1 } }} root="vars" />
        <TableView rows={[{ id: 1, name: 'A' }]} />
        <SchemaView rows={schemaRows({ x: 1 })} root="vars" />
        <DataTree sample={sample} selfId="z" nodeIds={['call_api']} view="schema" onPick={() => {}} />
      </>,
    )
    expect(screen.getAllByLabelText('Insert {{vars.x}}').length).toBe(1)
    expect(screen.getByTestId('table-view')).toBeTruthy()
    expect(screen.getByLabelText('Insert {{nodes.call_api.status}}')).toBeTruthy()
  })
})

describe('the scope a preview reads', () => {
  it('has the run input, the previous node as json and the recipient', () => {
    const withPrev = { ...sample, context: { ...sample.context!, prev: 'call_api' }, contact: { phone: '+91******10', language: 'ta' } }
    const scope = scopeOfSample(withPrev)!
    expect(scope.input).toEqual({ city: 'Pune' })
    expect(scope.json).toEqual(sample.context!.nodes.call_api)
    expect(scope.recipient).toEqual({ phone: '+91******10', language: 'ta' })
    expect(Object.keys(scope).sort()).toEqual(['contact', 'env', 'input', 'json', 'lead', 'nodes', 'recipient', 'run', 'trigger', 'vars'])
  })

  it('without a run it reads the fallback input, and nothing without either', () => {
    expect(scopeOfSample(null)).toBeNull()
    expect(scopeOfSample(null, { google_rating: 4.6 })!.input).toEqual({ google_rating: 4.6 })
  })

  it('the fallback is the first pinned sample row, else an example row', () => {
    const trigger = (config: Record<string, unknown>) => ({ nodes: [{ id: 't', type: 'trigger.manual', config, position: { x: 0, y: 0 } }], edges: [] })
    expect(fallbackInput(trigger({ sample: [{ phone: '+919000000012' }, { phone: 'b' }] }))).toEqual({ phone: '+919000000012' })
    expect(fallbackInput(trigger({ inputs: [{ name: 'city', type: 'text', example: 'Madurai' }] }))).toMatchObject({ city: 'Madurai' })
    expect(fallbackInput(undefined)).toEqual({})
  })

  it('Test step sends only the pinned row, never the examples', () => {
    const trigger = (config: Record<string, unknown>) => ({ nodes: [{ id: 't', type: 'trigger.manual', config, position: { x: 0, y: 0 } }], edges: [] })
    expect(pinnedInput(trigger({ sample: [{ phone: '+919000000012' }], inputs: [{ name: 'city', type: 'text', example: 'Madurai' }] }))).toEqual({ phone: '+919000000012' })
    expect(pinnedInput(trigger({ inputs: [{ name: 'city', type: 'text', example: 'Madurai' }] }))).toBeUndefined()
    expect(pinnedInput(undefined)).toBeUndefined()
  })
})

describe('tokens', () => {
  it('builds a template path or an expression path', () => {
    expect(tokenFor('nodes', ['a', 'items', 0, 'name'], false)).toBe('{{nodes.a.items.0.name}}')
    expect(tokenFor('nodes', ['a', 'items', 0, 'name'], true)).toBe('$nodes.a.items[0].name')
    expect(tokenFor('trigger', ['data', 'first-name'], true)).toBe('$trigger.data.`first-name`')
  })

  it('completes scope names, functions and fields', () => {
    const scope = { nodes: { a: { status: 1 } }, trigger: { data: { city: 'P' } } }
    expect(completionsFor('$tr', scope)).toContain('$trigger')
    expect(completionsFor('x + $da', scope)).toContain('$date')
    expect(completionsFor('$trigger.data.c', scope)).toEqual(['city'])
    expect(completionsFor('$nodes.', scope, { b: ['k'] }).sort()).toEqual(['a', 'b'])
  })
})

function Harness({ initial, scope }: { initial: string; scope?: Record<string, unknown> | null }) {
  const [v, setV] = useState(initial)
  const target = useRef<NdvTarget | null>(null)
  return (
    <NdvContext.Provider value={{ scope: scope ?? null, target, nodeKeys: {} }}>
      <ExpressionInput label="Message" value={v} onChange={x => setV(String(x))} />
      <SchemaView rows={schemaRows({ status: 200 })} root="nodes" prefix={['a']} onPick={(root, segs) => target.current?.insert(tokenFor(root, segs, target.current.expression))} />
      <output data-testid="value">{v}</output>
    </NdvContext.Provider>
  )
}

describe('mapping into a field', () => {
  it('click inserts a template path into a text field', () => {
    render(<Harness initial="Hi " />)
    fireEvent.focus(screen.getByLabelText('Message'))
    fireEvent.click(screen.getByLabelText('Insert {{nodes.a.status}}'))
    expect(screen.getByTestId('value').textContent).toBe('Hi {{nodes.a.status}}')
  })

  it('click inserts an expression path into an expression field', () => {
    render(<Harness initial="{{= 1 + }}" />)
    fireEvent.focus(screen.getByLabelText('Message'))
    fireEvent.click(screen.getByLabelText('Insert {{nodes.a.status}}'))
    expect(screen.getByTestId('value').textContent).toBe('{{= 1 +$nodes.a.status }}')
  })

  it('a drop inserts the right token for each kind of field', () => {
    const drop = (el: Element) => fireEvent.drop(el, { dataTransfer: { types: [NDV_MIME], getData: (t: string) => (t === NDV_MIME ? JSON.stringify({ root: 'nodes', segments: ['a', 'status'] }) : '') } })
    const text = render(<Harness initial="" />)
    drop(text.getByTestId('expression-input'))
    expect(text.getByTestId('value').textContent).toBe('{{nodes.a.status}}')
    cleanup()
    const expr = render(<Harness initial="{{= count( ) }}" />)
    drop(expr.getByTestId('expression-input'))
    expect(expr.getByTestId('value').textContent).toContain('$nodes.a.status')
  })

  it('the toggle turns a text field into an expression and back', () => {
    render(<Harness initial="hello" />)
    fireEvent.click(screen.getByRole('button', { name: 'Expression' }))
    expect(screen.getByTestId('value').textContent).toBe('{{= "hello" }}')
    fireEvent.click(screen.getByRole('button', { name: 'Fixed' }))
    expect(screen.getByTestId('value').textContent).toBe('hello')
  })
})

describe('live result', () => {
  const scope = { nodes: { a: { n: 2 } }, trigger: { data: { city: 'Pune' } } }

  it('shows the value of an expression against the run', async () => {
    render(<Harness initial="{{= $nodes.a.n + 1 }}" scope={scope} />)
    await waitFor(() => expect(screen.getByTestId('expr-preview').textContent).toContain('3'))
  })

  it('shows the rendered text of a template', async () => {
    render(<Harness initial="Hi {{trigger.data.city}}" scope={scope} />)
    await waitFor(() => expect(screen.getByTestId('expr-preview').textContent).toContain('Hi Pune'))
  })

  it('shows the error of a broken expression', async () => {
    render(<Harness initial="{{= $nodes.a.n + }}" scope={scope} />)
    await waitFor(() => expect(screen.getByTestId('expr-error')).toBeTruthy())
  })

  it('suggests names while typing an expression', () => {
    render(<Harness initial="{{= $tr }}" scope={scope} />)
    const input = screen.getByLabelText('Message') as HTMLInputElement
    fireEvent.focus(input)
    input.setSelectionRange(5, 5)
    fireEvent.select(input)
    expect(screen.getByRole('option', { name: '$trigger' })).toBeTruthy()
  })
})

describe('run picker', () => {
  it('lists the runs and reports the pick', async () => {
    const onChange = vi.fn()
    render(<RunPicker workflowId="w1" runId={null} onChange={onChange} />)
    await waitFor(() => expect(screen.getByRole('option', { name: /completed/ })).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Run'), { target: { value: 'r1' } })
    expect(onChange).toHaveBeenCalledWith('r1')
  })
})

describe('Inspector wiring', () => {
  const opts = { agents: [], lists: [], whatsappTemplates: [], smsTemplates: [], tools: [] }
  const node = { id: 'send', type: 'whatsapp.text', config: {}, position: { x: 0, y: 0 } }

  it('hands the picked run and the node to ndvActions, and keeps the run itself without onRunChange', async () => {
    const actions = vi.fn((_n: unknown, runId: string | null) => <span data-testid="act">{runId ?? 'latest'}</span>)
    render(<Inspector node={node as any} nodeIds={['send', 'call_api']} nodeTypes={{ call_api: 'http.request' }} options={opts} workflowId="w1" onChange={() => {}} onDelete={() => {}} ndvActions={actions} />)
    expect(screen.getByTestId('act').textContent).toBe('latest')
    await waitFor(() => expect(screen.getByRole('option', { name: /completed/ })).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Run'), { target: { value: 'r1' } })
    await waitFor(() => expect(screen.getByTestId('act').textContent).toBe('r1'))
  })

  it('reports the pick through onRunChange when it is given', async () => {
    const onRunChange = vi.fn()
    render(<Inspector node={node as any} nodeIds={['send']} options={opts} workflowId="w1" runId="r1" onRunChange={onRunChange} onChange={() => {}} onDelete={() => {}} />)
    await waitFor(() => expect(screen.getByRole('option', { name: /completed/ })).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Run'), { target: { value: '' } })
    expect(onRunChange).toHaveBeenCalledWith(null)
  })
})
