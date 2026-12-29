'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { TIME_ZONE, createFormatters, zonedToday } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ap } from '@/lib/shared/admin-path'
import { poDaysLate } from '@/lib/purchasing/po-status'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import { DraftLockBadge } from '@/components/admin/kit/draft-lock'
import Ltr from '@/components/ui/Ltr'

type PO = {
  id: string
  po_number: string
  supplier_id: string
  supplier_name: string
  supplier_email: string | null
  status: string
  order_date: string
  expected_date: string | null
  item_count: number
  total_amount: string
  lock?: { ownerId: string; ownerName: string | null; lastActiveAt: string; mine: boolean } | null
}

interface Props {
  pos: PO[]
  statusBadge: Record<string, string>
  sendingEmailId: string | null
  onView: (id: string) => void
  onSend: (id: string) => void
  onReceive: (id: string) => void
  onSendEmail: (po: PO) => void
  onCancel: (id: string) => void
}

export default function PurchaseOrdersMobileList({
  pos,
  statusBadge,
  sendingEmailId,
  onView,
  onSend,
  onReceive,
  onSendEmail,
  onCancel,
}: Props) {
  const t = useTranslations('admin.commerce')
  // order_date and expected_date are DATE columns: India's zone keeps their day in any store.
  const fmt = createFormatters(useLocale())
  const sf = useStoreFormatters()
  const india = useStoreIsIndia()
  const storeDay = zonedToday(useStoreConfig().region?.timeZone || TIME_ZONE)
  // India keeps its whole rupees; abroad the total keeps its cents.
  const exact = (n: number) => (india ? sf.money(n, { fractionDigits: 0 }) : sf.money(n))
  const formatDate = (s: string) => (s ? fmt.date(s) || '—' : '—')
  const statusLabels: Record<string, string> = {
    draft: t('purchaseOrders.status.draft'),
    sent: t('purchaseOrders.status.sent'),
    partial: t('purchaseOrders.status.partial'),
    received: t('purchaseOrders.status.received'),
    cancelled: t('purchaseOrders.status.cancelled'),
  }
  const router = useRouter()
  const canWrite = useCanWrite('inventory')
  const [active, setActive] = useState<PO | null>(null)
  // The action sheet takes the details sheet's place: one sheet at a time.
  const [actionsFor, setActionsFor] = useState<PO | null>(null)

  function buildActions(po: PO): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'view',
        label: t('purchaseOrders.mobile.view'),
        onSelect: () => {
          setActive(null)
          onView(po.id)
        },
      },
      {
        key: 'supplier',
        label: t('purchaseOrders.mobile.viewSupplier'),
        onSelect: () => router.push(ap(`/admin/suppliers/${po.supplier_id}/view`)),
      },
    ]
    if (canWrite) {
      if (po.status === 'draft') {
        actions.push({ key: 'send', label: t('purchaseOrders.mobile.markSent'), onSelect: () => onSend(po.id) })
      }
      if (['sent', 'partial'].includes(po.status)) {
        actions.push({
          key: 'receive',
          label: t('purchaseOrders.mobile.recordReceipt'),
          onSelect: () => {
            setActive(null)
            onReceive(po.id)
          },
        })
      }
      if (po.supplier_email) {
        actions.push({
          key: 'email',
          label: sendingEmailId === po.id ? t('purchaseOrders.mobile.sendingEmail') : t('purchaseOrders.mobile.emailSupplier'),
          disabled: sendingEmailId === po.id,
          onSelect: () => onSendEmail(po),
        })
      }
      if (po.status === 'draft') {
        actions.push({ key: 'cancel', label: t('purchaseOrders.mobile.cancelPo'), danger: true, onSelect: () => onCancel(po.id) })
      }
    }
    return actions
  }

  return (
    <>
      {pos.map(po => (
        <MobileListCard key={po.id} ownId={po.id} ariaLabel={t('purchaseOrders.mobile.open', { number: po.po_number })} onTap={() => setActive(po)}>
          <div className="min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 font-mono font-medium text-foreground text-sm [overflow-wrap:anywhere]"><Ltr>{po.po_number}</Ltr></span>
              <span
                className={`shrink-0 inline-block rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${statusBadge[po.status] || ''}`}
              >
                {statusLabels[po.status] || po.status}
              </span>
            </div>
            <div className="text-sm text-foreground truncate" title={po.supplier_name}>{po.supplier_name}</div>
            <DraftLockBadge lock={po.lock} mine={po.lock?.mine} />
            <div className="flex items-center justify-between gap-2 text-xs text-foreground-secondary">
              <span>
                {formatDate(po.order_date)}
                {poDaysLate(po, storeDay) > 0 && <span className="ms-1.5 text-red-500 font-medium">{t('purchaseOrders.mobile.daysLate', { days: poDaysLate(po, storeDay) })}</span>}
              </span>
              <span className="font-semibold tabular-nums text-foreground">{exact(parseFloat(po.total_amount))}</span>
            </div>
          </div>
        </MobileListCard>
      ))}

      <MobileDetailSheet
        open={!!active}
        onClose={() => setActive(null)}
        title={active?.po_number}
        subtitle={active?.supplier_name}
        footer={
          active && (
            <button
              type="button"
              onClick={() => {
                setActionsFor(active)
                setActive(null)
              }}
              className="w-full bg-secondary-500 hover:bg-secondary-600 text-white text-sm font-semibold py-3 max-md:min-h-control rounded-lg transition-colors"
            >
              {t('purchaseOrders.mobile.actions')}
            </button>
          )
        }
      >
        {active && (
          <div className="px-5 py-4 space-y-3 text-sm">
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('purchaseOrders.mobile.status')}</span>
              <span className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium capitalize ${statusBadge[active.status] || ''}`}>
                {statusLabels[active.status] || active.status}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('purchaseOrders.mobile.orderDate')}</span>
              <span className="text-foreground">{formatDate(active.order_date)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('purchaseOrders.mobile.expected')}</span>
              <span className="text-foreground">{active.expected_date ? formatDate(active.expected_date) : '-'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('purchaseOrders.mobile.items')}</span>
              <span className="text-foreground">{active.item_count}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('purchaseOrders.mobile.total')}</span>
              <span className="text-foreground font-semibold tabular-nums">{exact(parseFloat(active.total_amount))}</span>
            </div>
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={!!actionsFor}
        onClose={() => setActionsFor(null)}
        title={actionsFor?.po_number}
        actions={actionsFor ? buildActions(actionsFor) : []}
      />
    </>
  )
}
