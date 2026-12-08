import { useState } from 'react'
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

import BuilderPanel from '@controller/components/outreach/workflows/BuilderPanel'
import Inspector from '@controller/components/outreach/workflows/Inspector'
import { GROUP_STYLES, groupStyle } from '@controller/components/outreach/workflows/canvas/group-colors'
import { EMPTY_OPTIONS } from '@controller/components/outreach/workflows/types'
import { instantiateBuilder, patchGroup } from '@controller/lib/outreach/workflows/builders'
import { GROUP_COLORS, type WorkflowGraph } from '@controller/lib/outreach/workflows/types'

afterEach(cleanup)

const made = instantiateBuilder('builder.showcase_agent', { nodes: [], edges: [] }, { x: 0, y: 0 })!
const start: WorkflowGraph = { nodes: made.nodes, edges: made.edges, groups: [made.group] }
const spies = () => ({ onChange: vi.fn(), onNodeChange: vi.fn(), onSelectNode: vi.fn(), onToggle: vi.fn(), onUngroup: vi.fn(), onDelete: vi.fn() })

/** The panel over a graph it can really change. */
function Live({ on }: { on: ReturnType<typeof spies> }) {
  const [graph, setGraph] = useState(start)
  return (
    <BuilderPanel
      {...on}
      group={graph.groups![0]}
      graph={graph}
      options={EMPTY_OPTIONS}
      onChange={patch => {
        on.onChange(patch)
        setGraph(g => patchGroup(g, made.group.id, patch))
      }}
      onNodeChange={(id, config) => {
        on.onNodeChange(id, config)
        setGraph(g => ({ ...g, nodes: g.nodes.map(n => (n.id === id ? { ...n, config } : n)) }))
      }}
    />
  )
}

const setting = (key: string) => within(screen.getByTestId(`builder-setting-${key}`))

describe('BuilderPanel', () => {
  it('shows the builder and each of its settings with the node it belongs to', () => {
    render(<Live on={spies()} />)
    expect((screen.getByLabelText('Builder name') as HTMLInputElement).value).toBe('Showcase agent')
    for (const key of ['call-to', 'agent-greeting', 'agent-instruction', 'agent-language', 'tts-voice']) expect(screen.getByTestId(`builder-setting-${key}`)).toBeTruthy()
    expect(setting('agent-greeting').getByRole('button', { name: 'AI Agent' })).toBeTruthy()
    expect(setting('tts-voice').getByRole('button', { name: 'Text-to-speech' })).toBeTruthy()
  })

  it('edits the inner node when an exposed setting changes', () => {
    const on = spies()
    render(<Live on={on} />)
    fireEvent.change(setting('agent-greeting').getByRole('textbox'), { target: { value: 'Namaste' } })
    expect(on.onNodeChange).toHaveBeenCalledWith('agent', expect.objectContaining({ greeting: 'Namaste' }))
    expect((setting('agent-greeting').getByRole('textbox') as HTMLTextAreaElement).value).toBe('Namaste')
    expect(on.onChange).not.toHaveBeenCalled()
  })

  it('changes its own name, description and colour', () => {
    const on = spies()
    render(<Live on={on} />)
    fireEvent.change(screen.getByLabelText('Builder name'), { target: { value: 'Offer call' } })
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Rings new leads' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Blue' }))
    expect(on.onChange.mock.calls.map(c => c[0])).toEqual([{ label: 'Offer call' }, { description: 'Rings new leads' }, { color: 'blue' }])
    expect(screen.getByRole('radio', { name: 'Blue' }).getAttribute('aria-checked')).toBe('true')
  })

  it('adds a setting by node then field, and removes one', () => {
    render(<Live on={spies()} />)
    fireEvent.change(screen.getByLabelText('Choose a node'), { target: { value: 'tts' } })
    fireEvent.change(screen.getByLabelText('Choose a field'), { target: { value: 'speed' } })
    expect(screen.getByTestId('builder-setting-tts-speed')).toBeTruthy()
    expect(screen.queryByLabelText('Choose a field')).toBeNull()
    fireEvent.click(screen.getByLabelText('Remove setting: Voice'))
    expect(screen.queryByTestId('builder-setting-tts-voice')).toBeNull()
  })

  it('lists its nodes, picks one on click, and has collapse, ungroup and delete', () => {
    const on = spies()
    render(<Live on={on} />)
    const members = within(screen.getByTestId('builder-members'))
    expect(members.getAllByRole('button')).toHaveLength(made.nodes.length)
    fireEvent.click(members.getByRole('button', { name: 'AI Agent' }))
    expect(on.onSelectNode).toHaveBeenCalledWith('agent')
    for (const label of ['Collapse', 'Ungroup', 'Delete builder']) fireEvent.click(screen.getByLabelText(label))
    expect([on.onToggle, on.onUngroup, on.onDelete].map(f => f.mock.calls.length)).toEqual([1, 1, 1])
  })

  it('read only: nothing to add, remove or delete', () => {
    render(<BuilderPanel {...spies()} group={made.group} graph={start} options={EMPTY_OPTIONS} disabled />)
    expect(screen.queryByLabelText('Choose a node')).toBeNull()
    expect(screen.queryByLabelText('Remove setting: Voice')).toBeNull()
    expect(screen.queryByLabelText('Delete builder')).toBeNull()
    expect((screen.getByLabelText('Builder name') as HTMLInputElement).disabled).toBe(true)
  })
})

describe('a node inside a builder', () => {
  it('names the builder in its Inspector, and the chip picks it', () => {
    const onSelectBuilder = vi.fn()
    const agent = made.nodes.find(n => n.id === 'agent')!
    render(<Inspector node={agent} nodeIds={made.nodes.map(n => n.id)} options={EMPTY_OPTIONS} graph={start} onChange={() => {}} onDelete={() => {}} builder={made.group} onSelectBuilder={onSelectBuilder} />)
    fireEvent.click(screen.getByRole('button', { name: 'In builder: Showcase agent' }))
    expect(onSelectBuilder).toHaveBeenCalled()
  })

  it('every builder colour has its own classes, violet by default', () => {
    expect(new Set(GROUP_COLORS.map(c => GROUP_STYLES[c].border)).size).toBe(GROUP_COLORS.length)
    expect(groupStyle({})).toBe(GROUP_STYLES.violet)
  })
})
