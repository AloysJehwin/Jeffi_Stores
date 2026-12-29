'use client'

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useIsMobile } from '@/hooks/useIsMobile'
import { FormButton } from './form'

// One pop-up at a time: on a phone nothing opens over an open sheet. Its "…" lists the entries in place of the sheet's
// content, and a question takes the place of its foot, in reach of the thumb. From 768 px up a question is the usual
// confirm dialog.

export interface SheetQuestion {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'default' | 'danger'
}

/**
 * `ask` answers like useConfirm. While a question is open, `foot` goes in the sheet's footer in place of its buttons, and
 * going back should `dismiss` it rather than close the sheet.
 */
export function useSheetQuestion() {
  const confirm = useConfirm()
  const phone = useIsMobile()
  const [open, setOpen] = useState<SheetQuestion | null>(null)
  const waiting = useRef<((yes: boolean) => void) | null>(null)
  const answer = useCallback((yes: boolean) => {
    const done = waiting.current
    waiting.current = null
    setOpen(null)
    done?.(yes)
  }, [])
  const ask = useCallback(
    (q: SheetQuestion): Promise<boolean> => {
      if (!phone) return confirm(q)
      waiting.current?.(false)
      setOpen(q)
      return new Promise((resolve) => {
        waiting.current = resolve
      })
    },
    [phone, confirm],
  )
  return { ask, asking: open !== null, dismiss: () => answer(false), foot: open && <QuestionFoot q={open} answer={answer} /> }
}

function QuestionFoot({ q, answer }: { q: SheetQuestion; answer: (yes: boolean) => void }) {
  const tc = useTranslations('common')
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  // Taking the focus reads the question out.
  useEffect(() => box.current?.focus({ preventScroll: true }), [q])
  const danger = q.variant === 'danger'
  return (
    <div ref={box} role="group" tabIndex={-1} data-part="question" aria-labelledby={`${id}-q`} aria-describedby={q.title ? `${id}-m` : undefined} className="basis-full space-y-3 focus:outline-none">
      <div className="space-y-0.5">
        {q.title && (
          <p id={`${id}-q`} className="break-words text-sm font-semibold text-foreground">
            {q.title}
          </p>
        )}
        <p id={q.title ? `${id}-m` : `${id}-q`} className="whitespace-pre-line break-words text-sm text-foreground-secondary">
          {q.message}
        </p>
      </div>
      <div className="flex gap-2">
        <FormButton type="button" variant="secondary" onClick={() => answer(false)} className="min-w-0 flex-1">
          {q.cancelLabel || tc('actions.cancel')}
        </FormButton>
        <button
          type="button"
          onClick={() => answer(true)}
          className={`control-md min-w-0 flex-1 font-semibold text-white transition-colors ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-accent-500 hover:bg-accent-600'}`}
        >
          {q.confirmLabel || (danger ? tc('actions.delete') : tc('actions.confirm'))}
        </button>
      </div>
    </div>
  )
}

export interface SheetMenuItem {
  label: string
  onClick: () => void
}

/**
 * A sheet's "…" on a phone: `button` for its header and, while it is on, `list` to show in place of the sheet's content.
 * An entry puts the list away before it runs, so what it opens is alone; going back should `close` the list.
 */
export function useSheetMenu({ label, items, disabled }: { label: string; items: SheetMenuItem[]; disabled?: boolean }): { button: ReactNode; list: ReactNode; open: boolean; close: () => void } {
  const [on, setOn] = useState(false)
  const id = useId()
  const btn = useRef<HTMLButtonElement>(null)
  const first = useRef<HTMLButtonElement>(null)
  const open = on && items.length > 0
  useEffect(() => {
    if (open) first.current?.focus({ preventScroll: true })
  }, [open])
  const button = items.length > 0 && (
    <button
      ref={btn}
      type="button"
      aria-label={label}
      title={label}
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      disabled={disabled}
      onClick={() => setOn((o) => !o)}
      className="control-md control-icon shrink-0 border border-border-default text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50 aria-expanded:bg-surface-secondary aria-expanded:text-foreground"
    >
      <MoreHorizontal className="h-4 w-4" aria-hidden />
    </button>
  )
  const list = open && (
    <ul id={id} aria-label={label} className="divide-y divide-border-default">
      {items.map((it, i) => (
        <li key={it.label}>
          <button
            ref={i === 0 ? first : undefined}
            type="button"
            onClick={() => {
              setOn(false)
              btn.current?.focus({ preventScroll: true })
              it.onClick()
            }}
            className="flex min-h-11 w-full items-center text-start text-sm text-foreground"
          >
            {it.label}
          </button>
        </li>
      ))}
    </ul>
  )
  return { button, list, open, close: () => setOn(false) }
}
