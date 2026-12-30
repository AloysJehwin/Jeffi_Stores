'use client'

import { forwardRef, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ArrowLeft, Loader2, RotateCcw, Trash2, Upload, X, type LucideIcon } from 'lucide-react'
import { btnGhost } from './core'
import { signOf } from './format'
import { phoneIcon } from './phone-icon'
import { fitLabel } from './fit-label'
import AutosaveStatusPill from '@/components/admin/AutosaveStatusPill'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import type { AutosaveStatus } from '@/hooks/useAutosaveDraft'
import { lockSummary, type UseDraftLockResult } from '@/hooks/useDraftLock'

// Form layout. Markup only: field names, hidden inputs, server actions and submit buttons stay
// with the caller, so wrapping an existing form in these never changes what it posts.

/** Control-size input (44px on phones, 32px from md), the one class every kit input uses. Textareas grow (globals.css unpins them). */
const fieldBoxCls =
  'field-md border border-border-secondary bg-surface text-foreground placeholder:text-foreground-muted transition-colors hover:border-border-default focus:outline-none focus:ring-2 focus:ring-accent-500 focus:border-transparent disabled:opacity-60'
export const fieldInputCls = `${fieldBoxCls} w-full`

export interface FormPageProps {
  header?: ReactNode
  children: ReactNode
  footer?: ReactNode
  /** Called when any field inside changes (input/change events bubble up). Reset on submit. */
  onDirtyChange?: (dirty: boolean) => void
  /** Warn before leaving the page with unsaved edits. Off by default: it is a behaviour change. */
  guardUnload?: boolean
}

/** Create/edit page body: header, the form sections, then the footer. Keep MobileEditBlock outside. */
export function FormPage({ header, children, footer, onDirtyChange, guardUnload }: FormPageProps) {
  const [dirty, setDirty] = useState(false)
  const cb = useRef(onDirtyChange)
  cb.current = onDirtyChange
  useEffect(() => {
    cb.current?.(dirty)
  }, [dirty])
  useEffect(() => {
    if (!guardUnload || !dirty) return
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [guardUnload, dirty])
  const mark = () => setDirty(true)
  return (
    <div
      className="p-4 sm:p-6 pb-28 lg:pb-6 space-y-5 max-md:space-y-4"
      onInput={mark}
      onChange={mark}
      onSubmit={() => setDirty(false)}
    >
      {header}
      {children}
      {footer}
    </div>
  )
}

export interface FormSectionProps {
  title: ReactNode
  description?: ReactNode
  children: ReactNode
  aside?: ReactNode
  id?: string
  /** Render as an open-by-default <details>, for long optional sections. */
  collapsible?: boolean
}

/** One card of fields: title, short description, then the fields (two columns from md via FormGrid). */
export function FormSection({ title, description, children, aside, id, collapsible }: FormSectionProps) {
  const t = useTranslations('admin.kit')
  // No copy link inside a <summary>: it is a button already.
  const head = (link: boolean) => (
    <div className="min-w-0">
      <h2 className="break-words text-sm font-semibold uppercase tracking-wide text-foreground">
        {title}
        {link && <AnchorLink label={typeof title === 'string' ? title : undefined} />}
      </h2>
      {description && <p className="mt-0.5 break-words text-xs text-foreground-muted">{description}</p>}
    </div>
  )
  if (collapsible) {
    return (
      <details id={id} open data-anchor="section" className="group scroll-mt-20 rounded-xl border border-border-default bg-surface-elevated">
        <summary className="flex cursor-pointer list-none items-start justify-between gap-3 p-4 sm:p-5">
          {head(false)}
          <span className="shrink-0 text-xs text-foreground-muted group-open:hidden">{t('form.show')}</span>
        </summary>
        <div className="space-y-4 px-4 pb-4 sm:px-5 sm:pb-5">{children}</div>
      </details>
    )
  }
  return (
    <section id={id} data-anchor="section" className="scroll-mt-20 rounded-xl border border-border-default bg-surface-elevated p-4 sm:p-5">
      <div className="group/anchor mb-4 flex flex-wrap items-start justify-between gap-3">
        {head(true)}
        {aside}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  )
}

/** Two-column field grid from md. */
export function FormGrid({ children, cols = 2 }: { children: ReactNode; cols?: 1 | 2 | 3 }) {
  const c = cols === 3 ? 'md:grid-cols-3' : cols === 2 ? 'md:grid-cols-2' : ''
  return <div className={`grid grid-cols-1 gap-4 ${c}`}>{children}</div>
}

export interface FormFieldProps {
  label: ReactNode
  htmlFor?: string
  hint?: ReactNode
  error?: ReactNode
  required?: boolean
  span?: 1 | 2 | 3
  children: ReactNode
}

/** Label above the control, hint below, error in red below the hint. */
export function FormField({ label, htmlFor, hint, error, required, span, children }: FormFieldProps) {
  const spanCls = span === 3 ? 'md:col-span-3' : span === 2 ? 'md:col-span-2' : ''
  return (
    <div data-anchor="field" className={`min-w-0 ${spanCls}`}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-xs font-medium text-foreground-secondary">
        {label}
        {required && <span className="ms-0.5 text-red-500">*</span>}
      </label>
      {children}
      {hint && <p className="mt-1 break-words text-xs text-foreground-muted">{hint}</p>}
      {error && <p className="mt-1 break-words text-xs text-red-600 dark:text-red-400">{error}</p>}
    </div>
  )
}

type InputProps = React.InputHTMLAttributes<HTMLInputElement>

/** A width of its own (`w-24`) takes the place of the full width, which would win over it in the stylesheet. */
const ownWidth = (className: string) => /(?:^|\s)w-/.test(className)

export const TextInput = forwardRef<HTMLInputElement, InputProps>(function TextInput({ className = '', type = 'text', ...rest }, ref) {
  return <input ref={ref} type={type} {...rest} className={`${ownWidth(className) ? fieldBoxCls : fieldInputCls} ${className}`} />
})

export const NumberInput = forwardRef<HTMLInputElement, InputProps>(function NumberInput({ className = '', ...rest }, ref) {
  return <input ref={ref} type="number" inputMode="decimal" {...rest} className={`${ownWidth(className) ? fieldBoxCls : fieldInputCls} tabular-nums ${className}`} />
})

/** Amount in the store's currency; the value stays whatever the caller posts (as typed), only the prefix is added. */
export const MoneyInput = forwardRef<HTMLInputElement, InputProps>(function MoneyInput({ className = '', ...rest }, ref) {
  const sign = signOf(useStoreConfig().region?.currency).trim()
  return (
    <div className="relative">
      <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-sm text-foreground-muted">{sign}</span>
      <input ref={ref} type="number" inputMode="decimal" step="0.01" {...rest} className={`${fieldInputCls} ${sign.length > 2 ? 'ps-12' : 'ps-9'} tabular-nums ${className}`} />
    </div>
  )
})

export const TextArea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function TextArea({ className = '', rows = 3, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} {...rest} className={`${fieldInputCls} py-2 ${className}`} />
})

// Below md a footer button with an icon is a 44px icon square; its text stays as the accessible name.

function PhoneIcon({ icon: Icon, busy }: { icon: LucideIcon; busy?: boolean }) {
  const Shown = busy ? Loader2 : Icon
  return <Shown aria-hidden className={`h-4 w-4 shrink-0 md:hidden ${busy ? 'animate-spin' : ''}`} />
}

export interface FormButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary'
  pending?: boolean
  pendingLabel?: ReactNode
  /** Below md the button shows only this icon. Give a text child (or aria-label and title). */
  icon?: LucideIcon
}

/** Control-size form button. Defaults to type="submit" so it posts the enclosing form (name/value pass through). */
export function FormButton({ variant = 'primary', pending, pendingLabel, children, className = '', type = 'submit', disabled, icon, ...rest }: FormButtonProps) {
  const v = variant === 'primary' ? 'bg-accent-500 text-white hover:bg-accent-600 font-semibold' : 'border border-border-secondary bg-surface text-foreground hover:bg-surface-secondary font-medium'
  const content = pending && pendingLabel ? pendingLabel : children
  const name = icon && typeof content === 'string' ? content : undefined
  const { label, full } = fitLabel(content)
  return (
    <button type={type} disabled={disabled || pending} aria-label={name} title={name ?? full} {...rest} className={`control-md whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${v} ${icon ? phoneIcon : ''} ${full ? 'min-w-0 max-w-full ' : ''}${className}`}>
      {icon && <PhoneIcon icon={icon} busy={pending} />}
      {label}
    </button>
  )
}

export interface FormFooterProps {
  /** Default submit button label; omit when passing your own buttons as children. */
  submitLabel?: ReactNode
  pending?: boolean
  pendingLabel?: ReactNode
  dirty?: boolean
  onCancel?: () => void
  cancelHref?: string
  cancelLabel?: string
  /** Left side: extra controls (e.g. "Discard draft"). */
  secondary?: ReactNode
  /** Autosave pill — either a status enum (legacy) or a ready-to-render node. The node form lets
   *  callers hide the pill when idle without the footer having to know the status. */
  autosave?: AutosaveStatus | ReactNode
  /** Pre-rendered Draft pending badge; shown left of the banner slot. */
  draftBadge?: ReactNode
  /** One-line notice beside Restore (e.g. "A newer local autosave exists."). */
  banner?: ReactNode
  /** Session-aware actions. Each hides when its handler is not provided. */
  restore?: () => void | Promise<void>
  discard?: () => void | Promise<void>
  /** Session Cancel — when provided, overrides the plain Cancel href/button. Confirms once. */
  cancel?: () => void | Promise<void>
  /** Custom submit buttons (draft/publish intents). Rendered at the right. */
  children?: ReactNode
  /** Sticky to the bottom of the viewport (default). */
  sticky?: boolean
  /** Draft lock: read-only hides Save / Publish / Cancel; Discard stays for owner roles (canDiscard). */
  lock?: UseDraftLockResult | null
}

/** Style for an .admin-sticky-pane on a page with a sticky FormFooter: keeps its bottom above the bar. */
export const stickyAboveFooter = { '--admin-sticky-offset': '10rem' } as CSSProperties

const ghostCls =
  'control-md inline-flex items-center border border-border-secondary bg-surface text-foreground-secondary hover:bg-surface-secondary transition-colors disabled:opacity-50 disabled:cursor-not-allowed'
const ghostAccentCls =
  'control-md inline-flex items-center border border-accent-500/40 bg-accent-500/10 text-accent-500 hover:bg-accent-500/20 font-semibold transition-colors'

function isAutosaveStatus(v: unknown): v is AutosaveStatus {
  return v === 'idle' || v === 'saving' || v === 'saved' || v === 'error' || v === 'locked'
}

// The box a sticky bar sticks to; null inside a fixed layer (dialogs, drawers).
function scrollBox(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const s = getComputedStyle(p)
    if (s.position === 'fixed') return null
    if (/auto|scroll|hidden|overlay/.test(s.overflowY)) return p
  }
  return document.scrollingElement as HTMLElement | null
}

// Visible in-flow content after the bar inside its scroll box.
function followed(el: HTMLElement, box: HTMLElement): boolean {
  for (let n: HTMLElement | null = el; n && n !== box; n = n.parentElement) {
    for (let s = n.nextElementSibling; s; s = s.nextElementSibling) {
      if (s instanceof HTMLElement && s.offsetHeight > 0 && !/fixed|absolute/.test(getComputedStyle(s).position)) return true
    }
  }
  return false
}

// Free space between the end of the box's content and its bottom edge; negative once it scrolls.
function spareBelow(el: HTMLElement, box: HTMLElement): number {
  let top = el
  while (top.parentElement && top.parentElement !== box) top = top.parentElement
  const r = box.getBoundingClientRect()
  const origin = box === document.documentElement ? r.top : r.top + box.clientTop - box.scrollTop
  const end = top.getBoundingClientRect().bottom + parseFloat(getComputedStyle(top).marginBottom) + parseFloat(getComputedStyle(box).paddingBottom) - origin
  return box.clientHeight - end
}

// On a page shorter than its scroll box, push the sticky bar down to the box's bottom.
function usePinToBottom(ref: React.RefObject<HTMLDivElement>, on: boolean, key: unknown) {
  useEffect(() => {
    const el = ref.current
    const box = on && el && typeof ResizeObserver !== 'undefined' ? scrollBox(el) : null
    if (!el || !box) return
    let extra = 0
    let raf = 0
    const measure = () => {
      raf = 0
      const next = el.offsetParent && !followed(el, box) ? Math.max(0, Math.floor(extra + spareBelow(el, box))) : 0
      if (next === extra) return
      extra = next
      if (next) el.style.setProperty('margin-top', `calc(0.75rem + ${next}px)`, 'important')
      else el.style.removeProperty('margin-top')
    }
    const ro = new ResizeObserver(() => {
      if (!raf) raf = requestAnimationFrame(measure)
    })
    ro.observe(box)
    for (const c of Array.from(box.children)) ro.observe(c)
    if (el.parentElement) ro.observe(el.parentElement)
    measure()
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      el.style.removeProperty('margin-top')
    }
  }, [ref, on, key])
}

/** Cancel and submit row. Render it inside the <form> so its buttons submit that form. */
export function FormFooter({
  submitLabel,
  pending,
  pendingLabel,
  dirty,
  onCancel,
  cancelHref,
  cancelLabel: cancelText,
  secondary,
  autosave,
  draftBadge,
  banner,
  restore,
  discard,
  cancel,
  children,
  sticky = true,
  lock,
}: FormFooterProps) {
  const t = useTranslations('admin.kit')
  const tc = useTranslations('common')
  const cancelLabel = cancelText ?? tc('actions.cancel')
  const [confirmingCancel, setConfirmingCancel] = useState(false)
  const readOnly = !!lock?.readOnly
  const autosaveNode = isAutosaveStatus(autosave) ? <AutosaveStatusPill status={autosave} /> : autosave
  const barRef = useRef<HTMLDivElement>(null)
  usePinToBottom(barRef, sticky, readOnly)

  const handleCancel = async () => {
    if (!cancel) return
    if (!confirmingCancel) {
      setConfirmingCancel(true)
      setTimeout(() => setConfirmingCancel(false), 4000)
      return
    }
    setConfirmingCancel(false)
    await cancel()
  }

  // A sticky bar ends before the assistant's floating button (--dock-offset) instead of running under it.
  // col-span-full: in a grid parent it takes its own full-width row, never a column beside content.
  const cancelIcon = cancelLabel === 'Back' || cancelLabel === tc('actions.back') ? ArrowLeft : X
  const discardCls = `${ghostCls} ${phoneIcon} max-md:border-red-500/40 max-md:text-red-600`
  const cancelProps = { 'aria-label': cancelLabel, title: cancelLabel, className: `${ghostCls} ${phoneIcon}` }

  const shell = `${sticky ? 'sticky bottom-0 z-10 !mt-3 me-[var(--dock-offset,0px)]' : ''} col-span-full flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-surface-elevated/95 px-4 py-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] backdrop-blur supports-[backdrop-filter]:bg-surface-elevated/80`

  if (readOnly && lock) {
    return (
      <div ref={barRef} data-form-footer={sticky || undefined} className={shell}>
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-foreground-muted">
          <AutosaveStatusPill status="locked" />
          <span className="min-w-0 break-words">{lockSummary(lock.lock, t) || t('form.lockedByOther')}</span>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          {discard && lock.canDiscard && (
            <button type="button" onClick={() => void discard()} aria-label={t('form.discardDraft')} title={t('form.discardDraft')} className={discardCls}>
              <PhoneIcon icon={Trash2} />
              {t('form.discardDraft')}
            </button>
          )}
          {cancelHref && (
            <Link href={cancelHref} aria-label={tc('actions.back')} title={tc('actions.back')} className={`${ghostCls} ${phoneIcon}`}>
              <PhoneIcon icon={ArrowLeft} />
              {tc('actions.back')}
            </Link>
          )}
        </div>
      </div>
    )
  }

  return (
    <div ref={barRef} data-form-footer={sticky || undefined} data-tour="form.footer" className={shell}>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-foreground-muted">
        {autosaveNode}
        {draftBadge}
        {banner && <span className="min-w-0 break-words text-foreground-muted">{banner}</span>}
        {restore && (
          <button type="button" onClick={() => void restore()} aria-label={t('drafts.restore')} title={t('drafts.restore')} className={`${ghostAccentCls} ${phoneIcon}`}>
            <PhoneIcon icon={RotateCcw} />
            {t('drafts.restore')}
          </button>
        )}
        {dirty && !autosaveNode && <span>{t('form.unsavedChanges')}</span>}
        {secondary}
      </div>
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        {discard && (
          <button type="button" onClick={() => void discard()} aria-label={t('form.discardDraft')} title={t('form.discardDraft')} className={discardCls}>
            <PhoneIcon icon={Trash2} />
            {t('form.discardDraft')}
          </button>
        )}
        {cancel ? (
          confirmingCancel ? (
            // The question stays in words on every screen.
            <button type="button" onClick={handleCancel} className="control-md inline-flex items-center border border-red-500/40 bg-red-500/10 text-red-600 hover:bg-red-500/20 transition-colors max-md:h-control">
              {t('drafts.discardChanges')}
            </button>
          ) : (
            <button type="button" onClick={handleCancel} {...cancelProps}>
              <PhoneIcon icon={cancelIcon} />
              {cancelLabel}
            </button>
          )
        ) : cancelHref ? (
          <Link href={cancelHref} {...cancelProps}>
            <PhoneIcon icon={cancelIcon} />
            {cancelLabel}
          </Link>
        ) : onCancel ? (
          <button type="button" onClick={onCancel} {...cancelProps}>
            <PhoneIcon icon={cancelIcon} />
            {cancelLabel}
          </button>
        ) : null}
        {children}
        {submitLabel != null && (
          <FormButton pending={pending} pendingLabel={pendingLabel}>
            {submitLabel}
          </FormButton>
        )}
      </div>
    </div>
  )
}

export interface FileButtonProps {
  /** The hidden file input's accessible name. */
  'aria-label': string
  /** The button's text. */
  label?: string
  accept?: string
  name?: string
  disabled?: boolean
  /** Shows the picked file's name (or "No file chosen") beside the button. */
  showName?: boolean
  onFile?: (file: File | undefined) => void
}

/** A file picker in the kit's button style: the native input stays (hidden) for forms, refs and tests. */
export const FileButton = forwardRef<HTMLInputElement, FileButtonProps>(function FileButton(
  { 'aria-label': ariaLabel, label, accept, name, disabled, showName, onFile },
  ref
) {
  const t = useTranslations('admin.kit')
  const inner = useRef<HTMLInputElement | null>(null)
  const [picked, setPicked] = useState('')
  const text = fitLabel(label ?? t('form.chooseFile'))
  const setRef = (el: HTMLInputElement | null) => {
    inner.current = el
    if (typeof ref === 'function') ref(el)
    else if (ref) ref.current = el
  }
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-2">
      <button type="button" className={text.full ? `${btnGhost} min-w-0 max-w-full` : btnGhost} title={text.full} disabled={disabled} onClick={() => inner.current?.click()}>
        <Upload aria-hidden className="h-4 w-4" />
        {text.label}
      </button>
      <input
        ref={setRef}
        type="file"
        aria-label={ariaLabel}
        name={name}
        accept={accept}
        disabled={disabled}
        tabIndex={-1}
        className="sr-only"
        onChange={e => {
          const f = e.target.files?.[0]
          setPicked(f?.name ?? '')
          onFile?.(f)
        }}
      />
      {showName && <span className="min-w-0 truncate text-xs text-foreground-muted">{picked || t('form.noFile')}</span>}
    </span>
  )
})
