import { describe, it, expect } from 'vitest'
import { activityLine, dashboardUrl, gadgetRows, groupByStatus, moveRow, periodOf, sumOf, visibleGadgets } from '@admin/app/(admin)/admin/tasks/_components/dashboard/dashboard-logic'

const card = (id: string, statusId: string, statusCategory = 'todo') => ({ id, statusId, statusCategory }) as any
const status = (id: string, name: string, category: string, position: number) => ({ id, key: null, name, category, position, wipLimit: null, color: null }) as any

describe('dashboard-logic', () => {
  it('visibleGadgets keeps the saved order, drops unknown and repeated ids, and shows all when unset', () => {
    expect(visibleGadgets({ gadgets: ['activity', 'nope', 'due', 'activity'] as any })).toEqual(['activity', 'due'])
    expect(visibleGadgets({ gadgets: [] })).toEqual([])
    expect(visibleGadgets(null)).toHaveLength(7)
  })

  it('gadgetRows lists shown gadgets first, then the hidden ones', () => {
    const rows = gadgetRows(['due', 'assigned'])
    expect(rows.slice(0, 3)).toEqual([{ id: 'due', on: true }, { id: 'assigned', on: true }, { id: 'created_resolved', on: false }])
    expect(rows).toHaveLength(7)
  })

  it('moveRow swaps neighbours and ignores moves past either end', () => {
    expect(moveRow(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
    const list = ['a', 'b']
    expect(moveRow(list, 1, 1)).toBe(list)
  })

  it('periodOf accepts 7, 30 and 90 only', () => {
    expect(periodOf('90')).toBe(90)
    expect(periodOf(14)).toBe(30)
    expect(periodOf(null)).toBe(30)
  })

  it('dashboardUrl leaves the project out for all projects', () => {
    expect(dashboardUrl(null, 7)).toBe('/api/admin/tasks/dashboard?days=7')
    expect(dashboardUrl('p1', 30)).toBe('/api/admin/tasks/dashboard?project=p1&days=30')
  })

  it('groupByStatus merges same-named statuses and orders by category then position', () => {
    const statuses: Record<string, any> = { a: status('a', 'Doing', 'in_progress', 1), b: status('b', 'Doing', 'in_progress', 1), c: status('c', 'Backlog', 'todo', 0) }
    const groups = groupByStatus([card('1', 'a', 'in_progress'), card('2', 'c'), card('3', 'b', 'in_progress')], id => (id ? statuses[id] : undefined), s => s?.name ?? '?')
    expect(groups.map(g => [g.label, g.issues.length])).toEqual([['Backlog', 1], ['Doing', 2]])
  })

  it('sumOf skips non-numbers', () => {
    expect(sumOf([1, 2, Number.NaN, 3])).toBe(6)
  })

  it('activityLine reads history rows', () => {
    expect(activityLine({ kind: 'created', field: null, oldValue: null, newValue: null, meta: null } as any)).toEqual({ key: 'created' })
    expect(activityLine({ kind: 'comment', field: null, oldValue: null, newValue: null, meta: { action: 'remove' } } as any)).toEqual({ key: 'commentRemoved' })
    expect(activityLine({ kind: 'attachment', field: null, oldValue: null, newValue: 'bill.pdf', meta: { action: 'add' } } as any)).toEqual({ key: 'attached', name: 'bill.pdf' })
    expect(activityLine({ kind: 'link', field: null, oldValue: null, newValue: null, meta: { action: 'add', key: 'OPS-9' } } as any)).toEqual({ key: 'linked', issueKey: 'OPS-9' })
    expect(activityLine({ kind: 'worklog', field: null, oldValue: null, newValue: '90', meta: { action: 'add' } } as any)).toEqual({ key: 'logged', minutes: 90 })
    expect(activityLine({ kind: 'field', field: 'status', oldValue: 'x', newValue: 'y', meta: { fromKey: 'todo', toName: 'QA' } } as any)).toEqual({
      key: 'status',
      from: { key: 'todo', name: null },
      to: { key: null, name: 'QA' },
    })
    expect(activityLine({ kind: 'field', field: 'assignee', oldValue: 'u1', newValue: null, meta: {} } as any)).toEqual({ key: 'unassigned' })
    expect(activityLine({ kind: 'field', field: 'assignee', oldValue: null, newValue: 'u2', meta: { bulk: true } } as any)).toEqual({ key: 'field', field: 'assignee' })
    expect(activityLine({ kind: 'field', field: 'priority', oldValue: 'low', newValue: 'high', meta: {} } as any)).toEqual({ key: 'priority', priority: 'high' })
    expect(activityLine({ kind: 'field', field: 'sprint', oldValue: 's1', newValue: null, meta: {} } as any)).toEqual({ key: 'sprintRemoved' })
    expect(activityLine({ kind: 'field', field: 'mystery', oldValue: null, newValue: null, meta: {} } as any)).toEqual({ key: 'field', field: 'other' })
  })
})
