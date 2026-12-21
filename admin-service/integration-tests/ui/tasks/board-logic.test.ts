import { describe, it, expect } from 'vitest'
import {
  applyMove,
  appendCard,
  buildLanes,
  cardMatches,
  columnFull,
  columnOver,
  daysUntil,
  dropPlacement,
  dueTone,
  insertAt,
  isContainerId,
  parseQuick,
  replaceCard,
  toggleChip,
  transitionAllowed,
} from '@admin/app/(admin)/admin/tasks/_components/board/board-logic'

const status = (id: string, category = 'todo', wipLimit: number | null = null) => ({ id, key: null, name: id, category, position: 0, wipLimit, color: null }) as any
const card = (id: string, over: Record<string, unknown> = {}) =>
  ({
    id,
    key: `OPS-${id}`,
    projectId: 'p1',
    number: 1,
    type: 'task',
    title: `Issue ${id}`,
    statusId: 'todo',
    statusCategory: 'todo',
    priority: 'medium',
    assignee: null,
    parentId: null,
    parentKey: null,
    sprintId: null,
    rank: 0,
    labels: [],
    dueDate: null,
    storyPoints: null,
    subtasks: { total: 0, done: 0 },
    commentCount: 0,
    customer: null,
    autoCreated: false,
    sourceKind: null,
    updatedAt: '2026-06-01T00:00:00Z',
    ...over,
  }) as any
const board = () => [
  { status: status('todo'), issues: [card('a'), card('b'), card('c')], total: 3 },
  { status: status('doing', 'in_progress', 2), issues: [card('d', { statusId: 'doing', statusCategory: 'in_progress' })], total: 1 },
]
const ids = (cols: any[], i: number) => cols[i].issues.map((c: any) => c.id)

describe('board-logic', () => {
  it('applyMove moves a card between columns, keeps totals and the target category', () => {
    const before = board()
    const after = applyMove(before, 'b', { statusId: 'doing', beforeId: 'd', afterId: null })
    expect(ids(after, 0)).toEqual(['a', 'c'])
    expect(ids(after, 1)).toEqual(['d', 'b'])
    expect(after[0].total).toBe(2)
    expect(after[1].total).toBe(2)
    expect(after[1].issues[1]).toMatchObject({ statusId: 'doing', statusCategory: 'in_progress' })
    // Rollback is the untouched snapshot.
    expect(ids(before, 0)).toEqual(['a', 'b', 'c'])
    expect(before[0].total).toBe(3)
  })

  it('applyMove reorders within a column and ignores unknown cards', () => {
    const cols = board()
    expect(ids(applyMove(cols, 'c', { statusId: 'todo', beforeId: null, afterId: 'a' }), 0)).toEqual(['c', 'a', 'b'])
    expect(applyMove(cols, 'zz', { statusId: 'todo' })).toBe(cols)
    expect(applyMove(cols, 'a', { statusId: 'gone' })).toBe(cols)
  })

  it('insertAt places after beforeId, else before afterId, else at the end', () => {
    const list = [card('a'), card('b')]
    expect(insertAt(list, card('x'), { beforeId: 'a' }).map(c => c.id)).toEqual(['a', 'x', 'b'])
    expect(insertAt(list, card('x'), { afterId: 'a' }).map(c => c.id)).toEqual(['x', 'a', 'b'])
    expect(insertAt(list, card('x'), {}).map(c => c.id)).toEqual(['a', 'b', 'x'])
  })

  it('dropPlacement gives the neighbours above (beforeId) and below (afterId)', () => {
    expect(dropPlacement(['a', 'b', 'c'], 'a', 'c', false)).toEqual({ beforeId: 'c', afterId: null })
    expect(dropPlacement(['a', 'b', 'c'], 'c', 'a', false)).toEqual({ beforeId: null, afterId: 'a' })
    expect(dropPlacement(['d', 'e'], 'a', 'd', true)).toEqual({ beforeId: 'd', afterId: 'e' })
    expect(dropPlacement(['d', 'e'], 'a', 'd', false)).toEqual({ beforeId: null, afterId: 'd' })
    expect(dropPlacement(['d', 'e'], 'a', null, false)).toEqual({ beforeId: 'e', afterId: null })
    expect(dropPlacement(['a', 'b'], 'a', 'a', false)).toBeNull()
    expect(dropPlacement(['a', 'b'], 'b', null, false)).toBeNull()
  })

  it('replaceCard and appendCard', () => {
    const cols = replaceCard(board(), card('b', { title: 'Fresh' }))
    expect(cols[0].issues[1].title).toBe('Fresh')
    const added = appendCard(board(), 'doing', card('n', { statusId: 'doing' }))
    expect(ids(added, 1)).toEqual(['d', 'n'])
    expect(added[1].total).toBe(2)
  })

  it('parses chips and filters cards on search, type, priority and person', () => {
    const f = parseQuick(['mine', 'type:bug', 'priority:high', 'assignee:u1', 'assignee:none'])
    expect(f).toEqual({ mine: true, recent: false, types: ['bug'], priorities: ['high'], assignees: ['u1', 'none'] })
    const bug = card('a', { type: 'bug', priority: 'high', assignee: { id: 'u1', name: 'Asha' } })
    expect(cardMatches(bug, '', f)).toBe(true)
    expect(cardMatches(bug, 'ops-a', f)).toBe(true)
    expect(cardMatches(bug, 'nothing', f)).toBe(false)
    expect(cardMatches(card('b', { type: 'bug', priority: 'high' }), '', f)).toBe(true)
    expect(cardMatches(card('c', { priority: 'high' }), '', f)).toBe(false)
    expect(toggleChip(['mine'], 'mine')).toEqual([])
    expect(toggleChip([], 'recent')).toEqual(['recent'])
  })

  it('buildLanes keeps filled lanes in order with the empty lane last', () => {
    const cards = [card('a', { assignee: { id: 'u2', name: 'Zed' } }), card('b'), card('c', { assignee: { id: 'u1', name: 'Asha' }, priority: 'urgent', parentId: 'e1' })]
    expect(buildLanes(cards, 'none', []).map(l => l.key)).toEqual(['all'])
    expect(buildLanes(cards, 'assignee', []).map(l => l.key)).toEqual(['a:u1', 'a:u2', 'a:'])
    expect(buildLanes(cards, 'priority', []).map(l => l.key)).toEqual(['p:urgent', 'p:medium'])
    expect(buildLanes(cards, 'epic', [{ id: 'e1', key: 'OPS-1', title: 'Epic' }, { id: 'e2', key: 'OPS-2', title: 'Empty' }]).map(l => l.key)).toEqual(['e:e1', 'e:'])
  })

  it('due tones: overdue red, within two days amber, never for done issues', () => {
    const now = new Date(2026, 5, 15, 12)
    expect(daysUntil('2026-06-18', now)).toBe(3)
    expect(dueTone('2026-06-14', false, now)).toBe('overdue')
    expect(dueTone('2026-06-17', false, now)).toBe('soon')
    expect(dueTone('2026-06-18', false, now)).toBeNull()
    expect(dueTone('2026-06-14', true, now)).toBeNull()
    expect(dueTone(null, false, now)).toBeNull()
  })

  it('WIP limits and workflow transitions', () => {
    const [todo, doing] = board()
    expect(columnFull(todo)).toBe(false)
    expect(columnFull({ ...doing, total: 2 })).toBe(true)
    expect(columnOver({ ...doing, total: 2 })).toBe(false)
    expect(columnOver({ ...doing, total: 3 })).toBe(true)
    const project = { transitions: { todo: ['doing'] } }
    expect(transitionAllowed(project, 'todo', 'doing')).toBe(true)
    expect(transitionAllowed(project, 'todo', 'done')).toBe(false)
    expect(transitionAllowed(project, 'doing', 'todo')).toBe(true)
    expect(transitionAllowed(project, 'todo', 'todo')).toBe(true)
    expect(isContainerId('lane::todo')).toBe(true)
    expect(isContainerId('uuid-1')).toBe(false)
  })
})
