import { describe, expect, it } from 'vitest'
import { COALESCE_MS, HISTORY_LIMIT, emptyHistory, recordHistory, redoHistory, undoHistory } from '@controller/components/outreach/workflows/canvas/useHistory'

describe('history reducer', () => {
  it('undoes and redoes snapshots in order', () => {
    let s = emptyHistory<number>()
    s = recordHistory(s, 1)
    s = recordHistory(s, 2)
    const u1 = undoHistory(s, 3)
    expect(u1.value).toBe(2)
    const u2 = undoHistory(u1.state, 2)
    expect(u2.value).toBe(1)
    expect(undoHistory(u2.state, 1).value).toBeNull()
    const r = redoHistory(u2.state, 1)
    expect(r.value).toBe(2)
    expect(redoHistory(r.state, 2).value).toBe(3)
  })

  it('drops the redo steps on a new edit', () => {
    let s = recordHistory(emptyHistory<number>(), 1)
    s = undoHistory(s, 2).state
    s = recordHistory(s, 5)
    expect(redoHistory(s, 6).value).toBeNull()
  })

  it('keeps 50 steps', () => {
    let s = emptyHistory<number>()
    for (let i = 0; i < HISTORY_LIMIT + 20; i++) s = recordHistory(s, i)
    expect(s.past).toHaveLength(HISTORY_LIMIT)
    expect(s.past[0]).toBe(20)
  })

  it('folds edits with the same key inside the window into one step', () => {
    let s = emptyHistory<number>()
    s = recordHistory(s, 1, 'move', 1000)
    s = recordHistory(s, 2, 'move', 1000 + COALESCE_MS - 1)
    s = recordHistory(s, 3, 'move', 1000 + COALESCE_MS)
    expect(s.past).toEqual([1])
    s = recordHistory(s, 4, 'move', 1000 + COALESCE_MS + COALESCE_MS + 5)
    expect(s.past).toEqual([1, 4])
    s = recordHistory(s, 5, 'other', 1000 + COALESCE_MS * 2 + 6)
    expect(s.past).toEqual([1, 4, 5])
  })
})
