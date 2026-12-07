// An admin preview (a request carrying a valid signed preview token) reads the store's own words throughout: the draft
// is what the owner is editing. React's per-request cache holds the mark; outside a render (route handlers, tests,
// scripts) the box is never shared, so nothing is ever marked.
import * as React from 'react'

const cache = (React as unknown as { cache?: <F extends (...a: never[]) => unknown>(fn: F) => F }).cache
const box: (() => { on: boolean }) | null = typeof cache === 'function' ? cache(() => ({ on: false })) : null

export function markPreviewRequest(): void {
  try {
    if (box) box().on = true
  } catch {
    // outside a request
  }
}

export function isPreviewRequest(): boolean {
  try {
    return box ? box().on : false
  } catch {
    return false
  }
}
