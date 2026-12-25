'use client'

import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslations } from 'next-intl'
import { TextArea } from '@/components/admin/kit'
import type { Person } from '@/lib/tasks/types'
import { Avatar } from '../ui'
import { insertMention, matchesPerson, mentionQuery } from './issue-logic'

// A comment box where @ opens the people list attached below it; a pick inserts an @[Name](id) token.

interface Props {
  value: string
  onChange: (value: string) => void
  people: Person[]
  label: string
  placeholder?: string
  autoFocus?: boolean
  disabled?: boolean
  /** Ctrl or Cmd + Enter. */
  onSubmit?: () => void
  onCancel?: () => void
}

export default function MentionInput({ value, onChange, people, label, placeholder, autoFocus, disabled, onSubmit, onCancel }: Props) {
  const t = useTranslations('admin.tasks')
  const listId = useId()
  const box = useRef<HTMLTextAreaElement>(null)
  const [at, setAt] = useState<{ start: number; query: string } | null>(null)
  const [hi, setHi] = useState(0)
  const matches = at ? people.filter(p => matchesPerson(p, at.query)).slice(0, 8) : []
  const open = !!at && matches.length > 0

  const track = (text: string, caret: number) => {
    const next = mentionQuery(text, caret)
    setAt(next)
    if (next?.query !== at?.query) setHi(0)
  }

  const pick = (p: Person) => {
    const el = box.current
    if (!at || !el) return
    const { text, caret } = insertMention(value, at.start, el.selectionStart ?? value.length, p)
    onChange(text)
    setAt(null)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(caret, caret)
    })
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setHi(i => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length)
        return
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.nativeEvent.isComposing) {
        e.preventDefault()
        pick(matches[hi] ?? matches[0])
        return
      }
      if (e.key === 'Escape') {
        e.stopPropagation()
        setAt(null)
        return
      }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      onSubmit?.()
    } else if (e.key === 'Escape' && onCancel) {
      e.stopPropagation()
      onCancel()
    }
  }

  return (
    <div className="relative">
      <TextArea
        ref={box}
        rows={3}
        aria-label={label}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${listId}-${hi}` : undefined}
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        maxLength={20000}
        onChange={e => {
          onChange(e.target.value)
          track(e.target.value, e.target.selectionStart ?? e.target.value.length)
        }}
        onKeyDown={onKey}
        onKeyUp={e => {
          if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) track(value, e.currentTarget.selectionStart ?? value.length)
        }}
        onClick={e => track(value, e.currentTarget.selectionStart ?? value.length)}
        onBlur={() => setAt(null)}
      />
      {open && (
        <ul id={listId} role="listbox" aria-label={t('issue.comments.mention')} className="absolute start-0 top-full z-30 mt-1 max-h-60 w-64 max-w-full overflow-y-auto rounded-xl border border-border-default bg-surface-elevated p-1 shadow-lg">
          {matches.map((p, i) => (
            <li
              key={p.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === hi}
              onMouseDown={e => e.preventDefault()}
              onMouseEnter={() => setHi(i)}
              onClick={() => pick(p)}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${i === hi ? 'bg-surface-secondary' : ''}`}
            >
              <Avatar person={p} />
              <span className="truncate">{p.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
