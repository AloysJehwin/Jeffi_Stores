'use client'

import { Fragment, type ReactNode } from 'react'
import type { WidgetConfig } from '@/lib/dashboards/types'
import { CatalogWidget, type WidgetContext } from './CatalogWidget'

// A customised layout: tiles in the kit's KPI grid, everything else in rows that refill as widths change.

const BASIS = {
  1: 'basis-full sm:basis-[calc(50%-0.5rem)] xl:basis-[calc(25%-0.75rem)]',
  2: 'basis-full xl:basis-[calc(50%-0.5rem)]',
  3: 'basis-full xl:basis-[calc(75%-0.25rem)]',
  4: 'basis-full',
} as const
const TILE_BASIS = 'basis-[calc(50%-0.5rem)] xl:basis-[calc(25%-0.75rem)]'

export interface GridProps {
  kind: 'kpis' | 'blocks'
  widgets: WidgetConfig[]
  /** Renders a page default (builtin) widget; null when the page no longer has it. */
  builtin: (cfg: WidgetConfig) => ReactNode | null
  ctx: WidgetContext
  fill?: boolean
  className?: string
  children?: ReactNode
}

export function WidgetGrid({ kind, widgets, builtin, ctx, fill, className = '', children }: GridProps) {
  const cell = (w: WidgetConfig) => (w.builtin ? builtin(w) : <CatalogWidget cfg={w} ctx={ctx} />)
  const blocks = (list: WidgetConfig[]) =>
    list.map((w) => {
      const node = cell(w)
      if (!node) return null
      return (
        <div key={w.id} className={`grow min-w-0 ${w.type === 'tile' && w.w === 1 ? TILE_BASIS : BASIS[w.w]}`}>
          {node}
        </div>
      )
    })
  if (kind === 'kpis') {
    // Tiles stay in the KPI grid; charts and tables added to a KPI row go in a row under it.
    const rest = widgets.filter((w) => !w.builtin && w.type !== 'tile')
    const grid = (
      <div className={`kpi-grid relative ${fill ? 'kpi-fill' : ''} ${rest.length ? '' : className}`}>
        <div>
          {widgets
            .filter((w) => w.builtin || w.type === 'tile')
            .map((w) => {
              const node = cell(w)
              return node ? <Fragment key={w.id}>{node}</Fragment> : null
            })}
        </div>
        {children}
      </div>
    )
    if (!rest.length) return grid
    return (
      <div className={`space-y-4 ${className}`}>
        {grid}
        <div className="flex flex-wrap gap-4">{blocks(rest)}</div>
      </div>
    )
  }
  return (
    <div className={`relative flex flex-wrap gap-4 ${className}`}>
      {blocks(widgets)}
      {children}
    </div>
  )
}
