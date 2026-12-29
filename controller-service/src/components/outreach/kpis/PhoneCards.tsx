'use client'

import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { StackedCard, type CardCol } from '@/components/admin/kit/stacked-card'

/** A KPI table's rows on a phone: a card each, three or four facts, a page at a time (the table would scroll sideways). */
export default function PhoneCards<T>({ rows, cols, rowKey }: { rows: T[]; cols: CardCol<T>[]; rowKey: (r: T) => string }) {
  const { shown, pager } = usePagedRows(rows, undefined, rows.length)
  return (
    <div className="space-y-2 px-3 pb-3">
      {shown.map(r => (
        <StackedCard key={rowKey(r)} r={r} cols={cols} />
      ))}
      <Pager control={pager} />
    </div>
  )
}
