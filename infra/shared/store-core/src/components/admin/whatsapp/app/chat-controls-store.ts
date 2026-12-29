import { useSyncExternalStore } from 'react'

// The open thread's translation controls: the thread owns the state (useWaMessages), the info pane shows the switches.

export interface ChatControls {
  chatId: string
  lang: string | null
  setLang: (lang: string) => void
  autoTranslate: boolean
  setAutoTranslate: (on: boolean) => void
  autoPaused: boolean
}

let current: ChatControls | null = null
const subs = new Set<() => void>()

export function setChatControls(next: ChatControls | null): void {
  current = next
  subs.forEach(fn => fn())
}

/** Drops the controls only if they are still this chat's (the next thread may have published already). */
export function clearChatControls(chatId: string): void {
  if (current?.chatId === chatId) setChatControls(null)
}

function subscribe(fn: () => void): () => void {
  subs.add(fn)
  return () => {
    subs.delete(fn)
  }
}

/** This chat's controls, or null while its thread isn't open. */
export function useChatControls(chatId: string): ChatControls | null {
  const c = useSyncExternalStore(subscribe, () => current, () => null)
  return c?.chatId === chatId ? c : null
}
