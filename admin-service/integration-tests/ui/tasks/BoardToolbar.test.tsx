import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import BoardToolbar from '@admin/app/(admin)/admin/tasks/_components/board/BoardToolbar'

const cards = [
  { id: '1', key: 'OPS-1', type: 'bug', title: 'Checkout fails', priority: 'high', assignee: { id: 'u1', name: 'Asha' } },
  { id: '2', key: 'OPS-2', type: 'task', title: 'Restock', priority: 'low', assignee: null },
] as any[]

const setup = (over: Record<string, unknown> = {}) => {
  const props = { q: '', onQ: vi.fn(), cards, chips: [] as string[], onChips: vi.fn(), swimlane: 'none' as const, onSwimlane: vi.fn(), onOpen: vi.fn(), ...over }
  render(<BoardToolbar {...(props as any)} />)
  return props
}

describe('BoardToolbar', () => {
  it('board mode: quick chips inline, the rest behind the options button', () => {
    const p = setup()
    expect(screen.getByRole('combobox', { name: 'Search this board' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Only my issues' }))
    expect(p.onChips).toHaveBeenLastCalledWith(['mine'])
    fireEvent.click(screen.getByRole('button', { name: 'Recently updated' }))
    expect(p.onChips).toHaveBeenLastCalledWith(['recent'])
    fireEvent.click(screen.getByRole('button', { name: 'Show issues for Asha' }))
    expect(p.onChips).toHaveBeenLastCalledWith(['assignee:u1'])

    fireEvent.click(screen.getByRole('button', { name: 'Filters and display' }))
    const dialog = screen.getByRole('dialog', { name: 'Filters and display' })
    fireEvent.click(within(within(dialog).getByRole('group', { name: 'Swimlanes' })).getByRole('button', { name: 'Assignee' }))
    expect(p.onSwimlane).toHaveBeenCalledWith('assignee')
    // Only the types the loaded cards have are offered (Epic is still a swimlane).
    const types = within(dialog).getByRole('group', { name: 'Type' })
    expect(within(types).getByRole('button', { name: 'Bug' })).toBeInTheDocument()
    expect(within(types).queryByRole('button', { name: 'Epic' })).not.toBeInTheDocument()
    fireEvent.click(within(types).getByRole('button', { name: 'Bug' }))
    expect(p.onChips).toHaveBeenLastCalledWith(['type:bug'])
    fireEvent.click(within(within(dialog).getByRole('group', { name: 'Priority' })).getByRole('button', { name: 'Urgent' }))
    expect(p.onChips).toHaveBeenLastCalledWith(['priority:urgent'])
  })

  it('counts the tucked-away filters on the options button and clears everything', () => {
    const p = setup({ chips: ['type:bug', 'priority:high', 'mine'], q: 'x' })
    expect(screen.getByRole('button', { name: 'Filters and display (2 on)' })).toHaveTextContent('2')
    expect(screen.getByRole('button', { name: 'Only my issues' })).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(p.onChips).toHaveBeenLastCalledWith([])
    expect(p.onQ).toHaveBeenLastCalledWith('')
  })

  it('backlog mode: search, people and types only', () => {
    setup({ mode: 'backlog', onSwimlane: undefined })
    expect(screen.getByRole('combobox', { name: 'Search the backlog' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Only my issues' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Filters and display' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('group', { name: 'Swimlanes' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Urgent' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Task' })).toBeInTheDocument()
  })
})
