'use client'

import { createContext, useContext, useEffect, useLayoutEffect, useRef } from 'react'

// One pop-up at a time (infra/docs/MOBILE_UI.md): a menu or popover that opens closes the others; a dialog or sheet that opens
// closes them too, but is never closed by another. What it sits in stays: a list of a field in a pop-up's form, a
// select in a dialog.
export interface OnePopup {
  parent: OnePopup | null
  dialog: boolean
  close: () => void
}

const shown = new Set<OnePopup>()
const Scope = createContext<OnePopup | null>(null)
/** Wraps a pop-up's content, so a pop-up opened inside counts as part of it. */
export const OnePopupScope = Scope.Provider

const within = (me: OnePopup, other: OnePopup) => {
  for (let p = me.parent; p; p = p.parent) if (p === other) return true
  return false
}

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** While `open`, closes every other pop-up shown (before paint), except those this one sits in. A pop-up without `close`
 *  (a tooltip, a list that closes on blur) takes no part, but its content still counts as inside it. */
export function useOnePopup(open: boolean, close: (() => void) | undefined, kind: 'popup' | 'dialog' = 'popup'): OnePopup {
  const parent = useContext(Scope)
  const cb = useRef(close)
  cb.current = close
  const me = useRef<OnePopup | null>(null)
  if (!me.current) me.current = { parent, dialog: kind === 'dialog', close: () => cb.current?.() }
  me.current.parent = parent
  me.current.dialog = kind === 'dialog'
  const active = open && (kind === 'dialog' || !!close)
  useIsoLayoutEffect(() => {
    const self = me.current
    if (!active || !self) return
    for (const other of Array.from(shown)) if (!other.dialog && !within(self, other)) other.close()
    shown.add(self)
    return () => void shown.delete(self)
  }, [active])
  return me.current
}
