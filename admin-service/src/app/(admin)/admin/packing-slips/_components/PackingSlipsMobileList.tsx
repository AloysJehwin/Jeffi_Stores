'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { moneyText } from '@/lib/orders/store-money'
import { useAp } from '@/contexts/AdminHostContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { docAvailable, docMissing, type DocKey, type DocOrder } from './order-documents'
import { TONE_CLS } from '@/components/admin/kit/tones'
import Ltr from '@/components/ui/Ltr'

interface Order extends DocOrder {
  customer_name: string
  created_at: string
  status: string
  total_amount: number
  currency?: string | null
}

interface Props {
  orders: Order[]
  statusColors: Record<string, string>
  statusLabel: (s: string) => string
  selectedIds: Set<string>
  onToggleOne: (id: string) => void
  /** The documents this admin can download one by one. */
  docs: DocKey[]
  /** The chosen set when it's more than one document, e.g. "invoice + packing slip". */
  setLabel: string | null
  setReady: (order: Order) => boolean
  onDownload: (order: Order, docs: DocKey[] | 'set') => void
}

export default function PackingSlipsMobileList({
  orders,
  statusColors,
  statusLabel,
  selectedIds,
  onToggleOne,
  docs,
  setLabel,
  setReady,
  onDownload,
}: Props) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const storeCurrency = useStoreConfig().region?.currency
  const fmtDate = (s: string) => f.date(s, { day: '2-digit', month: 'short', year: 'numeric' })
  const fmtAmount = (o: Order) =>
    moneyText(Number(o.total_amount), o.currency || storeCurrency, f.number(Number(o.total_amount), { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  const [selected, setSelected] = useState<Order | null>(null)
  // The action sheet takes the details sheet's place: one sheet at a time.
  const [actionsFor, setActionsFor] = useState<Order | null>(null)

  function buildActions(order: Order): MobileAction[] {
    return [
      ...(setLabel
        ? [{ key: 'set', label: t('packingSlips.downloadDocs', { docs: setLabel }), disabled: !setReady(order), onSelect: () => onDownload(order, 'set') }]
        : []),
      ...docs.map(doc => ({
        key: doc,
        // i18n-keys: admin.commerce.packingSlips.download.*
        label: docAvailable(order, doc)
          ? t(`packingSlips.download.${doc}`)
          : (doc === 'invoice' && order.ajio_invoice) || (doc === 'label' && order.awb_number)
            ? docMissing(order, doc, t)
            : // i18n-keys: admin.commerce.packingSlips.mobile.missing.*
              t(`packingSlips.mobile.missing.${doc}`),
        disabled: !docAvailable(order, doc),
        onSelect: () => onDownload(order, [doc]),
      })),
      {
        key: 'order',
        label: t('packingSlips.mobile.viewOrder'),
        href: ap(`/admin/orders/${order.id}/view`),
      },
      {
        key: 'select',
        label: selectedIds.has(order.id) ? t('packingSlips.mobile.deselect') : t('packingSlips.mobile.select'),
        onSelect: () => onToggleOne(order.id),
      },
    ]
  }

  return (
    <>
      {orders.map(order => (
        <MobileListCard
          key={order.id}
          ownId={order.id}
          accent={selectedIds.has(order.id)}
          ariaLabel={t('packingSlips.mobile.openOrder', { number: order.order_number })}
          href={ap(`/admin/orders/${order.id}/view`)}
          name={`#${order.order_number}`}
          onTap={() => setSelected(order)}
          // Above the card's link, and kept when the person chose the columns.
          lead={
            <label className="relative hit-44 flex">
              <input
                type="checkbox"
                checked={selectedIds.has(order.id)}
                onChange={() => onToggleOne(order.id)}
                className="mt-0.5 rounded border-border-default accent-secondary-500"
                aria-label={t('packingSlips.mobile.selectOrder', { number: order.order_number })}
              />
            </label>
          }
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 font-mono font-medium text-foreground text-sm [overflow-wrap:anywhere]"><Ltr>#{order.order_number}</Ltr></span>
              <span className="shrink-0 font-medium tabular-nums text-foreground text-sm">
                {fmtAmount(order)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-foreground truncate" title={order.customer_name || undefined}>{order.customer_name || '-'}</span>
              <span className="shrink-0 text-xs text-foreground-muted">{fmtDate(order.created_at)}</span>
            </div>
            <span
              className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${statusColors[order.status] || TONE_CLS.muted}`}
            >
              {statusLabel(order.status)}
            </span>
          </div>
        </MobileListCard>
      ))}

      <MobileDetailSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `#${selected.order_number}` : ''}
        subtitle={selected?.customer_name || undefined}
        footer={
          <button
            type="button"
            onClick={() => {
              setActionsFor(selected)
              setSelected(null)
            }}
            className="w-full bg-secondary-500 hover:bg-secondary-600 text-white text-sm font-semibold py-3 max-md:min-h-control rounded-lg transition-colors"
          >
            {t('packingSlips.mobile.actions')}
          </button>
        }
      >
        {selected && (
          <div className="px-5 py-4 space-y-3 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-foreground-secondary">{t('packingSlips.cols.customer')}</span>
              <span className="min-w-0 text-end text-foreground font-medium">{selected.customer_name || '-'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('packingSlips.cols.date')}</span>
              <span className="text-foreground">{fmtDate(selected.created_at)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('packingSlips.cols.status')}</span>
              <span
                className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${statusColors[selected.status] || TONE_CLS.muted}`}
              >
                {statusLabel(selected.status)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('packingSlips.cols.total')}</span>
              <span className="text-foreground font-semibold">{fmtAmount(selected)}</span>
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={!!actionsFor}
        onClose={() => setActionsFor(null)}
        title={actionsFor ? `#${actionsFor.order_number}` : undefined}
        actions={actionsFor ? buildActions(actionsFor) : []}
      />
    </>
  )
}
