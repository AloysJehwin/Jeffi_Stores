'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { createFormatters } from '@jeffi/i18n'
import { pickupStatusWord } from './delhivery-insights'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'

type PickupStatus = 'pending' | 'picked_up' | 'failed'

interface PickupRequest {
  id: string
  pickup_id: string | null
  pickup_date: string
  awb_count: number
  awbs: string[]
  raw_response: Record<string, unknown> | null
  pickup_status: PickupStatus
  created_at: string
}

interface Props {
  requests: PickupRequest[]
  canWrite: boolean
  statusStyles: Record<PickupStatus, string>
  statusOptions: { value: PickupStatus; label: string }[]
  downloadingId: string | null
  refreshingId: string | null
  updatingId: string | null
  onDownloadLabels: (req: PickupRequest) => void | Promise<void>
  onRefresh: (req: PickupRequest) => void | Promise<void>
  onStatusChange: (req: PickupRequest, status: PickupStatus) => void | Promise<void>
}

export default function PickupHistoryMobileList({
  requests,
  canWrite,
  statusStyles,
  statusOptions,
  downloadingId,
  refreshingId,
  updatingId,
  onDownloadLabels,
  onRefresh,
  onStatusChange,
}: Props) {
  const t = useTranslations('admin.commerce')
  const formatters = createFormatters(useLocale())
  const pickupDate = (s: string) => formatters.date(s, { day: '2-digit', month: 'short', year: 'numeric' })
  const requestedAt = (s: string) => formatters.date(s, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  const [active, setActive] = useState<PickupRequest | null>(null)
  // The action sheet takes the details sheet's place: one sheet at a time.
  const [actionsFor, setActionsFor] = useState<PickupRequest | null>(null)

  function buildActions(req: PickupRequest): MobileAction[] {
    const actions: MobileAction[] = []
    if ((req.awbs ?? []).length > 0) {
      actions.push({
        key: 'labels',
        label: downloadingId === req.id ? t('delhivery.mobile.generating') : t('delhivery.mobile.download'),
        disabled: downloadingId === req.id,
        onSelect: () => onDownloadLabels(req),
      })
    }
    if (req.pickup_status === 'pending') {
      actions.push({
        key: 'refresh',
        label: refreshingId === req.id ? t('delhivery.mobile.refreshing') : t('delhivery.mobile.refresh'),
        disabled: refreshingId === req.id,
        onSelect: () => onRefresh(req),
      })
    }
    if (canWrite && req.pickup_status !== 'picked_up') {
      for (const opt of statusOptions) {
        if (opt.value === req.pickup_status) continue
        actions.push({
          key: `status-${opt.value}`,
          label: t('delhivery.mobile.mark', { status: opt.label }),
          disabled: updatingId === req.id,
          onSelect: () => onStatusChange(req, opt.value),
        })
      }
    }
    return actions
  }

  return (
    <>
      {requests.map(req => {
        const status = req.pickup_status || 'pending'
        return (
          <MobileListCard
            key={req.id}
            ownId={req.id}
            ariaLabel={t('delhivery.mobile.openPickup', { id: req.pickup_id ?? req.id.slice(0, 8) })}
            onTap={() => setActive(req)}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground text-sm">{pickupDate(req.pickup_date)}</span>
                <span
                  className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${statusStyles[status] ?? statusStyles.pending}`}
                >
                  {pickupStatusWord(t, status)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-foreground-secondary">
                <span className="font-mono truncate" title={req.pickup_id ?? undefined}>{req.pickup_id ?? '-'}</span>
                <span className="shrink-0">{req.awb_count} AWB</span>
              </div>
              <div className="text-xs text-foreground-muted">{requestedAt(req.created_at)}</div>
            </div>
          </MobileListCard>
        )
      })}

      <MobileDetailSheet
        open={!!active}
        onClose={() => setActive(null)}
        title={active ? t('delhivery.mobile.pickupTitle', { id: active.pickup_id ?? active.id.slice(0, 8) }) : ''}
        subtitle={active ? pickupDate(active.pickup_date) : undefined}
        footer={
          active && buildActions(active).length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setActionsFor(active)
                setActive(null)
              }}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold py-3 max-md:min-h-control rounded-lg transition-colors"
            >
              {t('delhivery.history.actions')}
            </button>
          ) : undefined
        }
      >
        {active && (
          <div className="px-5 py-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('delhivery.col.status')}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${statusStyles[active.pickup_status] ?? statusStyles.pending}`}
              >
                {pickupStatusWord(t, active.pickup_status || 'pending')}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('delhivery.mobile.requested')}</span>
              <span className="text-foreground">{requestedAt(active.created_at)}</span>
            </div>
            <div className="border-t border-border-default pt-3">
              <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1.5">AWBs ({active.awb_count})</p>
              <div className="flex flex-wrap gap-1">
                {(active.awbs ?? []).map(awb => (
                  <span key={awb} className="px-1.5 py-0.5 rounded bg-surface-secondary font-mono text-xs text-foreground">
                    {awb}
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={!!actionsFor}
        onClose={() => setActionsFor(null)}
        title={actionsFor ? t('delhivery.mobile.pickupTitle', { id: actionsFor.pickup_id ?? actionsFor.id.slice(0, 8) }) : undefined}
        actions={actionsFor ? buildActions(actionsFor) : []}
      />
    </>
  )
}
