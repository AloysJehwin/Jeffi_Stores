import { describe, it, expect } from 'vitest'
import {
  fileSize,
  fromLocalInput,
  fromZonedInput,
  groupLinks,
  historyLine,
  insertMention,
  matchesPerson,
  mentionIds,
  mentionQuery,
  mentionSegments,
  parseRelation,
  relationId,
  statusOptions,
  timeProgress,
  toLocalInput,
  toZonedInput,
} from '@admin/app/(admin)/admin/tasks/_components/issue/issue-logic'

const ID = '0b6f1c2e-1111-4222-8333-944455556666'
const st = (id: string, position: number) => ({ id, key: null, name: id, category: 'todo', position, wipLimit: null, color: null }) as any
const link = (id: string, kind: string, direction: string) => ({ id, kind, direction, issue: { id, key: id, title: id, type: 'task', statusCategory: 'todo', priority: 'low' } }) as any

describe('statusOptions', () => {
  it('sorts by position and keeps the current status and its allowed targets', () => {
    const project = { statuses: [st('b', 2), st('a', 1), st('c', 3)], transitions: { a: ['c'] } }
    expect(statusOptions(project, 'a').map(s => s.id)).toEqual(['a', 'c'])
    expect(statusOptions(project, 'b').map(s => s.id)).toEqual(['a', 'b', 'c'])
    expect(statusOptions(project, null).map(s => s.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('relations', () => {
  it('reads relates the same both ways and groups links in order', () => {
    expect(relationId({ kind: 'relates', direction: 'inward' })).toBe('relates.outward')
    expect(parseRelation('blocks.inward')).toEqual({ kind: 'blocks', direction: 'inward' })
    expect(parseRelation('relates.inward')).toBeNull()
    const groups = groupLinks([link('x', 'relates', 'inward'), link('y', 'blocks', 'inward'), link('z', 'blocks', 'outward')])
    expect(groups.map(g => [relationId(g.relation), g.links.map(l => l.id)])).toEqual([
      ['blocks.outward', ['z']],
      ['blocks.inward', ['y']],
      ['relates.outward', ['x']],
    ])
  })
})

describe('mentions', () => {
  it('splits a body into text and mentions and lists the ids once', () => {
    const body = `Hi @[Asha](${ID}), see @[Asha](${ID.toUpperCase()})`
    expect(mentionSegments(body)).toEqual([{ text: 'Hi ' }, { mention: 'Asha', id: ID }, { text: ', see ' }, { mention: 'Asha', id: ID }])
    expect(mentionIds(body)).toEqual([ID])
    expect(mentionSegments('a@b.com')).toEqual([{ text: 'a@b.com' }])
  })

  it('finds the query after a word-starting @ and inserts a token', () => {
    expect(mentionQuery('ping @as', 8)).toEqual({ start: 5, query: 'as' })
    expect(mentionQuery('mail a@b', 8)).toBeNull()
    expect(mentionQuery('no at here', 10)).toBeNull()
    expect(insertMention('ping @as now', 5, 8, { id: ID, name: 'Asha [x]' })).toEqual({ text: `ping @[Asha x](${ID})  now`, caret: 5 + `@[Asha x](${ID}) `.length })
    expect(matchesPerson({ id: '1', name: 'Asha Rao' }, ' RA')).toBe(true)
  })
})

describe('small formats', () => {
  it('round-trips local date-times and formats sizes and progress', () => {
    const iso = fromLocalInput('2026-06-15T09:30')!
    expect(toLocalInput(iso)).toBe('2026-06-15T09:30')
    expect(fromLocalInput('')).toBeNull()
    expect(toLocalInput('nope')).toBe('')
    expect(fileSize(null)).toBe('')
    expect(fileSize(512)).toBe('512 B')
    expect(fileSize(2048)).toBe('2 KB')
    expect(fileSize(1.5 * 1024 * 1024)).toBe('1.5 MB')
    expect(timeProgress(60, 240, 120)).toBe(25)
    expect(timeProgress(300, 240, 0)).toBe(100)
    expect(timeProgress(0, null, null)).toBe(0)
  })

  it('reads and shows a picker value on the clock of a store abroad', () => {
    // Winter, summer and New Year's Eve in Berlin; India's clock as a control.
    expect(toZonedInput('2026-12-28T09:30:00Z', 'Europe/Berlin')).toBe('2026-12-28T10:30')
    expect(toZonedInput('2026-07-01T09:30:00Z', 'Europe/Berlin')).toBe('2026-07-01T11:30')
    expect(toZonedInput('2026-12-31T23:30:00Z', 'Europe/Berlin')).toBe('2027-01-01T00:30')
    expect(toZonedInput('2026-12-28T09:30:00Z', 'Asia/Kolkata')).toBe('2026-12-28T15:00')
    expect(fromZonedInput('2026-12-28T10:30', 'Europe/Berlin')).toBe('2026-12-28T09:30:00.000Z')
    expect(fromZonedInput('2026-07-01T11:30', 'Europe/Berlin')).toBe('2026-07-01T09:30:00.000Z')
    expect(fromZonedInput('2026-12-28T10:00', 'America/New_York')).toBe('2026-12-28T15:00:00.000Z')
    expect(fromZonedInput('2026-12-28T15:00', 'Asia/Kolkata')).toBe('2026-12-28T09:30:00.000Z')
    // The morning the clocks go forward: a time shown after the change reads back to the same moment.
    const iso = '2026-03-29T00:15:00.000Z'
    expect(toZonedInput(iso, 'Europe/Berlin')).toBe('2026-03-29T01:15')
    expect(fromZonedInput(toZonedInput(iso, 'Europe/Berlin'), 'Europe/Berlin')).toBe(iso)
    expect(fromZonedInput('', 'Europe/Berlin')).toBeNull()
    expect(fromZonedInput('tomorrow', 'Europe/Berlin')).toBeNull()
    expect(toZonedInput('nope', 'Europe/Berlin')).toBe('')
  })
})

const changeTo = (l: ReturnType<typeof historyLine>) => (l.kind === 'change' ? l.to : null)

describe('historyLine', () => {
  const e = (over: Record<string, unknown>) => ({ kind: 'field', field: null, oldValue: null, newValue: null, meta: {}, ...over }) as any
  it('turns events into keyed lines', () => {
    expect(historyLine(e({ kind: 'created' }))).toEqual({ kind: 'event', key: 'created' })
    expect(historyLine(e({ kind: 'attachment', oldValue: 'a.pdf', meta: { action: 'remove' } }))).toEqual({ kind: 'event', key: 'attachmentRemoved', name: 'a.pdf' })
    expect(historyLine(e({ kind: 'link', meta: { key: 'OPS-3' } }))).toEqual({ kind: 'event', key: 'linked', issueKey: 'OPS-3' })
    expect(historyLine(e({ kind: 'worklog', newValue: '90' }))).toEqual({ kind: 'event', key: 'logged', minutes: 90 })
    expect(historyLine(e({ kind: 'worklog', newValue: '0' }))).toEqual({ kind: 'event', key: 'worklogRemoved' })
    expect(historyLine(e({ kind: 'watcher', meta: { action: 'remove' } }))).toEqual({ kind: 'event', key: 'unwatching' })
  })

  it('reads field changes by kind', () => {
    expect(historyLine(e({ field: 'status', meta: { fromKey: 'todo', toName: 'Packing' } }))).toEqual({ kind: 'change', field: 'status', from: { kind: 'status', key: 'todo', name: null }, to: { kind: 'status', key: null, name: 'Packing' } })
    expect(changeTo(historyLine(e({ field: 'priority', oldValue: 'low', newValue: 'high' })))).toEqual({ kind: 'enum', ns: 'priority', value: 'high' })
    expect(changeTo(historyLine(e({ field: 'assignee', newValue: 'uuid', meta: { toName: 'Asha' } })))).toEqual({ kind: 'text', text: 'Asha' })
    expect(changeTo(historyLine(e({ field: 'labels', newValue: 'a,b' })))).toEqual({ kind: 'list', items: ['a', 'b'] })
    expect(changeTo(historyLine(e({ field: 'dueDate', newValue: '2026-06-15T00:00:00Z' })))).toEqual({ kind: 'day', value: '2026-06-15' })
    expect(changeTo(historyLine(e({ field: 'estimateMinutes', newValue: '120' })))).toEqual({ kind: 'minutes', value: 120 })
    expect(changeTo(historyLine(e({ field: 'description', newValue: 'long' })))).toEqual({ kind: 'none' })
  })
})
