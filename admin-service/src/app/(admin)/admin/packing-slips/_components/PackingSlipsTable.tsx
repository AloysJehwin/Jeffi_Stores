'use client'

import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { moneyText } from '@/lib/orders/store-money'
import { ap } from '@/lib/shared/admin-path'
import type { InfiniteList } from '@/components/admin/kit/infinite'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import { TONE_CLS } from '@/components/admin/kit/tones'
import type { Order } from '../PackingSlipsClient'
import PackingSlipsMobileList from './PackingSlipsMobileList'
import { DOC_META, DOWNLOAD_ICON, Icon, docAvailable, docMissing, type DocKey } from './order-documents'

// The packing list, ordered by the API (?sort&dir): ticks for the card's bulk download, each row's documents at its end.
// Wide, so cards below lg as before.

interface Props {
  list: InfiniteList<Order>
  /** The list is filtered: its empty state says so. */
  filtered: boolean
  /** The page's ticks: they outlive a filter, and the card's header downloads them. */
  selected: Set<string>
  onSelect: (next: Set<string>) => void
  onToggleOne: (id: string) => void
  statusColors: Record<string, string>
  statusLabel: (s: string) => string
  /** The documents this admin can download one by one. */
  docs: DocKey[]
  /** `${orderId}:${doc|'set'}` while that row's download is being built. */
  busy: string | null
  /** The chosen set in words, e.g. "Invoice + Packing slip"; `several` when it holds more than one. */
  setLabel: string
  several: boolean
  setReady: (order: Order) => boolean
  onDownload: (order: Order, docs: DocKey[] | 'set') => void
}

export default function PackingSlipsTable({ list, filtered, selected, onSelect, onToggleOne, statusColors, statusLabel, docs, busy, setLabel, several, setReady, onDownload }: Props) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  const storeCurrency = useStoreConfig().region?.currency

  const cols: DataCol<Order>[] = [
    {
      key: 'order',
      label: t('packingSlips.cols.order'),
      sortParam: 'order',
      exportKey: 'order_number',
      className: 'font-mono',
      render: order => (
        <a href={ap(`/admin/orders/${order.id}/view`)} className="text-foreground font-medium hover:text-accent-500 hover:underline transition-colors">
          #{order.order_number}
        </a>
      ),
    },
    { key: 'customer', label: t('packingSlips.cols.customer'), sortParam: 'customer', wrap: true, className: 'text-foreground', render: order => order.customer_name || '—' },
    {
      key: 'created_at',
      label: t('packingSlips.cols.date'),
      sortParam: 'created_at',
      sortType: 'date',
      className: 'text-foreground-secondary',
      render: order => f.date(order.created_at, { day: '2-digit', month: 'short', year: 'numeric' }),
    },
    {
      key: 'status',
      label: t('packingSlips.cols.status'),
      sortParam: 'status',
      render: order => (
        <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${statusColors[order.status] || TONE_CLS.muted}`}>{statusLabel(order.status)}</span>
      ),
    },
    {
      key: 'total',
      label: t('packingSlips.cols.total'),
      sortParam: 'total',
      num: true,
      className: 'text-foreground font-medium',
      render: order => moneyText(Number(order.total_amount), order.currency || storeCurrency, f.number(Number(order.total_amount), { minimumFractionDigits: 2, maximumFractionDigits: 2 })),
    },
  ]

  // The gap the buttons had before.
  const documents = (order: Order) => (
    <div className="flex items-center gap-1.5">
      {docs.map(doc => {
        const ok = docAvailable(order, doc)
        return (
          <button
            key={doc}
            type="button"
            onClick={() => onDownload(order, [doc])}
            disabled={!ok || busy === `${order.id}:${doc}`}
            // i18n-keys: admin.commerce.packingSlips.download.*
            title={ok ? t(`packingSlips.download.${doc}`) : docMissing(order, doc, t)}
            // i18n-keys: admin.commerce.packingSlips.docFor.*
            aria-label={t(`packingSlips.docFor.${doc}`, { number: order.order_number })}
            className="inline-flex items-center justify-center w-control h-control rounded-lg border border-border-default text-foreground-secondary hover:bg-surface-secondary hover:text-foreground transition-colors disabled:opacity-35 disabled:hover:bg-transparent disabled:cursor-not-allowed"
          >
            <Icon d={DOC_META[doc].icon} />
          </button>
        )
      })}
      <button
        type="button"
        onClick={() => onDownload(order, 'set')}
        disabled={!setReady(order) || busy === `${order.id}:set`}
        title={t('packingSlips.setTitle', { docs: setLabel })}
        aria-label={t('packingSlips.chosenFor', { number: order.order_number })}
        className="inline-flex items-center justify-center w-control h-control rounded-lg bg-secondary-500 hover:bg-secondary-600 text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <Icon d={DOWNLOAD_ICON} />
      </button>
    </div>
  )

  return (
    <DataTable
      rows={list.rows}
      cols={cols}
      rowKey={order => order.id}
      infinite={list}
      selectable
      selection={{ selected, onChange: onSelect }}
      selectAllLabel={t('packingSlips.selectAll')}
      rowAside={documents}
      actionsLabel={t('packingSlips.documents')}
      mobile={(rows, tick) => (
        <PackingSlipsMobileList
          tick={tick}
          orders={rows}
          statusColors={statusColors}
          statusLabel={statusLabel}
          selectedIds={selected}
          onToggleOne={onToggleOne}
          docs={docs}
          setLabel={several ? setLabel : null}
          setReady={setReady}
          onDownload={onDownload}
        />
      )}
      ownColumns={{ list: 'packing_slips' }}
      cardHead={{ title: 'order', status: 'status', amount: 'total' }}
      loadingHeads
      bare
      wideFrom="lg"
      empty={filtered ? t('packingSlips.noMatch') : t('packingSlips.noneInRange')}
      noun={t('packingSlips.footerNoun')}
    />
  )
}
