import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'

vi.mock('@/components/ui/DateTimePicker', () => ({
  default: ({ value, onChange, placeholder, disabled }: { value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean }) => (
    <input aria-label={placeholder} disabled={disabled} value={value} onChange={e => onChange(e.target.value)} />
  ),
}))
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
import AgentsField from '@controller/components/outreach/workflows/params/AgentsField'
import ParamField from '@controller/components/outreach/workflows/params/ParamField'
import Palette from '@controller/components/outreach/workflows/Palette'
import { CATEGORY_ICON, CATEGORY_LABEL, CATEGORY_STYLE, nodeSummary } from '@controller/components/outreach/workflows/graph-utils'
import { NODE_CATEGORIES, nodeSpec, type FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'
import { EMPTY_OPTIONS, type Options } from '@controller/components/outreach/workflows/types'

afterEach(cleanup)

const options: Options = {
  agents: [
    { id: 'a1', slug: 'customer-support', title: 'Customer support', status: 'active', audience: 'shopper' },
    { id: 'a2', slug: 'shopping-assistant', title: 'Shopping assistant', status: 'active', audience: 'shopper' },
    { id: 'a3', title: 'No slug agent', status: 'paused', audience: 'shopper' },
    { id: 'a4', slug: 'lead-qualifier', title: 'Lead qualifier', status: 'active', audience: 'lead' },
  ],
  workflows: [{ id: 'w1', name: 'Follow-up', status: 'active' }, { id: 'w2', name: 'Draft flow', status: 'draft' }],
  lists: [],
  whatsappTemplates: [],
  smsTemplates: [],
  tools: [],
}
const field = (key: string, type: string) => nodeSpec(type)!.fields.find(f => f.key === key) as FieldSpec

describe('the multi-agent picker', () => {
  it('shows the chosen agents by title and adds one by its slug (its id when it has none)', () => {
    const onChange = vi.fn()
    render(<AgentsField label="Agents" value={['customer-support']} onChange={onChange} options={options} />)
    expect(screen.getByText('Customer support')).toBeTruthy()
    fireEvent.focus(screen.getByLabelText('Add to Agents'))
    const list = screen.getByRole('listbox')
    expect(within(list).queryByText('Customer support')).toBeNull()
    expect(within(list).getByText('Lead qualifier')).toBeTruthy()
    fireEvent.click(within(list).getByText('Shopping assistant'))
    expect(onChange).toHaveBeenCalledWith(['customer-support', 'shopping-assistant'])
    fireEvent.focus(screen.getByLabelText('Add to Agents'))
    fireEvent.click(within(screen.getByRole('listbox')).getByText('No slug agent'))
    expect(onChange).toHaveBeenLastCalledWith(['customer-support', 'a3'])
  })

  it('removes an agent, and marks one that is gone', () => {
    const onChange = vi.fn()
    render(<AgentsField label="Agents" value={['customer-support', 'gone-agent']} onChange={onChange} options={options} />)
    expect(screen.getByText('gone-agent (not available)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove Customer support' }))
    expect(onChange).toHaveBeenCalledWith(['gone-agent'])
  })

  it('is read-only when disabled, and renders for the router and the team through ParamField', () => {
    render(<ParamField spec={field('agents', 'agent.router')} value={['customer-support']} onChange={() => {}} options={options} disabled />)
    expect(screen.queryByLabelText('Add to Agents to choose from')).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull()
    cleanup()
    render(<ParamField spec={field('agents', 'agent.team')} value={[]} onChange={() => {}} options={EMPTY_OPTIONS} />)
    expect(screen.getByLabelText('Add to Agents')).toBeTruthy()
  })
})

describe('the other new field kinds', () => {
  it('the workflow picker lists the other workflows and sets the id', () => {
    const onChange = vi.fn()
    render(<ParamField spec={field('workflowId', 'flow.subworkflow')} value="" onChange={onChange} options={options} />)
    fireEvent.focus(screen.getByLabelText('Workflow'))
    fireEvent.click(within(screen.getByRole('listbox')).getByText('Follow-up'))
    expect(onChange).toHaveBeenCalledWith('w1')
    cleanup()
    render(<ParamField spec={field('workflowId', 'flow.subworkflow')} value="" onChange={() => {}} options={EMPTY_OPTIONS} />)
    fireEvent.focus(screen.getByLabelText('Workflow'))
    expect(screen.getByText('Nothing matches')).toBeTruthy()
  })

  it('the mapping field edits name and template-or-path pairs', () => {
    const onChange = vi.fn()
    render(<ParamField spec={field('values', 'data.transform')} value={{ first: '$.items.0.name' }} onChange={onChange} options={options} />)
    expect((screen.getByLabelText('Values value 1') as HTMLInputElement).placeholder).toBe('{{template}} or $.json.path')
    fireEvent.change(screen.getByLabelText('Values value 1'), { target: { value: '$.total' } })
    expect(onChange).toHaveBeenLastCalledWith({ first: '$.total' })
    fireEvent.click(screen.getByRole('button', { name: /Add row/ }))
    fireEvent.change(screen.getByLabelText('Values name 2'), { target: { value: 'city' } })
    expect(onChange).toHaveBeenLastCalledWith({ first: '$.total', city: '' })
  })

  it('the date field takes typed text or a picked time', () => {
    const onChange = vi.fn()
    render(<ParamField spec={field('date', 'flow.wait_until')} value="{{vars.when}}" onChange={onChange} options={options} />)
    expect((screen.getByLabelText('Date and time picker') as HTMLInputElement).value).toBe('')
    fireEvent.change(screen.getByLabelText('Date and time picker'), { target: { value: '2026-12-25T10:00' } })
    expect(onChange).toHaveBeenLastCalledWith('2026-12-25T10:00')
    fireEvent.change(screen.getByLabelText('Date and time'), { target: { value: '{{vars.other}}' } })
    expect(onChange).toHaveBeenLastCalledWith('{{vars.other}}')
    cleanup()
    render(<ParamField spec={field('date', 'flow.wait_until')} value="2026-12-25T10:00" onChange={() => {}} options={options} disabled />)
    expect((screen.getByLabelText('Date and time picker') as HTMLInputElement).value).toBe('2026-12-25T10:00')
    expect((screen.getByLabelText('Date and time') as HTMLInputElement).disabled).toBe(true)
  })
})

describe('inspector and palette for the new nodes', () => {
  it('edits a router’s agents through the inspector, with help text under the fields', () => {
    const onChange = vi.fn()
    render(<Inspector node={{ id: 'route', type: 'agent.router', config: { agents: [], text: 'x' }, position: { x: 0, y: 0 } }} nodeIds={['route']} options={options} onChange={onChange} onDelete={() => {}} />)
    fireEvent.focus(screen.getByLabelText('Add to Agents to choose from'))
    fireEvent.click(within(screen.getByRole('listbox')).getByText('Customer support'))
    expect(onChange).toHaveBeenCalledWith({ config: { agents: ['customer-support'], text: 'x' } })
    expect(screen.getByText(/rules for the supervisor/)).toBeTruthy()
  })

  it('the palette lists the new categories and finds the new nodes', () => {
    render(<Palette onAdd={() => {}} />)
    for (const label of ['Flow', 'Data transformation', 'Human in the loop', 'App actions']) expect(screen.getByText(label)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'approval' } })
    expect(within(screen.getByTestId('palette-results')).getAllByRole('button').some(b => /approval/i.test(b.textContent ?? ''))).toBe(true)
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'classifier' } })
    const found = within(screen.getByTestId('palette-results')).getAllByRole('button').map(b => b.getAttribute('data-testid') ?? '')
    expect(found.some(id => id.startsWith('palette-item-text_classifier'))).toBe(true)
    // The retired supervisor node is no longer offered.
    expect(found.some(id => id.startsWith('palette-item-agent.router'))).toBe(false)
  })

  it('every category has a label, an icon and a style', () => {
    for (const c of NODE_CATEGORIES) {
      expect(CATEGORY_LABEL[c], c).toBeTruthy()
      expect(CATEGORY_ICON[c], c).toBeTruthy()
      expect(CATEGORY_STYLE[c].stripe, c).toMatch(/^border-l-/)
    }
  })

  it('summarises the new nodes on one line', () => {
    const sum = (type: string, config: Record<string, unknown>, names = {}) => nodeSummary({ id: 'n', type, config, position: { x: 0, y: 0 } }, names)
    expect(sum('agent.router', { agents: ['a', 'b'] })).toBe('a, b')
    expect(sum('agent.team', {})).toBe('Pick agents')
    expect(sum('flow.subworkflow', { workflowId: 'w1' }, { workflows: { w1: 'Follow-up' } })).toBe('Follow-up')
    expect(sum('flow.subworkflow', {})).toBe('Pick a workflow')
    expect(sum('flow.split', { percent: 30 })).toBe('30% to a')
    expect(sum('flow.wait_until', { mode: 'time_of_day', time: '09:30' })).toBe('Until 09:30 IST')
    expect(sum('whatsapp.buttons', { buttons: ['Yes', 'No'] })).toBe('Yes / No')
    expect(sum('human.approval', { title: 'Refund' })).toBe('Refund')
    expect(sum('data.date', { op: 'add', amount: 2, unit: 'days' })).toBe('add 2 days')
    expect(sum('list.add', { listId: 'l1' }, { lists: { l1: 'Pune leads' } })).toBe('List: Pune leads')
    expect(sum('contact.tag', { tags: ['vip', 'hot'] })).toBe('vip, hot')
  })
})
