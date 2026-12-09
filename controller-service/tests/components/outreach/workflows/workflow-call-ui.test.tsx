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
import Palette from '@controller/components/outreach/workflows/Palette'
import { PALETTE_GROUPS } from '@controller/components/outreach/workflows/palette-model'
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
  it('lists the groups in order, then the blocks', () => {
    render(<Palette onAdd={() => {}} />)
    const groups = [...document.querySelectorAll('[data-testid^="palette-open-"]')].map(b => b.getAttribute('data-testid')!.slice('palette-open-'.length))
    expect(groups).toEqual(PALETTE_GROUPS.filter(g => groups.includes(g)))
    for (const g of ['triggers', 'ai', 'apps', 'flow']) expect(groups).toContain(g)
    const blocks = screen.getByTestId('palette-blocks')
    expect(within(blocks).getByRole('heading', { level: 3 }).textContent).toBe('Blocks')
    const last = screen.getByTestId(`palette-open-${groups[groups.length - 1]}`)
    expect(last.compareDocumentPosition(blocks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('puts Place call and Answer call under the Phone app in AI, and keeps speech engines out', () => {
    render(<Palette onAdd={() => {}} />)
    fireEvent.click(screen.getByTestId('palette-open-ai'))
    fireEvent.click(screen.getByTestId('palette-app-open-phone'))
    const phone = within(screen.getByTestId('palette-app-phone'))
    expect(phone.getByRole('button', { name: 'Place call' })).toBeTruthy()
    expect(phone.getByRole('button', { name: 'Answer call' })).toBeTruthy()
    // Speech-to-text and Text-to-speech only hang under a call, so the palette does not list them; the AI Agent it does.
    fireEvent.change(screen.getByLabelText('Search nodes'), { target: { value: 'ai agent' } })
    expect(screen.getByTestId('palette-item-ai_agent')).toBeTruthy()
    expect(screen.queryByTestId('palette-item-speech_to_text')).toBeNull()
    expect(screen.queryByTestId('palette-item-text_to_speech')).toBeNull()
  })

  it('offers the AI call and AI answer blocks, which add by id', () => {
    const onAddBlock = vi.fn()
    render(<Palette onAdd={() => {}} onAddBlock={onAddBlock} />)
    const b = within(screen.getByTestId('palette-blocks'))
    expect(b.getByRole('button', { name: /AI call/ })).toBeTruthy()
    expect(b.getByRole('button', { name: /AI answer/ })).toBeTruthy()
    fireEvent.click(b.getByTestId('palette-block-ai_answer'))
    expect(onAddBlock).toHaveBeenCalledWith('ai_answer')
  })
})
