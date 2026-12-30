'use client'

import type { ReactNode } from 'react'
import { ActionCorner } from '@/components/admin/kit/core'

// The full-page chat layout shared by WhatsApp, Support and the controller's owner inbox: a list pane, the open
// thread and an optional info pane, filling the area below the top bar (the page renders it in `h-full min-h-0`,
// with no PageHeader or padding). Below lg one pane shows at a time; the info pane overlays until 1400px.

export function ChatAppShell({
  list,
  thread,
  empty,
  info,
  open,
  infoOpen = false,
  listOverlay,
}: {
  /** The left pane: a ChatListHeader, filters and the list. */
  list: ReactNode
  /** The open conversation; shown when `open`. */
  thread: ReactNode
  /** What the centre shows when nothing is open (lg and up). */
  empty: ReactNode
  /** The right pane for the open conversation (contact, orders, tools). */
  info?: ReactNode
  open: boolean
  infoOpen?: boolean
  /** Slides over the list pane (settings drawers). */
  listOverlay?: ReactNode
}) {
  return (
    <div className="relative flex h-full min-h-0 overflow-hidden bg-surface-elevated">
      <aside className={`relative min-h-0 w-full shrink-0 flex-col border-e border-border-default lg:w-[300px] min-[1400px]:w-[340px] ${open ? 'hidden lg:flex' : 'flex'}`}>
        {list}
        {listOverlay}
      </aside>
      <section className={`min-h-0 min-w-0 flex-1 flex-col bg-surface-secondary ${open ? 'flex' : 'hidden lg:flex'}`}>{open ? thread : empty}</section>
      {open && info && (
        <aside className={`${infoOpen ? 'flex' : 'hidden'} absolute inset-y-0 end-0 z-20 w-full min-h-0 shrink-0 flex-col border-s border-border-default shadow-2xl sm:w-[360px] min-[1400px]:static min-[1400px]:shadow-none`}>
          {info}
        </aside>
      )}
    </div>
  )
}

/** The centre pane before a conversation is picked. */
export function ChatEmptyState({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-surface-elevated text-foreground-muted">{icon}</span>
      <p className="max-w-full text-lg font-medium text-foreground [overflow-wrap:anywhere]">{title}</p>
      <p className="max-w-sm text-sm text-foreground-muted">{body}</p>
    </div>
  )
}

/** The top of the list pane: who or what this inbox is, and its actions; on phones the main one and "…" (ActionCorner). */
export function ChatListHeader({ avatar, title, subtitle, primary, actions }: { avatar?: ReactNode; title: string; subtitle?: ReactNode; primary?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border-default px-3">
      {avatar}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{title}</p>
        {subtitle && <div className="truncate text-xs text-foreground-muted">{subtitle}</div>}
      </div>
      {(actions || primary) && (
        <ActionCorner className="flex shrink-0 items-center gap-1" primary={primary}>
          {actions}
        </ActionCorner>
      )}
    </div>
  )
}
