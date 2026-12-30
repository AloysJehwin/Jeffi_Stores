import { useSyncExternalStore } from 'react'

// The AI → Quotation target: the thread sets it, the info pane reads it and shows the editor on top of its sections.

export interface QuoteDraftTarget {
  chatId: string
  messageIds: string[]
}

let current: QuoteDraftTarget | null = null
const subs = new Set<() => void>()

export const getQuoteDraft = (): QuoteDraftTarget | null => current

export function setQuoteDraft(next: QuoteDraftTarget | null): void {
  if (!current && !next) return
  current = next
  subs.forEach(fn => fn())
}

export function subscribeQuoteDraft(fn: () => void): () => void {
  subs.add(fn)
  return () => {
    subs.delete(fn)
  }
}

export const openQuoteDraft = (chatId: string, messageIds: string[]) => setQuoteDraft(messageIds.length ? { chatId, messageIds: [...new Set(messageIds)] } : null)
export const closeQuoteDraft = () => setQuoteDraft(null)

/** The current target (null when no draft is open). */
export const useQuoteDraft = (): QuoteDraftTarget | null => useSyncExternalStore(subscribeQuoteDraft, getQuoteDraft, () => null)
