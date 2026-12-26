'use client'

import { useRef } from 'react'
import type { FieldSpec } from '@controller/lib/outreach/workflows/node-manifest'

/** Source text with line numbers: a plain monospace textarea (no editor dependency), Tab inserts two spaces. */
export default function CodeField({ spec, label, value, onChange, disabled }: {
  spec: Pick<FieldSpec, 'language' | 'rows' | 'placeholder'>
  label: string
  value: unknown
  onChange: (v: string) => void
  disabled?: boolean
}) {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value)
  const gutter = useRef<HTMLDivElement>(null)
  const rows = Math.max(3, spec.rows ?? 8)
  const lines = Math.max(text.split('\n').length, rows)
  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Tab' || e.shiftKey || disabled) return
    e.preventDefault()
    const el = e.currentTarget
    const { selectionStart: a, selectionEnd: b } = el
    onChange(`${text.slice(0, a)}  ${text.slice(b)}`)
    requestAnimationFrame(() => el.setSelectionRange(a + 2, a + 2))
  }
  return (
    <div dir="ltr" className="flex overflow-hidden rounded-lg border border-border-secondary bg-surface focus-within:ring-2 focus-within:ring-accent-500" data-testid="code-field" data-language={spec.language ?? 'javascript'}>
      <div ref={gutter} aria-hidden className="select-none overflow-hidden bg-surface-secondary px-2 py-2 text-end font-mono text-[11px] leading-5 text-foreground-muted">
        {Array.from({ length: lines }, (_, i) => <div key={i}>{i + 1}</div>)}
      </div>
      <textarea
        aria-label={label}
        spellCheck={false}
        wrap="off"
        rows={rows}
        disabled={disabled}
        value={text}
        placeholder={spec.placeholder}
        style={{ background: 'transparent', tabSize: 2 }}
        className="min-w-0 flex-1 resize-none overflow-auto whitespace-pre px-2 py-2 font-mono text-[11px] leading-5 text-foreground focus:outline-none disabled:opacity-60"
        onChange={e => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onScroll={e => {
          if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop
        }}
      />
    </div>
  )
}
