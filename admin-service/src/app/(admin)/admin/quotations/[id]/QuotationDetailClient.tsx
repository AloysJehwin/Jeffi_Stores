'use client'

import { useEffect, useState } from 'react'
import { Download, ExternalLink, Pencil } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { addressInOneLine } from '@/lib/site/address-lines'
import { ap } from '@/lib/shared/admin-path'
import ShareMenu from '@/components/admin/share/ShareMenu'
import TextOnWhatsAppButton from '@/components/admin/whatsapp/TextOnWhatsAppButton'
import { NumberExplainButton } from '@/components/admin/site-controls/numbering/NumberExplain'
import { useConfirm } from '@/contexts/ConfirmContext'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useAgentChanges } from '@/lib/client/agent-events'
import { ActionButton, Card, DetailHeader, EmptyState, EntityPage, Field, Fields, PageBody, QUOTATION_STATUS, StatusBadge, badgeCls, useActionToast, type KitAction } from '@/components/admin/kit'
import { ChangeLog } from '@/components/admin/change-log'
import RecordReplies from '@/components/admin/replies/RecordReplies'
import SendOnWhatsAppButton from '@/components/admin/whatsapp/SendOnWhatsAppButton'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { TaxRows } from '@/components/shared/CheckoutTax'
import { orderTax } from '@/lib/shared/order-tax'
import QuotationDetailLoading from './view/loading'
import TranslatableText from '@/components/shared/TranslatableText'
import Ltr from '@/components/ui/Ltr'

const th = 'px-4 py-2.5 text-xs font-medium text-foreground-muted whitespace-nowrap'

export default function QuotationDetailClient({ id }: { id: string }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const f = useStoreFormatters()
  // HSN and the GST rate are India's.
  const india = useStoreIsIndia()
  const region = useStoreConfig().region
  const day = (s: string) => (s ? f.date(s) || '—' : '—')
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [finalizing, setFinalizing] = useState(false)
  const toast = useActionToast()
  const confirm = useConfirm()
  const canWrite = useCanWrite('quotations')
  const [nonce, setNonce] = useState(0)
  useAgentChanges(() => setNonce(n => n + 1))

  useEffect(() => {
    fetch(`/api/admin/quotations/${id}`)
      .then(r => r.json())
      .then(j => {
        // A reload (live refresh, agent change) that fails keeps the quotation shown.
        if (nonce > 0 && !j?.quotation) return
        setData(j)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [id, nonce])

  async function finalize() {
    const ok = await confirm({
      title: t('quotations.detail.finalizeTitle'),
      message: t('quotations.detail.finalizeMessage'),
      confirmLabel: t('quotations.detail.yesFinalize'),
      cancelLabel: tc('actions.cancel'),
    })
    if (!ok) return
    setFinalizing(true)
    try {
      const res = await fetch(`/api/admin/quotations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'final' }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || t('quotations.detail.finalizeFailed'))
      setData((prev: any) => ({ ...prev, quotation: json.quotation }))
      // Final either way; say so when its mail did not go.
      if (json.emailed === false) toast.warning(t('quotations.toast.finalNotEmailed', { reason: String(json.emailError || '') }))
    } catch (e: any) {
      toast.error(e.message || t('quotations.detail.finalizeFailed'))
    } finally {
      setFinalizing(false)
    }
  }

  if (!loading && !data?.quotation) {
    return (
      <PageBody>
        <EmptyState title={t('quotations.detail.notFound')} action={{ label: t('quotations.detail.backToList'), href: ap('/admin/quotations') }} />
      </PageBody>
    )
  }

  if (loading || !data?.quotation) {
    return <QuotationDetailLoading />
  }

  const q = data.quotation
  const items: any[] = data.items || []

  // Recompute totals from items when stored values are zero (e.g. legacy RFQ-converted quotations)
  const computedSubtotal = items.reduce((s, i) => s + parseFloat(i.amount || '0'), 0)
  const computedCgst = items.reduce(
    (s, i) => s + (parseFloat(i.amount || '0') * parseFloat(i.gst_rate || '0')) / 200,
    0
  )
  const computedSgst = computedCgst
  const storedSubtotal = parseFloat(q.subtotal || '0')
  const subtotal = storedSubtotal > 0 ? storedSubtotal : computedSubtotal
  const cgstAmount = storedSubtotal > 0 ? parseFloat(q.cgst_amount || '0') : computedCgst
  const sgstAmount = storedSubtotal > 0 ? parseFloat(q.sgst_amount || '0') : computedSgst
  const igstAmount = storedSubtotal > 0 ? parseFloat(q.igst_amount || '0') : 0
  const totalAmount =
    storedSubtotal > 0 ? parseFloat(q.total_amount || '0') : computedSubtotal + computedCgst + computedSgst

  const secondary: KitAction[] = []
  if (q.status === 'draft' && !q.from_rfq) secondary.push({ key: 'edit', label: tc('actions.edit'), icon: Pencil, compact: true, href: ap(`/admin/quotations?view=editor&edit=${q.id}`) })
  if (q.converted_order_id) secondary.push({ key: 'invoice', label: t('quotations.detail.viewInvoice'), icon: ExternalLink, compact: true, href: ap(`/admin/invoices/${q.converted_order_id}/view`) })
  const addr = (line1: any, line2: any, city: any, state: any, pincode: any) =>
    india || !region ? [line1, line2, city, state, pincode].filter(Boolean).join(', ') : addressInOneLine({ line1, line2, city, state, postal_code: pincode }, region.country)
  const totalsRow = (label: string, value: string) => (
    <div className="flex justify-between gap-8">
      <span className="text-foreground-muted">{label}</span>
      <span className="tabular-nums text-foreground">{value}</span>
    </div>
  )

  return (
    <EntityPage
      header={
        <DetailHeader
          back={{ href: ap('/admin/quotations'), label: t('quotations.noun') }}
          title={<span className="font-mono [overflow-wrap:anywhere]"><Ltr>{q.quote_number}</Ltr></span>}
          status={
            <span className="inline-flex flex-wrap items-center gap-2">
              <StatusBadge status={q.status} map={QUOTATION_STATUS} />
              {q.customer_response && <span className={badgeCls(q.customer_response === 'accepted' ? 'green' : 'muted')}>{q.customer_response === 'accepted' ? t('quotations.detail.customerAccepted') : t('quotations.detail.customerDeclined')}</span>}
            </span>
          }
          identifiers={[{ label: t('quotations.cols.date'), value: day(q.quote_date || q.created_at) }]}
          secondary={secondary}
          actions={
            <>
              <NumberExplainButton number={q.quote_number || ''} />
              <ShareMenu record={{ kind: 'quotation', id: q.id }} title={q.quote_number} />
              {q.status === 'draft' && q.from_rfq && canWrite && <ActionButton variant="primary" action={{ label: finalizing ? t('quotations.detail.finalizing') : t('quotations.detail.finalizeQuotation'), busy: finalizing, onClick: finalize }} />}
              {q.status !== 'draft' && <SendOnWhatsAppButton doc="quotation" id={q.id} scope="quotations" />}
              {(q.consignee_phone || q.buyer_phone) && <TextOnWhatsAppButton kind="quotation" id={q.id} />}
              <a href={`/api/admin/quotations/${q.id}/pdf`} target="_blank" rel="noopener noreferrer" aria-label={t('quotations.downloadPdf')} title={t('quotations.downloadPdf')} className={`control-md bg-accent-500 font-medium text-white hover:bg-accent-600 ${phoneIcon}`}>
                <Download className="h-4 w-4" />
                {t('quotations.downloadPdf')}
              </a>
            </>
          }
        />
      }
      main={
        <>
          <Card title={t('quotations.detail.lineItems')} flush>
            <div className="divide-y divide-border-default/60 md:hidden">
              {items.map((item: any, idx: number) => (
                <div key={idx} className="space-y-1 px-4 py-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium text-foreground break-words">{item.description}</div>
                      {!item.product_id && <span className={badgeCls('amber')}>{t('quotations.detail.custom')}</span>}
                    </div>
                    <span className="shrink-0 whitespace-nowrap text-end font-semibold tabular-nums text-foreground">{f.money(parseFloat(item.amount))}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-foreground-secondary">
                    <span className="tabular-nums">{t('quotations.detail.qtyPrice', { qty: parseFloat(item.quantity), unit: item.unit || 'PCS', price: f.money(parseFloat(item.rate)) })}</span>
                    {india && <span>GST {Number(item.gst_rate)}%</span>}
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-border-default bg-surface-secondary/50">
                    <th className={`${th} text-start`}>{t('quotations.detail.cols.item')}</th>
                    {india && (
                      <>
                        {/* i18n-ignore */}
                        <th className={`${th} text-center`}>HSN</th>
                        {/* i18n-ignore */}
                        <th className={`${th} text-end`}>GST%</th>
                      </>
                    )}
                    <th className={`${th} text-center`}>{t('quotations.detail.cols.unit')}</th>
                    <th className={`${th} text-end`}>{t('quotations.detail.cols.qty')}</th>
                    <th className={`${th} text-end`}>{t('quotations.form.rate')}</th>
                    <th className={`${th} text-end`}>{t('quotations.detail.cols.disc')}</th>
                    <th className={`${th} text-end`}>{t('quotations.detail.cols.amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item: any, idx: number) => (
                    <tr key={idx} className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40">
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">{item.description}</div>
                        {!item.product_id && <span className={badgeCls('amber')}>{t('quotations.detail.custom')}</span>}
                      </td>
                      {india && <td className="px-4 py-3 text-center font-mono text-xs text-foreground-secondary">{item.hsn_code || '—'}</td>}
                      {india && <td className="px-4 py-3 text-end text-xs tabular-nums text-foreground-secondary">{Number(item.gst_rate)}%</td>}
                      <td className="px-4 py-3 text-center text-xs text-foreground-secondary">{item.unit || 'PCS'}</td>
                      <td className="px-4 py-3 text-end tabular-nums text-foreground">
                        {parseFloat(item.quantity)}
                        {item.sell_unit_dimension === 'count' && Number(item.sell_unit_factor) > 1 && (
                          <span className="ms-1 text-xs text-foreground-secondary">
                            × {parseFloat(item.sell_unit_factor)} = <span className="font-semibold text-foreground">{t('quotations.detail.pcs', { count: Math.round(Number(item.quantity) * Number(item.sell_unit_factor)) })}</span>
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-end tabular-nums text-foreground">{f.money(parseFloat(item.rate))}</td>
                      <td className="px-4 py-3 text-end tabular-nums text-foreground-secondary">{Number(item.discount_pct) ? `${Number(item.discount_pct)}%` : '—'}</td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums text-foreground">{f.money(parseFloat(item.amount))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-border-default px-4 py-3">
              <div className="ms-auto max-w-xs space-y-1.5 text-sm">
                {totalsRow(t('quotations.subtotal'), f.money(subtotal))}
                {cgstAmount > 0 && totalsRow('CGST', f.money(cgstAmount))}
                {sgstAmount > 0 && totalsRow('SGST', f.money(sgstAmount))}
                {igstAmount > 0 && totalsRow('IGST', f.money(igstAmount))}
                <TaxRows tax={orderTax(q.tax_lines, q.prices_include_tax)} place="above" />
                <div className="flex justify-between gap-8 border-t border-border-default pt-1.5">
                  <span className="font-semibold text-foreground">{t('quotations.cols.total')}</span>
                  <span className="text-base font-bold tabular-nums text-foreground">{f.money(totalAmount)}</span>
                </div>
                <TaxRows tax={orderTax(q.tax_lines, q.prices_include_tax)} place="below" />
              </div>
            </div>
          </Card>
          {q.notes && (
            <Card title={t('quotations.detail.notes')}>
              <p className="text-sm text-foreground break-words">
                <TranslatableText text={q.notes} kind="quotation_note" id={q.id} endpoint="/api/admin/business/translate" />
              </p>
            </Card>
          )}
          <RecordReplies entityType="quotations" entityId={id} canWrite={canWrite} />
          <ChangeLog kind="quotation" id={id} version={q.updated_at} />
        </>
      }
      aside={
        <>
          <Card title={t('quotations.detail.details')}>
            <Fields cols={1}>
              <Field label={t('quotations.cols.quoteNo')} value={q.quote_number} mono copy={q.quote_number || undefined} />
              <Field label={t('quotations.cols.date')} value={day(q.quote_date || q.created_at)} />
              <Field label={t('quotations.cols.status')} value={<StatusBadge status={q.status} map={QUOTATION_STATUS} />} />
              {q.converted_order_id && (
                <Field
                  label={t('quotations.detail.converted')}
                  value={
                    <a href={ap(`/admin/invoices/${q.converted_order_id}/view`)} className="text-xs font-medium text-accent-500 hover:underline">
                      {t('quotations.detail.viewInvoiceExternal')}
                    </a>
                  }
                />
              )}
            </Fields>
          </Card>
          <Card title={t('quotations.cols.consignee')}>
            <Fields cols={1}>
              <Field label={t('quotations.detail.name')} value={q.consignee_name} />
              {q.consignee_phone && <Field label={t('quotations.cols.phone')} value={q.consignee_phone} />}
              {q.consignee_email && <Field label={t('quotations.detail.email')} value={q.consignee_email} />}
              {q.consignee_gstin && <Field label={india ? 'GSTIN' : t('financial.abroad.taxId')} value={q.consignee_gstin} mono />}
              {q.consignee_addr1 && <Field label={t('quotations.form.address')} value={addr(q.consignee_addr1, q.consignee_addr2, q.consignee_city, q.consignee_state, q.consignee_pincode)} />}
            </Fields>
          </Card>
          {!q.buyer_same && q.buyer_name && (
            <Card title={t('quotations.form.buyer')}>
              <Fields cols={1}>
                <Field label={t('quotations.detail.name')} value={q.buyer_name} />
                {q.buyer_phone && <Field label={t('quotations.cols.phone')} value={q.buyer_phone} />}
                {q.buyer_gstin && <Field label={india ? 'GSTIN' : t('financial.abroad.taxId')} value={q.buyer_gstin} mono />}
                {q.buyer_addr1 && <Field label={t('quotations.form.address')} value={addr(q.buyer_addr1, q.buyer_addr2, q.buyer_city, q.buyer_state, q.buyer_pincode)} />}
              </Fields>
            </Card>
          )}
        </>
      }
    />
  )
}
