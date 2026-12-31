'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { badgeCls } from '@/components/admin/kit'
import HoverCard from '@/components/ui/HoverCard'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { moneyText } from '@/lib/orders/store-money'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import type { DraftListItem } from '@/hooks/useDraftsList'

// An invoice draft's own part of its row in the Drafts tab: order number and amount, the stock check, and Finalise
// (or Publish for an amendment). The actions run in InvoicesClient, mounted on the tab, where the batch / serial pickers live.

export const INVOICE_DRAFT_EVENT = 'invoice-draft-action'
export interface InvoiceDraftAction {
  id: string
  action: 'finalize' | 'amendment'
  /** Called once the draft is finalised or published. */
  done: () => void
}

/** The draft invoices with their stock lines, by id (null until read); kept current like the list. */
export function useInvoiceDrafts() {
  const [byId, setById] = useState<Record<string, any> | null>(null)
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/invoices/drafts', { credentials: 'include' })
      if (res.ok) setById(Object.fromEntries(((await res.json()).drafts || []).map((d: any) => [d.id, d])))
    } catch {
      /* the drafts shown stay */
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  useLiveRefresh(() => void load())
  return { byId, reload: load }
}

const btn =
  'control-sm inline-flex items-center whitespace-nowrap border border-accent-500/40 bg-accent-500/10 text-xs font-semibold text-accent-500 hover:bg-accent-500/20'

/** The amount in the store's currency, as the invoices list shows it. */
function useAmount() {
  const currency = useStoreConfig().region?.currency
  return (v: unknown) => {
    const n = Number(v ?? 0)
    return moneyText(n, currency, formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  }
}

/** Under the row's name: the order number and the amount. */
export function InvoiceDraftNote({ draft }: { draft: any }) {
  const amount = useAmount()
  if (!draft) return null
  return (
    <span className="block tabular-nums">
      <span className="font-mono">{draft.order_number}</span> · {amount(draft.total_amount)}
    </span>
  )
}

export function InvoiceDraftRowExtra({ r, draft, onChanged }: { r: DraftListItem; draft: any; onChanged: () => void }) {
  const t = useTranslations('admin.commerce')
  const confirm = useConfirm()
  const amount = useAmount()
  if (!draft) return null
  const amendment = String(draft.order_number ?? '').startsWith('AMD-')
  const run = async () => {
    if (!amendment) {
      const ok = await confirm({
        message: t('invoices.drafts.finalizeConfirm', { number: String(draft.order_number ?? ''), amount: amount(draft.total_amount) }),
        confirmLabel: t('invoices.drafts.finalize'),
      })
      if (!ok) return
    }
    window.dispatchEvent(
      new CustomEvent<InvoiceDraftAction>(INVOICE_DRAFT_EVENT, { detail: { id: r.resourceId, action: amendment ? 'amendment' : 'finalize', done: onChanged } })
    )
  }
  return (
    <>
      {!amendment && <DraftStockPill draft={draft} />}
      <button type="button" className={btn} onClick={run}>
        {amendment ? t('invoices.form.publishAmendment') : t('invoices.drafts.finalize')}
      </button>
    </>
  )
}

// Stock-availability pill of a draft invoice: the check before finalising.
// Backend returns total_items / short_items / out_of_stock_items / stock_lines per draft.
// Hovering shows a per-item breakdown popup.
export function DraftStockPill({ draft }: { draft: any }) {
  const t = useTranslations('admin.commerce')
  const total = Number(draft?.total_items ?? 0)
  const short = Number(draft?.short_items ?? 0)
  const oos = Number(draft?.out_of_stock_items ?? 0)
  const lines: Array<{
    product_name: string
    variant_name?: string
    buy_unit?: string
    raw_qty: number
    req_qty: number
    avail_qty: number
    ok: boolean
  }> = Array.isArray(draft?.stock_lines) ? draft.stock_lines : []

  const pill = (() => {
    if (total === 0) return <span className="text-xs text-foreground-muted">—</span>
    if (short === 0)
      return (
        <span className={`${badgeCls('green')} inline-flex items-center gap-1 tabular-nums`}>
          <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-green-500" />
          {t('invoices.stockPill.allInStock', { total })}
        </span>
      )
    if (oos > 0)
      return (
        <span className={`${badgeCls('red')} inline-flex items-center gap-1 tabular-nums`}>
          <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-red-500" />
          {t('invoices.stockPill.outOfStock', { count: oos, total })}
        </span>
      )
    return (
      <span className={`${badgeCls('amber')} inline-flex items-center gap-1 tabular-nums`}>
        <span className="w-1.5 h-1.5 shrink-0 rounded-full bg-amber-500" />
        {t('invoices.stockPill.short', { count: short, total })}
      </span>
    )
  })()

  if (total === 0 || lines.length === 0) return pill

  const breakdown = (
    <>
      <span className="block text-xs font-semibold text-foreground mb-1.5">{t('invoices.stockPill.breakdown')}</span>
      {lines.map((l, i) => {
        const name = l.variant_name ? `${l.product_name} — ${l.variant_name}` : l.product_name
        const avail = Number(l.avail_qty)
        const req = Number(l.req_qty)
        const raw = Number(l.raw_qty)
        const isBulkUnit = l.buy_unit && l.buy_unit !== 'pc' && l.buy_unit !== 'pcs' && req !== raw
        const statusColor =
          avail <= 0
            ? 'text-red-600 dark:text-red-400'
            : avail < req
              ? 'text-amber-600 dark:text-amber-400'
              : 'text-green-600 dark:text-green-400'
        return (
          <span
            key={i}
            className="flex items-start justify-between gap-2 py-1 border-t border-border-default first:border-0"
          >
            <span className="text-xs text-foreground leading-snug truncate max-w-[150px]" title={name}>
              {name}
            </span>
            <span className={`text-xs font-medium whitespace-nowrap shrink-0 ${statusColor}`}>
              {isBulkUnit ? t('invoices.stockPill.bulk', { raw, unit: l.buy_unit as string, count: req }) : t('invoices.stockPill.pcs', { count: req })}
              {' · '}{t('invoices.stockPill.stock', { count: avail })}
            </span>
          </span>
        )
      })}
    </>
  )

  // Hover uses the portalled card (the table wrapper clips absolute popups); keyboard focus keeps the inline one.
  return (
    <span className="group relative inline-flex">
      <HoverCard
        width="288px"
        delay={0}
        trigger={<span className="inline-flex" tabIndex={0}>{pill}</span>}
      >
        <span className="block p-2">{breakdown}</span>
      </HoverCard>
      <span
        className="pointer-events-none hidden group-has-[:focus-visible]:block absolute top-full start-0 md:left-1/2 md:-translate-x-1/2 mt-2 z-50
        w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border-default bg-surface shadow-lg p-2"
      >
        {breakdown}
      </span>
    </span>
  )
}
