'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { LucideIcon } from 'lucide-react'
import { Check, ChevronLeft, Copy, Loader2 } from 'lucide-react'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { phoneIcon } from './phone-icon'
import { fitLabel } from './fit-label'
import { CurrentPageIcon } from './page-icon'
import { headerActions, headerBack, headerH1, headerMedia, headerRow, headerSide, headerStates, headerText, headerTitle } from './header-layout'
import { ActionCorner } from './core'
import { ownWay } from '@/components/ui/Ltr'

type ConfirmSpec = { title?: string; message: string; confirmLabel?: string; cancelLabel?: string; variant?: 'default' | 'danger' }

/** A page or header action. `href` must already be resolved (ap(path, host)). `scope` only
 * disables the button for read-only admins; the server gate stays where it is. */
export interface KitAction {
  key?: string
  label: string
  icon?: LucideIcon
  href?: string
  onClick?: () => void | Promise<void>
  danger?: boolean
  confirm?: string | ConfirmSpec
  scope?: string
  disabled?: boolean
  busy?: boolean
  /** Icon only below md (needs `icon`). */
  compact?: boolean
}

const VARIANT = {
  primary: 'bg-accent-500 text-white hover:bg-accent-600 font-medium',
  secondary: 'border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary',
  danger: 'border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10',
}

/** One action as a control-size button or link (32px, 40px with size lg; 44px on phones); disabled (not hidden) without write scope. */
export function ActionButton({
  action,
  variant = 'secondary',
  size = 'md',
  primaryAction,
}: {
  action: KitAction
  variant?: 'primary' | 'secondary'
  size?: 'md' | 'lg'
  /** Marks the main action. Only a header's primary slot (DetailHeader's `primary`, PrimarySlot) keeps it out of the
   * fold on phones; in a PageHeader's `actions` it folds with the rest. */
  primaryAction?: boolean
}) {
  const t = useTranslations('admin.kit')
  const confirm = useConfirm()
  const allowed = useCanWrite(action.scope ?? 'none')
  const [running, setRunning] = useState(false)
  const disabled = action.disabled || action.busy || running || (!!action.scope && !allowed)
  const { label, full } = fitLabel(action.label)
  const cls = `${size === 'lg' ? 'control-lg' : 'control-md'} whitespace-nowrap disabled:opacity-50 disabled:pointer-events-none ${action.danger ? VARIANT.danger : VARIANT[variant]}${action.compact && action.icon ? ` ${phoneIcon}` : ''}${full ? ' min-w-0 max-w-full' : ''}`
  const name = action.compact && action.icon ? action.label : undefined
  const Icon = action.busy || running ? Loader2 : action.icon
  const inner = (
    <>
      {Icon && <Icon className={`w-4 h-4 ${action.busy || running ? 'animate-spin' : ''}`} />}
      {label}
    </>
  )
  if (action.href !== undefined && !disabled) {
    return (
      <Link href={action.href} aria-label={name} title={name ?? full} className={cls} data-action-primary={primaryAction ? '' : undefined}>
        {inner}
      </Link>
    )
  }
  return (
    <button
      type="button"
      disabled={disabled}
      aria-label={name}
      title={action.scope && !allowed ? t('actions.noWriteAccess') : (name ?? full)}
      className={cls}
      data-action-primary={primaryAction ? '' : undefined}
      onClick={async () => {
        if (action.confirm && !(await confirm(action.confirm))) return
        if (!action.onClick) return
        setRunning(true)
        try {
          await action.onClick()
        } finally {
          setRunning(false)
        }
      }}
    >
      {inner}
    </button>
  )
}

export interface DetailHeaderProps {
  title: ReactNode
  subtitle?: ReactNode
  status?: ReactNode
  identifiers?: { label: string; value: string; copy?: boolean }[]
  media?: ReactNode
  back?: { href: string; label: string }
  primary?: KitAction
  secondary?: KitAction[]
  /** For actions that are their own client components (e.g. BrochureButton). */
  actions?: ReactNode
  /** What the record stands at (an order's status and its payment's): on a line of their own just below the actions, end side. */
  states?: ReactNode
}

/** Header for [id]/view pages: title, status, identifiers and the action row. On phones the main action is an icon (with
 * its name as label) and the rest folds behind "…" (ActionCorner). */
export function DetailHeader({ title, subtitle, status, identifiers, media, back, primary, secondary, actions, states }: DetailHeaderProps) {
  const corner = (primary || secondary?.length || actions) && (
    <ActionCorner className={headerActions(!!back)} primary={primary && <ActionButton action={{ ...primary, compact: primary.compact ?? !!primary.icon }} variant="primary" primaryAction />}>
      {secondary?.map(a => <ActionButton key={a.key ?? a.label} action={a} />)}
      {actions}
    </ActionCorner>
  )
  return (
    <header className={headerRow}>
      {back && (
        <div className={headerBack}>
          <Link href={back.href} title={back.label} className="relative hit-44 inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-foreground-muted hover:text-foreground transition-colors">
            <ChevronLeft aria-hidden className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{back.label}</span>
          </Link>
        </div>
      )}
      <div className={headerTitle(!!back)}>
        <span className={headerMedia}>{media ?? <CurrentPageIcon />}</span>
        <div className={headerText}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h1 className={headerH1}>{ownWay(title)}</h1>
            {status}
          </div>
          {subtitle && <p className="mt-0.5 break-words text-sm text-foreground-muted">{subtitle}</p>}
          {identifiers && identifiers.length > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted">
              {identifiers.map(id => (
                <span key={id.label} className="inline-flex min-w-0 max-w-full items-center gap-1">
                  <span className="shrink-0">{id.label}</span> <span className="min-w-0 font-mono text-foreground [overflow-wrap:anywhere]"><bdi>{id.value}</bdi></span>
                  {id.copy && <CopyValue value={id.value} />}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
      {states ? (
        <div className={headerSide}>
          {corner}
          <div className={headerStates}>{states}</div>
        </div>
      ) : (
        corner
      )}
    </header>
  )
}

/** Small copy-to-clipboard button for ids, SKUs and references. */
export function CopyValue({ value, label: given }: { value: string; label?: string }) {
  const t = useTranslations('admin.kit')
  const label = given ?? t('actions.copy')
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={e => {
        e.stopPropagation()
        navigator.clipboard?.writeText(value).then(() => {
          setDone(true)
          setTimeout(() => setDone(false), 1200)
        })
      }}
      className="relative hit-44 inline-flex shrink-0 items-center text-foreground-muted hover:text-foreground"
    >
      {done ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  )
}
