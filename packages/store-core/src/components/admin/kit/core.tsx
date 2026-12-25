'use client'

import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, TIME_ZONE, intlTag, numberTagFor } from '@jeffi/i18n'
import { AlertCircle, CheckCircle2, Info, MoreHorizontal, TrendingDown, TrendingUp } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import Tooltip from '@/components/ui/Tooltip'
import { CardSlotContext, cardProps, tintOf, useCardSlot, type CardLook } from './card-slot'
import { badgeCls, type Tone } from './tones'
import { Pager, usePagedRows, EMBEDDED_PAGE_SIZE } from './pager'
import { useListLinkPending } from './list-busy'
import { SortArrow, naturalDir, type SortType } from './list-sort'
import { forward, scrolled } from '@/lib/shared/reading-direction'

// Core admin kit: cards, KPIs, badges, tabs, the client table, fetch and number helpers.
// Originally the channel consoles' building blocks (channels/ui re-exports this),
// in the Google Ads console's style.

export const inputCls =
  'w-full rounded-lg border border-border-default bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500/40'
export const btnPrimary =
  'inline-flex h-control items-center justify-center gap-2 rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600 disabled:opacity-50 whitespace-nowrap'
export const btnGhost =
  'inline-flex h-control items-center justify-center gap-2 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50 whitespace-nowrap'

/** An info mark that shows `text`. */
export function NoteMark({ text }: { text: string }) {
  return (
    <Tooltip content={text}>
      <span role="img" aria-label={text} tabIndex={0} className="ms-1 inline-flex align-middle text-foreground-muted">
        <Info className="h-3 w-3" aria-hidden />
      </span>
    </Tooltip>
  )
}

/** The icon chosen for a card, before its title. */
export const TitleIcon = ({ look }: { look?: CardLook }) => (look?.icon && !look.hideIcon ? <span className="me-1.5 inline-flex align-[-0.15em] text-foreground-muted [&_svg]:h-4 [&_svg]:w-4">{look.icon}</span> : null)

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const slot = useCardSlot()
  return (
    <div data-anchor="section" {...cardProps(slot)} className="min-w-0 bg-surface-elevated border border-border-default rounded-xl p-4 sm:p-5" style={tintOf(slot?.look)}>
      <div className="group/anchor flex items-center justify-between mb-4 gap-3 flex-wrap">
        <h2 className="min-w-0 break-words text-sm font-semibold text-foreground uppercase tracking-wide">
          <TitleIcon look={slot?.look} />
          {title}
          {slot?.look?.note && <NoteMark text={slot.look.note} />}
          <AnchorLink label={title} />
        </h2>
        {action}
      </div>
      <CardSlotContext.Provider value={null}>{children}</CardSlotContext.Provider>
    </div>
  )
}

export function Empty({ msg }: { msg?: string }) {
  const tc = useTranslations('common')
  return <p className="text-sm text-foreground-muted text-center py-8">{msg ?? tc('empty.title')}</p>
}

export function Kpi({
  label,
  value,
  delta,
  deltaText,
  invert,
  sub,
  highlight,
  href,
  icon,
}: {
  label: string
  value: string
  delta?: number | null
  /** Beside the arrow instead of the percentage. */
  deltaText?: string
  invert?: boolean
  sub?: string
  highlight?: boolean
  /** Whole card links here (already-resolved path). */
  href?: string
  /** Small leading icon chip. */
  icon?: React.ReactNode
}) {
  const t = useTranslations('admin.kit')
  const slot = useCardSlot()
  const look = slot?.look
  if (look?.hideDelta) delta = null
  if (look?.hideSub) sub = undefined
  if (look) icon = look.hideIcon ? null : (look.icon ?? icon)
  href = look?.href ?? href
  const good = delta == null ? null : invert ? delta < 0 : delta > 0
  const cls = `kpi-card min-w-0 bg-surface-elevated border rounded-xl px-3 py-2.5 sm:px-4 flex flex-col gap-0.5 ${highlight ? 'border-accent-500/50' : 'border-border-default'} ${href ? 'hover:border-accent-400 transition-colors' : ''}`
  const [text, lead] = look?.size === 'l' ? ['text-2xl', 'leading-8'] : look?.size === 's' ? ['text-base', 'leading-6'] : ['text-lg', 'leading-7']
  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-xs text-foreground-muted uppercase tracking-wide font-medium leading-tight break-words">
          {label}
          {look?.note && <NoteMark text={look.note} />}
        </p>
        {icon && <span className="shrink-0 text-foreground-muted [&_svg]:w-4 [&_svg]:h-4">{icon}</span>}
      </div>
      <p className={`${text} font-bold ${lead} tabular-nums [overflow-wrap:anywhere] ${highlight ? 'text-accent-500' : 'text-foreground'}`} style={look?.color ? { color: look.color } : undefined}>{value}</p>
      {(delta != null || sub) && (
        <p className="kpi-extra flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-0.5 text-xs leading-4 text-foreground-muted">
          {delta != null && (
            <span className={`flex shrink-0 items-center gap-1 ${good ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
              {delta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              {deltaText ?? <>{(delta * 100).toFixed(1)}%</>}
            </span>
          )}
          {/* Shortened in a narrow card rather than spilling out of it. */}
          {delta != null && !sub && <span className="min-w-0 truncate">{t('stats.vsPrevious')}</span>}
          {/* Up to two lines, not cut to one: a narrow card still says what the number is. With under ~6rem left
              beside the delta it moves to its own line. */}
          {sub && <span className="min-w-0 grow basis-24 line-clamp-2 break-words" title={sub}>{sub}</span>}
        </p>
      )}
      {look?.after}
    </>
  )
  return href ? (
    <Link href={href} {...cardProps(slot)} className={cls} style={tintOf(look)}>
      {inner}
    </Link>
  ) : (
    <div {...cardProps(slot)} className={cls} style={tintOf(look)}>{inner}</div>
  )
}

// Columns follow the rendered card count and the width (globals.css .kpi-grid).
// `fill`: stretch the rows to the parent's height (beside a chart in a SplitRow).
export function KpiGrid({ children, fill }: { children: React.ReactNode; fill?: boolean }) {
  return (
    <div className={fill ? 'kpi-grid kpi-fill' : 'kpi-grid'}>
      <div>{children}</div>
    </div>
  )
}

export type { Tone }

export function Badge({ children, tone = 'muted' }: { children: React.ReactNode; tone?: Tone }) {
  return <span className={badgeCls(tone)} title={typeof children === 'string' ? children : undefined}>{children}</span>
}

export function Banner({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <div className={`rounded-xl border px-4 py-3 text-sm flex items-start gap-2 ${ok ? 'border-green-500/40 bg-green-500/5' : 'border-red-500/40 bg-red-500/5'}`}>
      {ok ? <CheckCircle2 className="w-4 h-4 mt-0.5 text-green-600 shrink-0" /> : <AlertCircle className="w-4 h-4 mt-0.5 text-red-500 shrink-0" />}
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

const TabSlotCtx = createContext<{ el: HTMLElement | null; setEl: React.Dispatch<React.SetStateAction<HTMLElement | null>> } | null>(null)

/** Wrap a tab bar and its content so the content can put its actions on the tab line (TabActionsPortal). */
export function TabActionsHost({ children }: { children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const value = useMemo(() => ({ el, setEl }), [el])
  return <TabSlotCtx.Provider value={value}>{children}</TabSlotCtx.Provider>
}

/** Renders its children on the enclosing host's tab line; inline when there is no host. */
export function TabActionsPortal({ children }: { children: React.ReactNode }) {
  const ctx = useContext(TabSlotCtx)
  // The server renders nothing here, and so must this component's own hydration pass: content streamed in later
  // (a Suspense boundary) hydrates after the tab line has set its slot, and a portal then would not match.
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!ctx) return <>{children}</>
  return mounted && ctx.el ? createPortal(children, ctx.el) : null
}

/** Tab bar with its actions (and any TabActionsPortal content, e.g. the period) on the same line. Tabs
 * scroll sideways when they overflow (no scrollbar, edge fades show there is more; a mouse wheel scrolls
 * them too); actions stay pinned at the end and only drop above the tabs when they alone fill the line.
 * Phones: the tabs keep their own width, so actions that would squeeze them drop above instead. */
export function TabStrip({ selected, actions, children }: { selected: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ start: false, end: false })
  const n = React.Children.count(children)
  const slot = useContext(TabSlotCtx)
  // The first bar inside a host takes the slot; nested bars keep their own actions only.
  const setSlot = slot?.setEl
  const ownSlot = useRef<HTMLElement | null>(null)
  const slotRef = useCallback(
    (node: HTMLSpanElement | null) => {
      if (!setSlot) return
      if (node) {
        ownSlot.current = node
        setSlot(prev => prev ?? node)
      } else {
        const mine = ownSlot.current
        ownSlot.current = null
        setSlot(prev => (prev === mine ? null : prev))
      }
    },
    [setSlot]
  )
  const measure = () => {
    const el = ref.current
    if (el) setEdges({ start: scrolled(el) > 2, end: scrolled(el) + el.clientWidth < el.scrollWidth - 2 })
  }
  useEffect(() => {
    measure()
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [n])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      const before = el.scrollLeft
      el.scrollLeft += e.deltaY * forward(el)
      if (el.scrollLeft !== before) e.preventDefault()
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  useEffect(() => {
    const t = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]')
    if (t && typeof t.scrollIntoView === 'function') t.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected])
  return (
    <div className="flex flex-wrap-reverse items-end justify-end gap-x-3 border-b border-border-default max-md:gap-x-2">
      <div className="relative min-w-[min(100%,7rem)] flex-1 max-md:min-w-0 max-md:max-w-full max-md:flex-auto">
        <div
          ref={ref}
          onScroll={measure}
          className="flex gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
        >
          {children}
        </div>
        {edges.start && <div className="pointer-events-none absolute inset-y-0 start-0 w-8 bg-gradient-to-r rtl:bg-gradient-to-l from-surface-secondary to-transparent" />}
        {edges.end && <div className="pointer-events-none absolute inset-y-0 end-0 w-8 bg-gradient-to-l rtl:bg-gradient-to-r from-surface-secondary to-transparent" />}
      </div>
      {(actions || slot) && (
        <div className="ms-auto flex min-w-0 max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5 pb-1.5">
          {actions}
          {slot && <span ref={slotRef} className="contents" />}
        </div>
      )}
    </div>
  )
}

export const tabCls = (active: boolean) =>
  `inline-flex items-center gap-1.5 px-3 py-2 max-md:py-3 text-sm whitespace-nowrap -mb-px border-b-2 shrink-0 transition-colors ${
    active ? 'border-accent-500 text-foreground font-medium' : 'border-transparent text-foreground-muted hover:text-foreground'
  }`

type TabItem<T> = { id: T; label: React.ReactNode; count?: number; icon?: React.ReactNode }

function TabInner({ t }: { t: { label: React.ReactNode; count?: number; icon?: React.ReactNode } }) {
  return (
    <>
      {t.icon}
      {t.label}
      {t.count ? <span className="text-xs text-accent-500">({t.count})</span> : null}
    </>
  )
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  actions,
}: {
  tabs: readonly TabItem<T>[]
  value: T
  onChange: (t: T) => void
  actions?: React.ReactNode
}) {
  return (
    <TabStrip selected={value} actions={actions}>
      {tabs.map(t => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)} className={tabCls(value === t.id)}>
          <TabInner t={t} />
        </button>
      ))}
    </TabStrip>
  )
}

/** Same bar as Tabs, for tabs driven by the URL. */
export function TabLinks<T extends string>({
  tabs,
  value,
  actions,
  replace,
  scroll,
}: {
  tabs: readonly (TabItem<T> & { href: string })[]
  value: T
  actions?: React.ReactNode
  replace?: boolean
  scroll?: boolean
}) {
  // The chosen period (?from&to) rides along to every tab that doesn't set its own.
  const sp = useSearchParams()
  // A tab click dims the list below, and the clicked tab pulses, until the new tab commits.
  const link = useListLinkPending()
  const [clicked, setClicked] = useState<T | null>(null)
  const going = link.pending ? clicked : null
  const carry = (['from', 'to'] as const).flatMap(k => (sp?.get(k) ? [[k, sp.get(k)!] as const] : []))
  const href = (h: string) => {
    if (!carry.length) return h
    const [base, hash] = h.split('#')
    const [path, query = ''] = base.split('?')
    const q = new URLSearchParams(query)
    for (const [k, v] of carry) if (!q.has(k)) q.set(k, v)
    return `${path}?${q}${hash ? `#${hash}` : ''}`
  }
  return (
    <TabStrip selected={value} actions={actions}>
      {tabs.map(t => (
        <Link
          key={t.id}
          href={href(t.href)}
          replace={replace}
          scroll={scroll}
          role="tab"
          aria-selected={value === t.id}
          aria-busy={going === t.id || undefined}
          onClick={
            value === t.id
              ? undefined
              : e => {
                  link.onClick(e)
                  setClicked(t.id)
                }
          }
          className={`${tabCls(value === t.id)}${going === t.id ? ' animate-pulse motion-reduce:animate-none' : ''}`}
        >
          <TabInner t={t} />
        </Link>
      ))}
    </TabStrip>
  )
}

// The page header's top-right corner (PageActionsTarget); the latest mounted header wins.
const corners: HTMLElement[] = []
const cornerSubs = new Set<() => void>()
const onCorner = (f: () => void) => {
  cornerSubs.add(f)
  return () => void cornerSubs.delete(f)
}
const corner = () => corners[corners.length - 1] ?? null
const cornersChanged = () => cornerSubs.forEach(f => f())

const PHONE = '(max-width: 767.98px)'
const FOLDED = 'data-folded'
const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Below md, the corner's actions that would start a second line are folded behind a More toggle, which shows them all in
 * place. Folded first: [data-action-low] (Share), then from the end; never [data-action-primary] (TabAction). Nothing is
 * moved in the DOM; folded children only get an attribute the corner's CSS hides. */
function useFold(box: React.RefObject<HTMLElement | null>, more: React.RefObject<HTMLElement | null>, open: boolean) {
  const [over, setOver] = useState(false)
  const measure = useCallback(() => {
    const el = box.current
    if (!el) return
    const m = more.current
    // A display:contents wrapper (a component's group of buttons) lends its children to the row.
    const kids = (k: Element): HTMLElement[] => (getComputedStyle(k).display === 'contents' ? Array.from(k.children).flatMap(kids) : [k as HTMLElement])
    const items = Array.from(el.children).filter(k => k !== m).flatMap(kids)
    items.forEach(i => i.removeAttribute(FOLDED))
    if (!window.matchMedia(PHONE).matches) return setOver(false)
    const shown = () => items.filter(i => !i.hasAttribute(FOLDED) && i.getClientRects().length > 0)
    const wraps = (withMore: boolean) => {
      const boxes = withMore && m ? [...shown(), m] : shown()
      if (boxes.length < 2) return false
      const top = Math.min(...boxes.map(b => b.offsetTop))
      return boxes.some(b => b.offsetTop > top + 4)
    }
    if (m) m.style.display = 'none'
    const needs = wraps(false)
    if (m) m.style.display = ''
    setOver(needs)
    if (!needs || open || !m) return
    const low = shown().filter(i => i.matches('[data-action-low]'))
    const rest = shown().filter(i => !i.matches('[data-action-low],[data-action-primary]')).reverse()
    for (const i of [...low, ...rest]) {
      if (!wraps(true)) break
      i.setAttribute(FOLDED, '')
    }
  }, [box, more, open])
  useIsoLayoutEffect(measure, [measure, over])
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let raf = 0
    const later = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    let width = -1
    const ro = new ResizeObserver(entries => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0)
      if (w !== width) {
        width = w
        later()
      }
    })
    ro.observe(el.parentElement ?? el)
    // Portalled TabActions and client buttons that change their label.
    const mo = new MutationObserver(later)
    mo.observe(el, { childList: true, subtree: true, characterData: true })
    const mq = window.matchMedia(PHONE)
    mq.addEventListener('change', later)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      mo.disconnect()
      mq.removeEventListener('change', later)
    }
  }, [box, measure])
  return over
}

/** An action row that folds on phones (useFold); `action-corner` grows its buttons' tap areas to 44px tall. */
export function ActionCorner({ children, className, register }: { children?: React.ReactNode; className: string; register?: (node: HTMLDivElement | null) => void }) {
  const t = useTranslations('admin.kit')
  const box = useRef<HTMLDivElement | null>(null)
  const more = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const over = useFold(box, more, open)
  const ref = useCallback(
    (node: HTMLDivElement | null) => {
      box.current = node
      register?.(node)
    },
    [register]
  )
  return (
    <div ref={ref} className={`action-corner [&_[data-folded]]:hidden ${className}`}>
      {children}
      {over && (
        <button
          ref={more}
          type="button"
          aria-expanded={open}
          aria-label={t('actions.more')}
          title={t('actions.more')}
          onClick={() => setOpen(o => !o)}
          className={`control-md control-icon order-last border border-border-default text-foreground-muted hover:bg-surface-secondary hover:text-foreground md:hidden ${open ? 'bg-surface-secondary text-foreground' : 'bg-surface-elevated'}`}
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden />
        </button>
      )}
    </div>
  )
}

/** The page header's action corner: every TabAction on the page renders here. PageHeader passes its layout (header-layout.ts);
 * the default keeps it beside the title, at most 60% of the row on phones. */
export function PageActionsTarget({
  children,
  className = 'flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2 empty:hidden max-md:max-w-[60%] max-md:gap-1.5',
}: {
  children?: React.ReactNode
  className?: string
}) {
  const mine = useRef<HTMLElement | null>(null)
  const ref = useCallback((node: HTMLDivElement | null) => {
    const i = mine.current ? corners.indexOf(mine.current) : -1
    if (i >= 0) corners.splice(i, 1)
    mine.current = node
    if (node) corners.push(node)
    cornersChanged()
  }, [])
  return (
    <ActionCorner register={ref} className={className}>
      {children}
    </ActionCorner>
  )
}

/** A page's primary action (Add, New…). It sits in the page header's top-right corner, inline where the page has no
 * header (or with `inline`, e.g. an empty state's button); icon only below sm. Away from its place, nothing renders
 * before mount, so the server and hydration agree. */
export function TabAction({
  href,
  onClick,
  icon,
  label,
  disabled,
  inline,
  tour,
}: {
  href?: string
  onClick?: () => void
  icon: React.ReactNode
  label: string
  disabled?: boolean
  inline?: boolean
  /** data-tour value for the page tour (lib/admin/tours). */
  tour?: string
}) {
  const at = useSyncExternalStore(onCorner, corner, () => null)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const cls =
    'inline-flex h-control items-center gap-1.5 rounded-lg bg-accent-500 px-2 sm:px-3 text-sm font-medium text-white hover:bg-accent-600 disabled:opacity-50 whitespace-nowrap'
  const inner = (
    <>
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </>
  )
  const el = href ? (
    <Link href={href} aria-label={label} title={label} className={cls} data-tour={tour} data-action-primary="">
      {inner}
    </Link>
  ) : (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label} className={cls} data-tour={tour} data-action-primary="">
      {inner}
    </button>
  )
  if (inline) return el
  if (!mounted) return null
  return at ? createPortal(el, at) : el
}

export interface Col<T> {
  key: string
  label: string
  render: (r: T) => React.ReactNode
  sort?: (r: T) => number | string
  sortType?: SortType
  num?: boolean
  /** Hide the column while the table itself is narrower than this (a half-width card on a laptop), not the viewport. */
  hideUnder?: 'sm' | 'md' | 'lg'
  /** Let long text wrap instead of widening the table. */
  wrap?: boolean
}

// Container widths, so a column drops out of a half-width card but stays in a full-width one at the same viewport.
const HIDE_UNDER = {
  sm: 'hidden [@container_(min-width:28rem)]:table-cell',
  md: 'hidden [@container_(min-width:36rem)]:table-cell',
  lg: 'hidden [@container_(min-width:48rem)]:table-cell',
}
// overflow-wrap:anywhere, not break-words: it also lets an unbroken token (a URL, an SKU) shrink the column.
const colCls = <T,>(c: Col<T>) => `${c.hideUnder ? HIDE_UNDER[c.hideUnder] : ''} ${c.wrap ? 'min-w-[8rem] whitespace-normal [overflow-wrap:anywhere]' : 'whitespace-nowrap'}`

// A table inside a section: a fixed page of rows with ‹ › arrows, never an endless list.
export function Table<T>({ rows, cols, rowKey, empty, pageSize = EMBEDDED_PAGE_SIZE, noun }: { rows: T[]; cols: Col<T>[]; rowKey: (r: T) => string; empty?: string; pageSize?: number; noun?: string }) {
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [desc, setDesc] = useState(true)
  const sorted = useMemo(() => {
    const c = cols.find(c => c.key === sortKey)
    if (!c?.sort) return rows
    const s = [...rows].sort((a, b) => {
      const x = c.sort!(a)
      const y = c.sort!(b)
      return x < y ? -1 : x > y ? 1 : 0
    })
    return desc ? s.reverse() : s
  }, [rows, cols, sortKey, desc])
  const { shown, pager } = usePagedRows(sorted, pageSize, `${sortKey}|${desc}`)
  if (!rows.length) return <Empty msg={empty} />
  // Only a table that hides columns measures itself: inline-size containment would collapse one inside a shrink-to-fit box.
  const measured = cols.some(c => c.hideUnder)
  return (
    <div className={`min-w-0 ${measured ? '[container-type:inline-size]' : ''}`}>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border-default text-xs text-foreground-muted">
              {cols.map(c => (
                <th
                  key={c.key}
                  className={`py-2 px-2 font-medium whitespace-nowrap ${c.hideUnder ? HIDE_UNDER[c.hideUnder] : ''} ${c.num ? 'text-end' : 'text-start'} ${c.sort ? 'cursor-pointer select-none hover:text-foreground' : ''}`}
                  onClick={() => {
                    if (!c.sort) return
                    // Same cycle as list headers: natural direction → flipped → cleared.
                    const natural = naturalDir(c.sortType ?? (c.num ? 'number' : 'text')) === 'desc'
                    if (sortKey !== c.key) {
                      setSortKey(c.key)
                      setDesc(natural)
                    } else if (desc === natural) setDesc(!natural)
                    else setSortKey(null)
                  }}
                >
                  <span className={`inline-flex items-center gap-1 ${c.num ? 'flex-row-reverse' : ''}`}>
                    {c.label}
                    {c.sort && <SortArrow state={sortKey === c.key ? (desc ? 'desc' : 'asc') : null} />}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={rowKey(r)} className="border-b border-border-default/60 last:border-0">
                {cols.map(c => (
                  <td key={c.key} className={`py-2 px-2 align-top ${colCls(c)} ${c.num ? 'text-end tabular-nums' : ''}`}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager className="px-2" control={pager} noun={noun} />
    </div>
  )
}

/** A moment on `timeZone`, the store's clock (India's by default, as for the platform). */
export const when = (v: string | null | undefined, timeZone: string = TIME_ZONE) =>
  v ? new Date(v).toLocaleString(intlTag('en'), { timeZone, dateStyle: 'medium', timeStyle: 'short' }) : '-'

export async function api<T = any>(url: string, init?: RequestInit & { json?: unknown }): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const { json, ...rest } = init ?? {}
  const r = await fetch(url, {
    credentials: 'include',
    ...rest,
    headers: { ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}), 'x-requested-with': 'fetch', ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  })
  const data = await r.json().catch(() => ({}))
  return { ok: r.ok, data }
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10)
export function lastDays(n: number, endOffset = 0): { from: string; to: string } {
  const to = new Date()
  to.setDate(to.getDate() - endOffset)
  const from = new Date(to)
  from.setDate(from.getDate() - (n - 1))
  return { from: isoDay(from), to: isoDay(to) }
}

export function RangePresets({ value, onChange, presets = [7, 14, 30, 90], endOffset = 0 }: { value: { from: string; to: string }; onChange: (r: { from: string; to: string }) => void; presets?: number[]; endOffset?: number }) {
  const t = useTranslations('admin.kit')
  const ranges = presets.map(n => ({ n, r: lastDays(n, endOffset) }))
  const on = ranges.find(({ r }) => r.from === value.from && r.to === value.to)
  return (
    <>
      <div className="flex h-control gap-0.5 p-0.5 bg-surface-elevated border border-border-default rounded-lg w-fit max-md:hidden">
        {ranges.map(({ n, r }) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(r)}
            className={`flex items-center px-3 text-xs font-medium rounded-md ${on?.n === n ? 'bg-accent-500 text-white' : 'text-foreground-muted hover:text-foreground'}`}
          >
            {t('stats.daysShort', { days: n })}
          </button>
        ))}
      </div>
      {/* Phones: one select, so the presets stay on the tab line beside its icons. */}
      <AdminSelect
        sm
        className="w-20 md:hidden"
        ariaLabel={t('period.choose')}
        placeholder={t('period.choose')}
        value={on ? String(on.n) : ''}
        options={ranges.map(({ n }) => ({ value: String(n), label: t('stats.daysShort', { days: n }) }))}
        onChange={v => {
          const hit = ranges.find(({ n }) => String(n) === v)
          if (hit) onChange(hit.r)
        }}
      />
    </>
  )
}

/** An amount in `currency` (rupees by default), grouped as that currency's amounts are. */
export const money = (v: number | null | undefined, digits = 0, currency: string = DEFAULT_CURRENCY) =>
  v == null || !Number.isFinite(v)
    ? '-'
    : new Intl.NumberFormat(numberTagFor(currency, DEFAULT_LOCALE), { style: 'currency', currency, maximumFractionDigits: digits, minimumFractionDigits: digits }).format(v)
export const count = (v: number | null | undefined, currency: string = DEFAULT_CURRENCY) =>
  v == null || !Number.isFinite(v) ? '-' : Math.round(v).toLocaleString(numberTagFor(currency, DEFAULT_LOCALE))
export const pct = (v: number | null | undefined, d = 1) => (v == null || !Number.isFinite(v) ? '-' : `${(v * 100).toFixed(d)}%`)
export const change = (cur: number, prev: number) => (prev ? (cur - prev) / Math.abs(prev) : null)
