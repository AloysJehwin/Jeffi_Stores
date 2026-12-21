import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))
vi.mock('@/components/ui/DatePicker', () => ({ formatDisplay: (v: string) => `on ${v}` }))

import { AssignedGadget, DueGadget } from '@admin/app/(admin)/admin/tasks/_components/dashboard/IssueGadgets'

const card = (id: string, n: number, statusId: string, statusCategory: string, dueDate: string | null = null) =>
  ({ id, key: `OPS-${n}`, type: 'task', title: `Issue ${n}`, statusId, statusCategory, priority: 'medium', dueDate }) as any
const statuses: Record<string, any> = {
  todo: { id: 'todo', key: 'todo', name: null, category: 'todo', position: 0 },
  qa: { id: 'qa', key: null, name: 'QA', category: 'in_progress', position: 1 },
}
const statusOf = (id: string | null) => (id ? statuses[id] : undefined)
const payload = (over: Record<string, unknown> = {}) => ({ assigned: [], dueSoon: [], overdue: [], ...over }) as any

describe('IssueGadgets', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 15, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('AssignedGadget groups open issues by status and opens one', () => {
    const onOpen = vi.fn()
    render(<AssignedGadget data={payload({ assigned: [card('a', 1, 'qa', 'in_progress'), card('b', 2, 'todo', 'todo'), card('c', 3, 'gone', 'todo')] })} statusOf={statusOf} onOpen={onOpen} />)
    const sections = screen.getAllByRole('region')
    expect(sections.map(s => s.getAttribute('aria-label'))).toEqual(['To do', 'QA'])
    expect(within(sections[0]).getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText('3 open issues')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Issue 1' }))
    expect(onOpen).toHaveBeenCalledWith('OPS-1')
  })

  it('AssignedGadget shows a skeleton before data and an empty state with none', () => {
    const { rerender } = render(<AssignedGadget data={null} statusOf={statusOf} onOpen={vi.fn()} />)
    expect(screen.getByTestId('gadget-loading')).toBeInTheDocument()
    rerender(<AssignedGadget data={payload()} statusOf={statusOf} onOpen={vi.fn()} />)
    expect(screen.getByText('Nothing open is assigned to you.')).toBeInTheDocument()
  })

  it('DueGadget lists overdue then due soon, with today and tomorrow spelled out', () => {
    render(
      <DueGadget
        data={payload({ overdue: [card('a', 1, 'todo', 'todo', '2026-06-10')], dueSoon: [card('b', 2, 'todo', 'todo', '2026-06-15'), card('c', 3, 'todo', 'todo', '2026-06-16'), card('d', 4, 'todo', 'todo', '2026-06-19')] })}
        onOpen={vi.fn()}
      />,
    )
    const [overdue, soon] = screen.getAllByRole('region')
    expect(overdue).toHaveAccessibleName('Overdue')
    expect(within(overdue).getByText('on 2026-06-10')).toHaveAttribute('title', 'Overdue since on 2026-06-10')
    expect(soon).toHaveAccessibleName('Due in the next 7 days')
    expect(within(soon).getByText('Today')).toBeInTheDocument()
    expect(within(soon).getByText('Tomorrow')).toBeInTheDocument()
    expect(within(soon).getByText('on 2026-06-19')).toBeInTheDocument()
  })

  it('DueGadget says so when nothing is due', () => {
    render(<DueGadget data={payload()} onOpen={vi.fn()} />)
    expect(screen.getByText('Nothing of yours is overdue or due this week.')).toBeInTheDocument()
  })
})
