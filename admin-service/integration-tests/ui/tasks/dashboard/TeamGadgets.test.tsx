import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('next/link', () => ({ default: ({ href, children, ...r }: any) => <a href={href} {...r}>{children}</a> }))

import { ActivityGadget, WorkloadGadget } from '@admin/app/(admin)/admin/tasks/_components/dashboard/TeamGadgets'

const entry = (id: string, over: Record<string, unknown>) => ({
  id,
  taskId: 't1',
  issueKey: 'OPS-3',
  issueTitle: 'Restock the shelf',
  actor: { id: 'u1', name: 'Asha' },
  kind: 'field',
  field: null,
  oldValue: null,
  newValue: null,
  meta: {},
  createdAt: '2026-06-14T10:00:00Z',
  ...over,
})
const payload = (over: Record<string, unknown> = {}) => ({ workload: [], activity: [], ...over }) as any

describe('TeamGadgets', () => {
  it('WorkloadGadget lists open and overdue work per person, unassigned included', () => {
    render(
      <WorkloadGadget
        data={payload({
          workload: [
            { assignee: { id: 'u1', name: 'Asha' }, open: 5, overdue: 2 },
            { assignee: null, open: 1, overdue: 0 },
          ],
        })}
      />,
    )
    const [asha, nobody] = screen.getAllByRole('listitem')
    expect(asha).toHaveTextContent('Asha')
    expect(asha).toHaveTextContent('5 open')
    expect(asha).toHaveTextContent('2 overdue')
    expect(within(nobody).getByText('Unassigned')).toBeInTheDocument()
    expect(nobody).not.toHaveTextContent('overdue')
  })

  it('WorkloadGadget shows its empty state', () => {
    render(<WorkloadGadget data={payload()} />)
    expect(screen.getByText('No open issues.')).toBeInTheDocument()
  })

  it('ActivityGadget says who changed what and opens the issue', () => {
    const onOpen = vi.fn()
    render(
      <ActivityGadget
        onOpen={onOpen}
        data={payload({
          activity: [
            entry('a1', { field: 'status', meta: { fromKey: 'todo', toName: 'QA' } }),
            entry('a2', { kind: 'comment', meta: { action: 'add' }, actor: null }),
            entry('a3', { field: 'priority', newValue: 'urgent' }),
            entry('a4', { field: 'dueDate', newValue: '2026-06-20' }),
            entry('a5', { kind: 'worklog', newValue: '90', meta: { action: 'add' } }),
          ],
        })}
      />,
    )
    const items = screen.getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Asha moved it from To do to QA')
    expect(within(items[0]).getByText('Asha').tagName).toBe('STRONG')
    expect(items[1]).toHaveTextContent('Someone commented')
    expect(items[2]).toHaveTextContent('Asha set the priority to Urgent')
    expect(items[3]).toHaveTextContent('Asha changed the due date')
    expect(items[4]).toHaveTextContent('Asha logged 1h 30m of work')
    fireEvent.click(within(items[0]).getByRole('button', { name: 'Restock the shelf' }))
    expect(onOpen).toHaveBeenCalledWith('OPS-3')
  })

  it('ActivityGadget shows its empty state', () => {
    render(<ActivityGadget data={payload()} onOpen={vi.fn()} />)
    expect(screen.getByText('No activity yet.')).toBeInTheDocument()
  })
})
