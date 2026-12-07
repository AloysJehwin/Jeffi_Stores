import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'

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
import Palette from '@controller/components/outreach/workflows/Palette'
import { FIELD_GROUPS, groupFields } from '@controller/components/outreach/workflows/inspector-groups'
import { NODE_MANIFEST } from '@controller/lib/outreach/workflows/node-manifest'
import { EMPTY_OPTIONS } from '@controller/components/outreach/workflows/types'

afterEach(cleanup)

const node = (type: string, config: Record<string, unknown> = {}) => ({ id: 'n1', type, config, position: { x: 0, y: 0 } })
const inspect = (type: string, config?: Record<string, unknown>) =>
  render(<Inspector node={node(type, config)} nodeIds={['n1']} options={EMPTY_OPTIONS} onChange={() => {}} onDelete={() => {}} />)

describe('field sections', () => {
  it('only name fields the manifest has, and every field of a sectioned node lands somewhere', () => {
    for (const [type, groups] of Object.entries(FIELD_GROUPS)) {
      const keys = NODE_MANIFEST[type].fields.map(f => f.key)
      for (const g of groups) for (const k of g.keys) expect(keys, `${type}.${k}`).toContain(k)
      const shown = groupFields(type, NODE_MANIFEST[type].fields).flatMap(g => g.fields.map(f => f.key))
      expect(shown.sort(), type).toEqual([...keys].sort())
    }
  })

  it('keeps unlisted fields last, under more, and skips hidden ones', () => {
    const out = groupFields('call.place', [{ key: 'to' }, { key: 'extra' }])
    expect(out.map(g => g.id)).toEqual(['number', 'more'])
    expect(groupFields('delay', [{ key: 'minutes' }])).toEqual([{ id: '', fields: [{ key: 'minutes' }] }])
  })

  it('the AI Agent shows its fields in sections', () => {
    inspect('agent.voice')
    for (const id of ['agent', 'knows', 'model', 'memory']) expect(screen.getByTestId(`inspector-group-${id}`)).toBeTruthy()
    expect(within(screen.getByTestId('inspector-group-model')).getAllByLabelText('Model').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Memory' })).toBeTruthy()
  })

  it('a call shows its memory name only for a workflow memory', () => {
    inspect('agent.voice', { memory: 'workflow' })
    expect(within(screen.getByTestId('inspector-group-memory')).getAllByText(/Memory name/).length).toBeGreaterThan(0)
  })

  it('a call, speech-to-text and text-to-speech have sections too', () => {
    inspect('call.place')
    expect(screen.getByTestId('inspector-group-number')).toBeTruthy()
    expect(screen.getByTestId('inspector-group-exits')).toBeTruthy()
    cleanup()
    inspect('voice.stt')
    expect(screen.getByTestId('inspector-group-engine')).toBeTruthy()
    cleanup()
    inspect('voice.tts')
    expect(screen.getByTestId('inspector-group-tuning')).toBeTruthy()
  })

  it('a node without sections keeps one flat list', () => {
    inspect('delay')
    expect(screen.queryByTestId('inspector-group-more')).toBeNull()
  })
})

describe('Palette sections', () => {
  it('lists triggers, calls, agent, voice, builders, Showcase and messages in that order', () => {
    render(<Palette onAdd={() => {}} />)
    const heads = screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)
    const at = (name: string) => heads.indexOf(name)
    const order = ['Triggers', 'Calls', 'Agent', 'Voice', 'Builders'].map(at)
    expect(order.every(i => i >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    expect(at('Showcase')).toBeGreaterThan(at('Builders'))
    expect(at('Messages')).toBeGreaterThan(at('Showcase'))
  })

  it('puts Call and Answer call under Calls, and speech under Voice', () => {
    render(<Palette onAdd={() => {}} />)
    const calls = within(screen.getByTestId('palette-calls'))
    expect(calls.getByRole('button', { name: 'Call' })).toBeTruthy()
    expect(calls.getByRole('button', { name: 'Answer call' })).toBeTruthy()
    const voice = within(screen.getByTestId('palette-voice'))
    expect(voice.getByRole('button', { name: 'Speech-to-text' })).toBeTruthy()
    expect(voice.getByRole('button', { name: 'Text-to-speech' })).toBeTruthy()
    expect(within(screen.getByTestId('palette-agents-tools')).getByRole('button', { name: 'AI Agent' })).toBeTruthy()
  })

  it('offers the AI call and AI answer builders', () => {
    render(<Palette onAdd={() => {}} />)
    const b = within(screen.getByTestId('palette-builders'))
    expect(b.getByRole('button', { name: /AI call/ })).toBeTruthy()
    expect(b.getByRole('button', { name: /AI answer/ })).toBeTruthy()
  })
})
