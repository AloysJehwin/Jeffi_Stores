import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, onClick, ...r }: any) => <a href={href} onClick={onClick} {...r}>{children}</a> }))

import IssueTable from '@admin/app/(admin)/admin/tasks/_components/list/IssueTable'
import { ListColumnsProvider } from '@/components/admin/kit/own-columns'

const project = { id: 'p1', key: 'OPS', name: null, statuses: [{ id: 's1', key: null, name: 'Packing', category: 'in_progress', position: 0, wipLimit: null, color: null }], transitions: {}, components: [] } as any
const row = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  key: 'OPS-1',
  type: 'bug',
  title: 'Broken tape gun',
  statusId: 's1',
  category: 'in_progress',
  projectId: 'p1',
  priority: 'high',
  assignee: { id: 'u1', name: 'Asha' },
  dueDate: '2026-06-10',
  sprintId: 'sp1',
  sprintName: null,
  labels: ['warehouse', 'tools', 'urgent', 'extra'],
  updatedAt: '2026-06-14T12:00:00Z',
  customer: 'Ravi Kumar',
  ...over,
})
const rows = [row(), row({ id: 'r2', key: 'OPS-2', title: 'Order boxes', statusId: null, category: 'done', assignee: null, dueDate: null, sprintId: null, labels: [] }), row({ id: 'r3', key: 'OPS-3', title: 'Count stock' })]

describe('IssueTable', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 15, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('shows every column, the workflow status and an overdue date, and opens a row', () => {
    const onOpen = vi.fn()
    render(<IssueTable rows={rows as any} projects={[project]} sprintName={id => (id === 'sp1' ? 'Sprint 4' : null)} onOpen={onOpen} />)
    const table = screen.getByRole('table')
    for (const h of ['Key', 'Title', 'Status', 'Priority', 'Assignee', 'Due', 'Sprint', 'Labels', 'Updated']) expect(within(table).getByRole('columnheader', { name: h })).toBeInTheDocument()
    const first = within(table).getAllByRole('row')[1]
    expect(first).toHaveTextContent('Packing')
    expect(first).toHaveTextContent('High')
    expect(first).toHaveTextContent('Asha')
    expect(first).toHaveTextContent('Sprint 4')
    expect(first).toHaveTextContent('+1')
    expect(within(first).getByTitle('Overdue')).toHaveTextContent(/Jun/)
    const second = within(table).getAllByRole('row')[2]
    expect(second).toHaveTextContent('Unassigned')
    expect(second).toHaveTextContent('No date')
    expect(second).toHaveTextContent('Backlog')
    fireEvent.click(within(table).getByText('Count stock'))
    expect(onOpen).toHaveBeenCalledWith('OPS-3')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(document.querySelector('[data-own-lines]')).toBeNull()
  })

  it('gives writers row checkboxes with shift for a range and select-all', () => {
    const selection = { selected: new Set(['r1']), onToggle: vi.fn(), onToggleAll: vi.fn() }
    const onOpen = vi.fn()
    render(<IssueTable rows={rows as any} projects={[project]} sprintName={() => null} onOpen={onOpen} selection={selection} />)
    const table = screen.getByRole('table')
    const all = within(table).getByRole('checkbox', { name: 'Select all shown issues' }) as HTMLInputElement
    expect(all.indeterminate).toBe(true)
    fireEvent.click(within(table).getByRole('checkbox', { name: 'Select OPS-3' }), { shiftKey: true })
    expect(selection.onToggle).toHaveBeenCalledWith('r3', true)
    expect(onOpen).not.toHaveBeenCalled()
    fireEvent.click(all)
    expect(selection.onToggleAll).toHaveBeenCalled()
  })

  it("shows, hides and orders the columns as the person chose, in the table and on the phone cards", () => {
    render(
      <ListColumnsProvider initial={{ choices: { tasks: ['due', 'key', 'type', 'title', 'status', '-priority', 'assignee', 'sprint', 'labels', '-updated'] }, meta: {} }}>
        <IssueTable rows={rows as any} projects={[project]} sprintName={() => null} onOpen={vi.fn()} />
      </ListColumnsProvider>
    )
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Due', 'Key', 'Type', 'Title', 'Status', 'Assignee', 'Sprint', 'Labels'])
    expect(within(table).getAllByRole('row')[1]).not.toHaveTextContent('High')
    const cards = screen.getAllByRole('listitem')
    expect(cards[0]).toHaveTextContent('Asha')
    expect(cards[0]).not.toHaveTextContent('High')
    expect(cards[0].querySelector('[data-own-lines]')).toHaveTextContent('SprintBacklogLabels')
    expect(cards[0]).not.toHaveTextContent('Updated')
  })

  it('adds the chosen columns a phone card lacks as lines under it, in the chosen order', () => {
    render(
      <ListColumnsProvider initial={{ choices: { tasks: ['title', 'updated', 'labels', 'sprint', 'key'] }, meta: {} }}>
        <IssueTable rows={rows as any} projects={[project]} sprintName={() => 'Sprint 4'} onOpen={vi.fn()} />
      </ListColumnsProvider>
    )
    const lines = screen.getAllByRole('listitem')[0].querySelector('[data-own-lines]')!
    expect([...lines.children].filter((_, i) => i % 2 === 0).map(c => c.textContent)).toEqual(['Updated', 'Labels', 'Sprint'])
    expect(lines).toHaveTextContent('Sprint 4')
    expect(lines).toHaveTextContent('warehouse')
  })
})
