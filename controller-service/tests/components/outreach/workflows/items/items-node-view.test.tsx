import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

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

import NodeView from '@controller/components/outreach/workflows/items/NodeView'
import SettingsTab from '@controller/components/outreach/workflows/items/SettingsTab'
import TriggerPanel, { hasTriggerPanel, triggerPath } from '@controller/components/outreach/workflows/items/TriggerPanel'
import type { Options } from '@controller/components/outreach/workflows/types'
import type { Item, NodeRun, RunData } from '@controller/lib/outreach/workflows/items/types'
import type { WorkflowGraph, WorkflowNode } from '@controller/lib/outreach/workflows/types'

const node = (id: string, type: string, config: Record<string, unknown> = {}): WorkflowNode => ({ id, type, config, position: { x: 0, y: 0 } })
const items: Item[] = [{ json: { name: 'Asha' } }, { json: { name: 'Ravi' } }]
const run = (): NodeRun => ({ startTime: 0, executionTime: 12, status: 'success', output: [items], source: [] })
const options = { agents: [], lists: [], whatsappTemplates: [], smsTemplates: [], tools: [] } as unknown as Options

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('NodeView', () => {
  const graph: WorkflowGraph = { engine: 'items', nodes: [node('t', 'core.manualTrigger'), node('s', 'core.set')], edges: [{ id: 'e1', from: 't', fromPort: 'out', to: 's' }] }
  const runData: RunData = { t: [run()], s: [run()] }

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) }) as Response))
  })

  const view = (over: Partial<React.ComponentProps<typeof NodeView>> = {}) => {
    const props = {
      workflowId: 'w1',
      node: graph.nodes[1],
      graph,
      runData,
      options,
      running: null,
      onClose: vi.fn(),
      onChange: vi.fn(),
      onExecute: vi.fn(),
      onPin: vi.fn(),
      ...over,
    }
    render(<NodeView {...props} />)
    return props
  }

  it('lays out the input, the parameters and the output', () => {
    view()
    expect(screen.getByTestId('node-view')).toBeTruthy()
    expect(within(screen.getByTestId('ndv-input')).getByText('2 items')).toBeTruthy()
    expect(within(screen.getByTestId('ndv-center')).getByTestId('ndv-parameters')).toBeTruthy()
    expect(within(screen.getByTestId('ndv-output')).getByText('2 items')).toBeTruthy()
  })

  it('closes from the back button and from Escape', () => {
    const props = view()
    fireEvent.click(screen.getByRole('button', { name: /Back to canvas/ }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledTimes(2)
  })

  it('executes the step and switches to the settings tab', () => {
    const props = view()
    fireEvent.click(screen.getByRole('button', { name: /Execute step/ }))
    expect(props.onExecute).toHaveBeenCalledWith('step', 's')
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.getByTestId('ndv-settings')).toBeTruthy()
    expect(screen.queryByTestId('ndv-parameters')).toBeNull()
  })

  it('renames the node on blur', () => {
    const props = view()
    const name = screen.getByLabelText('Node name')
    fireEvent.change(name, { target: { value: 'Set city' } })
    fireEvent.blur(name)
    expect(props.onChange).toHaveBeenCalledWith({ label: 'Set city' })
  })

  it('shows the trigger panel for a webhook node', () => {
    view({ node: node('w', 'core.webhook', { path: 'hook' }), graph: { engine: 'items', nodes: [node('w', 'core.webhook', { path: 'hook' })], edges: [] }, runData: null })
    expect(screen.getByTestId('trigger-panel')).toBeTruthy()
  })

  it('resizes the input pane from its own side when the page reads right to left', () => {
    view()
    const bar = screen.getByRole('separator', { name: 'Resize input' })
    const grid = bar.parentElement as HTMLElement
    fireEvent.keyDown(bar, { key: 'ArrowRight' })
    expect(grid.style.gridTemplateColumns.startsWith('356px')).toBe(true)
    const real = window.getComputedStyle.bind(window)
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
      new Proxy(real(el, pseudo), {
        get: (s, k) => {
          if (k === 'direction') return 'rtl'
          const v = Reflect.get(s, k)
          return typeof v === 'function' ? v.bind(s) : v
        },
      }))
    fireEvent.keyDown(bar, { key: 'ArrowRight' })
    spy.mockRestore()
    expect(grid.style.gridTemplateColumns.startsWith('340px')).toBe(true)
  })
})

describe('SettingsTab', () => {
  it('turns Retry On Fail on with the default retry and shows its fields', () => {
    const onChange = vi.fn()
    render(<SettingsTab onChange={onChange} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Retry On Fail' }))
    expect(onChange).toHaveBeenCalledWith({ retry: { maxAttempts: 3, delaySeconds: 1, backoff: 'fixed' } })
    cleanup()
    render(<SettingsTab settings={{ retry: { maxAttempts: 4, delaySeconds: 2, backoff: 'fixed' } }} onChange={onChange} />)
    expect((screen.getByLabelText('Max Tries') as HTMLInputElement).value).toBe('4')
  })

  it('stores no settings once the last one is switched off', () => {
    const onChange = vi.fn()
    render(<SettingsTab settings={{ alwaysOutputData: true }} onChange={onChange} />)
    fireEvent.click(screen.getByRole('switch', { name: 'Always Output Data' }))
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('writes the error mode and the notes', () => {
    const onChange = vi.fn()
    render(<SettingsTab onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('On Error'), { target: { value: 'continue' } })
    expect(onChange).toHaveBeenLastCalledWith({ onError: 'continue' })
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'careful' } })
    expect(onChange).toHaveBeenLastCalledWith({ notes: 'careful' })
  })
})

describe('TriggerPanel', () => {
  const bases = { webhook: 'https://h/webhook/', webhookTest: 'https://h/webhook-test/', form: 'https://h/form/', formTest: 'https://h/form-test/' }
  let listening = false
  let calls: { url: string; method: string }[]

  beforeEach(() => {
    listening = false
    calls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        calls.push({ url, method })
        if (method === 'POST') listening = true
        if (method === 'DELETE') listening = false
        return { ok: true, json: async () => ({ listening, sample: null, base: bases }) } as Response
      }),
    )
  })

  const webhook = node('w', 'core.webhook', { httpMethod: 'post', path: '/orders/' })

  it('derives the path and knows which nodes get a panel', () => {
    expect(triggerPath(webhook)).toBe('orders')
    expect(triggerPath(node('f1', 'core.formTrigger', { options: { path: 'signup' } }))).toBe('signup')
    expect(triggerPath(node('w2', 'core.webhook'))).toBe('w2')
    expect(hasTriggerPanel(webhook)).toBe(true)
    expect(hasTriggerPanel(node('s', 'core.set'))).toBe(false)
  })

  it('shows the test address, then the production one', async () => {
    render(<TriggerPanel workflowId="w1" node={webhook} busy={false} onExecute={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('trigger-url').textContent).toBe('https://h/webhook-test/orders'))
    expect(screen.getByText('POST')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Production URL' }))
    expect(screen.getByTestId('trigger-url').textContent).toBe('https://h/webhook/orders')
    expect(screen.queryByRole('button', { name: /Listen for test event/ })).toBeNull()
  })

  it('saves, starts listening and stops on request', async () => {
    const onSave = vi.fn(async () => true)
    render(<TriggerPanel workflowId="w1" node={webhook} busy={false} onSave={onSave} onExecute={() => {}} />)
    await waitFor(() => expect(screen.getByTestId('trigger-url').textContent).toContain('orders'))
    fireEvent.click(screen.getByRole('button', { name: /Listen for test event/ }))
    expect(await screen.findByTestId('trigger-listening')).toBeTruthy()
    expect(onSave).toHaveBeenCalled()
    expect(calls.some(c => c.method === 'POST' && c.url.endsWith('/w1/listen'))).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /Stop listening/ }))
    await waitFor(() => expect(calls.some(c => c.method === 'DELETE')).toBe(true))
    expect(screen.queryByTestId('trigger-listening')).toBeNull()
  })

  it('refuses to listen when the draft cannot be saved', async () => {
    render(<TriggerPanel workflowId="w1" node={webhook} busy={false} onSave={async () => false} onExecute={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /Listen for test event/ }))
    expect(await screen.findByText('Save the workflow first')).toBeTruthy()
    expect(calls.some(c => c.method === 'POST')).toBe(false)
  })

  it('runs the node when a call arrives while listening', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const onExecute = vi.fn()
    render(<TriggerPanel workflowId="w1" node={webhook} busy={false} onExecute={onExecute} />)
    fireEvent.click(await screen.findByRole('button', { name: /Listen for test event/ }))
    await screen.findByTestId('trigger-listening')
    ;(fetch as unknown as ReturnType<typeof vi.fn>).mockImplementation(async () => ({ ok: true, json: async () => ({ listening: true, sample: { at: '2026-12-12T10:00:00Z' }, base: bases }) }) as Response)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600)
    })
    expect(onExecute).toHaveBeenCalledTimes(1)
  })
})
