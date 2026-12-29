'use client'

import { badgeCls } from '@/components/admin/kit/tones'
import { PAYMENT_STATUS } from '@/components/admin/kit/status'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { formatNumber } from '@jeffi/i18n'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { moneyText } from '@/lib/orders/store-money'
import { useAp } from '@/contexts/AdminHostContext'
import MobileListCard from '@/components/admin/mobile/MobileListCard'
import MobileDetailSheet from '@/components/admin/mobile/MobileDetailSheet'
import MobileActionSheet, { type MobileAction } from '@/components/admin/mobile/MobileActionSheet'
import Ltr from '@/components/ui/Ltr'

interface CashSale {
  id: string
  order_number: string
  invoice_number: string | null
  invoice_date: string
  customer_name: string
  total_amount: string
  taxable_amount: string
  cgst_amount: string
  sgst_amount: string
  igst_amount: string
  payment_status: string
  status: string
  notes: string | null
  pdf_url: string | null
}

interface Props {
  sales: CashSale[]
  canWrite: boolean
  cancellingId: string | null
  paymentColors: Record<string, string>
  onCancel: (id: string) => void | Promise<void>
}

function fmt(n: number) {
  return formatNumber(n, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function CashSaleMobileList({ sales, canWrite, cancellingId, paymentColors, onCancel }: Props) {
  const ap = useAp()
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  const india = useStoreIsIndia()
  const currency = useStoreConfig().region?.currency
  const cur = (v: string) => moneyText(parseFloat(v), currency, fmt(parseFloat(v)))
  const fmtDate = (s: string) => (s ? f.date(s) : '')
  const [active, setActive] = useState<CashSale | null>(null)
  // The action sheet takes the details sheet's place: one sheet at a time.
  const [actionsFor, setActionsFor] = useState<CashSale | null>(null)

  function buildActions(sale: CashSale): MobileAction[] {
    const actions: MobileAction[] = [
      {
        key: 'pdf',
        label: t('cashSale.mobile.downloadPdf'),
        onSelect: () => {
          window.open(`/api/admin/cash-sale/${sale.id}/receipt`, '_blank', 'noreferrer')
        },
      },
      {
        key: 'detail',
        label: t('cashSale.mobile.viewDetail'),
        href: ap(`/admin/cash-sale/${sale.id}/view`),
      },
    ]
    if (sale.status !== 'cancelled' && canWrite) {
      actions.push({
        key: 'cancel',
        label: cancellingId === sale.id ? t('cashSale.mobile.cancelling') : t('cashSale.mobile.cancelSale'),
        danger: true,
        disabled: cancellingId === sale.id,
        onSelect: () => onCancel(sale.id),
      })
    }
    return actions
  }

  return (
    <>
      {sales.map(sale => (
        <MobileListCard
          key={sale.id}
          ownId={sale.id}
          ariaLabel={t('cashSale.mobile.openSale', { number: sale.invoice_number || sale.order_number })}
          href={ap(`/admin/cash-sale/${sale.id}/view`)}
          name={sale.invoice_number || sale.order_number}
          onTap={() => setActive(sale)}
        >
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="font-mono font-semibold text-sm text-foreground [overflow-wrap:anywhere] block">
                  {sale.invoice_number || '-'}
                </span>
                <span className="text-xs text-foreground-muted font-mono"><Ltr>{sale.order_number}</Ltr></span>
              </div>
              <span className="shrink-0 font-semibold text-foreground text-sm tabular-nums">
                {cur(sale.total_amount)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-foreground">{t('cashSale.walkInCustomer')}</span>
              <span className="text-xs text-foreground-muted shrink-0">{fmtDate(sale.invoice_date)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={paymentColors[sale.payment_status] || ''}
              >
                {PAYMENT_STATUS[sale.payment_status]?.label ?? sale.payment_status}
              </span>
              {sale.status === 'cancelled' && (
                <span className={badgeCls('red')}>
                  {tc('status.cancelled')}
                </span>
              )}
            </div>
          </div>
        </MobileListCard>
      ))}

      <MobileDetailSheet
        open={!!active}
        onClose={() => setActive(null)}
        title={active ? active.invoice_number || active.order_number : ''}
        subtitle={active ? fmtDate(active.invoice_date) : undefined}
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
              {t('cashSale.mobile.actions')}
            </button>
          )
        }
      >
        {active && (
          <div className="px-5 py-4 space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              <span
                className={paymentColors[active.payment_status] || ''}
              >
                {PAYMENT_STATUS[active.payment_status]?.label ?? active.payment_status}
              </span>
              {active.status === 'cancelled' && (
                <span className={badgeCls('red')}>
                  {tc('status.cancelled')}
                </span>
              )}
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('cashSale.fields.order')}</span>
              <span className="text-foreground font-mono"><Ltr>{active.order_number}</Ltr></span>
            </div>
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('cashSale.columns.customer')}</span>
              <span className="text-foreground font-medium">{t('cashSale.walkInCustomer')}</span>
            </div>
            {india && parseFloat(active.taxable_amount) > 0 && (
              <div className="flex justify-between">
                <span className="text-foreground-secondary">{t('cashSale.detail.taxable')}</span>
                <span className="text-foreground">{cur(active.taxable_amount)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-foreground-secondary">{t('cashSale.fields.total')}</span>
              <span className="text-foreground font-semibold">{cur(active.total_amount)}</span>
            </div>
            {active.notes && (
              <div className="border-t border-border-default pt-3">
                <p className="text-xs text-foreground-muted uppercase tracking-wide mb-1">{t('cashSale.fields.notes')}</p>
                <p className="text-foreground break-words">{active.notes}</p>
              </div>
            )}
          </div>
        )}
      </MobileDetailSheet>

      <MobileActionSheet
        open={!!actionsFor}
        onClose={() => setActionsFor(null)}
        title={actionsFor ? actionsFor.invoice_number || actionsFor.order_number : undefined}
        actions={actionsFor ? buildActions(actionsFor) : []}
      />
    </>
  )
}
