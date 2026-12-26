'use client'

import { useRef, useState, type ReactNode } from 'react'
import { Maximize2 } from 'lucide-react'
import { TextArea, TextInput } from '@/components/admin/kit/form'
import IconButton from '@/components/ui/IconButton'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { WORKFLOW_AI_ENDPOINT, type FieldAi } from '../ndv/field-ai'
import { useItemsCtx } from './context'
import { exprText, hasField, insertToken, isExpression, readDrop, tokenFor } from './drag'
import ExprEditor from './ExprEditor'
import ExpressionModal from './ExpressionModal'
import ResultLine, { useExpressionPreview } from './ExpressionPreview'
import { IT } from './text'

// phone-controls: keep (a hover switch above the field: a 44 box or tap area would cover the field)
const TAB = 'h-5 px-1.5 text-[10px] font-medium'

/**
 * An items-workflow parameter: Fixed (the control for its kind, or a text box) or an Expression (stored as '=…', {{ }} is
 * JavaScript). The Fixed | Expression switch shows on hover; an expression has a live Result under it and can open a bigger editor.
 * A field dragged from the input panel turns the parameter into an expression.
 */
export default function ItemsExpressionInput({ label, value, onChange, disabled, multiline, placeholder, children, hint, ai }: {
  label: string
  value: unknown
  onChange: (v: unknown) => void
  disabled?: boolean
  multiline?: boolean
  placeholder?: string
  /** The fixed-mode control of a number, select or toggle field; text fields leave it out. */
  children?: ReactNode
  hint?: ReactNode
  /** Accepted for ExpressionInput's callers; the items mode has its own picker (drag, click, editor). */
  paths?: { label: string; path: string }[]
  model?: unknown
  /** Fixed text only: an expression is code. */
  ai?: FieldAi
}) {
  const ctx = useItemsCtx()
  const isExpr = isExpression(value)
  const text = exprText(value)
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const [open, setOpen] = useState(false)
  const preview = useExpressionPreview(isExpr ? `=${text}` : null)
  const latest = useRef({ value, onChange })
  latest.current = { value, onChange }

  const claim = () => {
    if (!ctx) return
    ctx.target.current = {
      insert: token => {
        const l = latest.current
        l.onChange(insertToken(l.value, token, isExpression(l.value) ? ref.current?.selectionStart : null))
      },
    }
  }

  const toExpression = () => {
    if (value === '' || value == null) return onChange('=')
    if (typeof value === 'string' && !children) return onChange(`=${value}`)
    onChange(`={{ ${JSON.stringify(value)} }}`)
  }
  const toFixed = () => {
    const r = preview && 'ok' in preview && preview.ok ? preview.value : undefined
    if (typeof r === 'string' || typeof r === 'number' || typeof r === 'boolean') return onChange(r)
    onChange(text.includes('{{') ? '' : text)
  }

  const onDrop = (e: React.DragEvent) => {
    const d = readDrop(e)
    if (!d || disabled) return
    e.preventDefault()
    onChange(insertToken(value, tokenFor(d.root, d.segments), isExpr ? ref.current?.selectionStart : null))
  }

  return (
    <div className="group relative space-y-1" data-testid="items-expression-input" onDragOver={e => hasField(e) && !disabled && e.preventDefault()} onDrop={onDrop}>
      {!disabled && (
        <div role="group" aria-label={`${label}: ${IT.fixed} or ${IT.expression}`} className={`absolute -top-5 end-0 z-10 flex overflow-hidden rounded border border-border-default bg-surface-elevated focus-within:opacity-100 group-hover:opacity-100 ${isExpr ? '' : 'opacity-0 max-md:pointer-events-none max-md:group-hover:pointer-events-auto max-md:focus-within:pointer-events-auto'}`}>
          <button type="button" aria-pressed={!isExpr} className={`${TAB} ${!isExpr ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`} onClick={() => isExpr && toFixed()}>{IT.fixed}</button>
          <button type="button" aria-pressed={isExpr} className={`${TAB} ${isExpr ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`} onClick={() => !isExpr && toExpression()}>{IT.expression}</button>
        </div>
      )}
      {isExpr ? (
        <div className="flex items-start gap-1" onFocusCapture={claim}>
          <div className="min-w-0 flex-1">
            <ExprEditor ref={ref} value={text} onChange={v => onChange(`=${v}`)} label={label} disabled={disabled} placeholder={placeholder ?? IT.dropHere} />
          </div>
          {!disabled && ctx && <IconButton icon={Maximize2} label={IT.openExprEditor} tooltipPosition="left" onClick={() => setOpen(true)} />}
        </div>
      ) : children ? (
        <div onFocusCapture={claim}>{children}</div>
      ) : multiline && ai && !disabled ? (
        <AIEnrichButton fieldLabel={ai.fieldLabel} value={text} onChange={onChange} scope="settings:write" endpoint={WORKFLOW_AI_ENDPOINT} context={ai.context} multiline write>
          <TextArea rows={4} aria-label={label} className="pe-8" value={text} placeholder={placeholder} onFocus={claim} onChange={e => onChange(e.target.value)} />
        </AIEnrichButton>
      ) : multiline ? (
        <TextArea rows={4} aria-label={label} disabled={disabled} value={text} placeholder={placeholder} onFocus={claim} onChange={e => onChange(e.target.value)} />
      ) : (
        <TextInput aria-label={label} disabled={disabled} value={text} placeholder={placeholder} onFocus={claim} onChange={e => onChange(e.target.value)} />
      )}
      {!isExpr && !children && hint}
      {isExpr && <ResultLine preview={preview} />}
      {open && <ExpressionModal label={label} text={text} onChange={v => onChange(`=${v}`)} onClose={() => setOpen(false)} />}
    </div>
  )
}
