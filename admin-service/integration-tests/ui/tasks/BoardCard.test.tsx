import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { DndContext } from '@dnd-kit/core'
import { SortableContext } from '@dnd-kit/sortable'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import BoardCard, { BoardCardView } from '@admin/app/(admin)/admin/tasks/_components/board/BoardCard'

const card = (over: Record<string, unknown> = {}) =>
  ({
    id: 'i1',
    key: 'OPS-7',
    projectId: 'p1',
    number: 7,
    type: 'bug',
    title: 'Fix the checkout button',
    statusId: 's1',
    statusCategory: 'todo',
    priority: 'high',
    assignee: { id: 'u1', name: 'Asha Rao' },
    parentId: 'e1',
    parentKey: 'OPS-1',
    sprintId: null,
    rank: 0,
    labels: ['web', 'urgent-fix', 'payments'],
    dueDate: '2020-01-01',
    storyPoints: 5,
    subtasks: { total: 3, done: 1 },
    commentCount: 0,
    customer: null,
    autoCreated: false,
    sourceKind: null,
    updatedAt: '2026-06-01T00:00:00Z',
    ...over,
  }) as any

const renderCard = (c = card(), moveGroups?: () => any[]) => {
  const onOpen = vi.fn()
  render(
    <DndContext>
      <SortableContext items={[c.id]}>
        <BoardCard card={c} onOpen={onOpen} moveGroups={moveGroups} />
      </SortableContext>
    </DndContext>
  )
  return onOpen
}

describe('BoardCard', () => {
  it('shows type, key, title, priority, assignee, labels with +n, epic, due, points and sub-tasks', () => {
    renderCard()
    expect(screen.getByText('Fix the checkout button')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Bug' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'High' })).toBeInTheDocument()
    expect(screen.getByTitle('Asha Rao')).toHaveTextContent('AR')
    expect(screen.getByText('web')).toBeInTheDocument()
    expect(screen.getByText('urgent-fix')).toBeInTheDocument()
    expect(screen.queryByText('payments')).not.toBeInTheDocument()
    expect(screen.getByTitle('payments')).toHaveTextContent('+1')
    expect(screen.getByTitle('Parent OPS-1')).toHaveTextContent('OPS-1')
    expect(screen.getByTitle(/^Overdue since/)).toHaveClass('text-red-700')
    expect(screen.getByTitle('5 story points')).toHaveTextContent('5')
    expect(screen.getByTitle('1 of 3 sub-tasks done')).toHaveTextContent('1/3')
  })

  it('a done card shows its due date without a warning', () => {
    render(<BoardCardView card={card({ statusCategory: 'done', labels: [], parentKey: null })} onOpen={vi.fn()} />)
    expect(screen.getByTitle(/^Due /)).not.toHaveClass('text-red-700')
    expect(screen.queryByText('+1')).not.toBeInTheDocument()
  })

  it('opens the issue from the key, the card body or Enter, but not from the move menu', () => {
    const onOpen = renderCard(card(), () => [{ options: [{ key: 'top', label: 'Top of column', onSelect: vi.fn() }] }])
    fireEvent.click(screen.getByRole('link', { name: 'OPS-7' }))
    expect(onOpen).toHaveBeenLastCalledWith('OPS-7')
    fireEvent.click(screen.getByText('Fix the checkout button'))
    expect(onOpen).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Move OPS-7' }))
    expect(onOpen).toHaveBeenCalledTimes(2)
    const root = screen.getByRole('group', { name: 'OPS-7 Fix the checkout button' })
    fireEvent.keyDown(root, { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledTimes(3)
  })
})
