'use client'

import { useEffect, useState } from 'react'
import { variantLabel } from '@/lib/catalog/product-label'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { DEFAULT_CURRENCY } from '@jeffi/i18n'
import { isRegistered } from '@jeffi/gst/src/e-invoice'
import { Check, Download, ExternalLink, Pencil, QrCode } from 'lucide-react'
import CopySku from '@/components/ui/CopySku'
import { ap } from '@/lib/shared/admin-path'
import ShareMenu from '@/components/admin/share/ShareMenu'
import TextOnWhatsAppButton from '@/components/admin/whatsapp/TextOnWhatsAppButton'
import { useStoreConfig } from '@/contexts/StoreConfigContext'
import { useStoreFormatters } from '@/hooks/useStoreFormatters'
import { useStoreIsIndia } from '@/hooks/useStoreIsIndia'
import { addressInOneLine } from '@/lib/site/address-lines'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useAgentChanges } from '@/lib/client/agent-events'
import { fmtQty } from '@/lib/shared/number-display'
import { savedLinePrice } from '@/lib/documents/saved-line'
import {
  ActionButton,
  Badge,
  Card,
  DetailHeader,
  Dialog,
  EmptyState,
  EntityPage,
  Field,
  Fields,
  PageBody,
  PAYMENT_STATUS,
  StatusBadge,
  badgeCls,
  useActionToast,
  type KitAction,
} from '@/components/admin/kit'
import { ChangeLog } from '@/components/admin/change-log'
import RecordReplies from '@/components/admin/replies/RecordReplies'
import SendOnWhatsAppButton from '@/components/admin/whatsapp/SendOnWhatsAppButton'
import { phoneIcon } from '@/components/admin/kit/phone-icon'
import { TaxRows } from '@/components/shared/CheckoutTax'
import { orderTax } from '@/lib/shared/order-tax'
import InvoiceDetailLoading from './view/loading'
import Ltr from '@/components/ui/Ltr'

const th = 'px-4 py-2.5 text-xs font-medium text-foreground-muted whitespace-nowrap'

export default function InvoiceDetailClient({ id }: { id: string }) {
  const t = useTranslations('admin.commerce')
  const tc = useTranslations('common')
  const locale = useLocale()
  const f = useStoreFormatters()
  // HSN, the GST rate and the taxable and tax columns are India's.
  const india = useStoreIsIndia()
  const day = (s: string) => (s ? f.date(s) || '—' : '—')
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [qrLoading, setQrLoading] = useState(false)
  const toast = useActionToast()
  const { identity: { name: storeName }, region } = useStoreConfig()
  const [qrImageUrl, setQrImageUrl] = useState<string | null>(null)
  const [qrModalOpen, setQrModalOpen] = useState(false)
  const [finalizing, setFinalizing] = useState(false)
  const [amendDraft, setAmendDraft] = useState<{ id: string; order_number: string } | null | undefined>(undefined)
  const [amending, setAmending] = useState(false)
  const router = useRouter()
  const canWrite = useCanWrite('invoices')

  // Quiet (live refresh, an agent change): a failed answer keeps the invoice shown.
  function loadData(quiet = false) {
    return fetch(`/api/admin/invoices/${id}/detail`)
      .then(r => r.json())
      .then(j => {
        if (j.redirect) {
          router.replace(j.redirect)
          return
        }
        if (quiet && !j?.order) return
        setData(j)
        setQrImageUrl(j.order?.razorpay_qr_image_url || null)
        setLoading(false)
        // Check for amendment draft only for finalized invoices
        if (j.order?.invoice_number && j.order?.status !== 'draft') {
          fetch(`/api/admin/invoices/${id}/amendment-draft`, { credentials: 'include' })
            .then(r => (r.ok ? r.json() : null))
            .then(d => {
              setAmendDraft(d?.draft ?? null)
            })
            .catch(() => {
              setAmendDraft(null)
            })
        } else {
          setAmendDraft(null)
        }
        return j
      })
      .catch(() => {
        setLoading(false)
      })
  }

  useEffect(() => {
    loadData()
  }, [id, router])
  useAgentChanges(() => void loadData(true))

  // Poll every 4s while QR is shown and payment is unpaid
  useEffect(() => {
    const order = data?.order
    if (!order || order.payment_mode !== 'upi_qr' || order.payment_status === 'paid') return
    const interval = setInterval(async () => {
      const j = await fetch(`/api/admin/invoices/${id}/detail`)
        .then(r => r.json())
        .catch(() => null)
      if (!j?.order) return
      if (j.order.payment_status === 'paid') {
        setData(j)
        clearInterval(interval)
      }
    }, 4000)
    return () => clearInterval(interval)
  }, [id, data?.order?.payment_status, data?.order?.payment_mode])

  async function generateQr() {
    if (!data?.order) return
    setQrLoading(true)
    try {
      const res = await fetch('/api/admin/razorpay/qr', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: data.order.id,
          amountPaise: Math.round(parseFloat(data.order.total_amount) * 100),
          description: `${storeName} Invoice ${data.order.invoice_number}`,
        }),
      })
      const json = await res.json()
      if (res.ok && json.qrImageUrl) {
        setQrImageUrl(json.qrImageUrl)
        setQrModalOpen(true)
      } else toast.error(json.error || t('invoices.detail.qrFailed'))
    } finally {
      setQrLoading(false)
    }
  }

  async function finalizeInvoice() {
    setFinalizing(true)
    try {
      const res = await fetch(`/api/admin/invoices/drafts/${id}/finalize`, {
        method: 'POST',
        credentials: 'include',
      })
      const json = await res.json()
      if (!res.ok) {
        toast.error(json.error || t('invoices.toast.finalizeFailed'))
        return
      }
      // Final either way; say so when its mail did not go.
      if (json.emailed === false)
        toast.warning(t('invoices.toast.finalizedNotEmailed', { number: json.invoiceNumber || '', reason: String(json.emailError || '') }))
      await loadData()
    } catch {
      toast.error(t('invoices.detail.finalizeInvoiceFailed'))
    } finally {
      setFinalizing(false)
    }
  }

  async function createAmendmentDraft() {
    setAmending(true)
    try {
      const res = await fetch(`/api/admin/invoices/${id}/amendment-draft`, {
        method: 'POST',
        credentials: 'include',
      })
      const json = await res.json()
      // 409: the amendment draft already exists and is yours; 423: someone else holds it (read-only).
      if (!res.ok && !((res.status === 409 || res.status === 423) && json.draftId)) {
        toast.error(json.error || t('invoices.detail.amendFailed'))
        return
      }
      if (res.status === 423) toast.info(json.error)
      router.push(ap(`/admin/invoices/${json.draftId}/view`))
    } catch {
      toast.error(t('invoices.detail.amendFailed'))
    } finally {
      setAmending(false)
    }
  }

  if (!loading && !data?.order) {
    return (
      <PageBody>
        <EmptyState title={t('invoices.detail.notFound')} action={{ label: t('invoices.detail.backToList'), href: ap('/admin/invoices') }} />
      </PageBody>
    )
  }

  if (loading || !data?.order) {
    return <InvoiceDetailLoading />
  }

  const o = data.order
  const items: any[] = data.items || []
  const isVoided = o.status === 'cancelled' || o.status === 'returned'
  const showQrSection = o.payment_mode === 'upi_qr' && o.payment_status !== 'paid'

  const secondary: KitAction[] = []
  if (o.status === 'draft' && (o.source === 'offline' || o.draft_of_id)) secondary.push({ key: 'edit', label: tc('actions.edit'), icon: Pencil, compact: true, href: ap(`/admin/invoices?view=edit&edit=${o.id}`) })
  if (showQrSection && canWrite)
    secondary.push({ key: 'qr', label: qrLoading ? t('invoices.detail.generating') : 'QR', icon: QrCode, compact: true, busy: qrLoading, onClick: () => (qrImageUrl ? setQrModalOpen(true) : generateQr()) })
  const correctable = !!o.invoice_number && o.status !== 'draft' && o.source !== 'online' && !isVoided && canWrite
  if (correctable && !isRegistered(o) && amendDraft === null)
    secondary.push({ key: 'amend', label: amending ? t('invoices.form.creating') : t('invoices.detail.amend'), busy: amending, onClick: createAmendmentDraft })
  secondary.push({ key: 'order', label: t('invoices.detail.viewOrder'), icon: ExternalLink, compact: true, href: ap(`/admin/orders/${o.id}/view`) })

  const qty = (item: any) => {
    const orderedQty = Number(item.quantity)
    const isCount = item.sell_unit_dimension === 'count'
    const factor = item.sell_unit_factor ? Number(item.sell_unit_factor) : 1
    const unitLabel = item.buy_unit && item.buy_unit !== 'unit' ? item.buy_unit : null
    if (isCount && unitLabel && factor > 1) return t('invoices.detail.qtyWithPcs', { qty: fmtQty(orderedQty), unit: unitLabel, pcs: fmtQty(orderedQty * factor) })
    if (unitLabel && !isCount) return `${fmtQty(orderedQty)} ${unitLabel}`
    return fmtQty(orderedQty)
  }

  // Price and discount of one kind, so that a row comes to its total; discount_amount is kept without the GST.
  const priceOf = (item: any) => {
    if (!(parseFloat(item.discount_amount || '0') > 0)) return { price: parseFloat(item.unit_price), off: 0 }
    const { price } = savedLinePrice(item, region?.currency ?? DEFAULT_CURRENCY)
    return { price, off: price * Number(item.quantity) * Math.max(Number(item.sold_unit_factor) || 1, 1) - parseFloat(item.total_price) }
  }

  const totalsRow = (label: string, value: React.ReactNode, cls = 'text-foreground') => (
    <div className="flex justify-between gap-8">
      <span className="text-foreground-muted">{label}</span>
      <span className={`tabular-nums ${cls}`}>{value}</span>
    </div>
  )

  const hasItemDiscount = items.some(it => priceOf(it).off > 0)
  const dated = day(o.invoice_date || o.amends?.invoice_date || o.created_at)

  return (
    <>
      <Dialog open={qrModalOpen} onClose={() => setQrModalOpen(false)} size="sm" title={`UPI QR — ${f.money(parseFloat(o.total_amount))}`} description={t('invoices.detail.qrHint')}>
        <div className="flex flex-col items-center gap-4">
          {qrLoading ? (
            <div className="flex h-52 w-52 items-center justify-center">
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-accent-500 border-t-transparent" />
            </div>
          ) : qrImageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qrImageUrl} alt={t('invoices.detail.qrAlt')} className="h-52 w-52 rounded-lg object-contain" />
          ) : (
            <p className="text-sm text-foreground-secondary">{t('invoices.detail.noQr')}</p>
          )}
          <button type="button" onClick={generateQr} disabled={qrLoading} className="relative hit-44 text-xs text-foreground-secondary underline underline-offset-2 hover:text-foreground disabled:opacity-50">
            {qrLoading ? t('invoices.detail.regenerating') : t('invoices.detail.regenerate')}
          </button>
        </div>
      </Dialog>

      <EntityPage
        header={
          <DetailHeader
            back={{ href: ap('/admin/invoices'), label: t('invoices.noun') }}
            title={<span className="font-mono [overflow-wrap:anywhere]">{o.ajio_invoice ? t('invoices.detail.ajioTitle', { number: o.invoice_number || '' }) : o.invoice_number ? t('invoices.detail.title', { number: o.invoice_number }) : t('invoices.detail.draftTitle', { number: o.order_number })}</span>}
            status={
              <>
                {isVoided && <Badge tone="red">{o.status === 'cancelled' ? t('invoices.detail.statusCancelled') : t('invoices.detail.statusReturned')}</Badge>}
                <StatusBadge status={o.payment_status} map={PAYMENT_STATUS} />
              </>
            }
            identifiers={[
              { label: t('invoices.modal.order'), value: o.order_number, copy: true },
              { label: t('invoices.cols.date'), value: dated },
            ]}
            secondary={secondary}
            actions={
              <>
                <ShareMenu record={{ kind: 'invoice', id: o.id }} title={o.invoice_number || undefined} />
                {o.status === 'draft' && canWrite && <ActionButton action={{ label: finalizing ? t('invoices.form.finalizing') : t('invoices.detail.finalizeInvoice'), busy: finalizing, onClick: finalizeInvoice }} variant="primary" />}
                {o.status !== 'draft' && <SendOnWhatsAppButton doc="invoice" id={o.id} scope="invoices" />}
                {o.customer_phone && <TextOnWhatsAppButton kind="invoice" id={o.id} />}
                {!o.ajio_invoice && (
                  <a href={`/api/orders/${o.id}/invoice`} target="_blank" rel="noopener noreferrer" aria-label={t('invoices.detail.downloadPdf')} title={t('invoices.detail.downloadPdf')} className={`control-md bg-accent-500 font-medium text-white hover:bg-accent-600 ${phoneIcon}`}>
                    <Download className="h-4 w-4" />
                    {t('invoices.detail.downloadPdf')}
                  </a>
                )}
              </>
            }
          />
        }
        notices={
          correctable && isRegistered(o) ? (
            <p className="rounded-xl border border-border-default bg-surface-secondary px-4 py-3 text-sm text-foreground-secondary">{t('invoices.detail.registeredNote')}</p>
          ) : amendDraft ? (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-500/40 bg-blue-500/5 px-4 py-3 text-sm text-foreground">
              <span>{t('invoices.detail.amendPending')}</span>
              <a href={ap(`/admin/invoices/${amendDraft.id}/view`)} className="shrink-0 font-semibold text-accent-500 hover:underline">
                {t('invoices.detail.viewDraft', { number: amendDraft.order_number })}
              </a>
            </div>
          ) : o.amends?.invoice_number && (
            <p className="rounded-xl border border-blue-500/40 bg-blue-500/5 px-4 py-3 text-sm text-foreground">
              {t.rich('invoices.detail.amends', {
                number: o.amends.invoice_number,
                b: chunks => <a href={ap(`/admin/invoices/${o.amends.id}/view`)} className="font-semibold text-accent-500 hover:underline">{chunks}</a>,
              })}
            </p>
          )
        }
        main={
          <>
            <Card title={t('invoices.detail.lineItems')} flush>
              <div className="divide-y divide-border-default/60 md:hidden">
                {items.map((item: any, idx: number) => (
                  <div key={idx} className="space-y-1 px-4 py-3 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-foreground break-words">{item.product_name}</div>
                        {!item.product_id && <span className={badgeCls('amber')}>{t('invoices.detail.custom')}</span>}
                        {variantLabel(item) && <div className="text-xs text-foreground-secondary">{variantLabel(item)}</div>}
                        {item.product_sku && (
                          <div className="inline-flex max-w-full items-center gap-1 font-mono text-xs text-foreground-muted">
                            <span className="min-w-0 break-all"><Ltr>{item.product_sku}</Ltr></span>
                            <CopySku sku={item.product_sku} />
                          </div>
                        )}
                      </div>
                      <span className="shrink-0 whitespace-nowrap text-end font-semibold tabular-nums text-foreground">{f.money(parseFloat(item.total_price))}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-foreground-secondary">
                      <span className="tabular-nums">{t('invoices.detail.qtyPrice', { qty: qty(item), price: f.money(priceOf(item).price) })}{priceOf(item).off > 0 && ` −${f.money(priceOf(item).off)}`}</span>
                      {india && <span>GST {Number(item.gst_rate)}%</span>}
                    </div>
                  </div>
                ))}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-border-default bg-surface-secondary/50">
                      <th className={`${th} text-start`}>{t('invoices.detail.cols.item')}</th>
                      {india && (
                        <>
                          {/* i18n-ignore */}
                          <th className={`${th} text-center`}>HSN</th>
                          {/* i18n-ignore */}
                          <th className={`${th} text-end`}>GST%</th>
                        </>
                      )}
                      <th className={`${th} text-end`}>{t('invoices.detail.cols.qty')}</th>
                      <th className={`${th} text-end`}>{t('invoices.detail.cols.unitPrice')}</th>
                      {hasItemDiscount && <th className={`${th} text-end`}>{t('invoices.detail.cols.disc')}</th>}
                      {india && <th className={`${th} text-end`}>{t('invoices.modal.taxable')}</th>}
                      {india && <th className={`${th} text-end`}>{t('invoices.detail.cols.tax')}</th>}
                      <th className={`${th} text-end`}>{t('invoices.list.total')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item: any, idx: number) => (
                      <tr key={idx} className="border-b border-border-default/60 last:border-0 hover:bg-surface-secondary/40">
                        <td className="px-4 py-3">
                          <div className="font-medium text-foreground">{item.product_name}</div>
                          {!item.product_id && <span className={badgeCls('amber')}>{t('invoices.detail.custom')}</span>}
                          {variantLabel(item) && <div className="text-xs text-foreground-secondary">{variantLabel(item)}</div>}
                          {item.product_sku && (
                            <div className="inline-flex items-center gap-1 font-mono text-xs text-foreground-muted">
                              {item.product_sku}
                              <CopySku sku={item.product_sku} />
                            </div>
                          )}
                        </td>
                        {india && <td className="px-4 py-3 text-center font-mono text-xs text-foreground-secondary">{item.hsn_code || '—'}</td>}
                        {india && <td className="px-4 py-3 text-end text-xs tabular-nums text-foreground-secondary">{Number(item.gst_rate)}%</td>}
                        <td className="px-4 py-3 text-end tabular-nums text-foreground">{qty(item)}</td>
                        <td className="px-4 py-3 text-end tabular-nums text-foreground">{f.money(priceOf(item).price)}</td>
                        {hasItemDiscount && (
                          <td className="px-4 py-3 text-end text-xs tabular-nums text-green-700 dark:text-green-400">
                            {priceOf(item).off > 0 ? `−${f.money(priceOf(item).off)}` : '—'}
                          </td>
                        )}
                        {india && <td className="px-4 py-3 text-end tabular-nums text-foreground-secondary">{f.money(parseFloat(item.taxable_amount || '0'))}</td>}
                        {india && <td className="px-4 py-3 text-end tabular-nums text-foreground-secondary">{f.money(parseFloat(item.tax_amount || '0'))}</td>}
                        <td className="px-4 py-3 text-end font-semibold tabular-nums text-foreground">{f.money(parseFloat(item.total_price))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="border-t border-border-default px-4 py-3">
                <div className="ms-auto max-w-xs space-y-1.5 text-sm">
                  {totalsRow(t('invoices.detail.subtotal'), f.money(parseFloat(o.subtotal)))}
                  {parseFloat(o.discount_amount || '0') > 0 && totalsRow(t('invoices.detail.couponDiscount'), `−${f.money(parseFloat(o.discount_amount))}`, 'text-green-700 dark:text-green-400')}
                  {parseFloat(o.business_discount_amount || '0') > 0 && totalsRow(t('invoices.detail.businessDiscount'), `−${f.money(parseFloat(o.business_discount_amount))}`, 'text-green-700 dark:text-green-400')}
                  {parseFloat(o.shipping_amount || '0') > 0 && totalsRow(t('invoices.detail.shipping'), f.money(parseFloat(o.shipping_amount)))}
                  {parseFloat(o.cod_fee_amount || '0') > 0 && totalsRow(india ? t('orders.view.codFee') : t('orders.view.abroad.codFee'), f.money(parseFloat(o.cod_fee_amount)))}
                  {parseFloat(o.addons_amount || '0') > 0 && totalsRow(t('productForm.tabs.services'), f.money(parseFloat(o.addons_amount)))}
                  {o.is_igst ? (
                    totalsRow('IGST', f.money(parseFloat(o.igst_amount || '0')))
                  ) : (
                    <>
                      {parseFloat(o.cgst_amount || '0') > 0 && totalsRow('CGST', f.money(parseFloat(o.cgst_amount)))}
                      {parseFloat(o.sgst_amount || '0') > 0 && totalsRow('SGST', f.money(parseFloat(o.sgst_amount)))}
                    </>
                  )}
                  <TaxRows tax={orderTax(o.tax_lines, o.prices_include_tax)} place="above" />
                  <div className="flex justify-between gap-8 border-t border-border-default pt-1.5">
                    <span className="font-semibold text-foreground">{t('invoices.list.total')}</span>
                    <span className="text-base font-bold tabular-nums text-foreground">{f.money(parseFloat(o.total_amount))}</span>
                  </div>
                  <TaxRows tax={orderTax(o.tax_lines, o.prices_include_tax)} place="below" />
                </div>
              </div>
            </Card>
            {o.notes && (
              <Card title={t('invoices.form.notes')}>
                <p className="text-sm text-foreground break-words">{o.notes}</p>
              </Card>
            )}
            <RecordReplies entityType="invoices" entityId={id} canWrite={canWrite} />
            <ChangeLog kind="invoice" id={id} version={o.updated_at} />
          </>
        }
        aside={
          <>
            <Card title={t('invoices.detail.invoiceDetails')}>
              <Fields cols={1}>
                <Field label={o.ajio_invoice ? t('invoices.detail.ajioHash') : t('invoices.detail.invoiceHash')} value={o.invoice_number} mono copy={o.invoice_number || undefined} />
                <Field label={t('invoices.detail.orderHash')} value={o.order_number} mono />
                <Field label={t('invoices.cols.date')} value={dated} />
                <Field label={t('invoices.cols.source')} value={<span className="capitalize">{['online', 'offline', 'business'].includes(o.source) ? t(`invoices.source.${o.source}`) : o.source}</span>} />
                {o.irn && (
                  <Field
                    label="IRN"
                    value={
                      <span className={badgeCls(o.irn_status === 'generated' ? 'green' : 'amber')}>
                        {o.irn_status === 'generated' ? (
                          <span className="inline-flex items-center gap-1">
                            <Check className="h-3 w-3" /> {t('invoices.detail.generated')}
                          </span>
                        ) : (
                          t('invoices.badges.stub')
                        )}
                      </span>
                    }
                  />
                )}
                {o.eway_bill_no && <Field label={t('invoices.detail.ewayBill')} value={o.eway_bill_no} mono />}
              </Fields>
            </Card>
            <Card title={t('invoices.cols.customer')}>
              <Fields cols={1}>
                <Field label={t('invoices.form.name')} value={o.customer_name} />
                <Field label={t('invoices.cols.phone')} value={o.customer_phone} />
                <Field label={t('invoices.detail.email')} value={o.customer_email} />
                {o.buyer_gstin && <Field label={india ? 'GSTIN' : t('financial.abroad.taxId')} value={o.buyer_gstin} mono />}
                {o.address_line1 && <Field label={t('invoices.detail.address')} value={india || !region ? [o.address_line1, o.address_line2, o.city, o.state, o.postal_code].filter(Boolean).join(', ') : addressInOneLine({ ...o, line1: o.address_line1, line2: o.address_line2 }, region.country, locale)} />}
              </Fields>
            </Card>
            {(o.tracking_number || o.shipping_method || o.shipped_at) && (
              <Card title={t('invoices.detail.shipping')}>
                <Fields cols={1}>
                  {o.shipping_method && <Field label={t('invoices.detail.method')} value={<span className="capitalize">{o.shipping_method}</span>} />}
                  {o.tracking_number && <Field label={t('invoices.detail.tracking')} value={o.tracking_number} mono copy={o.tracking_number} />}
                  {o.shipped_at && <Field label={t('invoices.detail.shipped')} value={day(o.shipped_at)} />}
                </Fields>
              </Card>
            )}
          </>
        }
      />
    </>
  )
}
