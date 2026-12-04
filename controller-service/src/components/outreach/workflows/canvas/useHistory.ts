'use client'

import { useCallback, useRef, useState } from 'react'

export const HISTORY_LIMIT = 50
/** Edits with the same key inside this window (a drag, typing in a note) are one undo step. */
export const COALESCE_MS = 700

export interface HistoryState<T> {
  past: T[]
  future: T[]
  key: string | null
  at: number
}

export const emptyHistory = <T,>(): HistoryState<T> => ({ past: [], future: [], key: null, at: 0 })

/** Notes that `prev` is about to be replaced by an edit. Same key as the last record within the window: no new step. */
export function recordHistory<T>(s: HistoryState<T>, prev: T, key: string | null = null, at = Date.now()): HistoryState<T> {
  if (key && s.key === key && at - s.at < COALESCE_MS && s.past.length) return { ...s, at, future: [] }
  return { past: [...s.past, prev].slice(-HISTORY_LIMIT), future: [], key, at }
}

/** Steps back from `present`: the earlier snapshot, or null when there is none. */
export function undoHistory<T>(s: HistoryState<T>, present: T): { state: HistoryState<T>; value: T | null } {
  if (!s.past.length) return { state: s, value: null }
  const value = s.past[s.past.length - 1]
  return { state: { past: s.past.slice(0, -1), future: [present, ...s.future].slice(0, HISTORY_LIMIT), key: null, at: 0 }, value }
}

export function redoHistory<T>(s: HistoryState<T>, present: T): { state: HistoryState<T>; value: T | null } {
  if (!s.future.length) return { state: s, value: null }
  const [value, ...rest] = s.future
  return { state: { past: [...s.past, present].slice(-HISTORY_LIMIT), future: rest, key: null, at: 0 }, value }
}

/** Graph snapshots for undo and redo, 50 deep. `record(prev)` before an edit; `undo(present)` returns what to show. */
export function useHistory<T>() {
  const ref = useRef<HistoryState<T>>(emptyHistory<T>())
  const [, bump] = useState(0)
  const set = (s: HistoryState<T>) => {
    const was = ref.current
    ref.current = s
    if (!!was.past.length !== !!s.past.length || !!was.future.length !== !!s.future.length) bump(n => n + 1)
  }
  const record = useCallback((prev: T, key?: string) => set(recordHistory(ref.current, prev, key ?? null)), [])
  const undo = useCallback((present: T): T | null => {
    const r = undoHistory(ref.current, present)
    set(r.state)
    return r.value
  }, [])
  const redo = useCallback((present: T): T | null => {
    const r = redoHistory(ref.current, present)
    set(r.state)
    return r.value
  }, [])
  const clear = useCallback(() => set(emptyHistory<T>()), [])
  return { record, undo, redo, clear, canUndo: ref.current.past.length > 0, canRedo: ref.current.future.length > 0 }
}
