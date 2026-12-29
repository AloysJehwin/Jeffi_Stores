'use client'

import { Children, Fragment, Suspense, cloneElement, isValidElement, lazy, useContext, useEffect, useMemo, useRef, useState, type MutableRefObject, type ReactElement, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { SplitRow } from '@/components/admin/kit/split-row'
import { isCardLink } from '@/lib/dashboards/layout'
import type { AreaLayout, CardWidth, Compare, FilterSpec, WidgetConfig } from '@/lib/dashboards/types'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { istToday, parsePeriod, type Period } from '@/lib/overview/period'
import { pageCard, type BuiltinInfo } from './adjust/edit'
import { useAdjustable } from './Adjustable'
import { useBoardActions, useBoards } from './boards'
import { BoardRow } from './BoardRow'
import { BuiltinExtras } from './CardParts'
import { useCardLook } from './card-look'
import type { WidgetContext } from './query'
import { QuietAreas } from './quiet'
import { WidgetCell, WidgetGrid } from './WidgetGrid'
import { layoutFor, publishLayout, resetMyLayout, saveMyLayout, useLayouts, useWidgetHost } from './stores'

// A part of a page whose cards can be adjusted one by one: a KPI row or a run of charts. Until someone changes one, it
// renders its children exactly as the page wrote them. Each child is a page default card, named by its React key (or its
// place), so an area's children keep their keys and their order.

// Only opened by those who change a card: no page carries it.
const AdjustDialog = lazy(() => import('./adjust/AdjustDialog').then((m) => ({ default: m.AdjustDialog })))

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
  /** The page's filters in use, as the catalog's fields: a changed card follows those its data has. */
  filters?: FilterSpec[]
  /** The page's filters in use that a changed card can't follow, by their names on the page: the card says so. */
  unfiltered?: string[]
  /** Opens the settings from outside, for an area that may have no card yet; it then takes no room while it has none. */
  opener?: MutableRefObject<(() => void) | null>
  children?: ReactNode
}

type El = ReactElement<Record<string, unknown>>

interface Item extends BuiltinInfo {
  el: El
}

/** A child of the area: one card, or a SplitRow or a group (a fragment), which hold several. */
interface Child {
  id: string
  items: Item[]
  /** Puts the cards of a SplitRow or a group back into it. */
  row?: (cards: ReactNode[]) => ReactNode
  /** A group has no box of its own: its cards are the container's elements. */
  group?: boolean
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

/** A child's name, by React's key: '.$name' for a keyed child, '.2' by position (counting conditionals that rendered nothing). */
function idOf(c: El, i: number, place = 'i'): string {
  const key = String(c.key ?? '').replace(/^\./, '')
  const raw = key.startsWith('$') ? key.slice(1) : `${place}${key || i}`
  return raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40)
}

function childrenOf(children: ReactNode, w: CardWidth): Child[] {
  const out: Child[] = []
  Children.toArray(children).forEach((c, i) => {
    if (!isEl(c)) return
    const id = idOf(c, i)
    const group = c.type === Fragment ? Children.toArray(c.props.children as ReactNode).filter(isEl) : []
    if (group.length > 1) {
      out.push({ id, group: true, items: group.map((g, n) => itemOf(idOf(g, n, `${id}_`), g, w)), row: (cards) => <Fragment key={id}>{cards}</Fragment> })
      return
    }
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

/** The name a card had while its page keyed it by its label. */
const labelId = (label: string) => label.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40)

/** A saved layout on the page as it is now: a row or group saved as one card is its own cards, a card saved under its
 * label before the page gave it a key of its own is still that card, and a card the page got since comes last. */
export function currentWidgets(layout: AreaLayout, kids: { id: string; row?: unknown; items: { id: string; label?: string }[] }[], defaults: WidgetConfig[]): WidgetConfig[] {
  const own = new Map(defaults.map((d) => [d.id, d]))
  const rows = new Map(kids.filter((k) => k.row).map((k) => [k.id, k.items]))
  const items = kids.flatMap((k) => k.items)
  const ids = new Set([...items.map((it) => it.id), ...rows.keys()])
  const used = new Set(layout.widgets.map((w) => w.builtin))
  const byLabel = new Map<string, string | null>()
  for (const it of items) if (it.label) byLabel.set(labelId(it.label), byLabel.has(labelId(it.label)) ? null : it.id)
  const renamed = (id: string) => {
    const to = ids.has(id) ? null : byLabel.get(id)
    return to && !used.has(to) ? to : id
  }
  const saved = layout.widgets.map((w) => (w.builtin && renamed(w.builtin) !== w.builtin ? { ...w, builtin: renamed(w.builtin) } : w))
  const out = saved.flatMap((w) => (w.builtin && rows.has(w.builtin) ? rows.get(w.builtin)!.map((it) => own.get(it.id)!) : [w]))
  if (!layout.seen) return out
  const seen = new Set(layout.seen.map(renamed))
  const shown = new Set(out.map((w) => w.builtin ?? w.id))
  return [...out, ...defaults.filter((d) => !shown.has(d.id) && !seen.has(d.id))]
}

/** What an area's cards take from their page: its dates (none when it has none: a card says what it shows instead), its
 * comparison and its filters. */
export function pageContext(from: string | null | undefined, to: string | null | undefined, today: string, compare?: Compare, filters: FilterSpec[] = [], unfiltered: string[] = []): WidgetContext {
  return { period: from || to ? parsePeriod(from, to, today) : null, compare, ...(filters.length && { filters }), ...(unfiltered.length && { unfiltered }) }
}

const sameShape = (a: WidgetConfig[], b: WidgetConfig[]) => a.length === b.length && a.every((w, i) => w.id === b[i].id && w.w === b[i].w)

/** What a card without a name of its own is headed on the page. */
function headingOf(root: HTMLElement | null, id: string): string {
  const card = root?.querySelector(`[data-widget="${id}"]`)
  const text = (card?.querySelector('h2, h3, h4') ?? card?.querySelector('p'))?.textContent?.trim() ?? ''
  return text.length > 60 ? '' : text
}

export function WidgetArea({ area, kind = 'kpis', fill, className = '', outside, tour, cols = 2, period, compare, filters, unfiltered, opener, children }: WidgetAreaProps) {
  const host = useWidgetHost()
  const state = useLayouts()
  const t = useTranslations('admin.adjust')
  const lookOf = useCardLook()
  const root = useRef<HTMLDivElement>(null)
  const cards = useRef<HTMLDivElement>(null)
  const quiet = useContext(QuietAreas)
  /** The card whose settings are open ('': the section as a whole). */
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => {
    if (!opener) return
    opener.current = () => setOpen('')
    return () => {
      opener.current = null
    }
  }, [opener])

  const kids = useMemo(() => childrenOf(children, kind === 'kpis' ? 1 : (Math.max(1, Math.round(4 / cols)) as CardWidth)), [children, kind, cols])
  const items = useMemo(() => kids.flatMap((k) => k.items), [kids])
  const boards = useBoards(area)
  const boardAct = useBoardActions()
  // A board chosen for this section stands in for this person's cards and the store's.
  const board = boards.active
  const own = layoutFor(state, area)
  const layout = board ? board.layout : own.layout
  const from = board ? null : own.from
  const sp = useSearchParams()
  const pFrom = period?.from ?? sp?.get('from')
  const pTo = period?.to ?? sp?.get('to')
  const today = istToday(new Date(), useStoreConfig().region?.timeZone)
  const seen = JSON.stringify([filters ?? [], unfiltered ?? []])
  const ctx = useMemo(() => pageContext(pFrom, pTo, today, compare, ...(JSON.parse(seen) as [FilterSpec[], string[]])), [pFrom, pTo, today, compare, seen])

  const defaults = items.map(pageCard)
  const widgets = layout ? currentWidgets(layout, kids, defaults) : defaults
  // Same cards at the same places in the same sizes: the page's own markup, each card dressed as chosen.
  const inPlace = sameShape(widgets, defaults) && (kind === 'blocks' || widgets.every((w) => w.builtin || w.type === 'tile'))

  // Cards that don't name themselves (kit/card-slot): the page's nth card is the container's nth element.
  useEffect(() => {
    const own = [...(cards.current?.children ?? [])].filter((el): el is HTMLElement => el instanceof HTMLElement && el.dataset.adjustUi === undefined)
    const names = kids.flatMap((k) => (k.group ? k.items.map((it) => it.id) : [k.row ? '' : k.id]))
    if (!inPlace || own.length !== names.length) return
    own.forEach((el, i) => {
      if (names[i] && !el.dataset.widget && !el.querySelector('[data-widget]')) el.dataset.widget = names[i]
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
    const look = lookOf(w, ctx)
    if (host.catalog && w.builtin && w.extras?.length) look.after = <BuiltinExtras cfg={w} ctx={ctx} />
    return look
  }

  const nameOf = (id: string) => widgets.find((w) => w.id === id)?.title || items.find((it) => it.id === id)?.label || headingOf(root.current, id) || t('pageCard')

  const adjust = useAdjustable({ root, nameOf, onOpen: setOpen })

  // The page a layout is on, so a message about one of its cards can lead back to it.
  const path = typeof window === 'undefined' || !isCardLink(window.location.pathname) ? undefined : window.location.pathname
  const save = (list: WidgetConfig[]): AreaLayout => ({ v: 1, widgets: list, seen: [...new Set([...(layout?.seen ?? []), ...items.map((it) => it.id)])], ...(path && { page: path }) })
  const saveTo = (list: WidgetConfig[], since?: string) => {
    if (!board) return saveMyLayout(area, save(list), host)
    // Someone else's board that this person may only read: the change becomes a board of their own.
    return board.canEdit ? boardAct.save(board.id, save(list), since) : boardAct.create(area, { name: t('cardKit.boards.copyName', { name: board.name }).slice(0, 80), kind, layout: save(list) })
  }
  const editor = open !== null && (
    <Suspense fallback={null}>
      <AdjustDialog
        onClose={() => setOpen(null)}
        area={area}
        kind={kind}
        widgets={widgets}
        start={open || undefined}
        builtins={items.map((it) => (it.label ? it : { ...it, label: headingOf(root.current, it.id) }))}
        builtin={builtin}
        lookFor={lookFor}
        ctx={ctx}
        onPage={(id) => (id ? (root.current?.querySelector<HTMLElement>(`[data-widget="${id}"]`) ?? null) : root.current)}
        onSave={saveTo}
        version={board?.canEdit ? board.updatedAt : undefined}
        onSaveAs={boards.on ? (name, list) => boardAct.create(area, { name, kind, layout: save(list) }) : undefined}
        onReset={from === 'mine' ? () => resetMyLayout(area, host) : undefined}
        onPublish={state.canPublish ? (list) => publishLayout(area, save(list), host) : undefined}
        onUnpublish={state.canPublish && state.store[area] ? () => publishLayout(area, null, host) : undefined}
      />
    </Suspense>
  )
  const empty = !widgets.some((w) => !w.builtin || items.some((it) => it.id === w.builtin))
  const row = boards.on && boards.list.length > 0 && !quiet ? <BoardRow boards={boards} onChoose={(id) => boardAct.choose(area, id)} /> : null
  // With boards the switcher stays, so an empty one can be left again.
  if (empty && !row && (opener || quiet)) return <>{!quiet && editor}</>
  if (empty && (layout || row)) {
    return (
      <div className="relative">
        {row}
        {layout && (
          <button type="button" onClick={() => setOpen('')} className="w-full rounded-xl border border-dashed border-border-default px-3 py-2 max-md:min-h-control text-xs text-foreground-muted hover:text-foreground print:hidden">
            {t('allHidden')}
          </button>
        )}
        {editor}
      </div>
    )
  }

  // In the settings pop-up's own pictures an area is only its cards.
  const ui = quiet ? null : (
    <>
      {adjust.ui}
      {editor}
    </>
  )
  const lead = quiet ? null : (
    <>
      {row}
      {adjust.hint}
    </>
  )
  const attrs = quiet ? {} : { 'data-widget-area': area, ...adjust.handlers }

  if (!inPlace) {
    return (
      <WidgetGrid kind={kind} widgets={widgets} builtin={builtin} lookFor={lookFor} ctx={ctx} fill={fill} root={attrs} rootRef={root} lead={lead}>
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
        {lead}
        <div ref={cards}>{page}</div>
        {ui}
      </div>
    )
  }
  if (outside) {
    return (
      <div ref={root} {...attrs} className="relative">
        {lead}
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
      {lead}
      {page}
      {ui}
    </div>
  )
}
