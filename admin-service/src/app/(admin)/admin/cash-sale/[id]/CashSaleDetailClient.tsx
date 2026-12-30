'use client'

import { useEffect, useState } from 'react'
import { variantLabel } from '@/lib/catalog/product-label'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { ap } from '@/lib/shared/admin-path'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { NumberExplainButton } from '@/components/admin/site-controls/numbering/NumberExplain'
import { fmtQty } from '@/lib/shared/number-display'
import { FileDown } from 'lucide-react'
import { Badge, Card, DetailHeader, EmptyState, EntityPage, Field, Fields, badgeCls } from '@/components/admin/kit'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { ChangeLog } from '@/components/admin/change-log'
import { useLiveRefresh } from '@/lib/client/live-refresh'
import { TaxRows } from '@/components/shared/CheckoutTax'
import { orderTax } from '@/lib/shared/order-tax'
import CashSaleDetailLoading from './view/loading'

export default function CashSaleDetailClient({ id }: { id: string }) {
  const t = useTranslations('admin.commerce')
  const f = useStoreFormatters()
  // Abroad a sale carries no GST: no rate, taxable or tax columns and no CGST/SGST split.
  const india = useStoreIsIndia()
  const modeLabels: Record<string, string> = {
    cash: t('cashSale.modes.cash'),
    upi: 'UPI',
    upi_qr: t('cashSale.modes.upiQrShort'),
    card: t('cashSale.modes.card'),
    credit: t('cashSale.modes.credit'),
  }
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch(`/api/admin/cash-sale/${id}/detail`)
      .then(r => r.json())
      .then(j => {
        setData(j)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [id])
  useLiveRefresh(() => {
    fetch(`/api/admin/cash-sale/${id}/detail`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => j?.sale && setData(j))
      .catch(() => {})
  })

  if (!loading && !data?.sale) {
    return (
      <div className="p-4 sm:p-6">
        <EmptyState title={t('cashSale.detail.notFound')} action={{ label: t('cashSale.detail.backToInvoices'), href: ap('/admin/invoices') }} />
      </div>
    )
  }

  if (loading || !data?.sale) {
    return <CashSaleDetailLoading />
  }

  const s = data.sale
  const items: any[] = data.items || []
  const th = 'px-4 py-2.5 text-xs font-medium'
  const money = (v: string | null | undefined) => f.money(parseFloat(v || '0'))
  const saleDate = s.invoice_date || s.created_at
  // i18n-keys: admin.commerce.cashSale.paymentStatus.*
  const status = ['paid', 'unpaid', 'refunded', 'cancelled'].includes(s.payment_status) ? t(`cashSale.paymentStatus.${s.payment_status}`) : s.payment_status

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap('/admin/invoices'), label: t('cashSale.detail.back') }}
          title={<span className="font-mono [overflow-wrap:anywhere]">{s.invoice_number || s.sale_number}</span>}
          status={
            <>
              <Badge tone="amber">{t('cashSale.badge')}</Badge>
              <span className={badgeCls(s.payment_status === 'paid' ? 'green' : 'red')}>{status}</span>
            </>
          }
          actions={
            <>
              <NumberExplainButton number={s.sale_number || ''} />
              <ShareMenu record={{ kind: 'cash_sale', id: s.id }} title={s.invoice_number || s.sale_number} />
              <a href={`/api/admin/cash-sale/${s.id}/receipt`} target="_blank" rel="noopener noreferrer" className={`control-md bg-accent-500 font-medium text-white hover:bg-accent-600 ${phoneIcon}`}>
                <FileDown className="h-4 w-4" />
                {t('cashSale.modal.receiptPdf')}
              </a>
            </>
          }
        />
      }
      main={
        <>
          <Card title={t('cashSale.detail.lineItems')} flush>
            <div className="overflow-x-auto">
              <table className="table-stack w-full text-sm">
                <thead>
                  <tr className="border-y border-border-default bg-surface-secondary/50 text-foreground-muted">
                    <th className={`${th} text-start`}>{t('cashSale.detail.item')}</th>
                    {india && <th className={`${th} hidden text-end xl:table-cell`}>{t('cashSale.detail.gstPercent')}</th>}
                    <th className={`${th} text-end`}>{t('cashSale.detail.qty')}</th>
                    <th className={`${th} text-end`}>{t('cashSale.detail.unitPrice')}</th>
                    {india && (
                      <>
                        <th className={`${th} hidden text-end sm:table-cell`}>{t('cashSale.detail.taxable')}</th>
                        <th className={`${th} hidden text-end xl:table-cell`}>{t('cashSale.detail.tax')}</th>
                      </>
                    )}
                    <th className={`${th} text-end`}>{t('cashSale.detail.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item: any, idx: number) => (
                    <tr key={idx} className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40">
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground break-words">{item.product_name}</div>
                        {variantLabel(item) && <div className="text-xs text-foreground-secondary">{variantLabel(item)}</div>}
                        {Number(item.discount_amount) > 0 && <div className="text-xs tabular-nums text-foreground-secondary">{t('orders.amounts.discount')} -{money(item.discount_amount)}</div>}
                      </td>
                      {india && <td data-label={t('cashSale.detail.gstPercent')} className="hidden px-4 py-3 text-end text-xs tabular-nums text-foreground-secondary xl:table-cell">{Number(item.gst_rate)}%</td>}
                      <td data-label={t('cashSale.detail.qty')} className="px-4 py-3 text-end tabular-nums text-foreground">{fmtQty(item.quantity)}</td>
                      <td data-label={t('cashSale.detail.unitPrice')} className="px-4 py-3 text-end tabular-nums text-foreground">{f.money(parseFloat(item.unit_price))}</td>
                      {india && (
                        <>
                          <td data-label={t('cashSale.detail.taxable')} className="hidden px-4 py-3 text-end tabular-nums text-foreground-secondary sm:table-cell">{money(item.taxable_amount)}</td>
                          <td data-label={t('cashSale.detail.tax')} className="hidden px-4 py-3 text-end tabular-nums text-foreground-secondary xl:table-cell">
                            {f.money(parseFloat(item.cgst_amount || '0') + parseFloat(item.sgst_amount || '0') + parseFloat(item.igst_amount || '0'))}
                          </td>
                        </>
                      )}
                      <td data-label={t('cashSale.detail.total')} className="px-4 py-3 text-end font-semibold tabular-nums text-foreground">{f.money(parseFloat(item.total_price))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-border-default px-4 py-3">
              <div className="ms-auto max-w-xs space-y-1.5 text-sm tabular-nums">
                {india && (
                  <>
                    <div className="flex justify-between gap-8">
                      <span className="text-foreground-secondary">{t('cashSale.detail.taxableAmount')}</span>
                      <span className="text-foreground">{money(s.taxable_amount)}</span>
                    </div>
                    {parseFloat(s.igst_amount || '0') > 0 ? (
                      <div className="flex justify-between gap-8">
                        {/* i18n-ignore */}
                        <span className="text-foreground-secondary">IGST</span>
                        <span className="text-foreground">{f.money(parseFloat(s.igst_amount))}</span>
                      </div>
                    ) : (
                      <>
                        {parseFloat(s.cgst_amount || '0') > 0 && (
                          <div className="flex justify-between gap-8">
                            {/* i18n-ignore */}
                            <span className="text-foreground-secondary">CGST</span>
                            <span className="text-foreground">{f.money(parseFloat(s.cgst_amount))}</span>
                          </div>
                        )}
                        {parseFloat(s.sgst_amount || '0') > 0 && (
                          <div className="flex justify-between gap-8">
                            {/* i18n-ignore */}
                            <span className="text-foreground-secondary">SGST</span>
                            <span className="text-foreground">{f.money(parseFloat(s.sgst_amount))}</span>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
                <TaxRows tax={orderTax(s.tax_lines, s.prices_include_tax)} place="above" />
                <div className="flex justify-between gap-8 border-t border-border-default pt-1.5">
                  <span className="font-semibold text-foreground">{t('cashSale.detail.total')}</span>
                  <span className="text-base font-bold text-foreground">{f.money(parseFloat(s.total_amount))}</span>
                </div>
                <TaxRows tax={orderTax(s.tax_lines, s.prices_include_tax)} place="below" />
              </div>
            </div>
          </Card>
          {s.notes && (
            <Card title={t('cashSale.fields.notes')}>
              <p className="text-sm text-foreground break-words">{s.notes}</p>
            </Card>
          )}
        </>
      }
      aside={
        <>
          <Card title={t('cashSale.detail.saleDetails')}>
            <Fields cols={1}>
              <Field label={t('cashSale.detail.invoiceNo')} value={s.invoice_number} mono />
              <Field label={t('cashSale.detail.saleNo')} value={s.sale_number} mono />
              <Field label={t('cashSale.detail.date')} value={(saleDate && f.date(saleDate)) || '—'} />
              <Field label={t('cashSale.detail.payment')} value={modeLabels[s.payment_mode] || s.payment_mode} />
            </Fields>
          </Card>
          <Card title={t('cashSale.detail.customer')}>
            <Fields cols={1}>
              <Field label={t('cashSale.detail.name')} value={s.customer_name || t('cashSale.walkInCustomer')} />
            </Fields>
          </Card>
          <ChangeLog kind="cash_sale" id={id} variant="compact" version={s.updated_at} />
        </>
      }
    />
  )
}
