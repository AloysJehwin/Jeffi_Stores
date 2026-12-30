'use client'

import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY, DEFAULT_LOCALE, TIME_ZONE, intlTag, numberTagFor } from '@jeffi/i18n'
import { AlertCircle, CheckCircle2, MoreHorizontal, TrendingDown, TrendingUp } from 'lucide-react'
import AdminSelect from '@/components/admin/AdminSelect'
import AnchorLink from '@/components/admin/anchors/AnchorLink'
import { CardSlotContext, cardProps, tintOf, useCardSlot } from './card-slot'
import { NoteMark, TitleIcon, figureFit, figureStep, sizeOf } from './own-card'
import { badgeCls, type Tone } from './tones'
import { changeStr } from './format'
import { Pager, usePagedRows, EMBEDDED_PAGE_SIZE } from './pager'
import { useListLinkPending } from './list-busy'
import { useOnePopup } from '@/hooks/useOnePopup'
import { SortArrow, naturalDir, type SortType } from './list-sort'
import { forward, scrolled } from '@/lib/shared/reading-direction'

// Core admin kit: cards, KPIs, badges, tabs, the client table, fetch and number helpers.
// Originally the channel consoles' building blocks (channels/ui re-exports this),
// in the Google Ads console's style.

// phone-controls: keep (also on textareas; admin inputs get the control height from globals.css)
export const inputCls =
  'w-full rounded-lg border border-border-default bg-surface px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-accent-500/40'
export const btnPrimary =
  'inline-flex h-control items-center justify-center gap-2 rounded-lg bg-accent-500 px-3 text-sm font-medium text-white hover:bg-accent-600 disabled:opacity-50 whitespace-nowrap'
export const btnGhost =
  'inline-flex h-control items-center justify-center gap-2 rounded-lg border border-border-default px-3 text-sm text-foreground hover:bg-surface-secondary disabled:opacity-50 whitespace-nowrap'

export function Section({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  const slot = useCardSlot()
  return (
    <div data-anchor="section" data-card="" {...cardProps(slot)} className="min-w-0 bg-surface-elevated border border-border-default rounded-xl p-4 md:p-5" style={tintOf(slot?.look)}>
      <div className="group/anchor flex items-center justify-between mb-4 gap-3 flex-wrap max-md:[&>a]:relative max-md:[&>a]:hit-44 max-md:[&>div>a]:relative max-md:[&>div>a]:hit-44">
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

// A value in the look's size (S, M, L); a long figure a size or two smaller.
const VALUE_SIZES = [
  ['text-base [--kpi:1rem]', 'text-lg [--kpi:1.125rem]', 'text-2xl [--kpi:1.5rem]'],
  ['text-sm [--kpi:0.875rem]', 'text-base [--kpi:1rem]', 'text-xl [--kpi:1.25rem]'],
  ['text-[13px] [--kpi:13px]', 'text-sm [--kpi:0.875rem]', 'text-lg [--kpi:1.125rem]'],
] as const

/** One number with its sign, currency or unit. A name, a period or "3 of 5" may wrap between its words. */
const isFigure = (value: string) => value.split(' ').filter(w => /\d/.test(w)).length === 1 && value.replace(/\P{L}/gu, '').length <= 4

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
  const cls = `kpi-card min-w-0 bg-surface-elevated border rounded-xl px-3 py-2.5 sm:px-4 max-md:px-4 flex flex-col gap-0.5 ${highlight ? 'border-accent-500/50' : 'border-border-default'} ${href ? 'hover:border-accent-400 transition-colors' : ''}`
  const figure = isFigure(value)
  const text = sizeOf(look, VALUE_SIZES[figure ? figureStep(value) : 0])
  const lead = sizeOf(look, ['leading-6', 'leading-7', 'leading-8'])
  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-xs text-foreground-muted uppercase tracking-wide font-medium leading-tight break-words">
          {label}
          {look?.note && <NoteMark text={look.note} />}
        </p>
        {icon && <span className="shrink-0 text-foreground-muted [&_svg]:w-4 [&_svg]:h-4">{icon}</span>}
      </div>
      <div className="[container-type:inline-size]">
        <p
          className={`${text} font-bold ${lead} tabular-nums ${figure ? 'whitespace-nowrap' : '[overflow-wrap:anywhere]'} ${highlight ? 'text-accent-500' : 'text-foreground'}`}
          style={{ ...(figure && figureFit(value)), ...(look?.color && { color: look.color }) }}
        >
          {value}
        </p>
      </div>
      {(delta != null || sub) && (
        <p className="kpi-extra flex min-w-0 flex-wrap items-start gap-x-1.5 gap-y-0.5 text-xs leading-4 text-foreground-muted">
          {delta != null && (
            <span className={`flex shrink-0 items-center gap-1 ${good ? 'text-green-600 dark:text-green-400' : 'text-red-500'}`}>
              {delta >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
              {deltaText ?? changeStr(delta * 100)}
            </span>
          )}
          {/* Shortened in a narrow card rather than spilling out of it. */}
          {delta != null && !sub && <span className="min-w-0 truncate">{t('stats.vsPrevious')}</span>}
          {/* Up to two lines, not cut to one: a narrow card still says what the number is. With under ~6rem left
              beside the delta it moves to its own line. */}
          {sub && <span className="min-w-0 grow basis-24 line-clamp-2 max-md:line-clamp-3 break-words" title={sub}>{sub}</span>}
        </p>
      )}
      {look?.after}
    </>
  )
  return href ? (
    <Link href={href} {...cardProps(slot)} data-list-card="" className={cls} style={tintOf(look)}>
      {inner}
    </Link>
  ) : (
    <div {...cardProps(slot)} data-list-card="" className={cls} style={tintOf(look)}>{inner}</div>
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

const TabSlotCtx = createContext<{ el: HTMLElement | null; setEl: React.Dispatch<React.SetStateAction<HTMLElement | null>>; keepLine: boolean } | null>(null)

/** Wrap a tab bar and its content so the content can put its actions on the tab line (TabActionsPortal). `keepLine`: the
 * open tab draws something above its period (a list's numbers), so on phones the line under the tabs is kept for it. */
export function TabActionsHost({ keepLine = false, children }: { keepLine?: boolean; children: React.ReactNode }) {
  const [el, setEl] = useState<HTMLElement | null>(null)
  const value = useMemo(() => ({ el, setEl, keepLine }), [el, keepLine])
  return <TabSlotCtx.Provider value={value}>{children}</TabSlotCtx.Provider>
}

const PHONE = '(max-width: 767.98px)'
const isPhone = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE).matches

/** Below md, after mount (false on the server and in the hydration pass). */
function usePhone() {
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(PHONE)
    const on = () => setPhone(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return phone
}

/** Renders its children on the enclosing host's tab line; inline when there is no host. Phones keep them in place, the
 * tools line under the tabs (infra/docs/MOBILE_UI.md): server-rendered, so the page doesn't jump when it arrives. A host with
 * `keepLine` has that line free under its tabs, and they go there. */
export function TabActionsPortal({ children }: { children: React.ReactNode }) {
  const ctx = useContext(TabSlotCtx)
  // The server and this component's own hydration pass render the in-place copy: content streamed in later (a Suspense
  // boundary) hydrates after the tab line has set its slot, and a portal then would not match. It is `hidden` (out of
  // space-y-* spacing too); globals.css shows it on phones.
  const [mounted, setMounted] = useState(false)
  const phone = usePhone()
  useEffect(() => setMounted(true), [])
  if (!ctx) return <>{children}</>
  if (!ctx.keepLine && (!mounted || phone))
    return (
      <div hidden data-tab-tools-inline="">
        {children}
      </div>
    )
  return mounted && ctx.el ? createPortal(children, ctx.el) : null
}

/** Brings the open tab into the line's view. Only the line scrolls, never the page. */
function showOpenTab(line: HTMLElement) {
  const tab = line.querySelector('[aria-selected="true"]')?.getBoundingClientRect()
  if (!tab) return
  const box = line.getBoundingClientRect()
  if (tab.left < box.left) line.scrollLeft += tab.left - box.left
  else if (tab.right > box.right) line.scrollLeft += tab.right - box.right
}

// The kept line has its height before the period is there (globals.css takes an empty tools box away). The period stands
// at its start, the bar's own actions at its end; alone, it is as far from the tabs as one that stays in place.
const KEPT_BOX = 'max-md:!flex'
const KEPT_SLOT = 'max-md:order-first max-md:flex max-md:min-h-control max-md:flex-auto max-md:flex-wrap max-md:items-center max-md:gap-1.5 max-md:only:mt-2'

/** Tab bar with its actions (and any TabActionsPortal content, e.g. the period) at the end of the same line. The tabs
 * scroll sideways in what is left (no scrollbar, edge fades show there is more; a mouse wheel scrolls them too), the open
 * one in view. Where the line can't hold all tabs beside the actions it is `data-tight`: the period becomes its short
 * button, and only actions still wider than half the line put the tabs on a line of their own under them.
 * Phones: the tabs fill their own line and the actions take a line under them. */
export function TabStrip({ selected, actions, children }: { selected: string; actions?: React.ReactNode; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null)
  const tools = useRef<HTMLDivElement>(null)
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
  const kept = !!slot?.keepLine && (!slot.el || slot.el === ownSlot.current)
  const measure = () => {
    const el = ref.current
    if (el) setEdges({ start: scrolled(el) > 2, end: scrolled(el) + el.clientWidth < el.scrollWidth - 2 })
  }
  const hasTools = !!(actions || slot)
  useEffect(() => {
    const el = line.current
    if (!el || !tools.current || typeof ResizeObserver === 'undefined') return
    // Set on the element, before the next paint: what arrives in the line (the period, a count) never shows in two places.
    const fit = () => {
      if (!ref.current || !tools.current) return
      el.removeAttribute('data-tight')
      const tabs = Array.from(ref.current.children).reduce((sum, tab) => sum + tab.getBoundingClientRect().width + 2, 0)
      const need = Math.max(tabs, el.clientWidth / 4) + tools.current.getBoundingClientRect().width + 12
      if (need > el.clientWidth) el.setAttribute('data-tight', '')
    }
    fit()
    const arrived = new MutationObserver(fit)
    arrived.observe(el, { childList: true, subtree: true, characterData: true })
    let width = el.clientWidth
    let frame = 0
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    })
    ro.observe(el)
    return () => {
      arrived.disconnect()
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [hasTools])
  useEffect(() => {
    measure()
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    let width = -1
    const ro = new ResizeObserver(() => {
      // Actions that arrive late, or a narrower window, can push the open tab out of view.
      if (el.clientWidth !== width) showOpenTab(el)
      width = el.clientWidth
      measure()
    })
    ro.observe(el)
    // A tab grows without the line changing width: its count arrives with the data.
    for (const tab of Array.from(el.children)) ro.observe(tab)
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
    <div ref={line} className="group/tabline flex flex-wrap-reverse items-end justify-end gap-x-3 border-b border-border-default max-md:flex-wrap max-md:gap-x-2 max-md:border-b-0">
      <div className="relative min-w-0 max-w-full flex-1 md:min-w-[25%] md:group-data-[tight]/tabline:min-w-[50%] max-md:basis-full max-md:border-b max-md:border-border-default">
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
      {hasTools && (
        <div ref={tools} data-tab-tools="" className={`ms-auto flex min-w-0 max-w-full shrink-0 flex-wrap items-center justify-end gap-1.5 pb-1.5 max-md:basis-full max-md:pb-0 max-md:pt-2 ${kept ? KEPT_BOX : ''}`}>
          {actions}
          {slot && <span ref={slotRef} className={`contents ${kept ? KEPT_SLOT : ''}`} />}
        </div>
      )}
    </div>
  )
}

export const tabCls = (active: boolean) =>
  `inline-flex items-center gap-1.5 px-3 py-2 max-md:h-control max-md:min-w-control max-md:justify-center max-md:py-0 text-sm whitespace-nowrap -mb-px border-b-2 shrink-0 transition-colors ${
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

// The page header's top-right corner (PageActionsTarget); the latest mounted header wins. TabActions render in its
// primary slot, outside the fold.
const corners: HTMLElement[] = []
const cornerSubs = new Set<() => void>()
const onCorner = (f: () => void) => {
  cornerSubs.add(f)
  return () => void cornerSubs.delete(f)
}
const corner = () => corners[corners.length - 1] ?? null
const cornersChanged = () => cornerSubs.forEach(f => f())

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect
const CONTROL = 'a[href],button,[role="button"]'
const ITEM = '[data-fold-item]'
// A customise action (KPI cards, a dashboard's settings): on a phone it never stands as a button of its own.
const ALWAYS = '[data-fold-always]'
// A popup a row renders in place (not portalled): never a row of the menu, and it stays when the menu goes.
const POPUP = '[role="dialog"], [aria-modal="true"], [role="menu"], [role="listbox"], [data-popover]'
const inPopup = (el: Element, panel: Element) => {
  const p = el.parentElement?.closest(POPUP)
  return !!p && p !== panel && panel.contains(p)
}
const shows = (el: Element, panel: Element) => {
  for (let e: Element | null = el; e && e !== panel; e = e.parentElement) if (e.hasAttribute('hidden') || getComputedStyle(e).display === 'none') return false
  return true
}
const popupIn = (p: HTMLElement | null) => !!p && Array.from(p.querySelectorAll<HTMLElement>(POPUP)).some(el => shows(el, p))
const controlsOf = (b: HTMLElement, panel: Element) => Array.from(b.querySelectorAll<HTMLElement>(CONTROL)).filter(c => !inPopup(c, panel))

/** The boxes a fold holds: its children, through display:contents wrappers (a component's group of buttons), the visible
 * ones that hold a control. Read by computed display, since a closed menu hides the panel itself. */
function foldBoxes(panel: HTMLElement): HTMLElement[] {
  const boxes = (k: Element): HTMLElement[] => {
    const d = getComputedStyle(k).display
    if (d === 'none') return []
    if (d === 'contents') return Array.from(k.children).flatMap(boxes)
    return [k as HTMLElement]
  }
  return Array.from(panel.children).flatMap(boxes).filter(b => !b.matches(POPUP) && (b.matches(CONTROL) || controlsOf(b, panel).length > 0))
}

/** A box's rows: the box itself, a pair of controls side by side (view and download), else the first control inside. */
function rowsOf(b: HTMLElement, panel: HTMLElement): HTMLElement[] {
  if (b.matches(CONTROL)) return [b]
  const own = (Array.from(b.children) as HTMLElement[]).filter(c => c.matches(CONTROL))
  if (own.length > 1) return own
  const first = controlsOf(b, panel)[0]
  return first ? [first] : []
}

type Marked = { role: string | null; tabindex: string | null; box: HTMLElement }

function unmarkItem(el: HTMLElement, m: Marked) {
  for (const [k, v] of [['role', m.role], ['tabindex', m.tabindex]] as const) {
    if (v === null) el.removeAttribute(k)
    else el.setAttribute(k, v)
  }
  el.removeAttribute('data-fold-item')
  el.removeAttribute('data-fold-name')
  m.box.removeAttribute('data-fold-box')
}

/** Phones (infra/docs/MOBILE_UI.md): two or more actions fold behind "…", a menu whose rows show each action's icon and name;
 * a single one shows as it is, unless it is marked data-fold-always. The children stay mounted where they are (a Share
 * popover keeps its button): the menu is their own box, restyled by globals.css. Before the script runs, CSS folds a
 * panel with two children (or a data-fold-always one), so the server's first paint already has the final height. From md
 * up nothing changes: the panel is display:contents.
 * One pop-up at a time: choosing a row closes the menu, and what the row opened stays alone. A popover hangs on "…"
 * (shownTrigger, lib/shared/anchor.ts) and gives the focus back to it; one rendered in place keeps the panel (data-held). */
function useFoldMenu(box: React.RefObject<HTMLDivElement | null>, panel: React.RefObject<HTMLDivElement | null>, more: React.RefObject<HTMLButtonElement | null>) {
  const [mode, setMode] = useState<'menu' | 'inline'>()
  const [open, setOpen] = useState(false)
  const [held, setHeld] = useState(false)
  const marked = useRef(new Map<HTMLElement, Marked>())
  const focusOnOpen = useRef<'first' | 'last' | null>(null)

  const measure = useCallback(() => {
    const p = panel.current
    if (!p) return
    const boxes = foldBoxes(p)
    const menu = isPhone() && (boxes.length >= 2 || boxes.some(b => b.matches(ALWAYS) || !!b.querySelector(ALWAYS)))
    setMode(menu ? 'menu' : 'inline')
    const keep = new Set<HTMLElement>()
    if (menu) {
      for (const b of boxes) {
        for (const ctl of rowsOf(b, p)) {
          keep.add(ctl)
          if (marked.current.has(ctl)) continue
          marked.current.set(ctl, { role: ctl.getAttribute('role'), tabindex: ctl.getAttribute('tabindex'), box: b })
          ctl.setAttribute('role', 'menuitem')
          ctl.setAttribute('tabindex', '-1')
          ctl.setAttribute('data-fold-item', '')
        }
      }
    } else setOpen(false)
    // Gone, hidden or back inline: what was theirs goes back.
    marked.current.forEach((m, el) => {
      if (keep.has(el)) return
      unmarkItem(el, m)
      marked.current.delete(el)
    })
    // Last: two rows can share a box, and one of them may just have gone.
    marked.current.forEach((m, el) => {
      if (m.box !== el) m.box.setAttribute('data-fold-box', '')
    })
  }, [panel])

  useIsoLayoutEffect(measure)
  useEffect(() => {
    const b = box.current
    const p = panel.current
    if (!b || !p) return
    let raf = 0
    const later = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(measure)
    }
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later)
    ro?.observe(b.parentElement ?? b)
    // Client buttons that arrive later, or show and hide.
    const mo = new MutationObserver(later)
    mo.observe(p, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden'] })
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia(PHONE) : null
    mq?.addEventListener('change', later)
    return () => {
      cancelAnimationFrame(raf)
      ro?.disconnect()
      mo.disconnect()
      mq?.removeEventListener('change', later)
    }
  }, [box, panel, measure])

  const items = () => Array.from(panel.current?.querySelectorAll<HTMLElement>(ITEM) ?? []).filter(el => el.getClientRects().length > 0)

  // Rows that show only an icon are named from their label, read while the menu is open (a hidden label has no text then).
  useIsoLayoutEffect(() => {
    if (!open || !panel.current) return
    for (const el of Array.from(panel.current.querySelectorAll<HTMLElement>(ITEM))) {
      const text = (el.innerText ?? el.textContent ?? '').trim()
      const name = el.getAttribute('aria-label') || el.getAttribute('title') || ''
      if (!text && name) el.setAttribute('data-fold-name', name)
      else el.removeAttribute('data-fold-name')
    }
    // Opened near the lower edge of the screen, the menu scrolls into it.
    panel.current.scrollIntoView?.({ block: 'nearest' })
    const f = focusOnOpen.current
    focusOnOpen.current = null
    const list = items()
    if (f) (f === 'first' ? list[0] : list[list.length - 1])?.focus()
  }, [open])

  const close = useCallback(
    (focusMore: boolean) => {
      setOpen(false)
      if (focusMore) more.current?.focus()
    },
    [more]
  )
  // Another pop-up or a dialog opening closes the menu.
  useOnePopup(open, () => close(false))

  // A tap outside closes it.
  useEffect(() => {
    const b = box.current
    if (!open || !b) return
    const outside = (e: PointerEvent) => {
      if (!b.contains(e.target as Node)) close(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open, box, close])

  // A popup a row rendered in place keeps the panel until it closes; then the focus, if it was in it, goes to "…".
  useEffect(() => {
    const p = panel.current
    if (!held || !p) return
    const mo = new MutationObserver(() => {
      if (popupIn(p)) return
      setHeld(false)
      const at = document.activeElement
      if (!at || at === document.body || p.contains(at)) more.current?.focus({ preventScroll: true })
    })
    mo.observe(p, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-expanded', 'aria-modal', 'role', 'class', 'hidden'] })
    return () => mo.disconnect()
  }, [held, panel, more])

  const onMoreClick = (e: React.MouseEvent) => {
    if (open) return close(false)
    // Enter or Space (a click without a pointer) moves into the menu; a tap leaves focus on "…".
    focusOnOpen.current = e.detail === 0 ? 'first' : null
    setOpen(true)
  }
  const onMoreKey = (e: React.KeyboardEvent) => {
    // Opened by a tap, the focus is still here, not in the menu.
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      e.stopPropagation()
      return close(false)
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const first = e.key === 'ArrowDown'
    if (open) {
      const list = items()
      const to = first ? list[0] : list[list.length - 1]
      to?.focus()
      return
    }
    focusOnOpen.current = first ? 'first' : 'last'
    setOpen(true)
  }
  const onPanelKey = (e: React.KeyboardEvent) => {
    // Keys inside a popup a row opened (a form in a dialog) are the popup's own.
    if (mode !== 'menu' || !open || !(e.target as Element).matches?.(ITEM)) return
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => {
      e.preventDefault()
      list[(n + list.length) % list.length]?.focus()
    }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i < 0 ? -1 : i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(-1)
    else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close(true)
    } else if (e.key === 'Tab') close(false)
  }
  // A row chosen: the menu goes in the same render as what the row opened comes, so that hangs on "…" from its first
  // frame. Chosen by keyboard, the row hides with the menu and the focus waits on "…".
  const chosen = useRef<{ focus: boolean } | null>(null)
  useIsoLayoutEffect(() => {
    const c = chosen.current
    if (open || !c) return
    chosen.current = null
    setHeld(popupIn(panel.current))
    if (c.focus) more.current?.focus({ preventScroll: true })
  }, [open])
  const onPanelClick = (e: React.MouseEvent) => {
    if (mode !== 'menu' || !open) return
    const ctl = (e.target as Element).closest?.(ITEM)
    if (!ctl) return
    chosen.current = { focus: document.activeElement === ctl }
    close(false)
  }
  return { mode, open, held, onMoreClick, onMoreKey, onPanelKey, onPanelClick }
}

/** An action row that folds behind "…" on phones (useFoldMenu). `primary`, and whatever renders into the slot `register`
 * receives (the page's TabAction), stays out of the fold: on phones the row is at most the main action and "…". */
export function ActionCorner({
  children,
  className,
  register,
  primary,
}: {
  children?: React.ReactNode
  className: string
  register?: (node: HTMLSpanElement | null) => void
  primary?: React.ReactNode
}) {
  const t = useTranslations('admin.kit')
  const box = useRef<HTMLDivElement | null>(null)
  const panel = useRef<HTMLDivElement | null>(null)
  const more = useRef<HTMLButtonElement | null>(null)
  const id = useId()
  const fold = useFoldMenu(box, panel, more)
  const menu = fold.mode === 'menu'
  return (
    <div ref={box} className={`action-corner ${className}`} data-fold={fold.mode} data-open={fold.open ? '' : undefined} data-held={fold.held ? '' : undefined}>
      <div
        ref={panel}
        id={id}
        data-fold-panel=""
        role={menu ? 'menu' : undefined}
        aria-label={menu ? t('actions.more') : undefined}
        onKeyDown={fold.onPanelKey}
        onClick={fold.onPanelClick}
      >
        {children}
      </div>
      {(register || primary) && (
        <span ref={register} data-fold-primary="" className="contents">
          {primary}
        </span>
      )}
      <button
        ref={more}
        type="button"
        data-fold-more=""
        aria-haspopup="menu"
        aria-expanded={fold.open}
        aria-controls={id}
        aria-label={t('actions.more')}
        title={t('actions.more')}
        onClick={fold.onMoreClick}
        onKeyDown={fold.onMoreKey}
        className={`control-md control-icon shrink-0 border border-border-default text-foreground-muted hover:bg-surface-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${fold.open ? 'bg-surface-secondary text-foreground' : 'bg-surface-elevated'}`}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
    </div>
  )
}

/** The page header's action corner: every TabAction on the page renders in its primary slot. PageHeader passes its layout
 * (header-layout.ts); the default keeps it beside the title. */
export function PageActionsTarget({
  children,
  className = 'flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2 max-md:flex-nowrap max-md:gap-1.5',
}: {
  children?: React.ReactNode
  className?: string
}) {
  const mine = useRef<HTMLElement | null>(null)
  const ref = useCallback((node: HTMLSpanElement | null) => {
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
 * header (or with `inline`, e.g. an empty state's button); in the corner it is icon only below md (a 44px square), else
 * below sm. Away from its place, nothing renders before mount, so the server and hydration agree. */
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
  const inCorner = !inline && !!at
  const cls = `inline-flex h-control items-center gap-1.5 rounded-lg bg-accent-500 text-sm font-medium text-white hover:bg-accent-600 disabled:opacity-50 whitespace-nowrap ${inCorner ? 'px-3 max-md:w-control max-md:justify-center max-md:px-0' : 'px-3 max-sm:w-control max-sm:justify-center max-sm:px-0'}`
  const inner = (
    <>
      {icon}
      <span className={inCorner ? 'hidden md:inline' : 'hidden sm:inline'}>{label}</span>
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

/** A page's main action that is not a TabAction (an ActionButton, an outside link) in the same slot: beside "…" on
 * phones, after the other actions from md up; inline where the page has no header. Nothing renders before mount. */
export function PrimarySlot({ children }: { children: React.ReactNode }) {
  const at = useSyncExternalStore(onCorner, corner, () => null)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  if (!mounted) return null
  return at ? createPortal(children, at) : <>{children}</>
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

/** Whether a table scrolls sideways further than its end edge shows. */
function useGoesOn(on: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!on || !el) return
    const look = () => setMore(scrolled(el) + el.clientWidth < el.scrollWidth - 2)
    look()
    el.addEventListener('scroll', look, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look)
    for (const box of [el, el.firstElementChild]) if (box) ro?.observe(box)
    return () => {
      el.removeEventListener('scroll', look)
      ro?.disconnect()
    }
  }, [on])
  return [ref, more] as const
}
// Phones have no scrollbar to tell it: the end fades out instead.
const GOES_ON = 'max-md:[mask-image:linear-gradient(to_left,transparent,black_2rem)] max-md:rtl:[mask-image:linear-gradient(to_right,transparent,black_2rem)]'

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
  const [box, more] = useGoesOn(rows.length > 0)
  if (!rows.length) return <Empty msg={empty} />
  // Only a table that hides columns measures itself: inline-size containment would collapse one inside a shrink-to-fit box.
  const measured = cols.some(c => c.hideUnder)
  return (
    <div className={`min-w-0 ${measured ? '[container-type:inline-size]' : ''}`}>
      <div ref={box} className={`overflow-x-auto ${more ? GOES_ON : ''}`}>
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

/** A moment on the clock of `region`, the store's, in its country's English (India's by default, as for the platform). */
export const when = (v: string | null | undefined, region?: { timeZone: string; country: string } | null) =>
  v ? new Date(v).toLocaleString(intlTag('en', region?.country), { timeZone: region?.timeZone ?? TIME_ZONE, dateStyle: 'medium', timeStyle: 'short' }) : '-'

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
