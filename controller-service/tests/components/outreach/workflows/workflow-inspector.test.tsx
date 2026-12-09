import { afterEach, describe, expect, it, vi } from 'vitest'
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

import Inspector from '@controller/components/outreach/workflows/Inspector'
import ParamField from '@controller/components/outreach/workflows/params/ParamField'
import Palette from '@controller/components/outreach/workflows/Palette'
import { connectEdge, nodeSummary, pruneEdges, makeNode } from '@controller/components/outreach/workflows/graph-utils'
import { NODE_MANIFEST, nodeSpec, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import type { Options } from '@controller/components/outreach/workflows/types'

afterEach(cleanup)

const options: Options = {
  agents: [{ id: 'a1', title: 'Offer agent', status: 'active', audience: 'lead' }, { id: 'a2', title: 'Shopper agent', status: 'active', audience: 'shopper' }],
  lists: [{ id: 'l1', name: 'Pune leads' }],
  whatsappTemplates: [{ slug: 'outreach/callback', name: 'Callback' }],
  smsTemplates: [{ slug: 'sms1', name: 'Order SMS' }],
  tools: [{ name: 'getOrder', effect: 'read' }, { name: 'sendReviewLink', effect: 'send' }],
}
const field = (key: string, type: string) => nodeSpec(type)!.fields.find(f => f.key === key) as FieldSpec

describe('ParamField by kind', () => {
  it('text offers the input paths in the { } picker, and a pick inserts its path', () => {
    const onChange = vi.fn()
    const paths = [{ label: 'Business name', path: '{{input.business_name}}' }, { label: 'reply: text', path: '{{nodes.reply.text}}' }]
    render(<ParamField spec={field('text', 'whatsapp.text')} value="" onChange={onChange} options={options} paths={paths} />)
    fireEvent.click(screen.getByRole('button', { name: 'Insert a value' }))
    fireEvent.click(screen.getByText('Business name'))
    expect(onChange).toHaveBeenCalledWith('{{input.business_name}}')
  })

  it('minutes and number emit numbers', () => {
    const onChange = vi.fn()
    render(<ParamField spec={field('minutes', 'delay')} value={60} onChange={onChange} options={options} />)
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '90' } })
    expect(onChange).toHaveBeenCalledWith(90)
  })

  it('boolean is a switch', () => {
    const onChange = vi.fn()
    render(<ParamField spec={field('callingHoursOnly', 'delay')} value={false} onChange={onChange} options={options} />)
    fireEvent.click(screen.getByRole('switch'))
    expect(onChange).toHaveBeenCalledWith(true)
  })

  it('select lists the manifest options', () => {
    const onChange = vi.fn()
    const spec = field('resume', 'flow.wait')
    expect(spec.loadOptions).toBeUndefined()
    render(<ParamField spec={spec} value="interval" onChange={onChange} options={options} />)
    const sel = screen.getByLabelText('Resume') as HTMLSelectElement
    expect([...sel.options].map(o => o.value)).toEqual(['', ...spec.options!.map(o => o.value)])
    expect(sel.value).toBe('interval')
    fireEvent.change(sel, { target: { value: 'webhook' } })
    expect(onChange).toHaveBeenCalledWith('webhook')
  })

  it('labels is a chip list you add to and remove from', () => {
    const onChange = vi.fn()
    render(<ParamField spec={field('labels', 'ai.classify')} value={['interested', 'later']} onChange={onChange} options={options} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove later' }))
    expect(onChange).toHaveBeenLastCalledWith(['interested'])
    fireEvent.change(screen.getByLabelText('Add to Labels'), { target: { value: 'angry' } })
    fireEvent.keyDown(screen.getByLabelText('Add to Labels'), { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['interested', 'later', 'angry'])
  })

  it('args is key/value rows', () => {
    const onChange = vi.fn()
    render(<ParamField spec={field('variables', 'whatsapp.template')} value={{ name: '{{contact.business_name}}' }} onChange={onChange} options={options} />)
    expect((screen.getByLabelText('Variables value 1') as HTMLInputElement).value).toBe('{{contact.business_name}}')
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }))
    fireEvent.change(screen.getByLabelText('Variables name 2'), { target: { value: 'city' } })
    expect(onChange).toHaveBeenLastCalledWith({ name: '{{contact.business_name}}', city: '' })
  })

  it('skill, list, template, sms_template and tool are pickers fed by /options', () => {
    const onChange = vi.fn()
    const { rerender } = render(<ParamField spec={field('skillId', 'ai.agent')} value="" onChange={onChange} options={options} />)
    fireEvent.focus(screen.getByLabelText('Agent'))
    expect(screen.getByText('Offer agent')).toBeTruthy()
    expect(screen.getByText('Shopper agent')).toBeTruthy()
    fireEvent.mouseDown(screen.getByText('Offer agent'))
    fireEvent.click(screen.getByText('Offer agent'))
    expect(onChange).toHaveBeenCalledWith('a1')

    rerender(<ParamField spec={field('listId', 'trigger.list')} value="l1" onChange={onChange} options={options} />)
    expect((screen.getByLabelText('List') as HTMLInputElement).value).toBe('Pune leads')
    rerender(<ParamField spec={field('template', 'whatsapp.template')} value="" onChange={onChange} options={options} />)
    fireEvent.focus(screen.getByLabelText('Template'))
    expect(screen.getByText('Callback')).toBeTruthy()
    rerender(<ParamField spec={field('template', 'sms.template')} value="" onChange={onChange} options={options} />)
    fireEvent.focus(screen.getByLabelText('SMS template'))
    expect(screen.getByText('Order SMS')).toBeTruthy()
    rerender(<ParamField spec={field('tool', 'tool')} value="" onChange={onChange} options={options} />)
    const tool = screen.getByLabelText('Tool')
    fireEvent.focus(tool)
    fireEvent.change(tool, { target: { value: 'review' } })
    expect(screen.getByText('sendReviewLink')).toBeTruthy()
    expect(screen.queryByText('getOrder')).toBeNull()
  })
})

describe('Inspector', () => {
  it('renders the node name, a control and Required badge per manifest field, and deletes', () => {
    const onDelete = vi.fn()
    const onChange = vi.fn()
    const node = { id: 'wait_reply', type: 'wait.reply', config: { timeoutMinutes: 1440 }, position: { x: 0, y: 0 } }
    render(<Inspector node={node} nodeIds={['wait_reply']} options={options} onChange={onChange} onDelete={onDelete} />)
    expect(screen.getByText('Wait for WhatsApp reply')).toBeTruthy()
    expect(screen.getAllByText('Required').length).toBe(1)
    fireEvent.change(screen.getByLabelText('Node name'), { target: { value: 'Await answer' } })
    expect(onChange).toHaveBeenCalledWith({ label: 'Await answer' })
    fireEvent.change(screen.getByLabelText('Time out after (minutes)'), { target: { value: '30' } })
    expect(onChange).toHaveBeenLastCalledWith({ config: { timeoutMinutes: 30 } })
    fireEvent.click(screen.getByRole('button', { name: 'Delete node' }))
    expect(onDelete).toHaveBeenCalled()
  })

  it('has a form for every manifest node type', () => {
    for (const [type, spec] of Object.entries(NODE_MANIFEST)) {
      if (spec.deprecated) continue
      const { unmount } = render(<Inspector node={{ id: 'n', type, config: {}, position: { x: 0, y: 0 } }} nodeIds={['n']} options={options} onChange={() => {}} onDelete={() => {}} />)
      // The header names the node in the viewer's language (a trigger may read "Start manually"), so it only has to be there.
      const inspector = screen.getByTestId('inspector')
      expect(inspector.querySelector('p.font-semibold')?.textContent?.trim(), type).toBeTruthy()
      expect(within(inspector).getByText('n'), type).toBeTruthy()
      unmount()
    }
  })

  it('is read-only without write access', () => {
    render(<Inspector node={{ id: 'n', type: 'end', config: { outcome: 'done' }, position: { x: 0, y: 0 } }} nodeIds={['n']} options={options} disabled onChange={() => {}} onDelete={() => {}} />)
    expect((screen.getByLabelText('Outcome') as HTMLInputElement).disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Delete node' })).toBeNull()
  })
})

describe('Palette', () => {
  it('groups by category, filters with its search, and adds on click', () => {
    const onAdd = vi.fn()
    render(<Palette onAdd={onAdd} />)
    expect(screen.getByText('Triggers')).toBeTruthy()
    // A group opens to its apps, an app to its actions; picking one adds it.
    fireEvent.click(screen.getByTestId('palette-open-flow'))
    fireEvent.click(screen.getByTestId('palette-app-open-core'))
    fireEvent.click(screen.getByTestId('palette-item-flow.wait'))
    expect(onAdd).toHaveBeenLastCalledWith({ type: 'flow.wait' })
    fireEvent.click(screen.getByTestId('palette-back'))
    fireEvent.click(screen.getByTestId('palette-back'))
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'wait' } })
    expect(screen.queryByTestId('palette-open-triggers')).toBeNull()
    fireEvent.click(within(screen.getByTestId('palette-results')).getByRole('button', { name: 'Wait' }))
    expect(onAdd).toHaveBeenCalledTimes(2)
    expect(onAdd).toHaveBeenLastCalledWith({ type: 'flow.wait' })
  })
})

describe('graph helpers', () => {
  it('keeps one edge per source port, and prunes edges whose port went away', () => {
    const e1 = connectEdge([], 'a', 'ok', 'b')
    const e2 = connectEdge(e1, 'a', 'ok', 'c')
    expect(e2.map(e => e.to)).toEqual(['c'])
    expect(connectEdge(e2, 'a', 'a', 'a')).toEqual(e2)
    const sw = { ...makeNode('logic.switch', [], { x: 0, y: 0 }), id: 'sw', config: { value: 'x', cases: ['a', 'b'] } }
    const g = { nodes: [sw, { ...makeNode('end', [], { x: 0, y: 0 }), id: 'e' }], edges: [{ id: '1', from: 'sw', fromPort: 'b', to: 'e' }, { id: '2', from: 'sw', fromPort: 'default', to: 'e' }] }
    const pruned = pruneEdges({ ...g, nodes: [{ ...sw, config: { value: 'x', cases: ['a'] } }, g.nodes[1]] })
    expect(pruned.edges.map(e => e.id)).toEqual(['2'])
  })

  it('summarises a node on one line, and snaps new nodes to the grid', () => {
    expect(nodeSummary({ id: 'd', type: 'delay', config: { minutes: 30, callingHoursOnly: true }, position: { x: 0, y: 0 } })).toBe('30 min (calling hours)')
    expect(makeNode('end', [], { x: 21, y: 9 }).position).toEqual({ x: 16, y: 16 })
    expect(makeNode('end', ['end'], { x: 0, y: 0 }).id).toBe('end_2')
  })
})

describe('Inspector node settings', () => {
  const delayNode = { id: 'd', type: 'delay', config: { minutes: 5 }, position: { x: 0, y: 0 } }

  it('retry on writes node.settings.retry, and unpinning removes the pin', () => {
    const onChange = vi.fn()
    const { rerender } = render(<Inspector node={delayNode} nodeIds={['d']} options={options} onChange={onChange} onDelete={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Retry on error' }))
    expect(onChange).toHaveBeenCalledWith({ settings: { retry: { maxAttempts: 3, delaySeconds: 60, backoff: 'fixed' } } })
    rerender(<Inspector node={{ ...delayNode, pinned: { port: 'out', output: { a: 1 } } }} nodeIds={['d']} options={options} onChange={onChange} onDelete={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Unpin' }))
    expect(onChange).toHaveBeenLastCalledWith({ pinned: null })
  })

  it('turning the node off writes disabled, and a trigger has no settings', () => {
    const onChange = vi.fn()
    const { unmount } = render(<Inspector node={delayNode} nodeIds={['d']} options={options} onChange={onChange} onDelete={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    fireEvent.click(screen.getByRole('switch', { name: 'Turn this node off' }))
    expect(onChange).toHaveBeenCalledWith({ disabled: true })
    unmount()
    render(<Inspector node={{ id: 't', type: 'trigger.manual', config: {}, position: { x: 0, y: 0 } }} nodeIds={['t']} options={options} onChange={onChange} onDelete={() => {}} />)
    expect(screen.queryByTestId('node-settings')).toBeNull()
  })
})
