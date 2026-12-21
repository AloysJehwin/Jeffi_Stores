import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { DndContext } from '@dnd-kit/core'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import BoardLanes from '@admin/app/(admin)/admin/tasks/_components/board/BoardLanes'

const status = (id: string, name: string, wipLimit: number | null = null) => ({ id, key: null, name, category: 'todo', position: 0, wipLimit, color: null }) as any
const card = (id: string, over: Record<string, unknown> = {}) =>
  ({ id, key: `OPS-${id}`, type: 'task', title: `Issue ${id}`, statusId: 'todo', statusCategory: 'todo', priority: 'medium', assignee: null, parentKey: null, labels: [], dueDate: null, storyPoints: null, subtasks: { total: 0, done: 0 }, ...over }) as any
const asha = { id: 'u1', name: 'Asha' }
const columns = [
  { status: status('todo', 'To do'), issues: [card('1', { assignee: asha }), card('2')], total: 2 },
  { status: status('doing', 'Doing', 2), issues: [card('3', { statusId: 'doing', assignee: asha }), card('4', { statusId: 'doing' }), card('5', { statusId: 'doing' })], total: 3 },
]
const byLane = (lane: string, statusId: string) =>
  columns.find(c => c.status.id === statusId)!.issues.filter((c: any) => lane === 'all' || (lane === 'a:u1' ? c.assignee : !c.assignee))

const renderLanes = (lanes: any[], collapsed = new Set<string>()) => {
  const onToggleLane = vi.fn()
  render(
    <DndContext>
      <BoardLanes
        columns={columns}
        shown={{ todo: 2, doing: 3 }}
        lanes={lanes}
        cardsIn={byLane}
        cellId={(l, s) => `${l}::${s}`}
        collapsed={collapsed}
        onToggleLane={onToggleLane}
        onOpen={vi.fn()}
        moveGroupsFor={() => () => []}
        footer={c => <span>create in {c.status.name}</span>}
      />
    </DndContext>
  )
  return onToggleLane
}

describe('BoardLanes', () => {
  it('heads each column with name, count and WIP; a column over its limit turns red', () => {
    renderLanes([{ key: 'all', kind: 'all' }])
    expect(screen.getByRole('heading', { name: 'To do' })).toBeInTheDocument()
    const doing = screen.getByRole('heading', { name: 'Doing' }).parentElement!
    expect(doing).toHaveAttribute('data-over-limit', 'true')
    expect(doing).toHaveClass('bg-red-500/10')
    expect(screen.getByLabelText('3 of 2 allowed in this column')).toHaveTextContent('3 / 2')
    expect(screen.getByLabelText('2 issues')).toHaveTextContent('2')
    expect(screen.getByRole('heading', { name: 'To do' }).parentElement).not.toHaveAttribute('data-over-limit')
    expect(screen.getAllByText(/^Issue /)).toHaveLength(5)
    // Flat board: the create sits inside each column.
    expect(screen.getByText('create in To do')).toBeInTheDocument()
  })

  it('swimlanes show a collapsible header with counts; collapsed lanes hide their cards', () => {
    const onToggle = renderLanes(
      [
        { key: 'a:u1', kind: 'assignee', person: asha },
        { key: 'a:', kind: 'assignee', person: null },
      ],
      new Set(['a:'])
    )
    const ashaLane = screen.getByRole('button', { name: /Asha/ })
    expect(ashaLane).toHaveAttribute('aria-expanded', 'true')
    expect(ashaLane).toHaveTextContent('2 issues')
    const nobody = screen.getByRole('button', { name: /Unassigned/ })
    expect(nobody).toHaveAttribute('aria-expanded', 'false')
    expect(nobody).toHaveTextContent('3 issues')
    expect(screen.getByText('Issue 1')).toBeInTheDocument()
    expect(screen.queryByText('Issue 2')).not.toBeInTheDocument()
    fireEvent.click(nobody)
    expect(onToggle).toHaveBeenCalledWith('a:')
    // With lanes the create row sits below them, once per column.
    expect(screen.getAllByText(/^create in /)).toHaveLength(2)
  })
})
