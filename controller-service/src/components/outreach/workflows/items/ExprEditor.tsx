'use client'

import { forwardRef, useLayoutEffect, useRef, type ChangeEvent, type SyntheticEvent } from 'react'

const SEG = /(\{\{[\s\S]*?\}\})/g
const BOX = 'block w-full resize-none overflow-hidden whitespace-pre-wrap break-words rounded-lg border px-3 py-[5px] font-mono text-sm'

/** The text with its {{ }} segments marked: drawn behind the textarea, so both lay out the same. */
function Marks({ text }: { text: string }) {
  return (
    <>
      {text.split(SEG).map((part, i) => (part.startsWith('{{') && part.endsWith('}}') ? <mark key={i} className="rounded bg-surface-secondary text-transparent">{part}</mark> : <span key={i}>{part}</span>))}
      {'\n'}
    </>
  )
}

/** A monospace box for expression text (no leading '='): {{ }} segments are highlighted, and it grows with its lines. */
const ExprEditor = forwardRef<HTMLTextAreaElement, {
  value: string
  onChange: (v: string) => void
  label: string
  disabled?: boolean
  placeholder?: string
  /** Lines the box shows at least. */
  minRows?: number
  onFocus?: () => void
  onBlur?: () => void
  onSelect?: (e: SyntheticEvent<HTMLTextAreaElement>) => void
}>(function ExprEditor({ value, onChange, label, disabled, placeholder, minRows = 1, onFocus, onBlur, onSelect }, ref) {
  const own = useRef<HTMLTextAreaElement | null>(null)
  useLayoutEffect(() => {
    const el = own.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(el.scrollHeight + 2, minRows * 20 + 12)}px`
  }, [value, minRows])
  return (
    <div dir="ltr" className="relative rounded-lg bg-surface" data-testid="expr-editor">
      <div aria-hidden className={`${BOX} pointer-events-none absolute inset-0 border-transparent text-transparent`}>
        <Marks text={value} />
      </div>
      <textarea
        ref={el => {
          own.current = el
          if (typeof ref === 'function') ref(el)
          else if (ref) ref.current = el
        }}
        aria-label={label}
        rows={1}
        spellCheck={false}
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        style={{ background: 'transparent' }}
        className={`${BOX} relative border-border-secondary text-foreground placeholder:text-foreground-muted hover:border-border-default focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent-500 disabled:opacity-60`}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
        onSelect={onSelect}
      />
    </div>
  )
})

export default ExprEditor
