// No 'use client': server pages use this too.
import { Children, type ReactNode } from 'react'

const LONG = 24

/**
 * Text over 24 characters gets a truncating span, so a button or chip can shrink inside a narrow parent
 * (give it `min-w-0 max-w-full` when `full` is set). Anything shorter comes back untouched.
 */
export function fitLabel(children: ReactNode): { label: ReactNode; full?: string } {
  const out: ReactNode[] = []
  let run = ''
  let full: string | undefined
  const flush = () => {
    if (run.trim().length > LONG) {
      full = run.trim()
      out.push(
        <span key={`fit${out.length}`} className="min-w-0 truncate">
          {run}
        </span>
      )
    } else if (run) out.push(run)
    run = ''
  }
  for (const c of Children.toArray(children)) {
    if (typeof c === 'string' || typeof c === 'number') run += c
    else {
      flush()
      out.push(c)
    }
  }
  flush()
  return full ? { label: out, full } : { label: children }
}
