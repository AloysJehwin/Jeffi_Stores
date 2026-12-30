'use client'

import { Children, Fragment, isValidElement, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import type { LucideIcon } from 'lucide-react'
import { Check, ChevronLeft, Copy, Info, Loader2 } from 'lucide-react'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { phoneIcon } from './phone-icon'
import { fitLabel } from './fit-label'
import { CurrentPageIcon } from './page-icon'
import { headerActions, headerBack, headerH1, headerMedia, headerRow, headerSide, headerStates, headerText, headerTitle } from './header-layout'
import { ActionCorner } from './core'
import { TONE_CLS } from './tones'
import { Sheet } from './dialog'
import { useIsMobile } from '@/hooks/useIsMobile'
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

type Identifier = NonNullable<DetailHeaderProps['identifiers']>[number]

function IdentifierList({ items, className }: { items: Identifier[]; className: string }) {
  return (
    <div className={className}>
      {items.map(id => (
        <span key={id.label} className="inline-flex min-w-0 max-w-full items-center gap-1">
          <span className="shrink-0">{id.label}</span> <span className="min-w-0 font-mono text-foreground [overflow-wrap:anywhere]"><bdi>{id.value}</bdi></span>
          {id.copy && <CopyValue value={id.value} />}
        </span>
      ))}
    </div>
  )
}

/** Each chip once: fragments opened, empty slots dropped. */
const chipsOf = (node: ReactNode): ReactNode[] =>
  Children.toArray(node).flatMap(c => (isValidElement<{ children?: ReactNode }>(c) && c.type === Fragment ? chipsOf(c.props.children) : [c]))

/** A phone header's "Details": the record's other chips and its facts (subtitle, identifiers). */
function DetailsSheet({ open, onClose, chips, subtitle, identifiers }: { open: boolean; onClose: () => void; chips: ReactNode[]; subtitle?: ReactNode; identifiers?: Identifier[] }) {
  const t = useTranslations('admin.kit')
  return (
    <Sheet open={open} onClose={onClose} title={t('actions.details')}>
      <div className="space-y-3 text-sm">
        {chips.length > 0 && <div className="flex flex-wrap items-center gap-1.5">{chips.map((c, i) => <Fragment key={i}>{c}</Fragment>)}</div>}
        {subtitle && <p className="break-words text-foreground">{subtitle}</p>}
        {identifiers && identifiers.length > 0 && <IdentifierList items={identifiers} className="flex flex-col gap-2 text-foreground-muted" />}
      </div>
    </Sheet>
  )
}

/** Header for [id]/view pages: title, status, identifiers and the action row. On phones the main action is an icon (with
 * its name as label) and the rest folds behind "…" (ActionCorner); under the title one status line, the chip that
 * matters now (the first state, else the first status) and "+n"; the other chips and the facts wait in "Details". */
export function DetailHeader({ title, subtitle, status, identifiers, media, back, primary, secondary, actions, states }: DetailHeaderProps) {
  const t = useTranslations('admin.kit')
  const phone = useIsMobile()
  const [details, setDetails] = useState(false)
  const chips = phone ? [...chipsOf(states), ...chipsOf(status)] : []
  const rest = chips.slice(1)
  const facts = phone && (rest.length > 0 || !!subtitle || !!identifiers?.length)
  const corner = (primary || secondary?.length || actions || facts) && (
    <ActionCorner className={headerActions(!!back)} primary={primary && <ActionButton action={{ ...primary, compact: primary.compact ?? !!primary.icon }} variant="primary" primaryAction />}>
      {facts && <ActionButton action={{ label: t('actions.details'), icon: Info, onClick: () => setDetails(true) }} />}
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
            {!phone && status}
          </div>
          {!phone && subtitle && <p className="mt-0.5 break-words text-sm text-foreground-muted">{subtitle}</p>}
          {!phone && identifiers && identifiers.length > 0 && <IdentifierList items={identifiers} className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-foreground-muted" />}
        </div>
      </div>
      {phone ? (
        <>
          {corner}
          {chips.length > 0 && (
            <div data-status-line="" className="flex min-w-0 basis-full items-center gap-1.5">
              <span className="min-w-0 truncate">{chips[0]}</span>
              {rest.length > 0 && (
                <button type="button" onClick={() => setDetails(true)} aria-label={t('actions.moreChipsLabel', { count: rest.length })} title={t('actions.moreChipsLabel', { count: rest.length })} className={`relative hit-44 inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-medium hover:text-foreground ${TONE_CLS.muted}`}>
                  {t('actions.moreChips', { count: rest.length })}
                </button>
              )}
            </div>
          )}
          <DetailsSheet open={details} onClose={() => setDetails(false)} chips={rest} subtitle={subtitle} identifiers={identifiers} />
        </>
      ) : states ? (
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
