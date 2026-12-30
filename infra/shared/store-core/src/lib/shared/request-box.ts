import * as React from 'react'

// A value kept for the rest of one server render (React's per-request cache): what a page sets, the parts it draws
// read. Outside a render there is nowhere to keep it, and the box is null or new each time.
type Box<T> = { current: T | null }
const reactCache = (React as unknown as { cache?: <F extends (...a: never[]) => unknown>(fn: F) => F }).cache

export function requestBox<T>(): () => Box<T> | null {
  const box = typeof reactCache === 'function' ? reactCache((): Box<T> => ({ current: null })) : null
  return () => {
    try {
      return box?.() ?? null
    } catch {
      return null
    }
  }
}
