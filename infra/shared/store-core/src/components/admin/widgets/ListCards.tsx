'use client'

import type { MutableRefObject } from 'react'
import { useTranslations } from 'next-intl'
import { LayoutDashboard } from 'lucide-react'
import type { Compare, FilterSpec } from '@/lib/dashboards/types'
import type { Period } from '@/lib/overview/period'
import { useBoards } from './boards'
import { WidgetArea } from './WidgetArea'
import { layoutFor, useLayouts } from './stores'

// KPI cards of the shop's choice above a list: an area with no cards of the page's own. Until one is added, or a board
// made for it, it is hidden, so it takes no room nor a gap of the list's spacing; a button among the list's tools opens
// its settings. The list's dates and filters go to the cards (WidgetArea).

export type ListCardsOpener = MutableRefObject<(() => void) | null>

interface ListCardsProps {
  area: string
  opener: ListCardsOpener
  period?: Period | null
  compare?: Compare
  filters?: FilterSpec[]
  unfiltered?: string[]
  /** Spaces the cards from the list once there are some. */
  className?: string
}

export function ListCards({ area, opener, className = 'pb-2', ...page }: ListCardsProps) {
  const { layout } = layoutFor(useLayouts(), area)
  const boards = useBoards(area)
  const shown = boards.active ? boards.active.layout : layout
  return (
    <div hidden={!shown?.widgets.length && !(boards.on && boards.list.length)} className={className}>
      <WidgetArea area={area} kind="kpis" opener={opener} {...page} />
    </div>
  )
}

/** Among the list's tools: opens the settings of its KPI cards. On phones it is a row of the tools' "…" menu. */
export function AddListCards({ opener }: { opener: ListCardsOpener }) {
  const t = useTranslations('admin.adjust')
  return (
    <button
      type="button"
      data-fold-always=""
      onClick={() => opener.current?.()}
      aria-label={t('addCards')}
      title={t('addCards')}
      aria-haspopup="dialog"
      className="control-md control-icon shrink-0 border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground"
    >
      <LayoutDashboard className="h-4 w-4" />
    </button>
  )
}
