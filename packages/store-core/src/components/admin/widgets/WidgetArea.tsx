'use client'

import { Children, cloneElement, isValidElement, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { SlidersHorizontal } from 'lucide-react'
import type { Compare, WidgetConfig } from '@/lib/dashboards/types'
import { parsePeriod, type Period } from '@/lib/overview/period'
import type { WidgetContext } from './CatalogWidget'
import { WidgetEditor } from './WidgetEditor'
import type { BuiltinInfo } from './WidgetForm'
import { WidgetGrid } from './WidgetGrid'
import { layoutFor, publishLayout, resetMyLayout, saveMyLayout, useLayouts, useWidgetText } from './stores'

// A customisable part of a page: a KPI row or a run of charts. Until someone customises it, it renders
// its children exactly as the page wrote them; each child is a page default widget (keyed by its React key).

export interface WidgetAreaProps {
  /** Stable name of this part: 'orders.overview.kpis'. */
  area: string
  /** 'kpis': the children are KPI cards (a KpiGrid unless className is given); 'blocks': charts, tables or sections. */
  kind?: 'kpis' | 'blocks'
  /** KpiGrid fill. */
  fill?: boolean
  /** The page's own container classes (a custom tile grid, a chart grid), kept while the area shows its defaults. */
  className?: string
  /** The container styles its children by position (:last-child, nth-child): keep the button outside it. */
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
  children: ReactNode
}

interface Item extends BuiltinInfo {
  el: ReactElement<Record<string, unknown>>
}

function itemsOf(children: ReactNode): Item[] {
  const out: Item[] = []
  Children.toArray(children).forEach((c, i) => {
    if (!isValidElement<Record<string, unknown>>(c)) return
    // React's key: '.$name' for a keyed child, '.2' by position (counting conditionals that rendered nothing).
    const key = String(c.key ?? '').replace(/^\./, '')
    const raw = key.startsWith('$') ? key.slice(1) : `i${key || i}`
    const id = raw.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40)
    const p = c.props
    const kpi = typeof p.label === 'string'
    // A tile wrapped in a link, or given as an object (tile={{ label, value }}): name it by that.
    const inner = kpi ? null : isValidElement<Record<string, unknown>>(p.children) ? p.children.props : Object.values(p).find((v): v is Record<string, unknown> => !!v && typeof v === 'object' && !isValidElement(v) && typeof (v as Record<string, unknown>).label === 'string')
    const label = kpi ? (p.label as string) : typeof p.title === 'string' ? (p.title as string) : typeof inner?.label === 'string' ? inner.label : ''
    out.push({ id, el: c, kpi, titled: typeof p.title === 'string', label })
  })
  return out
}

export function WidgetArea({ area, kind = 'kpis', fill, className = '', outside, tour, cols = 2, period, compare, title, children }: WidgetAreaProps) {
  const state = useLayouts()
  const { t } = useWidgetText()
  const [open, setOpen] = useState(false)
  const items = itemsOf(children)
  const { layout, from } = layoutFor(state, area)
  const sp = useSearchParams()
  const pFrom = period?.from ?? sp?.get('from')
  const pTo = period?.to ?? sp?.get('to')
  const ctx: WidgetContext = useMemo(() => ({ period: parsePeriod(pFrom, pTo), compare }), [pFrom, pTo, compare])

  const defaults: WidgetConfig[] = items.map((it) => ({ id: it.id, builtin: it.id, type: it.kpi ? 'tile' : 'number', w: kind === 'kpis' ? 1 : (Math.max(1, Math.round(4 / cols)) as WidgetConfig['w']), h: 2 }))
  const builtin = (w: WidgetConfig) => {
    const it = items.find((x) => x.id === w.builtin)
    if (!it) return null
    const p: Record<string, unknown> = {}
    if (w.title) p[it.kpi ? 'label' : 'title'] = w.title
    if (w.sub && it.kpi) p.sub = w.sub
    return Object.keys(p).length ? cloneElement(it.el, p) : it.el
  }

  const button = (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label={t('customize')}
      title={t('customize')}
      className="absolute -top-2.5 -right-2.5 z-10 !m-0 inline-flex h-7 w-7 items-center justify-center rounded-full border border-border-default bg-surface-elevated text-foreground-muted shadow-sm transition-opacity hover:text-foreground opacity-0 group-hover/wa:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 print:hidden"
    >
      <SlidersHorizontal className="h-3.5 w-3.5" />
    </button>
  )
  const editor = open && (
    <WidgetEditor
      open
      onClose={() => setOpen(false)}
      title={title ?? t('customizeArea')}
      kind={kind}
      widgets={layout?.widgets ?? defaults}
      builtins={items}
      onSave={(widgets) => saveMyLayout(area, { v: 1, widgets })}
      onReset={from === 'mine' ? () => resetMyLayout(area) : undefined}
      onPublish={state.canPublish ? (widgets) => publishLayout(area, { v: 1, widgets }) : undefined}
      onUnpublish={state.canPublish && state.store[area] ? () => publishLayout(area, null) : undefined}
    />
  )

  if (!layout) {
    if (kind === 'kpis' && !className) {
      return (
        <div className={`kpi-grid relative group/wa ${fill ? 'kpi-fill' : ''}`}>
          <div>{children}</div>
          {button}
          {editor}
        </div>
      )
    }
    if (outside) {
      return (
        <div className="relative group/wa">
          <div className={className || undefined} data-tour={tour}>{children}</div>
          {button}
          {editor}
        </div>
      )
    }
    return (
      <div className={`relative group/wa ${className}`} data-tour={tour}>
        {children}
        {button}
        {editor}
      </div>
    )
  }
  return (
    <WidgetGrid kind={kind} widgets={layout.widgets} builtin={builtin} ctx={ctx} fill={fill} className="group/wa">
      {button}
      {editor}
    </WidgetGrid>
  )
}
