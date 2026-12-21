import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange, placeholder, disabled }: any) => (
    <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import BulkBar from '@admin/app/(admin)/admin/tasks/_components/backlog/BulkBar'

const setup = (busy = false) => {
  const props = {
    count: 3,
    sprints: [{ id: 'sp1', name: 'Sprint 5' }] as any[],
    people: [{ id: 'u1', name: 'Asha' }],
    busy,
    onMove: vi.fn(),
    onAssign: vi.fn(),
    onPriority: vi.fn(),
    onClear: vi.fn(),
  }
  render(<BulkBar {...props} />)
  return props
}

describe('BulkBar', () => {
  it('moves, assigns or sets the priority of the selection', () => {
    const p = setup()
    expect(screen.getByRole('region', { name: 'Selected issues' })).toHaveTextContent('3 selected')
    const move = screen.getByRole('combobox', { name: 'Move to…' })
    expect([...move.querySelectorAll('option')].map(o => o.textContent)).toEqual(['Move to…', 'Backlog', 'Sprint 5'])
    fireEvent.change(move, { target: { value: 'backlog' } })
    expect(p.onMove).toHaveBeenLastCalledWith(null)
    fireEvent.change(move, { target: { value: 'sp1' } })
    expect(p.onMove).toHaveBeenLastCalledWith('sp1')
    const assign = screen.getByRole('combobox', { name: 'Assign to…' })
    fireEvent.change(assign, { target: { value: 'none' } })
    expect(p.onAssign).toHaveBeenLastCalledWith(null)
    fireEvent.change(assign, { target: { value: 'u1' } })
    expect(p.onAssign).toHaveBeenLastCalledWith('u1')
    fireEvent.change(screen.getByRole('combobox', { name: 'Priority…' }), { target: { value: 'high' } })
    expect(p.onPriority).toHaveBeenCalledWith('high')
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(p.onClear).toHaveBeenCalled()
  })

  it('locks the pickers while a change runs', () => {
    setup(true)
    expect(screen.getByRole('combobox', { name: 'Move to…' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Priority…' })).toBeDisabled()
  })
})
