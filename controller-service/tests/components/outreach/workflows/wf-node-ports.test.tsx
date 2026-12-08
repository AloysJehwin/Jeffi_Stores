import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'

const measure = vi.fn()
vi.mock('@xyflow/react', () => ({
  Handle: ({ id, type, isConnectable }: any) => <span data-handle={id} data-handle-type={type} data-locked={isConnectable === false || undefined} />,
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  useUpdateNodeInternals: () => measure,
}))

import WfNode from '@controller/components/outreach/workflows/WfNode'
import { foldPorts, nodeHeight, PORT_ROWS } from '@controller/components/outreach/workflows/canvas/layout'
import { nodePorts } from '@controller/lib/outreach/workflows/node-manifest'

const config = { exits: 'outcomes', outcomes: ['interested', 'published', 'callback', 'not_interested', 'wrong_number', 'no_consent'] }
const call = { id: 'call', type: 'call.place', config, position: { x: 0, y: 0 } }
const ports = nodePorts(call)

describe('a node with many exits', () => {
  it('shows wired exits first and keeps the card at six rows', () => {
    const { shown, folded } = foldPorts(ports, ['failed', 'interested'])
    expect(shown).toEqual(['interested', 'published', 'callback', 'not_interested', 'failed'])
    expect([...shown, ...folded].sort()).toEqual([...ports].sort())
    expect(nodeHeight(ports.length)).toBe(nodeHeight(PORT_ROWS))
    expect(foldPorts(['a', 'b'])).toEqual({ shown: ['a', 'b'], folded: [] })
  })

  it('keeps every exit handle, and unlocks the folded ones when opened', () => {
    const { container } = render(<WfNode {...({ id: 'call', data: { node: call, wired: ['failed'] }, selected: false } as any)} />)
    const sources = () => [...container.querySelectorAll('[data-handle-type="source"]')]
    expect(sources().map(h => h.getAttribute('data-handle')).sort()).toEqual([...ports].sort())
    expect(container.querySelectorAll('[data-locked]')).toHaveLength(ports.length - 5)
    expect(container.querySelectorAll('li')).toHaveLength(PORT_ROWS)

    fireEvent.click(screen.getByRole('button', { name: `+${ports.length - 5} more exits` }))
    expect(container.querySelectorAll('[data-locked]')).toHaveLength(0)
    expect(sources().map(h => h.getAttribute('data-handle'))).toEqual(ports)
    expect(measure).toHaveBeenLastCalledWith('call')

    fireEvent.click(screen.getByRole('button', { name: 'Show fewer exits' }))
    expect(container.querySelectorAll('li')).toHaveLength(PORT_ROWS)
  })
})
