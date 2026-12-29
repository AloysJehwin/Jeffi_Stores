'use client'

import type { Dispatch, SetStateAction } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import AdminSelect from '@/components/admin/AdminSelect'
import DatePicker from '@/components/ui/DatePicker'
import { DataTable, type DataCol } from '@/components/admin/kit/data-table'
import type { EligibleOrder, PickupRequest } from '../DelhiveryPageClient'
import { pickupStatusWord } from './delhivery-insights'
import PickupHistoryMobileList from './PickupHistoryMobileList'

// A carrier's pickup history (the 20 latest, from the page's one payload): sorted in memory under ?pickups.sort,
// 10 at a time, each row's actions at its end and its reschedule or add-AWB form opening under it.

type Status = PickupRequest['pickup_status']
export type Resched = { id: string; date: string; slot: string }

interface Props {
  rows: PickupRequest[]
  carrierLabel: string
  canWrite: boolean
  /** The eligible orders: a pending pickup can take one of them. */
  orders: EligibleOrder[]
  statusStyles: Record<Status, string>
  statusOptions: { value: Status; label: string }[]
  downloadingId: string | null
  refreshingId: string | null
  updatingId: string | null
  /** The store's today, the earliest day a pickup moves to. */
  today: string
  resched: Resched | null
  setResched: Dispatch<SetStateAction<Resched | null>>
  addAwbFor: string | null
  setAddAwbFor: (id: string | null) => void
  addAwbOrderId: string
  setAddAwbOrderId: (id: string) => void
  addAwbLoading: boolean
  onDownloadLabels: (req: PickupRequest) => void | Promise<void>
  onRefresh: (req: PickupRequest) => void | Promise<void>
  onStatusChange: (req: PickupRequest, status: Status) => void | Promise<void>
  onCancel: (id: string) => void | Promise<unknown>
  onReschedule: () => void | Promise<unknown>
  onAddAwb: (pickupId: string) => void | Promise<void>
}

export default function PickupHistoryTable(props: Props) {
  const { rows, carrierLabel, canWrite, orders, statusStyles, statusOptions, downloadingId, refreshingId, updatingId, today, resched, setResched, addAwbFor, setAddAwbFor, addAwbOrderId, setAddAwbOrderId, addAwbLoading } = props
  const { onDownloadLabels, onRefresh, onStatusChange, onCancel, onReschedule, onAddAwb } = props
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const tw = useTranslations('admin.warehouses')
  const formatters = useStoreFormatters()
  const dayTime = (v: string) => formatters.date(v, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })

  const cols: DataCol<PickupRequest>[] = [
    {
      key: 'pickup_date',
      label: t('delhivery.col.pickupDate'),
      sort: r => new Date(r.pickup_date).getTime(),
      sortType: 'date',
      className: 'text-foreground font-medium',
      render: req => formatters.date(req.pickup_date, { day: '2-digit', month: 'short', year: 'numeric' }),
    },
    {
      key: 'pickup_id',
      label: t('delhivery.col.delhiveryId', { carrier: carrierLabel }),
      sort: r => r.pickup_id || '',
      className: 'font-mono text-foreground-secondary',
      render: req => req.pickup_id ?? <span className="italic text-foreground-muted">—</span>,
    },
    {
      key: 'awbs',
      label: 'AWBs',
      sort: r => r.awb_count,
      sortType: 'number',
      wrap: true,
      render: req => (
        <div className="flex flex-wrap gap-1">
          {(req.awbs ?? []).map(awb => (
            <span key={awb} className="px-1.5 py-0.5 rounded bg-surface-secondary font-mono text-xs text-foreground">
              {awb}
            </span>
          ))}
          <span className="text-xs text-foreground-secondary self-center">({req.awb_count})</span>
        </div>
      ),
    },
    {
      key: 'created_at',
      label: t('delhivery.col.requestedAt'),
      sort: r => new Date(r.created_at).getTime(),
      sortType: 'date',
      hideBelow: 'lg',
      className: 'text-foreground-secondary',
      render: req => dayTime(req.created_at),
    },
    {
      key: 'status',
      label: t('delhivery.col.status'),
      sort: r => r.pickup_status || 'pending',
      render: req => {
        const status = req.pickup_status || 'pending'
        return (
          <span className={`inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${statusStyles[status] ?? statusStyles.pending}`}>
            {pickupStatusWord(t, status)}
          </span>
        )
      },
    },
  ]

  const actions = (req: PickupRequest) => {
    const awbs = req.awbs ?? []
    return (
      <div className="flex flex-wrap items-center justify-end gap-2 lg:flex-nowrap">
        {awbs.length > 0 && (
          <button
            onClick={() => onDownloadLabels(req)}
            disabled={downloadingId === req.id}
            title={t('delhivery.history.labelsTitle')}
            className="h-control px-3 flex items-center gap-1.5 rounded-lg border border-border-default text-foreground-secondary hover:text-foreground hover:border-accent-500 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            {downloadingId === req.id ? (
              <svg className="animate-spin w-3.5 h-3.5" fill="none" viewBox="0 0 24 24">
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
            ) : (
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                />
              </svg>
            )}
            <span className="text-sm font-medium">{t('delhivery.history.labels')}</span>
          </button>
        )}
        {req.pickup_status === 'pending' && (
          <button
            onClick={() => onRefresh(req)}
            disabled={refreshingId === req.id}
            title={t('delhivery.history.pollTitle')}
            aria-label={t('delhivery.history.pollTitle')}
            className="h-control w-8 shrink-0 flex items-center justify-center rounded-lg border border-border-default text-foreground-secondary hover:text-foreground hover:border-accent-500 disabled:opacity-50 transition-colors"
          >
            <svg
              className={`w-3.5 h-3.5 ${refreshingId === req.id ? 'animate-spin' : ''}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          </button>
        )}
        {req.pickup_status === 'pending' && canWrite && (
          <>
            <button
              onClick={() => setResched(resched?.id === req.id ? null : { id: req.id, date: req.pickup_date.slice(0, 10), slot: '14:00' })}
              className="h-control px-3 rounded-lg border border-border-default text-sm text-foreground-secondary hover:text-foreground hover:border-accent-500 transition-colors whitespace-nowrap"
            >
              {tw('pickups.reschedule')}
            </button>
            <button
              onClick={() => onCancel(req.id)}
              title={tw('pickups.cancelNote')}
              className="h-control px-3 rounded-lg border border-red-500/40 text-sm text-red-600 hover:bg-red-500/10 transition-colors whitespace-nowrap dark:text-red-400"
            >
              {tw('pickups.cancel')}
            </button>
          </>
        )}
        {req.pickup_status === 'pending' && orders.length > 0 && canWrite && (
          <button
            onClick={() => {
              setAddAwbFor(addAwbFor === req.id ? null : req.id)
              setAddAwbOrderId('')
            }}
            className="hidden lg:inline-flex items-center justify-center h-control px-3 rounded-lg text-sm font-medium bg-surface border border-border-default text-foreground-secondary hover:text-foreground hover:border-accent-500 transition-colors whitespace-nowrap"
          >
            {t('delhivery.history.addAwb')}
          </button>
        )}
        {req.pickup_status !== 'picked_up' && canWrite && (
          <AdminSelect
            sm
            value={req.pickup_status}
            disabled={updatingId === req.id}
            options={statusOptions}
            onChange={val => onStatusChange(req, val as PickupRequest['pickup_status'])}
          />
        )}
        {updatingId === req.id && (
          <svg
            className="animate-spin w-3.5 h-3.5 text-foreground-secondary"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
            />
          </svg>
        )}
      </div>
    )
  }

  // The reschedule and add-AWB forms, on the shaded band they had.
  const detail = (req: PickupRequest) => {
    const moving = resched?.id === req.id ? resched : null
    const adding = addAwbFor === req.id
    if (!moving && !adding) return null
    return (
      <div className="space-y-2">
        {moving && (
          <div className="rounded-lg bg-surface-secondary px-3 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <DatePicker value={moving.date} min={today} onChange={d => setResched(r => r && { ...r, date: d })} />
              <AdminSelect sm value={moving.slot} onChange={v => setResched(r => r && { ...r, slot: v })} options={['10:00', '12:00', '14:00', '16:00', '18:00'].map(v => ({ value: v, label: v }))} className="w-24" />
              <button onClick={onReschedule} className="h-control px-3 text-xs font-semibold rounded-lg bg-accent-500 hover:bg-accent-600 text-white whitespace-nowrap">
                {tw('pickups.confirmReschedule')}
              </button>
              <button onClick={() => setResched(null)} className="h-control px-3 text-xs font-medium rounded-lg border border-border-default text-foreground-secondary hover:text-foreground">
                {tc('actions.cancel')}
              </button>
            </div>
          </div>
        )}
        {adding && (
          <div className="rounded-lg bg-surface-secondary px-3 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-medium text-foreground-secondary whitespace-nowrap w-full sm:w-auto">
                {t('delhivery.history.addOrderTo')}
              </label>
              <AdminSelect
                sm
                value={addAwbOrderId}
                placeholder={t('delhivery.history.selectOrder')}
                options={orders.map(o => ({
                  value: o.id,
                  label: `#${o.order_number || o.id.slice(0, 8)} · ${o.awb_number} · ${o.customer_name}`,
                }))}
                onChange={val => setAddAwbOrderId(val)}
                className="flex-1"
              />
              <button
                onClick={() => onAddAwb(req.id)}
                disabled={!addAwbOrderId || addAwbLoading}
                className="h-control px-3 text-xs font-semibold rounded-lg bg-accent-500 hover:bg-accent-600 text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {addAwbLoading ? t('delhivery.adding') : tc('actions.confirm')}
              </button>
              <button
                onClick={() => {
                  setAddAwbFor(null)
                  setAddAwbOrderId('')
                }}
                className="h-control px-3 text-xs font-medium rounded-lg border border-border-default text-foreground-secondary hover:text-foreground transition-colors"
              >
                {tc('actions.cancel')}
              </button>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <DataTable
      rows={rows}
      cols={cols}
      rowKey={r => r.id}
      paged
      sortNs="pickups"
      rowAside={actions}
      actionsLabel={t('delhivery.history.actions')}
      detail={detail}
      mobile={shown => (
        <>
          <PickupHistoryMobileList
            requests={shown}
            canWrite={canWrite}
            statusStyles={statusStyles}
            statusOptions={statusOptions}
            downloadingId={downloadingId}
            refreshingId={refreshingId}
            updatingId={updatingId}
            onDownloadLabels={onDownloadLabels}
            onRefresh={onRefresh}
            onStatusChange={onStatusChange}
          />
          {canWrite &&
            shown
              .filter(r => r.pickup_status === 'pending')
              .map(r => (
                <div key={`${r.id}-m`} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono text-foreground-secondary">{r.pickup_id ?? r.id.slice(0, 8)}</span>
                  <button type="button" onClick={() => setResched(resched?.id === r.id ? null : { id: r.id, date: r.pickup_date.slice(0, 10), slot: '14:00' })} className="h-control px-3 rounded-lg border border-border-default text-foreground-secondary">{tw('pickups.reschedule')}</button>
                  <button type="button" onClick={() => onCancel(r.id)} className="h-control px-3 rounded-lg border border-red-500/40 text-red-600">{tw('pickups.cancel')}</button>
                </div>
              ))}
        </>
      )}
      ownColumns={{ list: 'pickups' }}
      cardHead={{ title: 'pickup_date', status: 'status' }}
      bare
      noun={t('delhivery.history.pickupsNoun')}
    />
  )
}
