import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import WorkflowStatuses from '@admin/app/(admin)/admin/tasks/_components/settings/WorkflowStatuses'

const statuses = [
  { id: 'todo', saved: true, key: 'todo', name: '', category: 'todo', wip: '', color: null },
  { id: 'qa', saved: true, key: null, name: 'QA', category: 'in_progress', wip: '0', color: '#123456' },
  { id: 'done', saved: true, key: 'done', name: '', category: 'done', wip: '', color: '#10b981' },
] as any[]
const nameOf = (s: any) => s.name || (s.key === 'todo' ? 'To do' : 'Done')
const setup = (over: Record<string, unknown> = {}) => {
  const props = { statuses, nameOf, onChange: vi.fn(), onMove: vi.fn(), onRemove: vi.fn(), onAdd: vi.fn(), ...over }
  render(<WorkflowStatuses {...props} />)
  return props
}

describe('WorkflowStatuses', () => {
  it('edits a status name, category, WIP limit and colour', () => {
    const p = setup()
    const first = screen.getByRole('textbox', { name: 'Name of status 1' })
    expect(first).toHaveAttribute('placeholder', 'To do')
    expect(screen.getAllByText('Built-in')).toHaveLength(2)
    fireEvent.change(first, { target: { value: 'Backlog' } })
    expect(p.onChange).toHaveBeenCalledWith('todo', { name: 'Backlog' })
    fireEvent.change(screen.getByRole('combobox', { name: 'Category of QA' }), { target: { value: 'done' } })
    expect(p.onChange).toHaveBeenCalledWith('qa', { category: 'done' })
    const wip = screen.getByRole('spinbutton', { name: 'WIP limit of QA' })
    expect(wip).toHaveAttribute('aria-invalid', 'true')
    fireEvent.change(wip, { target: { value: '4' } })
    expect(p.onChange).toHaveBeenCalledWith('qa', { wip: '4' })
    const colour = screen.getByRole('combobox', { name: 'Colour of QA' })
    expect(colour).toHaveValue('#123456')
    fireEvent.change(colour, { target: { value: '' } })
    expect(p.onChange).toHaveBeenCalledWith('qa', { color: null })
  })

  it('moves, removes and adds statuses', () => {
    const p = setup()
    expect(screen.getByRole('button', { name: 'Move To do up' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Move Done down' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Move QA down' }))
    expect(p.onMove).toHaveBeenCalledWith(1, 1)
    fireEvent.click(screen.getByRole('button', { name: 'Remove QA' }))
    expect(p.onRemove).toHaveBeenCalledWith('qa')
    fireEvent.click(screen.getByRole('button', { name: 'Add status' }))
    expect(p.onAdd).toHaveBeenCalled()
  })

  it('keeps at least two statuses', () => {
    setup({ statuses: [statuses[0], statuses[2]] })
    expect(screen.getByRole('button', { name: 'Remove To do' })).toBeDisabled()
  })

  it('puts the cursor in a status just added', () => {
    const fresh = { id: 'new-1', saved: false, key: null, name: '', category: 'in_progress', wip: '', color: null }
    setup({ statuses: [...statuses, fresh], focusId: 'new-1' })
    const input = screen.getByRole('textbox', { name: 'Name of status 4' })
    expect(input).toHaveFocus()
    expect(input).toHaveAttribute('placeholder', 'Status name')
    expect(input).toHaveAttribute('aria-invalid', 'true')
  })
})
