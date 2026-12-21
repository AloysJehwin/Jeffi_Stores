import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { DndContext } from '@dnd-kit/core'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import BacklogSection from '@admin/app/(admin)/admin/tasks/_components/backlog/BacklogSection'

const card = (id: string) => ({ id, key: `OPS-${id}`, type: 'task', title: `Issue ${id}`, statusId: 's1', statusCategory: 'todo', priority: 'medium', assignee: null, parentKey: null, labels: [], storyPoints: 2 }) as any
const sprint = { id: 'sp1', projectId: 'p1', name: 'Sprint 5', goal: 'Faster checkout', state: 'active', startDate: '2026-06-01', endDate: '2026-06-14', startedAt: null, completedAt: null } as any

const renderSection = (props: Record<string, unknown>) => {
  const onToggle = vi.fn()
  render(
    <DndContext>
      <BacklogSection
        sectionKey="sp1"
        sprint={sprint}
        cards={[card('1'), card('2')]}
        count={2}
        points={4}
        statuses={[]}
        open
        onToggle={onToggle}
        selected={new Set(['1'])}
        onSelect={vi.fn()}
        onOpen={vi.fn()}
        moveGroupsFor={() => () => []}
        {...props}
      />
    </DndContext>
  )
  return onToggle
}

describe('BacklogSection', () => {
  it('a sprint header shows name, state, dates, numbers, goal and actions above its rows', () => {
    const onToggle = renderSection({ actions: <button type="button">Complete sprint</button>, footer: <span>create here</span> })
    const section = screen.getByRole('region', { name: 'Sprint 5' })
    const header = within(section).getByRole('button', { name: 'Sprint 5' })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(within(section).getByText('Active')).toBeInTheDocument()
    expect(within(section).getByText(/ – /)).toBeInTheDocument()
    expect(within(section).getByText('2 issues · 4 points')).toBeInTheDocument()
    expect(within(section).getByText('Faster checkout')).toBeInTheDocument()
    expect(within(section).getByRole('button', { name: 'Complete sprint' })).toBeInTheDocument()
    expect(within(section).getByRole('checkbox', { name: 'Select OPS-1' })).toBeChecked()
    expect(within(section).getByRole('checkbox', { name: 'Select OPS-2' })).not.toBeChecked()
    expect(within(section).getByText('create here')).toBeInTheDocument()
    fireEvent.click(header)
    expect(onToggle).toHaveBeenCalled()
  })

  it('collapsed: header only', () => {
    renderSection({ open: false })
    expect(screen.getByRole('button', { name: 'Sprint 5' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Issue 1')).not.toBeInTheDocument()
    expect(screen.queryByText('Faster checkout')).not.toBeInTheDocument()
  })

  it('an empty planned sprint invites planning', () => {
    renderSection({ cards: [], count: 0, points: 0, sprint: { ...sprint, state: 'planned', startDate: null, endDate: null, goal: null } })
    expect(screen.getByText('Plan this sprint: drag issues here from the backlog.')).toBeInTheDocument()
    expect(screen.getByText('No dates')).toBeInTheDocument()
    expect(screen.queryByText('Active')).not.toBeInTheDocument()
  })

  it('the backlog section and filtered-out rows', () => {
    renderSection({ sectionKey: 'backlog', sprint: null, cards: [], count: 3 })
    expect(screen.getByRole('region', { name: 'Backlog' })).toBeInTheDocument()
    expect(screen.getByText('No issues here match the filters.')).toBeInTheDocument()
    expect(screen.queryByText('No dates')).not.toBeInTheDocument()
  })
})
