'use client'

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { FormButton, TextArea, TextInput } from '@/components/admin/kit'
import { renderTextWithLinks } from '@/components/ui/Linkify'

// Click-to-edit fields: the value shows as text, a click turns it into a field. Readers see the text only.

// phone-controls: keep (also on the textarea's div; both add max-md:min-h-control)
const showCls = 'w-full rounded-md px-1.5 py-1 -mx-1.5 text-start hover:bg-surface-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'

interface InlineTextProps {
  value: string
  /** The field's name, for the edit button and the input. */
  label: string
  canEdit: boolean
  onSave: (value: string) => Promise<unknown> | void
  /** What shows when not editing; defaults to the value. */
  display?: ReactNode
  placeholder?: string
  maxLength?: number
  /** An error message, or null when the draft is fine. */
  validate?: (draft: string) => string | null
  className?: string
  inputClassName?: string
}

/** One line: Enter or leaving the field saves, Escape cancels. */
export function InlineText({ value, label, canEdit, onSave, display, placeholder, maxLength, validate, className = '', inputClassName = '' }: InlineTextProps) {
  const t = useTranslations('admin.tasks')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState<string | null>(null)
  // Enter, Escape and the blur that follows must not save twice.
  const closed = useRef(false)
  const shown = display ?? (value || <span className="text-foreground-muted">{placeholder ?? t('issue.none')}</span>)

  if (!canEdit) return <div className={className}>{shown}</div>
  if (!editing) {
    return (
      <button
        type="button"
        aria-label={t('issue.edit', { field: label })}
        onClick={() => {
          setDraft(value)
          setError(null)
          closed.current = false
          setEditing(true)
        }}
        className={`${showCls} max-md:min-h-control ${className}`}
      >
        {shown}
      </button>
    )
  }
  const commit = () => {
    if (closed.current) return
    const next = draft.trim()
    const bad = validate?.(next) ?? null
    if (bad) return setError(bad)
    closed.current = true
    setEditing(false)
    if (next !== value) void onSave(next)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      commit()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      closed.current = true
      setEditing(false)
    }
  }
  return (
    <div className={className}>
      <TextInput autoFocus aria-label={label} value={draft} maxLength={maxLength} placeholder={placeholder} onChange={e => setDraft(e.target.value)} onKeyDown={onKey} onBlur={commit} aria-invalid={!!error} className={inputClassName} />
      {error && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}

/** Several lines with Save and Cancel; Ctrl or Cmd + Enter saves, Escape cancels. Links in the text work. */
export function InlineTextArea({ value, label, canEdit, onSave, placeholder, maxLength = 50000 }: Omit<InlineTextProps, 'display' | 'validate' | 'className' | 'inputClassName'>) {
  const t = useTranslations('admin.tasks')
  const tc = useTranslations('common')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const text = value ? <div className="whitespace-pre-wrap break-words text-sm text-foreground">{renderTextWithLinks(value)}</div> : <p className="text-sm text-foreground-muted">{placeholder}</p>

  if (!canEdit) return value ? text : <p className="text-sm text-foreground-muted">{t('issue.none')}</p>
  if (!editing) {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-label={t('issue.edit', { field: label })}
        onClick={e => {
          if ((e.target as HTMLElement).closest('a')) return
          setDraft(value)
          setEditing(true)
        }}
        onKeyDown={e => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          setDraft(value)
          setEditing(true)
        }}
        className={`${showCls} min-h-[2.5rem] max-md:min-h-control cursor-text`}
      >
        {text}
      </div>
    )
  }
  const save = () => {
    setEditing(false)
    if (draft.trim() !== value.trim()) void onSave(draft.trim())
  }
  return (
    <div className="space-y-2">
      <TextArea
        autoFocus
        rows={6}
        aria-label={label}
        value={draft}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            save()
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            setEditing(false)
          }
        }}
      />
      <div className="flex items-center gap-2">
        <FormButton type="button" onClick={save}>
          {tc('actions.save')}
        </FormButton>
        <FormButton type="button" variant="secondary" onClick={() => setEditing(false)}>
          {tc('actions.cancel')}
        </FormButton>
      </div>
    </div>
  )
}
