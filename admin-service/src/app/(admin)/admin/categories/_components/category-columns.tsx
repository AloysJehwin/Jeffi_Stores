'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { useCardDetails, useLackingDetails, type CardDetail } from '@/components/admin/kit/card-details'
import { useListColumnsState } from '@/components/admin/kit/own-columns'

// The tree's columns between the category (with its drag handle) and its actions, as the list's column menu sets
// them: shown, hidden, in order, plus the list's extra columns. Rows, dragging and the policy row stay as they are.

interface ColumnCategory {
  id: string
  slug: string
  display_order: number
  is_active: boolean
}

// What a phone card shows by itself; the other chosen columns go under it as lines.
const ON_CARD: ReadonlySet<string> = new Set(['slug', 'order', 'status'])
const th = 'px-4 py-2.5 text-xs font-medium text-foreground-muted'
const idOf = (c: ColumnCategory) => c.id

export function useCategoryColumns<T extends ColumnCategory>(rows: T[]) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const details = useMemo(
    (): CardDetail<T>[] => [
      { key: 'slug', label: t('categories.labels.slug'), render: c => c.slug },
      { key: 'order', label: t('categories.labels.order'), render: c => String(c.display_order) },
      { key: 'status', label: t('categories.labels.status'), render: c => (c.is_active ? tc('status.active') : tc('status.inactive')) },
    ],
    [t, tc]
  )
  const cols = useCardDetails({ list: 'categories', details, rows, id: idOf })
  // Once the person chose the columns, the slug shows at every width.
  const picked = !!useListColumnsState()?.choices.categories?.length
  const lacking = useLackingDetails('categories', cols, ON_CARD)
  const shown = useMemo(() => new Set(cols.map(c => c.key)), [cols])
  const head = (c: CardDetail<T>) => {
    if (c.key === 'slug') return `${picked ? '' : 'hidden lg:table-cell '}${th} text-start`
    if (c.key === 'order') return `${th} text-end`
    if (c.key === 'status') return `${th} text-start`
    return `${th} whitespace-nowrap ${c.num ? 'text-end' : 'text-start'}`
  }
  return { cols, picked, lacking, shown, head }
}
