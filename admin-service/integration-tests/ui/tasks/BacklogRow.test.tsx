import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { DndContext } from '@dnd-kit/core'
import { SortableContext } from '@dnd-kit/sortable'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import BacklogRow from '@admin/app/(admin)/admin/tasks/_components/backlog/BacklogRow'

const card = (over: Record<string, unknown> = {}) =>
  ({
    id: 'i1',
    key: 'OPS-4',
    type: 'story',
    title: 'New size guide',
    statusId: 's2',
    statusCategory: 'in_progress',
    priority: 'low',
    assignee: { id: 'u1', name: 'Asha Rao' },
    parentKey: 'OPS-1',
    labels: ['web'],
    storyPoints: 3,
    ...over,
  }) as any
const status = { id: 's2', key: null, name: 'Doing', category: 'in_progress', position: 1, wipLimit: null, color: null } as any

const renderRow = (props: Record<string, unknown> = {}) => {
  const onSelect = vi.fn()
  const onOpen = vi.fn()
  const c = (props.card as any) ?? card()
  render(
    <DndContext>
      <SortableContext items={[c.id]}>
        <BacklogRow card={c} status={status} selected={false} onSelect={onSelect} onOpen={onOpen} moveGroups={() => [{ options: [{ key: 'top', label: 'Top of backlog', onSelect: vi.fn() }] }]} {...props} />
      </SortableContext>
    </DndContext>
  )
  return { onSelect, onOpen }
}

describe('BacklogRow', () => {
  it('shows type, key, title, labels, epic, status, points, assignee and priority', () => {
    renderRow()
    expect(screen.getByRole('img', { name: 'Story' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'OPS-4' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New size guide' })).toBeInTheDocument()
    expect(screen.getByText('web')).toBeInTheDocument()
    expect(screen.getByTitle('Parent OPS-1')).toBeInTheDocument()
    expect(screen.getByText('Doing')).toBeInTheDocument()
    expect(screen.getByTitle('3 story points')).toHaveTextContent('3')
    expect(screen.getByTitle('Asha Rao')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Low' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Move OPS-4' })).toBeInTheDocument()
  })

  it('selects with the checkbox (shift extends) and opens from the title, the key or Enter', () => {
    const { onSelect, onOpen } = renderRow({ card: card({ storyPoints: null }) })
    const box = screen.getByRole('checkbox', { name: 'Select OPS-4' })
    fireEvent.click(box)
    expect(onSelect).toHaveBeenLastCalledWith('i1', false)
    fireEvent.click(box, { shiftKey: true })
    expect(onSelect).toHaveBeenLastCalledWith('i1', true)
    fireEvent.click(screen.getByRole('button', { name: 'New size guide' }))
    fireEvent.click(screen.getByRole('link', { name: 'OPS-4' }))
    fireEvent.keyDown(screen.getByRole('group', { name: 'OPS-4 New size guide' }), { key: 'Enter' })
    expect(onOpen).toHaveBeenCalledTimes(3)
    expect(onOpen).toHaveBeenLastCalledWith('OPS-4')
    expect(screen.getByText('-')).toBeInTheDocument()
  })
})
