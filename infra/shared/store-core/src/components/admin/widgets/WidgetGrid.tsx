'use client'

import { type HTMLAttributes, type ReactNode, type Ref } from 'react'
import { CardSlotContext, type CardLook } from '@/components/admin/kit/card-slot'
import type { CardWidth, WidgetConfig } from '@/lib/dashboards/types'
import { CardBoundary } from './CardBoundary'
import { useCardLook } from './card-look'
import { CatalogWidget } from './CatalogWidget'
import type { WidgetContext } from './query'

// A customised layout: tiles in the kit's KPI grid, everything else in rows that refill as widths change.

const BASIS: Record<CardWidth, string> = {
  1: 'basis-full sm:basis-[calc(50%-0.5rem)] xl:basis-[calc(25%-0.75rem)]',
  2: 'basis-full xl:basis-[calc(50%-0.5rem)]',
  3: 'basis-full xl:basis-[calc(75%-0.25rem)]',
  4: 'basis-full',
  // The two sides of a SplitRow.
  t1: 'basis-full lg:basis-[calc(33.333%-0.667rem)]',
  t2: 'basis-full lg:basis-[calc(66.667%-0.334rem)]',
}
const TILE_BASIS = 'basis-[calc(50%-0.5rem)] xl:basis-[calc(25%-0.75rem)]'

/** One card: a page default or a catalog widget, told who it is and how to look (kit/card-slot). */
export function WidgetCell({ cfg, ctx, builtin, look }: { cfg: WidgetConfig; ctx: WidgetContext; builtin: GridProps['builtin']; look?: CardLook }) {
  const node = cfg.builtin ? builtin(cfg) : <CatalogWidget cfg={cfg} ctx={ctx} />
  return node ? (
    <CardSlotContext.Provider value={{ id: cfg.id, look }}>
      <CardBoundary id={cfg.id} version={JSON.stringify(cfg)} title={cfg.title}>
        {node}
      </CardBoundary>
    </CardSlotContext.Provider>
  ) : null
}

export interface GridProps {
  kind: 'kpis' | 'blocks'
  widgets: WidgetConfig[]
  /** Renders a page default (builtin) widget; null when the page no longer has it. */
  builtin: (cfg: WidgetConfig) => ReactNode | null
  /** The chosen look of a card; without it, what its settings say. */
  lookFor?: (cfg: WidgetConfig) => CardLook
  ctx: WidgetContext
  fill?: boolean
  className?: string
  /** On the outermost element: the area's name and its press handlers. */
  root?: HTMLAttributes<HTMLElement> & { 'data-widget-area'?: string }
  rootRef?: Ref<HTMLDivElement>
  /** Before the cards; `children` come after them. */
  lead?: ReactNode
  children?: ReactNode
}

export function WidgetGrid({ kind, widgets, builtin, lookFor, ctx, fill, className = '', root, rootRef, lead, children }: GridProps) {
  const own = useCardLook()
  const cell = (w: WidgetConfig) => <WidgetCell key={w.id} cfg={w} ctx={ctx} builtin={builtin} look={lookFor ? lookFor(w) : own(w, ctx)} />
  const shown = widgets.filter((w) => !w.builtin || builtin(w))
  const blocks = (list: WidgetConfig[]) =>
    list.map((w) => (
      <div key={w.id} className={`flex grow min-w-0 flex-col [&>*]:grow ${w.type === 'tile' && w.w === 1 ? TILE_BASIS : BASIS[w.w]}`}>
        {cell(w)}
      </div>
    ))
  if (kind === 'kpis') {
    // Tiles stay in the KPI grid; charts and tables added to a KPI row go in a row under it.
    const tiles = shown.filter((w) => w.builtin || w.type === 'tile')
    const rest = shown.filter((w) => !w.builtin && w.type !== 'tile')
    if (!rest.length) {
      return (
        <div ref={rootRef} {...root} className={`kpi-grid relative ${fill ? 'kpi-fill' : ''} ${className}`}>
          {lead}
          <div>{tiles.map(cell)}</div>
          {children}
        </div>
      )
    }
    return (
      <div ref={rootRef} {...root} className={`relative space-y-4 ${className}`}>
        {lead}
        {tiles.length > 0 && (
          <div className={`kpi-grid ${fill ? 'kpi-fill' : ''}`}>
            <div>{tiles.map(cell)}</div>
          </div>
        )}
        <div className="flex flex-wrap gap-4">{blocks(rest)}</div>
        {children}
      </div>
    )
  }
  return (
    <div ref={rootRef} {...root} className={`relative flex flex-wrap gap-4 ${className}`}>
      {lead}
      {blocks(shown)}
      {children}
    </div>
  )
}
