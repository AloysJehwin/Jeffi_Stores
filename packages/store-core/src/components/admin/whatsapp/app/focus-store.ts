import { useSyncExternalStore } from 'react'

// Jump to a message: the chat list's search hits set it, the thread scrolls there (loading older pages) and clears it.

export interface FocusTarget {
  chatId: string
  messageId: string
}

let current: FocusTarget | null = null
const subs = new Set<() => void>()

export const getFocus = (): FocusTarget | null => current

export function focusMessage(next: FocusTarget | null): void {
  if (current?.chatId === next?.chatId && current?.messageId === next?.messageId) return
  current = next
  subs.forEach(fn => fn())
}

export const clearFocus = () => focusMessage(null)

export function subscribeFocus(fn: () => void): () => void {
  subs.add(fn)
  return () => {
    subs.delete(fn)
  }
}

export const useFocusMessage = (): FocusTarget | null => useSyncExternalStore(subscribeFocus, getFocus, () => null)
