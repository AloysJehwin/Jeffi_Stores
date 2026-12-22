'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { FilePen } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { timeAgo } from '@/lib/client/draft-lock-client'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'

interface PoDraft {
  id: string
  supplier_name: string | null
  line_count: number
  updated_at: string
}

/** New purchase orders this admin started and hasn't created yet, for the Drafts tab. */
export default function PurchaseOrderDrafts() {
  const t = useTranslations('admin.commerce')
  const canWrite = useCanWrite('inventory')
  const [drafts, setDrafts] = useState<PoDraft[] | null>(null)
  const paged = usePagedRows(drafts ?? [])
  const [liveTick, setLiveTick] = useState(0)
  useLiveRefresh(() => setLiveTick(n => n + 1))

  useEffect(() => {
    const quiet = liveTick > 0
    fetch('/api/admin/inventory/po/draft', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : quiet ? null : { drafts: [] }))
      .then(j => j && setDrafts(j.drafts || []))
      .catch(() => !quiet && setDrafts([]))
  }, [liveTick])

  if (!canWrite || !drafts?.length) return null
  return (
    <section className="overflow-hidden rounded-xl border border-amber-500/40 bg-amber-500/5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 px-4 py-3">
        <div className="flex items-center gap-2">
          <FilePen className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="text-sm font-semibold text-foreground">{t('purchaseOrders.drafts.heading')}</span>
        </div>
        <p className="text-xs text-foreground-muted">{t('purchaseOrders.drafts.resumeHint')}</p>
      </div>
      <ul className="divide-y divide-amber-500/20">
        {paged.shown.map(d => (
          <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground" title={d.supplier_name || undefined}>{d.supplier_name || t('purchaseOrders.drafts.noSupplier')}</p>
              <p className="text-xs text-foreground-muted">
                {t('purchaseOrders.drafts.lines', { count: Number(d.line_count), when: timeAgo(d.updated_at) })}
              </p>
            </div>
            <Link
              href={ap(`/admin/purchase-orders/new?draftId=${d.id}`)}
              className="control-sm relative hit-44 inline-flex shrink-0 items-center border border-accent-500/40 bg-accent-500/10 text-xs font-semibold text-accent-500 hover:bg-accent-500/20"
            >
              {t('purchaseOrders.drafts.resume')}
            </Link>
          </li>
        ))}
      </ul>
      <Pager control={paged.pager} noun={t('purchaseOrders.drafts.noun')} className="px-4 pb-3" />
    </section>
  )
}
