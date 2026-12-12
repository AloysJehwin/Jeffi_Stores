import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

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

const evaluateItems = vi.fn()
vi.mock('@controller/components/outreach/workflows/items/api', () => ({ evaluateItems: (...a: unknown[]) => evaluateItems(...a) }))

import ExprEditor from '@controller/components/outreach/workflows/items/ExprEditor'
import ExpressionModal from '@controller/components/outreach/workflows/items/ExpressionModal'
import ResultLine from '@controller/components/outreach/workflows/items/ExpressionPreview'
import InputPane from '@controller/components/outreach/workflows/items/InputPane'
import ItemsDataView from '@controller/components/outreach/workflows/items/ItemsDataView'
import ItemsExpressionInput from '@controller/components/outreach/workflows/items/ItemsExpressionInput'
import OutputPane from '@controller/components/outreach/workflows/items/OutputPane'
import { ItemsCtx, ItemsProvider, useItemsCtx, type InsertTarget } from '@controller/components/outreach/workflows/items/context'
import { inputView, outputView } from '@controller/components/outreach/workflows/items/run-model'
import type { Item, NodeRun, RunData } from '@controller/lib/outreach/workflows/items/types'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, config: Record<string, unknown> = {}): WorkflowNode => ({ id, type, config, position: { x: 0, y: 0 } })
const graph: WorkflowGraph = {
  engine: 'items',
  nodes: [node('t', 'core.manualTrigger'), node('s', 'core.set'), node('i', 'core.if')],
  edges: [{ id: 'e1', from: 't', fromPort: 'out', to: 's' }],
}
const items: Item[] = [{ json: { name: 'Asha', city: 'Pune' } }, { json: { name: 'Ravi', city: 'Delhi' } }]
const run = (over: Partial<NodeRun> = {}): NodeRun => ({ startTime: 0, executionTime: 12, status: 'success', output: [items], source: [], ...over })
const runData: RunData = { t: [run()] }

beforeEach(() => {
  evaluateItems.mockReset()
  evaluateItems.mockResolvedValue({ ok: true, value: 'Pune', type: 'string', text: 'Pune' })
})
afterEach(cleanup)

const provide = (ui: React.ReactNode, over: Partial<React.ComponentProps<typeof ItemsProvider>> = {}) => (
  <ItemsProvider workflowId="w1" graph={graph} nodeId="s" runData={runData} {...over}>
    {ui}
  </ItemsProvider>
)

describe('ItemsProvider', () => {
  const Probe = () => {
    const c = useItemsCtx()
    return (
      <div>
        <span data-testid="idx">{c?.itemIndex}</span>
        <span data-testid="count">{c?.inputCount}</span>
        <button type="button" onClick={() => c?.setItemIndex(9)}>jump</button>
      </div>
    )
  }

  it('reads the input count from the run and clamps the picked item to it', () => {
    render(provide(<Probe />))
    expect(screen.getByTestId('count').textContent).toBe('2')
    fireEvent.click(screen.getByText('jump'))
    expect(screen.getByTestId('idx').textContent).toBe('1')
  })

  it('takes a given input count and target ref, and is absent outside a provider', () => {
    const target: React.MutableRefObject<InsertTarget | null> = { current: null }
    render(provide(<Probe />, { inputCount: 5, target }))
    expect(screen.getByTestId('count').textContent).toBe('5')
    cleanup()
    render(
      <ItemsCtx.Provider value={null}>
        <Probe />
      </ItemsCtx.Provider>,
    )
    expect(screen.getByTestId('count').textContent).toBe('')
  })
})

describe('ExprEditor', () => {
  it('shows the text, marks the {{ }} segments and reports edits', () => {
    const onChange = vi.fn()
    const { container } = render(<ExprEditor value="Hi {{ $json.name }}!" onChange={onChange} label="Greeting" />)
    expect((screen.getByLabelText('Greeting') as HTMLTextAreaElement).value).toBe('Hi {{ $json.name }}!')
    expect(container.querySelector('mark')?.textContent).toBe('{{ $json.name }}')
    fireEvent.change(screen.getByLabelText('Greeting'), { target: { value: 'Bye' } })
    expect(onChange).toHaveBeenCalledWith('Bye')
  })

  it('forwards its ref to the textarea and honours disabled', () => {
    const ref = createRef<HTMLTextAreaElement>()
    render(<ExprEditor ref={ref} value="" onChange={() => {}} label="Box" disabled />)
    expect(ref.current).toBe(screen.getByLabelText('Box'))
    expect((ref.current as HTMLTextAreaElement).disabled).toBe(true)
  })
})

describe('ResultLine', () => {
  it('renders nothing without a preview', () => {
    const { container } = render(<ResultLine preview={null} />)
    expect(container.innerHTML).toBe('')
  })

  it('shows the value with its type, then the evaluating and error states', () => {
    const { rerender } = render(<ResultLine preview={{ ok: true, value: 'Pune', type: 'string', text: 'Pune' }} />)
    expect(screen.getByTestId('expr-preview').textContent).toBe('Pune')
    expect(screen.getByText('string')).toBeTruthy()
    rerender(<ResultLine preview={{ loading: true }} />)
    expect(screen.getByText('Evaluating')).toBeTruthy()
    rerender(<ResultLine preview={{ ok: false, error: 'x is not defined' }} />)
    expect(screen.getByTestId('expr-error').textContent).toBe('x is not defined')
  })

  it('steps through the input items when several reach the node', () => {
    render(provide(<ResultLine preview={{ ok: true, value: 1, type: 'number', text: '1' }} />))
    expect(screen.getByText('Item 0')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Next item' }))
    expect(screen.getByText('Item 1')).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Next item' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('ExpressionModal', () => {
  it('inserts a variable into the text and closes on Done or Escape', () => {
    const onChange = vi.fn()
    const onClose = vi.fn()
    render(provide(<ExpressionModal label="Value" text="abc" onChange={onChange} onClose={onClose} />))
    expect(screen.getByTestId('expression-modal')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /\$now/ }))
    expect(onChange).toHaveBeenCalledWith(expect.stringContaining('{{ $now }}'))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('lists the other nodes of the workflow to insert', () => {
    render(provide(<ExpressionModal label="Value" text="" onChange={() => {}} onClose={() => {}} />))
    expect(screen.getAllByRole('button', { name: /^\$\('/ }).length).toBe(2)
  })
})

describe('ItemsExpressionInput', () => {
  it('edits a fixed value and switches to an expression', () => {
    const onChange = vi.fn()
    render(<ItemsExpressionInput label="Name" value="Asha" onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ravi' } })
    expect(onChange).toHaveBeenLastCalledWith('Ravi')
    fireEvent.click(screen.getByRole('button', { name: 'Expression' }))
    expect(onChange).toHaveBeenLastCalledWith('=Asha')
  })

  it('shows an expression in the editor with its live result, and opens the big editor', async () => {
    render(provide(<ItemsExpressionInput label="City" value="={{ $json.city }}" onChange={() => {}} />))
    expect((screen.getByLabelText('City') as HTMLTextAreaElement).value).toBe('{{ $json.city }}')
    expect((await screen.findByTestId('expr-preview', {}, { timeout: 2000 })).textContent).toBe('Pune')
    expect(evaluateItems).toHaveBeenCalledWith('w1', expect.objectContaining({ nodeId: 's', expression: '={{ $json.city }}' }))
    fireEvent.click(screen.getByRole('button', { name: 'Open expression editor' }))
    expect(screen.getByTestId('expression-modal')).toBeTruthy()
  })

  it('goes back to a fixed value from the evaluated result', async () => {
    const onChange = vi.fn()
    render(provide(<ItemsExpressionInput label="City" value="={{ $json.city }}" onChange={onChange} />))
    await screen.findByTestId('expr-preview', {}, { timeout: 2000 })
    fireEvent.click(screen.getByRole('button', { name: 'Fixed' }))
    expect(onChange).toHaveBeenCalledWith('Pune')
  })
})

describe('ItemsDataView', () => {
  it('draws a table with a column per field and picks a field on click', () => {
    const onPick = vi.fn()
    render(<ItemsDataView items={items} view="table" onPick={onPick} />)
    const table = screen.getByTestId('items-table')
    expect(within(table).getAllByRole('row').length).toBe(3)
    fireEvent.click(within(table).getByRole('button', { name: 'city' }))
    expect(onPick).toHaveBeenCalledWith('json', ['city'])
  })

  it('draws one JSON block per item', () => {
    render(<ItemsDataView items={items} view="json" />)
    const json = screen.getByTestId('items-json')
    expect(within(json).getByText('Item 0')).toBeTruthy()
    expect(within(json).getByText('Item 1')).toBeTruthy()
  })

  it('draws the shared schema of the items', () => {
    render(<ItemsDataView items={items} view="schema" />)
    expect(screen.getByTestId('schema-view')).toBeTruthy()
    expect(screen.getAllByLabelText(/^Insert .*name/).length).toBeGreaterThan(0)
  })
})

describe('InputPane', () => {
  const pane = (over: Partial<React.ComponentProps<typeof InputPane>> = {}) => {
    const props = { view: 'table' as const, input: inputView(graph, runData, 's'), isTrigger: false, running: false, onView: vi.fn(), onParent: vi.fn(), onRun: vi.fn(), onExecutePrevious: vi.fn(), onPick: vi.fn(), ...over }
    render(<InputPane {...props} />)
    return props
  }

  it('shows the item count and the items that reached the node', () => {
    pane()
    const el = screen.getByTestId('ndv-input')
    expect(within(el).getByText('2 items')).toBeTruthy()
    expect(within(el).getByTestId('items-table')).toBeTruthy()
  })

  it('offers to execute the previous nodes when there is no data', () => {
    const props = pane({ input: inputView(graph, null, 's') })
    expect(screen.getByTestId('ndv-input-empty')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Execute previous nodes/ }))
    expect(props.onExecutePrevious).toHaveBeenCalledWith('t')
  })

  it('says a trigger has no input and switches the view', () => {
    const props = pane({ isTrigger: true })
    expect(screen.getByText('This node has no input.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'JSON' }))
    expect(props.onView).toHaveBeenCalledWith('json')
  })

  it('picks another run of the parent', () => {
    const twice: RunData = { t: [run(), run()] }
    const props = pane({ input: inputView(graph, twice, 's') })
    fireEvent.change(screen.getByLabelText('Run'), { target: { value: '0' } })
    expect(props.onRun).toHaveBeenCalledWith(0)
  })
})

describe('OutputPane', () => {
  const ifNode = node('i', 'core.if')
  const pane = (over: Partial<React.ComponentProps<typeof OutputPane>> = {}) => {
    const props = { node: node('s', 'core.set'), out: outputView({ s: [run()] }, 's'), pinned: null, view: 'table' as const, port: 0, running: false, onView: vi.fn(), onPort: vi.fn(), onRun: vi.fn(), onPin: vi.fn(), onExecute: vi.fn(), ...over }
    render(<OutputPane {...props} />)
    return props
  }

  it('asks to execute the node when it has not run', () => {
    const props = pane({ out: outputView(null, 's') })
    expect(screen.getByTestId('ndv-output-empty')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Execute step' }))
    expect(props.onExecute).toHaveBeenCalled()
  })

  it('shows the items and pins them as plain objects', () => {
    const props = pane()
    expect(screen.getByText('2 items')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Pin data/ }))
    expect(props.onPin).toHaveBeenCalledWith([{ json: items[0].json }, { json: items[1].json }])
  })

  it('shows pinned data with an unpin button', () => {
    const props = pane({ pinned: [{ json: { a: 1 } }] })
    expect(screen.getByText('This output is pinned: the node does not run, it passes these items on.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Unpin data/ }))
    expect(props.onPin).toHaveBeenCalledWith(null)
  })

  it('shows the error of a failed run', () => {
    pane({ out: outputView({ s: [run({ status: 'error', output: [[]], error: { message: 'Boom', itemIndex: 1 } })] }, 's') })
    const alert = screen.getByTestId('ndv-error')
    expect(within(alert).getByText('Boom')).toBeTruthy()
    expect(within(alert).getByText('Item 1')).toBeTruthy()
  })

  it('edits the output as JSON, refuses bad JSON and pins good JSON', () => {
    const props = pane()
    fireEvent.click(screen.getByRole('button', { name: /Edit output/ }))
    const box = screen.getByRole('textbox', { name: 'Edit output' })
    fireEvent.change(box, { target: { value: 'nope' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pin edited output' }))
    expect(screen.getByText('The output must be a JSON list of objects (or one object).')).toBeTruthy()
    expect(props.onPin).not.toHaveBeenCalled()
    fireEvent.change(box, { target: { value: '{"x":1}' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pin edited output' }))
    expect(props.onPin).toHaveBeenCalledWith([{ json: { x: 1 } }])
  })

  it('has a tab per output branch', () => {
    const props = pane({ node: ifNode, out: outputView({ i: [run({ output: [items, []] })] }, 'i') })
    const tabs = screen.getAllByRole('tab')
    expect(tabs.length).toBe(2)
    fireEvent.click(tabs[1])
    expect(props.onPort).toHaveBeenCalledWith(1)
  })
})
