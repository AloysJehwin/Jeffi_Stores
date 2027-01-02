'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTranslations } from 'next-intl'
import { X } from 'lucide-react'
import { useIsMobile } from '@/hooks/useIsMobile'
import { OnePopupScope, useOnePopup } from '@/hooks/useOnePopup'
import { shownTrigger } from '@/lib/shared/anchor'
import { ownWay } from '@/components/ui/Ltr'
import { kitWordId } from './word-id'
import { fitLabel } from './fit-label'
import { useKeyboardFit, type KeyboardFit } from './keyboard-inset'

/**
 * A kit word storefront and business draw too (see kitWordId), or today's English until their catalog has it.
 * No literal namespace, so the i18n checks go by the markers.
 */
// i18n-keys: admin.kit.dialog.*
export function useKitWord() {
  const all = useTranslations(undefined)
  return (key: string, english: string, values?: Record<string, string | number>): string => {
    const id = kitWordId(all, key)
    return id ? all(id, values) : english
  }
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

const FIELD = 'input:not([type="hidden"]):not([disabled]):not(.sr-only),select:not([disabled]),textarea:not([disabled]),[role="combobox"]:not([disabled])'

let locks = 0
export function useScrollLock(on: boolean) {
  useEffect(() => {
    if (!on || typeof document === 'undefined') return
    const prev = document.body.style.overflow
    locks++
    document.body.style.overflow = 'hidden'
    return () => {
      locks--
      if (locks === 0) document.body.style.overflow = prev
    }
  }, [on])
}

/** Keeps Tab inside the panel and focuses its first field (or the panel) on open unless a child already took focus (autoFocus). */
export function useFocusTrap(open: boolean, panel: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!open) return
    const el = panel.current
    if (!el) return
    const back = document.activeElement as HTMLElement | null
    const t = setTimeout(() => {
      // First form control, else the panel itself (never the X); on touch screens the panel, so no keyboard pops up.
      const fine = typeof window.matchMedia !== 'function' || window.matchMedia('(pointer: fine)').matches
      if (!el.contains(document.activeElement)) ((fine && el.querySelector<HTMLElement>(FIELD)) || el).focus()
    }, 0)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    el.addEventListener('keydown', onKey)
    return () => {
      clearTimeout(t)
      el.removeEventListener('keydown', onKey)
      // A trigger folded behind "…" since (the menu closed when it opened this) gives the focus to "…".
      const to = back && document.contains(back) ? (shownTrigger(back) as HTMLElement) : null
      if (to && typeof to.focus === 'function') to.focus()
    }
  }, [open, panel])
}

// `full`: wide two-pane drill-downs (fixed 90dvh, unpadded body that lays out its own panes).
const SIZES = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-2xl', xl: 'max-w-4xl', full: 'max-w-[1400px] h-[90dvh]' }

export interface DialogProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  size?: keyof typeof SIZES
  footer?: ReactNode
  children?: ReactNode
  /** Extra key handling on the dialog (Esc already closes). */
  onKeyDown?: (e: React.KeyboardEvent) => void
  /** Hide the X in the header (confirmations close through their buttons). */
  hideClose?: boolean
  zIndex?: string
  /** False keeps it open on backdrop click and Esc (multi-step wizards); the X still closes. */
  dismissible?: boolean
  /** Icon actions at the top right, before the X. */
  headerActions?: ReactNode
}

// Portals land on <body>, outside the ecom layout's `.ecom-scope`, whose CSS restyles the accent
// classes; carry the scope, and the classes its fonts come with, so a dialog on the ecom host looks like the page that
// opened it.
const portalScope = () => {
  const scope = document.querySelector('.ecom-scope')
  return scope ? ['', 'ecom-scope', ...[...scope.classList].filter(c => c.includes('variable'))].join(' ') : ''
}
const portalStyle = { backgroundColor: 'transparent' } // .ecom-scope paints a surface; the backdrop child does the dimming
/** A phone's keyboard open over a field of the sheet: the sheet ends where the keyboard begins. */
const overStyle = (fit: KeyboardFit | null) => (fit ? { ...portalStyle, bottom: fit.bottom } : portalStyle)
const panelStyle = (fit: KeyboardFit | null) => (fit ? { maxHeight: fit.height - 8 } : undefined)

/** Centred modal: backdrop click and Esc close it, focus is trapped and page scroll locked. On phones a sheet from the
 * bottom, full width, its main (last) button filling the last line (`.dialog-footer`, globals.css). */
export function Dialog({ open, onClose, title, description, size = 'md', footer, children, onKeyDown, hideClose, zIndex = 'z-[1000]', dismissible = true, headerActions }: DialogProps) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const tc = useTranslations('common')
  useScrollLock(open)
  useFocusTrap(open, panel)
  const one = useOnePopup(open, onClose, 'dialog')
  const fit = useKeyboardFit(panel, open)
  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <OnePopupScope value={one}>
    <div
      className={`fixed inset-0 ${zIndex} flex items-end justify-center md:items-center md:p-4${portalScope()}`}
      data-keyboard-fit=""
      style={overStyle(fit)}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onKeyDown={e => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          if (dismissible) onClose()
          return
        }
        onKeyDown?.(e)
      }}
    >
      <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={dismissible ? onClose : undefined} />
      <div
        ref={panel}
        tabIndex={-1}
        style={panelStyle(fit)}
        className={`admin-dialog relative flex max-h-[90vh] w-full ${SIZES[size]} ${size === 'full' ? 'max-h-[90dvh]' : ''} max-md:max-h-[92dvh] max-md:max-w-none flex-col rounded-xl border border-border-default bg-surface-elevated shadow-2xl outline-none animate-fade-in-up max-md:rounded-b-none max-md:rounded-t-2xl max-md:border-x-0 max-md:border-b-0`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border-default p-5">
          <div className="min-w-0">
            <h2 id={titleId} className="break-words text-base font-bold text-foreground">
              {ownWay(title)}
            </h2>
            {description && <p id={descriptionId} className="mt-0.5 break-words text-xs text-foreground-muted">{description}</p>}
          </div>
          {(headerActions || !hideClose) && (
            <div className="-me-1 -mt-1 flex shrink-0 items-center gap-1">
              {headerActions}
              {!hideClose && (
                <button type="button" onClick={onClose} aria-label={tc('actions.close')} className="control-sm control-icon relative hit-44 text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
        {children != null && <div className={size === 'full' ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'min-h-0 flex-1 overflow-y-auto p-5'}>{children}</div>}
        {footer && <div className="dialog-footer flex flex-wrap items-center justify-end gap-2 border-t border-border-default px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
    </OnePopupScope>,
    document.body
  )
}

export interface ConfirmDialogProps {
  open: boolean
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'default' | 'danger'
  /** Present for usePrompt: a single text input. */
  input?: { value: string; placeholder?: string; onChange: (v: string) => void }
  onClose: (confirmed: boolean) => void
}

/** For actions that are a lone icon on phones, where a mis-tap is easy: ask first there, run at once on desktop. */
export function usePhoneConfirm({ title, message, confirmLabel, run }: { title: string; message: string; confirmLabel: string; run: () => void }) {
  const phone = useIsMobile()
  const [asking, setAsking] = useState(false)
  const answer = (ok: boolean) => {
    setAsking(false)
    if (ok) run()
  }
  return {
    trigger: () => (phone ? setAsking(true) : run()),
    dialog: asking ? <ConfirmDialog open title={title} message={message} confirmLabel={confirmLabel} onClose={answer} /> : null,
  }
}

/** The renderer behind useConfirm/usePrompt (contexts/ConfirmContext). Enter confirms, except on a button, which keeps its own action; Esc cancels. Destructive dialogs start on Cancel. */
export function ConfirmDialog({ open, title, message, confirmLabel, cancelLabel, variant = 'default', input, onClose }: ConfirmDialogProps) {
  const danger = variant === 'danger'
  const tc = useTranslations('common')
  const word = useKitWord()
  const no = fitLabel(cancelLabel || tc('actions.cancel'))
  const yes = fitLabel(confirmLabel || (danger ? tc('actions.delete') : input ? word('dialog.ok', 'OK') : tc('actions.confirm')))
  return (
    <Dialog
      open={open}
      onClose={() => onClose(false)}
      hideClose
      title={title || (danger ? word('dialog.areYouSure', 'Are you sure?') : tc('actions.confirm'))}
      onKeyDown={e => {
        if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) onClose(true)
      }}
      footer={
        <>
          <button type="button" onClick={() => onClose(false)} autoFocus={danger && !input} title={no.full} className={`control-md font-medium text-foreground-secondary hover:text-foreground ${no.full ? 'min-w-0 max-w-full' : ''}`}>
            {no.label}
          </button>
          <button
            type="button"
            onClick={() => onClose(true)}
            autoFocus={!danger && !input}
            title={yes.full}
            className={`control-md font-semibold text-white active:scale-95 ${yes.full ? 'min-w-0 max-w-full ' : ''}${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-accent-500 hover:bg-accent-600'}`}
          >
            {yes.label}
          </button>
        </>
      }
    >
      <p className="whitespace-pre-line break-words text-sm text-foreground-secondary">{message}</p>
      {input && (
        <input
          autoFocus
          value={input.value}
          placeholder={input.placeholder}
          onChange={e => input.onChange(e.target.value)}
          className="field-md mt-3 w-full border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted focus:border-transparent focus:outline-none focus:ring-2 focus:ring-accent-500"
        />
      )}
    </Dialog>
  )
}

export interface SheetProps {
  open: boolean
  onClose: () => void
  title: ReactNode
  description?: ReactNode
  footer?: ReactNode
  children?: ReactNode
}

/** Phone bottom sheet (full width, slides up); a centred panel from md up. */
export function Sheet({ open, onClose, title, description, footer, children }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const tc = useTranslations('common')
  useScrollLock(open)
  useFocusTrap(open, panel)
  const one = useOnePopup(open, onClose, 'dialog')
  const fit = useKeyboardFit(panel, open)
  if (!open || typeof document === 'undefined') return null
  return createPortal(
    <OnePopupScope value={one}>
    <div
      className={`fixed inset-0 z-[1000] flex items-end justify-center md:items-center md:p-4${portalScope()}`}
      data-keyboard-fit=""
      style={overStyle(fit)}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onKeyDown={e => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onClose()
      }}
    >
      <div className="absolute inset-0 bg-black/50 animate-fade-in" onClick={onClose} />
      <div
        ref={panel}
        tabIndex={-1}
        style={panelStyle(fit)}
        className="admin-dialog relative flex max-h-[85vh] w-full max-md:max-h-[85dvh] flex-col rounded-t-2xl border border-border-default bg-surface-elevated shadow-2xl outline-none animate-fade-in-up max-md:border-x-0 max-md:border-b-0 md:max-w-md md:rounded-xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-border-default md:hidden" />
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-3">
          <div className="min-w-0">
            <h2 id={titleId} className="break-words text-base font-bold text-foreground">
              {ownWay(title)}
            </h2>
            {description && <p id={descriptionId} className="mt-0.5 break-words text-xs text-foreground-muted">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label={tc('actions.close')} className="control-sm control-icon relative hit-44 -me-1 text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children != null && <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>}
        {footer && <div className="dialog-footer flex flex-wrap items-center justify-end gap-2 border-t border-border-default px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>}
      </div>
    </div>
    </OnePopupScope>,
    document.body
  )
}
