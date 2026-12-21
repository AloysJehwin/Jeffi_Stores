import { describe, it, expect } from 'vitest'
import {
  BACKLOG,
  addDays,
  appendTo,
  pointsOf,
  rangeIds,
  relocate,
  replaceIn,
  sectionDropId,
  sectionOf,
  sectionOfDropId,
  sprintIdOf,
  ymd,
} from '@admin/app/(admin)/admin/tasks/_components/backlog/backlog-logic'

const card = (id: string, over: Record<string, unknown> = {}) => ({ id, key: `OPS-${id}`, title: id, storyPoints: null, sprintId: null, ...over }) as any
const lists = () => ({ s1: [card('a', { sprintId: 's1', storyPoints: 3 }), card('b', { sprintId: 's1', storyPoints: 5 })], [BACKLOG]: [card('c'), card('d')] })
const ids = (l: any, k: string) => l[k].map((c: any) => c.id)

describe('backlog-logic', () => {
  it('relocate moves an issue between sections and sets its sprint; the old lists stay for rollback', () => {
    const before = lists()
    const after = relocate(before, 'c', 's1', { beforeId: 'a', afterId: 'b' })
    expect(ids(after, 's1')).toEqual(['a', 'c', 'b'])
    expect(ids(after, BACKLOG)).toEqual(['d'])
    expect(after.s1[1].sprintId).toBe('s1')
    expect(ids(before, BACKLOG)).toEqual(['c', 'd'])
    const back = relocate(after, 'a', BACKLOG, { beforeId: null, afterId: 'd' })
    expect(ids(back, BACKLOG)).toEqual(['a', 'd'])
    expect(back[BACKLOG][0].sprintId).toBeNull()
    expect(relocate(before, 'zz', 's1', {})).toBe(before)
    expect(relocate(before, 'a', 'gone', {})).toBe(before)
  })

  it('section ids, lookups, replace and append', () => {
    expect(sprintIdOf(BACKLOG)).toBeNull()
    expect(sprintIdOf('s1')).toBe('s1')
    expect(sectionOfDropId(sectionDropId('s1'))).toBe('s1')
    expect(sectionOf(lists(), 'd')).toBe(BACKLOG)
    expect(sectionOf(lists(), 'x')).toBeNull()
    expect(replaceIn(lists(), card('b', { title: 'New' })).s1[1].title).toBe('New')
    expect(ids(appendTo(lists(), BACKLOG, card('e')), BACKLOG)).toEqual(['c', 'd', 'e'])
    expect(pointsOf(lists().s1)).toBe(8)
  })

  it('rangeIds covers both ends in shown order, either direction', () => {
    const order = ['a', 'b', 'c', 'd']
    expect(rangeIds(order, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeIds(order, 'd', 'b')).toEqual(['b', 'c', 'd'])
    expect(rangeIds(order, null, 'c')).toEqual(['c'])
    expect(rangeIds(order, 'zz', 'c')).toEqual(['c'])
  })

  it('dates for the start dialog', () => {
    const d = new Date(2026, 11, 25)
    expect(ymd(d)).toBe('2026-12-25')
    expect(ymd(addDays(d, 14))).toBe('2027-01-08')
  })
})
