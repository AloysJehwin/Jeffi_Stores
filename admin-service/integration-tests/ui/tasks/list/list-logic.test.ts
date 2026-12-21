import { describe, it, expect } from 'vitest'
import { dayOf, findStatus, sprintChoices, statusChoices, toggleSelection, toListRow } from '@admin/app/(admin)/admin/tasks/_components/list/list-logic'

const st = (id: string, position: number) => ({ id, key: null, name: id.toUpperCase(), category: 'todo', position, wipLimit: null, color: null }) as any
const proj = (id: string, statuses: any[]) => ({ id, key: id.toUpperCase(), name: `Project ${id}`, statuses, transitions: {}, components: [] }) as any
const sprint = (id: string, projectId: string, state = 'active') => ({ id, projectId, name: `Sprint ${id}`, state }) as any

describe('dayOf', () => {
  it('reads plain dates, midnight UTC instants and other instants as a day', () => {
    expect(dayOf('2026-06-15')).toBe('2026-06-15')
    expect(dayOf('2026-06-15T00:00:00.000Z')).toBe('2026-06-15')
    const local = new Date(2026, 5, 15, 9, 0)
    expect(dayOf(local.toISOString())).toBe('2026-06-15')
    expect(dayOf(null)).toBeNull()
    expect(dayOf('soon')).toBeNull()
  })
})

describe('toListRow', () => {
  it('maps the API row and falls back for legacy statuses', () => {
    const row = toListRow({ id: 't1', key: 'OPS-4', type: 'bug', title: 'Fix', statusId: 's1', statusCategory: 'in_progress', projectId: 'p1', priority: 'high', assigned_to: 'u1', assigned_username: 'Asha', due_date: '2026-06-15', customer_first_name: 'Ravi', customer_last_name: null, labels: ['x'], sprint_id: 'sp1', updated_at: '2026-06-01T00:00:00Z' })
    expect(row).toEqual({ id: 't1', key: 'OPS-4', type: 'bug', title: 'Fix', statusId: 's1', category: 'in_progress', projectId: 'p1', priority: 'high', assignee: { id: 'u1', name: 'Asha' }, dueDate: '2026-06-15', sprintId: 'sp1', sprintName: null, labels: ['x'], updatedAt: '2026-06-01T00:00:00Z', customer: 'Ravi' })
    const old = toListRow({ id: 't2', title: 'Old', priority: 'low', status: 'completed', customer_email: 'a@b.test' })
    expect(old).toMatchObject({ key: '', type: 'task', category: 'done', assignee: null, labels: [], customer: 'a@b.test', sprintId: null })
  })
})

describe('choices', () => {
  const one = proj('p1', [st('b', 2), st('a', 1)])
  const two = proj('p2', [st('c', 1)])
  const name = (s: any) => s.name
  const pname = (p: any) => p.name

  it('lists statuses in board order, grouped only with several projects', () => {
    expect(statusChoices([one], name, pname)).toEqual([{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }])
    expect(statusChoices([one, two], name, pname).map(o => o.group)).toEqual(['Project p1', 'Project p1', 'Project p2'])
  })

  it('leaves closed sprints out', () => {
    expect(sprintChoices([sprint('1', 'p1'), sprint('2', 'p1', 'closed')], [one], pname)).toEqual([{ value: '1', label: 'Sprint 1' }])
    expect(sprintChoices([sprint('3', 'p2', 'future')], [one, two], pname)).toEqual([{ value: '3', label: 'Sprint 3', group: 'Project p2' }])
  })

  it('finds a status across projects', () => {
    expect(findStatus([one, two], 'c')?.name).toBe('C')
    expect(findStatus([one], 'zz')).toBeNull()
    expect(findStatus([one], null)).toBeNull()
  })
})

describe('toggleSelection', () => {
  const ids = ['a', 'b', 'c', 'd']
  it('toggles one row, and shift adds or clears the range from the anchor', () => {
    const one = toggleSelection(new Set(), ids, 'b', null, false)
    expect([...one]).toEqual(['b'])
    const range = toggleSelection(one, ids, 'd', 'b', true)
    expect([...range].sort()).toEqual(['b', 'c', 'd'])
    const off = toggleSelection(range, ids, 'c', 'd', true)
    expect([...off]).toEqual(['b'])
    expect([...toggleSelection(one, ids, 'b', 'b', false)]).toEqual([])
  })
})
