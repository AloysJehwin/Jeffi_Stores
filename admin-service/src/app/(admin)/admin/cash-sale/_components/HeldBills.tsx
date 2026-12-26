'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { moneyText } from '@/lib/orders/store-money'
import { ReceiptText } from 'lucide-react'
import { ap } from '@/lib/shared/admin-path'
import { timeAgo } from '@/lib/client/draft-lock-client'
import { useToast } from '@/contexts/ToastContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { EmptyState } from '@/components/admin/kit'
import { Pager, usePagedRows } from '@/components/admin/kit/pager'
import { Sk } from '@/components/admin/kit/skeleton'

interface HeldBill {
  id: string
  label: string | null
  line_count: number
  total_estimate: string
  updated_at: string
  admin_name: string | null
  lock: { ownerName: string | null; mine: boolean } | null
}

/** Bills parked at the counter: no invoice number or stock change until Complete Sale. */
export default function HeldBills() {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const currency = useStoreConfig().region?.currency
  const { showToast } = useToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('invoices')
  const [bills, setBills] = useState<HeldBill[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const paged = usePagedRows(bills ?? [])

  const load = useCallback((quiet = false) => {
    fetch('/api/admin/invoices/cash-sale/drafts', { credentials: 'include' })
      .then(r => (r.ok ? r.json() : quiet ? null : { drafts: [] }))
      .then(j => j && setBills(j.drafts || []))
      .catch(() => !quiet && setBills([]))
  }, [])
  useEffect(() => load(), [load])
  useLiveRefresh(() => load(true))

  async function discard(b: HeldBill) {
    const ok = await confirm({
      title: t('cashSale.discard.title'),
      message: t('cashSale.discard.namedMessage', { name: b.label || t('cashSale.held.fallbackName') }),
      confirmLabel: t('cashSale.discard.confirm'),
      cancelLabel: t('cashSale.discard.keep'),
      variant: 'danger',
    })
    if (!ok) return
    setBusyId(b.id)
    try {
      const res = await fetch(`/api/admin/invoices/cash-sale/drafts/${b.id}`, { method: 'DELETE', credentials: 'include' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) return showToast(j.error || t('cashSale.discard.failed'), 'error')
      showToast(t('cashSale.discard.done'), 'success')
      load(true)
    } finally {
      setBusyId(null)
    }
  }

  if (!bills)
    return (
      <section className="overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
        <ul className="divide-y divide-border-default">
          {[0, 1, 2].map(i => (
            <li key={i} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex-1 space-y-1.5">
                <Sk className="h-3.5 w-40" />
                <Sk className="h-3 w-64 max-w-full" />
              </div>
              <Sk className="h-control-sm w-20 rounded-lg" />
            </li>
          ))}
        </ul>
      </section>
    )
  if (!bills.length) return <EmptyState title={t('cashSale.held.emptyTitle')} body={t('cashSale.held.emptyBody')} />
  return (
    <section className="overflow-hidden rounded-xl border border-border-default bg-surface-elevated">
      <ul className="divide-y divide-border-default">
        {paged.shown.map(b => (
          <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-3">
              <ReceiptText className="h-4 w-4 shrink-0 text-foreground-muted" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground" title={b.label || undefined}>{b.label || t('cashSale.held.fallbackName')}</p>
                <p className="text-xs text-foreground-muted">
                  {t('cashSale.held.items', { count: b.line_count })} · {moneyText(Number(b.total_estimate || 0), currency, f.number(Number(b.total_estimate || 0), { minimumFractionDigits: 2, maximumFractionDigits: 2 }))} · {t('cashSale.held.heldBy', { name: b.admin_name || t('cashSale.held.someone') })} · {timeAgo(b.updated_at)}
                  {b.lock && !b.lock.mine && ` · ${t('cashSale.held.beingRungUp', { name: b.lock.ownerName || t('cashSale.held.anotherCashier') })}`}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {canWrite && (
                <button
                  type="button"
                  onClick={() => discard(b)}
                  disabled={busyId === b.id}
                  className="control-sm relative hit-44 inline-flex items-center border border-border-default text-xs font-medium text-foreground-secondary hover:bg-surface-secondary disabled:opacity-50"
                >
                  {t('cashSale.discard.confirm')}
                </button>
              )}
              <Link
                href={ap(`/admin/cash-sale?draft=${b.id}`)}
                className="control-sm relative hit-44 inline-flex items-center border border-accent-500/40 bg-accent-500/10 text-xs font-semibold text-accent-500 hover:bg-accent-500/20"
              >
                {t('cashSale.held.resume')}
              </Link>
            </div>
          </li>
        ))}
      </ul>
      <Pager control={paged.pager} noun={t('cashSale.held.noun')} className="px-4 pb-3" />
    </section>
  )
}
