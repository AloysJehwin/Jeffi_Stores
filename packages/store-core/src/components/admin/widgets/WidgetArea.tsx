'use client'

import { Children, cloneElement, isValidElement, useEffect, useMemo, useRef, useState, type FocusEvent, type MutableRefObject, type PointerEvent, type ReactElement, type ReactNode, type RefObject } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SlidersHorizontal, X } from 'lucide-react'
import { SplitRow } from '@/components/admin/kit/layout'
import type { AreaLayout, CardWidth, Compare, WidgetConfig } from '@/lib/dashboards/types'
import { parsePeriod, type Period } from '@/lib/overview/period'
import { BuiltinExtras } from './CardParts'
import { useCardLook } from './card-look'
import { cardIn, useCardPress } from './card-press'
import type { WidgetContext } from './query'
import { WidgetEditor } from './WidgetEditor'
import type { BuiltinInfo } from './WidgetForm'
import { WidgetCell, WidgetGrid } from './WidgetGrid'
import { layoutFor, publishLayout, resetMyLayout, saveMyLayout, useLayouts, useWidgetHost } from './stores'

// A part of a page whose cards can be adjusted one by one: a KPI row or a run of charts. Until someone changes one, it
// renders its children exactly as the page wrote them. Each child is a page default card, named by its React key (or its
// place), so an area's children keep their keys and their order.

export interface WidgetAreaProps {
  /** Stable name of this part: 'orders.overview.kpis'. */
  area: string
  /** 'kpis': the children are KPI cards (a KpiGrid unless className is given); 'blocks': charts, tables or sections. */
  kind?: 'kpis' | 'blocks'
  /** KpiGrid fill. */
  fill?: boolean
  /** The page's own container classes (a custom tile grid, a chart grid), kept while the area keeps its order and sizes. */
  className?: string
  /** The container styles its children by position (:last-child, nth-child): keep the area's own buttons outside it. */
  outside?: boolean
  /** The container's data-tour name. */
  tour?: string
  /** Blocks: columns of the page's grid on a wide screen; sets the defaults' widths in the editor. */
  cols?: 1 | 2 | 3 | 4
  /** The page's period, which widgets set to "follow the page" use; defaults to the URL's ?from&to (the kit's PeriodBar). */
  period?: Period | null
  compare?: Compare
  /** Editor title. */
  title?: string
  /** Opens the settings from outside, for an area that may have no card yet; it then takes no room while it has none. */
  opener?: MutableRefObject<(() => void) | null>
  children?: ReactNode
}

type El = ReactElement<Record<string, unknown>>

interface Item extends BuiltinInfo {
  el: El
  w: CardWidth
}

/** A child of the area: one card, or a SplitRow, which holds two. */
interface Child {
  id: string
  items: Item[]
  /** Puts the cards of a SplitRow back into it. */
  row?: (cards: ReactNode[]) => ReactNode
}

const isEl = (v: unknown): v is El => isValidElement<Record<string, unknown>>(v)

function itemOf(id: string, el: El, w: CardWidth): Item {
  const p = el.props
  const kpi = typeof p.label === 'string'
  // A tile wrapped in a link, or given as an object (tile={{ label, value }}): name it by that.
  const inner = kpi ? null : isEl(p.children) ? p.children.props : Object.values(p).find((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !isValidElement(v) && typeof (v as Record<string, unknown>).label === 'string')
  const label = kpi ? (p.label as string) : typeof p.title === 'string' ? (p.title as string) : typeof inner?.label === 'string' ? inner.label : ''
  return { id, el, w, kpi, titled: typeof p.title === 'string', label }
}

/** The two sides of a SplitRow, written by a client page as the component, by a server page as its two boxes. */
function sidesOf(el: El): { side: 'wide' | 'narrow'; card: El }[] | null {
  if (el.type === SplitRow) {
    const order = el.props.narrowFirst ? (['narrow', 'wide'] as const) : (['wide', 'narrow'] as const)
    const sides = order.map((side) => ({ side, card: el.props[side] }))
    return sides.every((s) => isEl(s.card)) ? (sides as { side: 'wide' | 'narrow'; card: El }[]) : null
  }
  if (el.type !== 'div' || !el.props['data-split']) return null
  const boxes = Children.toArray(el.props.children as ReactNode).filter(isEl)
  const sides = boxes.map((b, i) => ({ side: (i === 0) === (el.props['data-split'] === 'wide') ? ('wide' as const) : ('narrow' as const), card: Children.toArray(b.props.children as ReactNode)[0] }))
  return sides.length === 2 && sides.every((s) => isEl(s.card)) ? (sides as { side: 'wide' | 'narrow'; card: El }[]) : null
}

function childrenOf(children: ReactNode, w: CardWidth): Child[] {
  const out: Child[] = []
  Children.toArray(children).forEach((c, i) => {
    if (!isEl(c)) return
    // React's key: '.$name' for a keyed child, '.2' by position (counting conditionals that rendered nothing).
    const key = String(c.key ?? '').replace(/^\./, '')
    const raw = key.startsWith('$') ? key.slice(1) : `i${key || i}`
    const id = raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40)
    const sides = sidesOf(c)
    if (!sides) {
      out.push({ id, items: [itemOf(id, c, w)] })
      return
    }
    out.push({
      id,
      items: sides.map(({ side, card }) => itemOf(`${id.slice(0, 33)}_${side}`, card, side === 'wide' ? 't2' : 't1')),
      row: (cards) =>
        c.type === SplitRow
          ? cloneElement(c, Object.fromEntries(sides.map((s, n) => [s.side, cards[n]])))
          : cloneElement(c, undefined, ...Children.toArray(c.props.children as ReactNode).filter(isEl).map((box, n) => cloneElement(box, undefined, cards[n]))),
    })
  })
  return out
}

/** A saved layout on the page as it is now: a row saved as one card is its two, and a card the page got since comes last. */
export function currentWidgets(layout: AreaLayout, kids: { id: string; row?: unknown; items: { id: string }[] }[], defaults: WidgetConfig[]): WidgetConfig[] {
  const own = new Map(defaults.map((d) => [d.id, d]))
  const rows = new Map(kids.filter((k) => k.row).map((k) => [k.id, k.items]))
  const out = layout.widgets.flatMap((w) => (w.builtin && rows.has(w.builtin) ? rows.get(w.builtin)!.map((it) => own.get(it.id)!) : [w]))
  if (!layout.seen) return out
  const shown = new Set(out.map((w) => w.builtin ?? w.id))
  return [...out, ...defaults.filter((d) => !shown.has(d.id) && !layout.seen!.includes(d.id))]
}

const sameShape = (a: WidgetConfig[], b: WidgetConfig[]) => a.length === b.length && a.every((w, i) => w.id === b[i].id && w.w === b[i].w)

/** What a card without a name of its own is headed on the page. */
function headingOf(root: HTMLElement | null, id: string): string {
  const card = root?.querySelector(`[data-widget="${id}"]`)
  const text = (card?.querySelector('h2, h3, h4') ?? card?.querySelector('p'))?.textContent?.trim() ?? ''
  return text.length > 60 ? '' : text
}

export function WidgetArea({ area, kind = 'kpis', fill, className = '', outside, tour, cols = 2, period, compare, title, opener, children }: WidgetAreaProps) {
  const host = useWidgetHost()
  const state = useLayouts()
  const t = useTranslations('admin.adjust')
  const lookOf = useCardLook()
  const root = useRef<HTMLDivElement>(null)
  const cards = useRef<HTMLDivElement>(null)
  const spot = useRef<((card: HTMLElement | null) => void) | null>(null)
  /** The card whose settings are open ('': the section as a whole). */
  const [open, setOpen] = useState<string | null>(null)
  const openAt = (id: string) => {
    spot.current?.(null)
    setOpen(id)
  }
  const press = useCardPress((id) => {
    dismissHint()
    openAt(id)
  })
  useEffect(() => {
    if (!opener) return
    opener.current = () => setOpen('')
    return () => {
      opener.current = null
    }
  }, [opener])

  const kids = useMemo(() => childrenOf(children, kind === 'kpis' ? 1 : (Math.max(1, Math.round(4 / cols)) as CardWidth)), [children, kind, cols])
  const items = useMemo(() => kids.flatMap((k) => k.items), [kids])
  const { layout, from } = layoutFor(state, area)
  const sp = useSearchParams()
  const pFrom = period?.from ?? sp?.get('from')
  const pTo = period?.to ?? sp?.get('to')
  const ctx: WidgetContext = useMemo(() => ({ period: parsePeriod(pFrom, pTo), compare }), [pFrom, pTo, compare])

  const defaults: WidgetConfig[] = items.map((it) => ({ id: it.id, builtin: it.id, type: it.kpi ? 'tile' : 'number', w: it.w, h: 2 }))
  const widgets = layout ? currentWidgets(layout, kids, defaults) : defaults
  // Same cards at the same places in the same sizes: the page's own markup, each card dressed as chosen.
  const inPlace = sameShape(widgets, defaults) && (kind === 'blocks' || widgets.every((w) => w.builtin || w.type === 'tile'))

  // Cards that don't name themselves (kit/card-slot): the page's nth card is the container's nth element.
  useEffect(() => {
    const own = [...(cards.current?.children ?? [])].filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.adjustUi === undefined)
    if (!inPlace || own.length !== kids.length) return
    own.forEach((el, i) => {
      if (!kids[i].row && !el.dataset.widget && !el.querySelector('[data-widget]')) el.dataset.widget = kids[i].id
    })
  })

  const builtin = (w: WidgetConfig) => {
    const it = items.find((x) => x.id === w.builtin)
    if (!it) return null
    const p: Record<string, unknown> = {}
    if (w.title) p[it.kpi ? 'label' : 'title'] = w.title
    if (w.sub && it.kpi) p.sub = w.sub
    if (typeof it.el.type === 'string') p['data-widget'] = w.id
    return Object.keys(p).length ? cloneElement(it.el, p) : it.el
  }
  const lookFor = (w: WidgetConfig) => {
    const look = lookOf(w)
    if (host.catalog && w.builtin && w.extras?.length) look.after = <BuiltinExtras cfg={w} ctx={ctx} />
    return look
  }

  const handlers = {
    ...press,
    onPointerOver: (e: PointerEvent<HTMLElement>) => {
      const card = e.pointerType === 'mouse' && cardIn(e.currentTarget, e.target)
      if (card) spot.current?.(card)
    },
    onPointerLeave: () => spot.current?.(null),
    onFocus: (e: FocusEvent<HTMLElement>) => {
      const card = window.matchMedia?.('(hover: hover)').matches && cardIn(e.currentTarget, e.target)
      if (card) spot.current?.(card)
    },
  }
  const nameOf = (id: string) => widgets.find((w) => w.id === id)?.title || items.find((it) => it.id === id)?.label || headingOf(root.current, id) || t('pageCard')

  const save = (list: WidgetConfig[]): AreaLayout => ({ v: 1, widgets: list, seen: [...new Set([...(layout?.seen ?? []), ...items.map((it) => it.id)])] })
  const editor = open !== null && (
    <WidgetEditor
      open
      start={open || undefined}
      onClose={() => setOpen(null)}
      title={title ?? t('section')}
      kind={kind}
      widgets={widgets}
      builtins={items.map((it) => (it.label ? it : { ...it, label: headingOf(root.current, it.id) }))}
      onSave={(list) => saveMyLayout(area, save(list), host)}
      onReset={from === 'mine' ? () => resetMyLayout(area, host) : undefined}
      onPublish={state.canPublish ? (list) => publishLayout(area, save(list), host) : undefined}
      onUnpublish={state.canPublish && state.store[area] ? () => publishLayout(area, null, host) : undefined}
    />
  )
  const empty = !widgets.some((w) => !w.builtin || items.some((it) => it.id === w.builtin))
  if (empty && opener) return <>{editor}</>
  if (empty && layout) {
    return (
      <div className="relative">
        <button type="button" onClick={() => setOpen('')} className="w-full rounded-xl border border-dashed border-border-default px-3 py-2 text-xs text-foreground-muted hover:text-foreground print:hidden">
          {t('allHidden')}
        </button>
        {editor}
      </div>
    )
  }

  const ui = (
    <>
      <AdjustButton spot={spot} root={root} nameOf={nameOf} onOpen={openAt} />
      <button
        type="button"
        data-adjust-ui=""
        onClick={() => setOpen('')}
        className="sr-only !m-0 rounded-lg border border-border-default bg-surface-elevated px-3 py-1.5 text-xs font-medium text-foreground shadow-sm focus:not-sr-only focus:absolute focus:-top-3 focus:end-0 focus:z-10 print:hidden"
      >
        {t('customize')}
      </button>
      <HoldHint />
      {editor}
    </>
  )
  const attrs = { 'data-widget-area': area, ...handlers }

  if (!inPlace) {
    return (
      <WidgetGrid kind={kind} widgets={widgets} builtin={builtin} lookFor={lookFor} ctx={ctx} fill={fill} root={attrs} rootRef={root}>
        {ui}
      </WidgetGrid>
    )
  }

  const card = (it: Item) => {
    const w = widgets.find((x) => x.id === it.id)!
    return <WidgetCell key={it.id} cfg={w} ctx={ctx} builtin={builtin} look={layout ? lookFor(w) : undefined} />
  }
  const page = kids.map((k) => (k.row ? k.row(k.items.map(card)) : card(k.items[0])))
  if (kind === 'kpis' && !className) {
    return (
      <div ref={root} {...attrs} className={`kpi-grid relative ${fill ? 'kpi-fill' : ''}`}>
        <div ref={cards}>{page}</div>
        {ui}
      </div>
    )
  }
  if (outside) {
    return (
      <div ref={root} {...attrs} className="relative">
        <div ref={cards} className={className || undefined} data-tour={tour}>{page}</div>
        {ui}
      </div>
    )
  }
  return (
    <div
      ref={(el) => {
        ;(root as MutableRefObject<HTMLDivElement | null>).current = el
        ;(cards as MutableRefObject<HTMLDivElement | null>).current = el
      }}
      {...attrs}
      className={`relative ${className}`}
      data-tour={tour}
    >
      {page}
      {ui}
    </div>
  )
}

/** The round button at the corner of the card under the mouse. Its place is its own state: moving the mouse redraws no card. */
function AdjustButton({ spot, root, nameOf, onOpen }: { spot: MutableRefObject<((card: HTMLElement | null) => void) | null>; root: RefObject<HTMLElement>; nameOf: (id: string) => string; onOpen: (id: string) => void }) {
  const t = useTranslations('admin.adjust')
  const [at, setAt] = useState<{ id: string; top: number; end: number } | null>(null)
  useEffect(() => {
    spot.current = (card) => {
      const box = root.current
      if (!card || !box) return setAt(null)
      const a = box.getBoundingClientRect()
      const c = card.getBoundingClientRect()
      const end = getComputedStyle(box).direction === 'rtl' ? c.left - a.left : a.right - c.right
      const next = { id: card.dataset.widget!, top: Math.round(c.top - a.top) - 10, end: Math.round(end) - 10 }
      setAt((was) => (was && was.id === next.id && was.top === next.top && was.end === next.end ? was : next))
    }
    return () => {
      spot.current = null
    }
  }, [spot, root])
  if (!at) return null
  const label = t('adjust', { name: nameOf(at.id) })
  return (
    <button
      type="button"
      data-adjust-ui=""
      tabIndex={-1}
      onClick={() => onOpen(at.id)}
      aria-label={label}
      title={label}
      style={{ top: at.top, insetInlineEnd: at.end }}
      className="absolute z-10 !m-0 inline-flex h-7 w-7 items-center justify-center rounded-full border border-border-default bg-surface-elevated text-foreground-muted shadow-sm hover:text-foreground print:hidden"
    >
      <SlidersHorizontal className="h-3.5 w-3.5" />
    </button>
  )
}

// ── "Press and hold a card": said once, under the first cards a phone shows ──

const HINT_KEY = 'jeffi.adjust-hint.v1'
let hintOwner: object | null = null
const hintSubs = new Set<() => void>()

function dismissHint() {
  try {
    localStorage.setItem(HINT_KEY, '1')
  } catch {}
  hintSubs.forEach((f) => f())
}

function HoldHint() {
  const t = useTranslations('admin.adjust')
  const [on, setOn] = useState(false)
  useEffect(() => {
    const me = {}
    let seen = true
    try {
      seen = !!localStorage.getItem(HINT_KEY)
    } catch {}
    if (seen || hintOwner || !window.matchMedia?.('(pointer: coarse)').matches) return
    hintOwner = me
    setOn(true)
    const off = () => setOn(false)
    hintSubs.add(off)
    return () => {
      hintSubs.delete(off)
      if (hintOwner === me) hintOwner = null
    }
  }, [])
  if (!on) return null
  return (
    <p data-adjust-ui="" className="col-span-full mt-3 flex basis-full items-center justify-between gap-3 rounded-xl bg-surface-secondary px-3 py-1 text-xs text-foreground-secondary print:hidden">
      {t('holdHint')}
      <button type="button" onClick={dismissHint} aria-label={t('close')} className="-me-2 inline-flex h-11 w-11 shrink-0 items-center justify-center text-foreground-muted">
        <X className="h-4 w-4" />
      </button>
    </p>
  )
}
