import Link from 'next/link'
import type { ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import { AttentionList, type AttentionItem } from './period'
import { CopyValue } from './actions'
import { CurrentPageIcon } from './page-icon'
import { PageActionsTarget } from './core'
import { headerActions, headerBack, headerH1, headerMedia, headerRow, headerText, headerTitle } from './header-layout'
import PageShare from '../share/PageShare'
import { ownWay } from '@/components/ui/Ltr'
import type { RecordRef } from '@/lib/team-hub/types'

// Page shells. Server-safe (no hooks), so server pages pass ReactNode slots straight in.
// Links take already-resolved paths (ap(path, host)); the kit never builds /admin/... itself.

export interface PageHeaderProps {
  title: ReactNode
  description?: ReactNode
  back?: { href: string; label: string }
  badges?: ReactNode
  actions?: ReactNode
  meta?: ReactNode
  /** Leading visual (logo, avatar) beside the title; defaults to the admin page's sidebar icon. */
  media?: ReactNode
  /** Share button on list/view pages (auto-hidden on new/edit); pass false to omit, or a title/record to override. */
  share?: false | { title?: string; record?: RecordRef }
}

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} title={label} className="relative hit-44 inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-foreground-muted hover:text-foreground transition-colors">
      <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  )
}

/** Title, one-line description, optional back link, status badges and an action slot. */
export function PageHeader({ title, description, back, badges, actions, meta, media, share }: PageHeaderProps) {
  return (
    <header className={headerRow}>
      {back && (
        <div className={headerBack}>
          <BackLink {...back} />
        </div>
      )}
      <div className={headerTitle(!!back)}>
        <span className={headerMedia}>{media ?? <CurrentPageIcon />}</span>
        <div className={headerText}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <h1 className={headerH1}>{title}</h1>
            {badges}
          </div>
          {description && <p className="mt-0.5 break-words text-sm text-foreground-muted max-md:hidden">{description}</p>}
          {meta && <div className="mt-1 break-words text-xs text-foreground-muted">{meta}</div>}
        </div>
      </div>
      <PageActionsTarget className={headerActions(!!back)}>
        {actions}
        {share !== false && <PageShare title={share?.title ?? (typeof title === 'string' ? title : undefined)} record={share?.record} />}
      </PageActionsTarget>
    </header>
  )
}

/** Standard page padding and block spacing: on phones a 16px edge and one 16px gap (docs/MOBILE_UI.md). */
// Bottom room for the assistant's floating button (--dock-offset), so the last row (a pager) scrolls clear of it.
export function PageBody({ children }: { children: ReactNode }) {
  return <div className="p-4 md:p-6 md:pb-[calc(1.5rem+var(--dock-offset,0px))] space-y-5 max-md:space-y-4">{children}</div>
}

export interface EntityPageProps {
  header: ReactNode
  tabs?: ReactNode
  /** Persistent notices (draft pending, needs reconnect); never action responses. */
  notices?: ReactNode
  kpis?: ReactNode
  attention?: AttentionItem[]
  main: ReactNode
  aside?: ReactNode
}

/** View-page layout: header, tabs, notices, KPIs, attention, then main (two columns) beside aside. */
export function EntityPage({ header, tabs, notices, kpis, attention, main, aside }: EntityPageProps) {
  return (
    <PageBody>
      {header}
      {tabs}
      {notices}
      {kpis}
      {attention && attention.length > 0 && <AttentionList items={attention} />}
      {aside ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 xl:grid-cols-4">
          <div className="min-w-0 space-y-4 lg:col-span-2 xl:col-span-3">{main}</div>
          {/* Desktop: the side cards stay in view (scrolling on their own) while main scrolls. */}
          <div className="admin-sticky-pane min-w-0 space-y-4">{aside}</div>
        </div>
      ) : (
        <div className="space-y-4">{main}</div>
      )}
    </PageBody>
  )
}

/** A card with an uppercase title; the server-safe twin of Section with an optional hint. Inside another card it drops its
 * own frame on phones (no card in a card, globals.css). */
export function Card({ title, hint, action, children, flush }: { title?: ReactNode; hint?: ReactNode; action?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section data-anchor={title ? 'section' : undefined} data-card="" className="min-w-0 rounded-xl border border-border-default bg-surface-elevated">
      {(title || action) && (
        <div data-card-pad="" className={`group/anchor flex flex-wrap items-center justify-between gap-3 ${flush ? 'px-4 pt-4 pb-3 md:px-5' : 'px-4 pt-4 pb-3 md:px-5 md:pt-5'}`}>
          <div className="min-w-0">
            {title && (
              <h2 className="break-words text-sm font-semibold uppercase tracking-wide text-foreground">
                {title}
                <AnchorLink label={typeof title === 'string' ? title : undefined} />
              </h2>
            )}
            {hint && <p className="mt-0.5 break-words text-xs text-foreground-muted">{hint}</p>}
          </div>
          {action}
        </div>
      )}
      <div data-card-pad="" className={flush ? '' : `px-4 pb-4 md:px-5 md:pb-5 ${title || action ? '' : 'pt-4 md:pt-5'}`}>{children}</div>
    </section>
  )
}

const GRID = { 1: 'grid-cols-1', 2: 'grid-cols-1 sm:grid-cols-2', 3: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' }

/** Key-value grid for view pages. */
export function Fields({ cols = 2, children }: { cols?: 1 | 2 | 3; children: ReactNode }) {
  return <dl className={`grid gap-x-6 gap-y-3 ${GRID[cols]}`}>{children}</dl>
}

const isEmpty = (v: ReactNode) => v == null || v === '' || v === false

/** One label/value pair; empty values render as '-'. `copy` adds a copy button for that text. */
export function Field({ label, value, hint, copy, mono, span }: { label: ReactNode; value: ReactNode; hint?: ReactNode; copy?: string; mono?: boolean; span?: 1 | 2 | 3 }) {
  return (
    <div className={`min-w-0 ${span === 3 ? 'sm:col-span-2 lg:col-span-3' : span === 2 ? 'sm:col-span-2' : ''}`}>
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className={`mt-0.5 flex min-w-0 items-center gap-1 text-sm text-foreground break-words ${mono ? 'font-mono text-xs' : ''}`}>
        <span className="min-w-0">{isEmpty(value) ? '-' : ownWay(value)}</span>
        {copy && <CopyValue value={copy} />}
      </dd>
      {hint && <p className="mt-0.5 break-words text-xs text-foreground-muted">{hint}</p>}
    </div>
  )
}

const SPLIT = {
  lg: {
    grid: 'grid grid-cols-1 gap-4 lg:grid-cols-3',
    wide: 'lg:col-span-2',
    side: 'lg:flex lg:flex-col lg:[&>*]:flex-1',
    scroll: 'lg:relative lg:min-h-48 lg:[&>*]:absolute lg:[&>*]:inset-0 lg:[&>*]:overflow-y-auto',
  },
  xl: {
    grid: 'grid grid-cols-1 gap-4 xl:grid-cols-3',
    wide: 'xl:col-span-2',
    side: 'xl:flex xl:flex-col xl:[&>*]:flex-1',
    scroll: 'xl:relative xl:min-h-48 xl:[&>*]:absolute xl:[&>*]:inset-0 xl:[&>*]:overflow-y-auto',
  },
} as const

/**
 * Two blocks side by side at one height: wide (two thirds) and narrow (one third). The side named in
 * `scroll` (a list) takes the other side's height and scrolls; the other side (a chart, KPIs) sets the
 * height and its content stretches to it. Each side should be a single block (Section, KpiGrid fill, chart).
 */
export function SplitRow({
  wide,
  narrow,
  narrowFirst,
  scroll = 'none',
  at = 'lg',
  className = '',
}: {
  wide: ReactNode
  narrow: ReactNode
  /** Put the narrow block on the left. */
  narrowFirst?: boolean
  scroll?: 'wide' | 'narrow' | 'none'
  at?: 'lg' | 'xl'
  className?: string
}) {
  const c = SPLIT[at]
  const box = (which: 'wide' | 'narrow') =>
    `min-w-0 ${which === 'wide' ? c.wide : ''} ${scroll === which ? c.scroll : c.side}`
  const w = <div className={box('wide')}>{wide}</div>
  const n = <div className={box('narrow')}>{narrow}</div>
  return (
    <div className={`${c.grid} ${className}`}>
      {narrowFirst ? n : w}
      {narrowFirst ? w : n}
    </div>
  )
}

/** The buttons that end a form or card, main one last. From md up a row at the end; on phones one fills the width, two
 * share it, and with more the main one fills the first line and the others go two per line below it (globals.css). */
export function ButtonRow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`button-row flex flex-wrap items-center justify-end gap-2 ${className}`}>{children}</div>
}
