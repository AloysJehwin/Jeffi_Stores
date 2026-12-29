'use client'

import type { ReactNode } from 'react'
import CopySku from '@/components/ui/CopySku'

// A2UI Text's "simple Markdown": headings, bold, italic, strikethrough, code and fences.
// No links, images or HTML. Everything is phrasing content, so it may sit inside a Button.

const TOKEN = /\\([\\*_`~#[\]])|`([^`\n]*)`|\*\*((?:\\[^]|[^\\])+?)\*\*|~~((?:\\[^]|[^\\])+?)~~|\*((?:\\[^]|[^\\*\n])+?)\*/g

const HEADINGS = ['text-base font-bold', 'text-sm font-bold', 'text-xs font-semibold uppercase tracking-wide text-foreground-muted']

function inline(text: string, copy: boolean): ReactNode[] {
  const out: ReactNode[] = []
  let at = 0
  for (const m of text.matchAll(TOKEN)) {
    const key = m.index!
    if (key > at) out.push(text.slice(at, key))
    if (m[1] !== undefined) out.push(m[1])
    else if (m[2] !== undefined)
      out.push(
        <span key={key} className="inline-flex max-w-full items-center gap-1">
          <code className="min-w-0 rounded bg-surface-secondary px-1 font-mono [overflow-wrap:anywhere]">{m[2]}</code>
          {copy && /^\S{2,40}$/.test(m[2]) && <CopySku sku={m[2]} />}
        </span>
      )
    else if (m[3] !== undefined)
      out.push(
        <strong key={key} className="font-semibold">
          {inline(m[3], copy)}
        </strong>
      )
    else if (m[4] !== undefined) out.push(<s key={key}>{inline(m[4], copy)}</s>)
    else out.push(<em key={key}>{inline(m[5], copy)}</em>)
    at = key + m[0].length
  }
  if (at < text.length) out.push(text.slice(at))
  return out
}

function prose(part: string, copy: boolean, base: number): ReactNode[] {
  const out: ReactNode[] = []
  let lines: string[] = []
  const flush = () => {
    if (lines.join('').trim())
      out.push(
        <span key={`${base}.${out.length}`} className="block whitespace-pre-line">
          {inline(lines.join('\n'), copy)}
        </span>
      )
    lines = []
  }
  for (const line of part.split('\n')) {
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (!heading) {
      lines.push(line)
      continue
    }
    flush()
    out.push(
      <span key={`${base}.${out.length}`} className={`block ${HEADINGS[Math.min(heading[1].length, 3) - 1]}`}>
        {inline(heading[2], copy)}
      </span>
    )
  }
  flush()
  return out
}

export default function SimpleMarkdown({ text, copy = true }: { text: string; copy?: boolean }) {
  return (
    <>
      {text.split(/```\n?/).map((part, i) =>
        i % 2 ? (
          <span key={i} className="block overflow-x-auto whitespace-pre-wrap rounded bg-surface-secondary p-2 font-mono text-[11px]">
            {part.replace(/\n$/, '')}
          </span>
        ) : (
          prose(part, copy, i)
        )
      )}
    </>
  )
}
