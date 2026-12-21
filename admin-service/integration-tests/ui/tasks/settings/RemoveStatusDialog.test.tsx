import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/components/admin/AdminSelect', () => ({
  default: ({ ariaLabel, value, options, onChange }: any) => (
    <select aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)}>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ),
}))

import RemoveStatusDialog from '@admin/app/(admin)/admin/tasks/_components/settings/RemoveStatusDialog'

const options = [
  { value: 'todo', label: 'To do' },
  { value: 'done', label: 'Done' },
]

describe('RemoveStatusDialog', () => {
  it('asks where the issues go, starting from the suggested status', () => {
    const onConfirm = vi.fn()
    render(<RemoveStatusDialog name="QA" options={options} initial="done" onClose={vi.fn()} onConfirm={onConfirm} />)
    expect(screen.getByRole('dialog', { name: 'Remove QA?' })).toBeInTheDocument()
    const target = screen.getByRole('combobox', { name: 'Move its issues to' })
    expect(target).toHaveValue('done')
    fireEvent.change(target, { target: { value: 'todo' } })
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(onConfirm).toHaveBeenCalledWith('todo')
  })

  it('stays closed without a status and cancels', () => {
    const onClose = vi.fn()
    const { rerender } = render(<RemoveStatusDialog name={null} options={options} initial={null} onClose={onClose} onConfirm={vi.fn()} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(<RemoveStatusDialog name="QA" options={options} initial="todo" onClose={onClose} onConfirm={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalled()
  })
})
