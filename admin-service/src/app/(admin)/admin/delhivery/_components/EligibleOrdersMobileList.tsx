'use client'

import { useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { codeLabel } from '@/lib/i18n/code-label'
import { createFormatters } from '@jeffi/i18n'
import { ap } from '@/lib/shared/admin-path'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import Ltr from '@/components/ui/Ltr'

interface EligibleOrder {
  id: string
  order_number: string
  awb_number: string
  status: string
  created_at: string
  customer_name: string
  city: string
  state: string
  postal_code: string
}

interface Props {
  orders: EligibleOrder[]
  selected: Set<string>
  onToggle: (id: string) => void
}

export default function EligibleOrdersMobileList({ orders, selected, onToggle }: Props) {
  const t = useTranslations('admin.commerce')
  const formatters = createFormatters(useLocale())
  const placedAt = (s: string) => formatters.date(s, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  const [active, setActive] = useState<EligibleOrder | null>(null)
  const [actionsOpen, setActionsOpen] = useState(false)

  function destination(o: EligibleOrder) {
    return [o.city, o.state, o.postal_code].filter(Boolean).join(', ')
  }

  function buildActions(order: EligibleOrder): MobileAction[] {
    return [
      {
        key: 'order',
        label: t('delhivery.mobile.viewOrder'),
        onSelect: () => {
          window.location.href = ap(`/admin/orders/${order.id}/view`)
        },
      },
      {
        key: 'select',
        label: selected.has(order.id) ? t('delhivery.mobile.removeFromPickup') : t('delhivery.mobile.includeInPickup'),
        onSelect: () => onToggle(order.id),
      },
    ]
  }

  return (
    <>
      {orders.map(order => (
        <MobileListCard
          key={order.id}
          accent={selected.has(order.id)}
          ariaLabel={t('delhivery.mobile.openOrder', { id: order.order_number || order.id })}
          onTap={() => setActive(order)}
        >
          <div className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={selected.has(order.id)}
              onChange={() => onToggle(order.id)}
              onClick={e => e.stopPropagation()}
              className="mt-0.5 w-4 h-4 rounded border-border-default accent-accent-500"
              aria-label={t('delhivery.mobile.selectOrder', { id: order.order_number || order.id })}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-medium text-accent-500 text-sm truncate" title={`#${order.order_number || order.id.slice(0, 8)}`}>
                  #{order.order_number || order.id.slice(0, 8)}
                </span>
                <span className="shrink-0 rounded bg-blue-500/10 px-1.5 py-0.5 text-[11px] font-medium capitalize text-blue-700 dark:text-blue-400">
                  {codeLabel(t, 'orders.status', order.status)}
                </span>
              </div>
              <div className="font-mono text-xs text-foreground"><Ltr>{order.awb_number}</Ltr></div>
              <div className="text-sm text-foreground truncate" title={order.customer_name}>{order.customer_name}</div>
              <div className="text-xs text-foreground-secondary truncate" title={destination(order)}>{destination(order)}</div>
            </div>
          </div>
        </MobileListCard>
      ))}

      <MobileDetailSheet
        open={!!active}
        onClose={() => setActive(null)}
        title={active ? `#${active.order_number || active.id.slice(0, 8)}` : ''}
        subtitle={active?.customer_name || undefined}
        footer={
          active && (
            <button
              type="button"
              onClick={() => setActionsOpen(true)}
              className="w-full bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold py-3 rounded-lg transition-colors"
            >
              {t('delhivery.history.actions')}
            </button>
          )
        }
      >
        {active && (
          <div className="px-5 py-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-foreground-secondary">AWB</span>
              <span className="text-foreground font-mono"><Ltr>{active.awb_number}</Ltr></span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('delhivery.col.status')}</span>
              <span className="text-foreground ">{codeLabel(t, 'orders.status', active.status)}</span>
            </div>
            <div className="flex justify-between gap-4">
              <span className="text-foreground-secondary shrink-0">{t('delhivery.col.destination')}</span>
              <span className="text-foreground text-end">{destination(active)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('delhivery.col.placed')}</span>
              <span className="text-foreground">{placedAt(active.created_at)}</span>
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={actionsOpen && !!active}
        onClose={() => setActionsOpen(false)}
        title={active ? `#${active.order_number || active.id.slice(0, 8)}` : undefined}
        actions={active ? buildActions(active) : []}
      />
    </>
  )
}
