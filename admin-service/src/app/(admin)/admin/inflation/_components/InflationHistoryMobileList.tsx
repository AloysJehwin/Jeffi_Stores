'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyText } from '@/lib/orders/store-money'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { badgeCls } from '@/components/admin/kit'

interface PriceSnapshot {
  mrp_ex_gst: number | null
  mrp: number | null
  price_ex_gst: number | null
  base_price: number | null
}

interface SnapshotVariant {
  id: string
  variant_name: string
  before: PriceSnapshot
  after: PriceSnapshot
}

interface SnapshotProduct {
  id: string
  name: string
  has_variants: boolean
  before: PriceSnapshot
  after: PriceSnapshot
  variants: SnapshotVariant[]
}

interface InflationLog {
  id: string
  category_name: string
  percentage: number
  applied_fields: string[]
  product_count: number
  applied_by: string
  applied_at: string
  snapshot: SnapshotProduct[] | null
  is_rollback: boolean
  rolled_back_at: string | null
  rolled_back_by: string | null
}

interface Props {
  logs: InflationLog[]
  canWrite: boolean
  rollingBack: string | null
  onRollback: (log: InflationLog) => void | Promise<void>
}

export default function InflationHistoryMobileList({ logs, canWrite, rollingBack, onRollback }: Props) {
  const t = useTranslations('admin.commerce')
  const formatters = useStoreFormatters()
  const currency = useStoreConfig().region?.currency
  const fmt = (val: number | null): string => (val == null ? '-' : moneyText(val, currency, val.toFixed(2)))
  // Abroad prices carry no GST: the list price stands in for the MRP before GST.
  const india = useStoreIsIndia()
  const priceKey: keyof PriceSnapshot = india ? 'mrp_ex_gst' : 'mrp'
  const dateOnly = (s: string) => formatters.date(s, { day: 'numeric', month: 'numeric', year: 'numeric' })
  const dateTime = (s: string) => `${dateOnly(s)} ${formatters.date(s, { hour: '2-digit', minute: '2-digit' })}`
  const [active, setActive] = useState<InflationLog | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)

  function buildActions(log: InflationLog): MobileAction[] {
    const actions: MobileAction[] = []
    if (canWrite && !log.is_rollback && !log.rolled_back_at && log.snapshot) {
      actions.push({
        key: 'rollback',
        label: rollingBack === log.id ? t('inflation.rollingBack') : t('inflation.rollbackAction'),
        danger: true,
        disabled: rollingBack === log.id,
        onSelect: () => {
          setActive(null)
          onRollback(log)
        },
      })
    }
    return actions
  }

  return (
    <>
      {logs.map(log => (
        <MobileListCard
          key={log.id}
          ariaLabel={t('inflation.openRun', { name: log.category_name })}
          onTap={() => setActive(log)}
          className={log.rolled_back_at ? 'opacity-60' : ''}
        >
          <div className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="font-medium text-foreground truncate" title={log.category_name}>{log.category_name}</span>
                {log.is_rollback && (
                  <span className={`shrink-0 ${badgeCls('amber')}`}>
                    {t('inflation.rollback')}
                  </span>
                )}
              </span>
              <span
                className={`shrink-0 font-semibold text-sm tabular-nums ${log.is_rollback ? 'text-orange-600 dark:text-orange-400' : 'text-accent-500'}`}
              >
                {log.is_rollback ? '−' : '+'}
                {log.percentage}%
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-foreground-secondary">
              <span className="shrink-0">{t('inflation.productsCount', { count: log.product_count })}</span>
              <span className="min-w-0 truncate" title={log.applied_by}>{log.applied_by}</span>
            </div>
            <div className="text-xs text-foreground-muted">{dateTime(log.applied_at)}</div>
          </div>
        </MobileListCard>
      ))}

      <MobileDetailSheet
        open={!!active}
        onClose={() => setActive(null)}
        title={active?.category_name}
        subtitle={active ? t('inflation.changeOn', { change: `${active.is_rollback ? '−' : '+'}${active.percentage}%`, count: active.product_count }) : undefined}
        footer={
          active && buildActions(active).length > 0 ? (
            <button
              type="button"
              onClick={() => setActionsOpen(true)}
              className="w-full bg-secondary-500 hover:bg-secondary-600 text-white text-sm font-semibold py-3 max-md:min-h-control rounded-lg transition-colors"
            >
              {t('inflation.actions')}
            </button>
          ) : undefined
        }
      >
        {active && (
          <div className="px-5 py-4 space-y-4 text-sm">
            <div className="space-y-2">
              <div className="flex justify-between gap-3">
                <span className="shrink-0 text-foreground-secondary">{t('inflation.col.appliedBy')}</span>
                <span className="min-w-0 text-end text-foreground [overflow-wrap:anywhere]">{active.applied_by}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-foreground-secondary">{t('inflation.col.date')}</span>
                <span className="text-foreground">{dateTime(active.applied_at)}</span>
              </div>
              {active.rolled_back_at && (
                <div className="flex justify-between">
                  <span className="text-foreground-secondary">{t('inflation.rolledBack')}</span>
                  <span className="text-orange-600 dark:text-orange-400">
                    {dateOnly(active.rolled_back_at)}
                  </span>
                </div>
              )}
            </div>

            {active.snapshot && active.snapshot.length > 0 && (
              <div className="space-y-3 border-t border-border-default pt-3">
                <p className="text-xs font-medium text-foreground-secondary uppercase tracking-wide">{t('inflation.priceChanges')}</p>
                {active.snapshot.map(p => (
                  <div key={p.id} className="rounded-lg border border-border-default p-3 space-y-1.5">
                    <p className="font-medium text-foreground break-words">{p.name}</p>
                    {p.has_variants && p.variants.length > 0 ? (
                      p.variants.map(v => (
                        <div key={v.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-foreground-secondary truncate" title={v.variant_name}>{v.variant_name}</span>
                          <span className="shrink-0 tabular-nums">
                            <span className="text-foreground-muted line-through me-1.5">{fmt(v.before[priceKey])}</span>
                            <span className="text-green-600 dark:text-green-400 font-medium">{fmt(v.after[priceKey])}</span>
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-foreground-secondary">{india ? t('inflation.col.mrpExGst') : t('inflation.col.listPrice')}</span>
                        <span className="shrink-0 tabular-nums">
                          <span className="text-foreground-muted line-through me-1.5">{fmt(p.before[priceKey])}</span>
                          <span className="text-green-600 dark:text-green-400 font-medium">{fmt(p.after[priceKey])}</span>
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!active}
        onClose={() => setActionsOpen(false)}
        title={active?.category_name}
        actions={active ? buildActions(active) : []}
      />
    </>
  )
}
