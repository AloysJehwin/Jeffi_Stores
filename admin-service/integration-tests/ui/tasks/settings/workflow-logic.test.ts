import { describe, it, expect } from 'vitest'
import {
  addStatus,
  defaultTarget,
  draftFrom,
  moveStatus,
  openRows,
  removeStatus,
  sameDraft,
  setAny,
  toggleTransition,
  updateStatus,
  wipOk,
  workflowBody,
  workflowErrors,
} from '@admin/app/(admin)/admin/tasks/_components/settings/workflow-logic'

const status = (id: string, category: string, position: number, over: Record<string, unknown> = {}) =>
  ({ id, key: null, name: id.toUpperCase(), category, position, wipLimit: null, color: null, ...over }) as any
const project = () => ({
  statuses: [status('done', 'done', 2, { key: 'done', name: null }), status('todo', 'todo', 0, { key: 'todo', name: null }), status('doing', 'in_progress', 1, { wipLimit: 3 })],
  transitions: { todo: ['doing', 'todo', 'ghost'], ghost: ['done'] },
})

describe('workflow-logic', () => {
  it('draftFrom orders by position and drops unknown or self transitions', () => {
    const d = draftFrom(project())
    expect(d.statuses.map(s => s.id)).toEqual(['todo', 'doing', 'done'])
    expect(d.statuses[1]).toMatchObject({ name: 'DOING', wip: '3', saved: true })
    expect(d.statuses[0].name).toBe('')
    expect(d.transitions).toEqual({ todo: ['doing'] })
  })

  it('addStatus puts an in-progress status before the first done one with a fresh temp id', () => {
    const one = addStatus(draftFrom(project()))
    const two = addStatus(one.draft)
    expect(one.id).toBe('new-1')
    expect(two.id).toBe('new-2')
    expect(two.draft.statuses.map(s => s.id)).toEqual(['todo', 'doing', 'new-1', 'new-2', 'done'])
  })

  it('moveStatus and updateStatus change one row', () => {
    const d = updateStatus(moveStatus(draftFrom(project()), 0, 1), 'doing', { name: 'Building' })
    expect(d.statuses.map(s => `${s.id}:${s.name}`)).toEqual(['doing:Building', 'todo:', 'done:'])
    expect(moveStatus(d, 0, -1)).toBe(d)
  })

  it('removeStatus records where a saved status sends its issues and repoints chained moves', () => {
    let d = setAny(draftFrom(project()), 'done', false)
    d = removeStatus(d, 'doing', 'todo')
    expect(d.moveTo).toEqual({ doing: 'todo' })
    expect(d.transitions).toEqual({ todo: [], done: ['todo'] })
    d = removeStatus(d, 'todo', 'done')
    expect(d.moveTo).toEqual({ doing: 'done', todo: 'done' })
    const added = addStatus(d)
    expect(removeStatus(added.draft, added.id).moveTo).toEqual(d.moveTo)
  })

  it('setAny and toggleTransition keep status order and openRows finds empty restricted rows', () => {
    let d = setAny(draftFrom(project()), 'doing', false)
    expect(d.transitions.doing).toEqual(['todo', 'done'])
    d = toggleTransition(d, 'doing', 'todo')
    d = toggleTransition(d, 'doing', 'done')
    expect(openRows(d).map(s => s.id)).toEqual(['doing'])
    d = toggleTransition(d, 'doing', 'done')
    d = toggleTransition(d, 'doing', 'todo')
    expect(d.transitions.doing).toEqual(['todo', 'done'])
    expect(setAny(d, 'doing', true).transitions.doing).toBeUndefined()
    expect(toggleTransition(d, 'done', 'todo')).toBe(d)
  })

  it('workflowErrors needs a done and a non-done status, names on new statuses and a sane WIP', () => {
    const d = draftFrom(project())
    expect(workflowErrors(d)).toEqual([])
    const allDone = { ...d, statuses: d.statuses.map(s => ({ ...s, category: 'done' as const })) }
    expect(workflowErrors(allDone)).toContain('needsTodoDone')
    const unnamed = addStatus(d).draft
    expect(workflowErrors(unnamed)).toEqual(['nameRequired'])
    expect(workflowErrors(updateStatus(d, 'doing', { wip: '0' }))).toEqual(['wip'])
  })

  it('wipOk allows empty or 1 to 999', () => {
    expect(['', ' 5 ', '999'].map(wipOk)).toEqual([true, true, true])
    expect(['0', '1000', '2.5', 'x'].map(wipOk)).toEqual([false, false, false, false])
  })

  it('workflowBody sends saved ids, temp ids for new statuses and only non-empty rows', () => {
    let { draft: d, id } = addStatus(draftFrom(project()))
    d = updateStatus(d, id, { name: ' QA ', wip: '2', color: '#ef4444' })
    d = setAny(d, id, false)
    d = removeStatus(d, 'doing', id)
    const body = workflowBody(d)
    expect(body.statuses).toEqual([
      { id: 'todo', name: null, category: 'todo', wipLimit: null, color: null },
      { tempId: 'new-1', name: 'QA', category: 'in_progress', wipLimit: 2, color: '#ef4444' },
      { id: 'done', name: null, category: 'done', wipLimit: null, color: null },
    ])
    expect(body.transitions).toEqual({ 'new-1': ['todo', 'done'] })
    expect(body.moveTo).toEqual({ doing: 'new-1' })
  })

  it('sameDraft ignores an emptied row and defaultTarget prefers the same category', () => {
    const d = draftFrom(project())
    expect(sameDraft(d, { ...d, transitions: { ...d.transitions, done: [] } })).toBe(true)
    expect(sameDraft(d, updateStatus(d, 'doing', { name: 'X' }))).toBe(false)
    const more = updateStatus(addStatus(d).draft, 'new-1', { category: 'done' })
    expect(defaultTarget(more, 'done')).toBe('new-1')
    expect(defaultTarget(d, 'doing')).toBe('todo')
  })
})
