import { recordId } from '@/lib/admin/record-id'
import { notFound } from 'next/navigation'
import { getLocale, getTranslations } from 'next-intl/server'
import { ltrText } from '@jeffi/i18n'
import { getStoreFormatters } from '@/lib/i18n/store-formatters'
import { unitSymbol } from '@jeffi/api-contracts'
import CustomerNotes from '@/components/admin/CustomerNotes'
import { listNotes } from '@/lib/shared/customer-notes'
import Link from 'next/link'
import CopySku from '@/components/ui/CopySku'
import { headers } from 'next/headers'
import { getOrder, getReturnRequest } from '@/lib/queries'
import { lineSku } from '@/lib/catalog/product-label'
import SubscriptionOrderBadge from '@/components/admin/SubscriptionOrderBadge'
import { resolveRequestTenant, queryMany } from '@/lib/shared/db'
import { controlPlanePool } from '@/lib/tenant-registry'
import { computeRefundableAmount, wholeWithdrawal } from '@/lib/payments/refund'
import { returnChargeFor } from '@/lib/orders/return-charge'
import { closedUnpaid, refundPlan, unpaidPart } from '@/lib/orders/unpaid'
import { ap } from '@/lib/shared/admin-path'
import { documentUrl } from '@/lib/shared/customer-links'
import ShareMenu from '@/components/admin/share/ShareMenu'
import { NumberExplainButton } from '@/components/admin/site-controls/numbering/NumberExplain'
import { getHost } from '@/lib/tenancy/get-host'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import { getFeatureFlags } from '@/lib/catalog/site-controls'
import { unitConversion } from '@/lib/orders/unit-conversion'
import UpdateOrderStatus from '@admin/app/(admin)/admin/orders/[id]/_components/UpdateOrderStatus'
import CancelReview from '@admin/app/(admin)/admin/orders/[id]/_components/CancelReview'
import ReturnReview from '@admin/app/(admin)/admin/orders/[id]/_components/ReturnReview'
import TextOnWhatsAppButton from '@/components/admin/whatsapp/TextOnWhatsAppButton'
import GenerateInvoiceButton from '@admin/app/(admin)/admin/orders/[id]/_components/GenerateInvoiceButton'
import InitiateRefundButton from '@admin/app/(admin)/admin/orders/[id]/_components/InitiateRefundButton'
import { RecordRefundLink } from '@admin/app/(admin)/admin/orders/[id]/_components/ExternalRefundForm'
import { externalRefundLabel } from '@/lib/payments/external-refund'
import RetryPaymentEmailButton from '@admin/app/(admin)/admin/orders/[id]/_components/RetryPaymentEmailButton'
import PaymentConfirmationCard from '@admin/app/(admin)/admin/orders/[id]/_components/PaymentConfirmationCard'
import { pendingUpiConfirmation } from '@/lib/payments/upi/intents'
import RetryRefundButton from '@admin/app/(admin)/admin/orders/[id]/_components/RetryRefundButton'
import { orderDisputes, orderRefunds, paidWith } from '@/lib/payments/order-payment-info'
import { estimatedSettlement, orderSettlements } from '@/lib/payments/rzp-settlement-report'
import { isFlagship } from '@/lib/payments/webhook-tenant'
import { routePayoutsFor } from '@/lib/payments/route-settlement'
import CreateShipmentButton from '@admin/app/(admin)/admin/orders/[id]/_components/CreateShipmentButton'
import DelhiveryTracking from '@/components/DelhiveryTracking'
import { DeliveryPromise } from '@/components/shared/DeliverySpeed'
import ProductAdjustments from '@admin/app/(admin)/admin/orders/[id]/_components/ProductAdjustments'
import { ProductLink } from '@/components/admin/product-preview/ProductPreview'
import AddressChangeReview from '@admin/app/(admin)/admin/orders/[id]/_components/AddressChangeReview'
import RecordReplies from '@/components/admin/replies/RecordReplies'
import { AddonLineList } from '@/components/shared/CartLineAddons'
import { loadOrderAddons } from '@/lib/catalog/product-addons'
import AskItemUnavailableButton from '@admin/app/(admin)/admin/orders/[id]/_components/AskItemUnavailableButton'
import ItemUnavailableCard from '@admin/app/(admin)/admin/orders/[id]/_components/ItemUnavailableCard'
import FirstItems, { FoldedCard } from '@admin/app/(admin)/admin/orders/[id]/_components/Folding'
import { listAddressChangeRequests, addressChangeBlockReason } from '@/lib/orders/address-change'
import { addressZoneCharge } from '@/lib/orders/address-change-request'
import CustomerMailPanel from '@admin/app/(admin)/admin/orders/[id]/_components/CustomerMailPanel'
import MailLogsPanel from '@admin/app/(admin)/admin/orders/[id]/_components/MailLogsPanel'
import ExtendEddButton from '@admin/app/(admin)/admin/orders/[id]/_components/ExtendEddButton'
import CodRemittanceButton from '@admin/app/(admin)/admin/orders/[id]/_components/CodRemittanceButton'
import ProductWarningBadges from '@/components/shared/ProductWarningBadges'
import DigitalAccessCard, {
  type DigitalAccessLine,
} from '@admin/app/(admin)/admin/orders/[id]/_components/DigitalAccessCard'
import { Download, Eye, FileText, ImageIcon, Package, Printer, Truck } from 'lucide-react'
import { Badge, Card, CopyValue, DetailHeader, EntityPage, Field, Fields, StatusBadge } from '@/components/admin/kit'
import { phoneIcon, phonePair } from '@/components/admin/kit/phone-icon'
import { ChangeLog, OrderStatusHistory } from '@/components/admin/change-log'
import { orderStatusMap, paymentStatusMap, sourceLabel, sourceTone } from '../../_components/status-maps'
import { isOrderChannel, type OrderChannel } from '@/lib/marketplace/types'
import { marketplaceOrderSummary } from '@/lib/marketplace/console'
import { MARKET_STATUS } from '@/components/admin/marketplace/status'
import MarketplaceFulfilmentCard from '@admin/app/(admin)/admin/orders/[id]/_components/MarketplaceFulfilmentCard'
import ExportPapers from '@admin/app/(admin)/admin/orders/[id]/_components/ExportPapers'
import OrderWarehouseCard from '@admin/app/(admin)/admin/orders/[id]/_components/OrderWarehouseCard'
import OrderProfitCard from '@admin/app/(admin)/admin/orders/[id]/_components/OrderProfitCard'
import PackingProofCard from '@admin/app/(admin)/admin/orders/[id]/_components/PackingProofCard'
import { ManualTrackingActions, ManualTrackingUpdates } from '@admin/app/(admin)/admin/orders/[id]/_components/ManualTracking'
import { MANUAL_SHIPPABLE, hasManualTracking, listTrackingUpdates } from '@/lib/shipping/manual-tracking'
import { autoTracking } from '@/lib/shipping/aggregators/tracker'
import Ship24Status from '@/components/admin/integrations/Ship24Status'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { countryLine, townLine } from '@/lib/site/address-lines'
import { isEuropeanStore } from '@/lib/legals/europe'
import { TaxRows } from '@/components/shared/CheckoutTax'
import { orderTax } from '@/lib/shared/order-tax'

const pill = 'control-md border border-border-default bg-surface-elevated text-foreground hover:bg-surface-secondary'
const pillIcon = 'control-md control-icon border border-border-default bg-surface-elevated text-foreground-muted hover:bg-surface-secondary hover:text-foreground'

export const dynamic = 'force-dynamic'
export const revalidate = 0

function UnitLabel({ label }: { label: string | null | undefined }) {
  return label ? <>{unitSymbol(label)}</> : null
}

const RETURN_STATUSES = ['return_requested', 'return_approved', 'return_received', 'return_rejected', 'returned']

/** A line's name with its variant, unless the product name already carries it ("M12 - 120 mm", not "… 120 mm (120 mm)"). */
function lineName(it: any, fallback: string): string {
  const name = it.product_name || it.products?.name || fallback
  const v = (it.variant_name || '').trim()
  return v && !name.toLowerCase().includes(v.toLowerCase()) ? `${name} (${v})` : name
}

export default async function OrderDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<{ [key: string]: string | string[] | undefined }>
}) {
  const id = recordId((await params).id)
  const resolvedSearchParams = searchParams ? await searchParams : undefined
  const back = resolvedSearchParams?.back
  const backUrl = typeof back === 'string' && back.startsWith('/admin/orders') ? back : '/admin/orders'
  const host = await getHost()
  const order = await getOrder(id).catch(() => null)
  const t = await getTranslations('admin.commerce')
  const tAddons = await getTranslations('checkout.addons')
  const addonsByItem = new Map<string, { name: string; kind: string; duration_months: number | null; quantity: number; total: number }[]>()
  for (const a of order ? await loadOrderAddons(order.id).catch(() => []) : []) {
    const row = { name: a.name, kind: a.kind, duration_months: a.duration_months, quantity: Number(a.quantity), total: Number(a.total_price) }
    addonsByItem.set(String(a.order_item_id), [...(addonsByItem.get(String(a.order_item_id)) ?? []), row])
  }
  const f = await getStoreFormatters()
  const locale = await getLocale()
  const orderStatuses = orderStatusMap(t)
  const paymentStatuses = paymentStatusMap(t)
  const recordStatuses: Record<string, string> = {
    completed: t('orders.view.recordStatus.completed'),
    refunded: t('orders.view.recordStatus.refunded'),
    pending: t('orders.view.recordStatus.pending'),
    failed: t('orders.view.recordStatus.failed'),
  }
  const fullDate: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

  // Which Razorpay account collected this order's payments. Reflects the tenant's CURRENT mode, not
  // the mode at capture time — a post-capture toggle is an accepted edge case. Platform's own store
  // (no tenant) falls through to the platform label.
  const tenant = await resolveRequestTenant().catch(() => null)
  // Refunds owed by changes the customer approved — issued only when an admin clicks.
  const pendingChangeRefunds = order
    ? await queryMany<{ id: string; amount: string; legacy: boolean }>(
        `SELECT id, abs(net_diff) AS amount, false AS legacy FROM order_adjustments WHERE order_id = $1 AND refund_status = 'pending'
         UNION ALL
         SELECT id, abs(price_diff), true FROM variant_change_requests
          WHERE order_id = $1 AND settlement_type = 'refund' AND status = 'applied' AND refund_id IS NULL`,
        [order.id]
      ).catch(() => [])
    : []
  // An invoice registered for e-invoicing keeps its sums: a change applied after it asks for a credit note.
  const changedAfterIrn = order?.irn && !order.irn_cancelled_at
    ? ((await queryMany<{ at: string | null }>(
        `SELECT MAX(applied_at) AS at FROM order_adjustments WHERE order_id = $1 AND status = 'applied'
            AND applied_at > COALESCE($2::timestamptz, $3::timestamptz)`,
        [order.id, order.irn_ack_dt ?? null, order.invoice_date ?? order.created_at]
      ).catch(() => []))[0]?.at ?? null)
    : null
  const ownRazorpay = tenant?.tenantId
    ? await controlPlanePool()
        .query(`SELECT own_razorpay FROM tenants WHERE id=$1`, [tenant.tenantId])
        .then(r => r.rows[0]?.own_razorpay === true)
        .catch(() => false)
    : false
  const collectedViaLabel = ownRazorpay ? t('orders.view.ownRazorpay') : t('orders.view.platformCollected')

  if (!order) {
    notFound()
  }

  const h = await headers()
  const role = h.get('x-user-role') || ''
  const scopes: string[] = JSON.parse(h.get('x-user-scopes') || '[]')
  const canWrite = hasScope(role, scopes, 'orders:write')
  // Amazon, Flipkart, Myntra and AJIO orders are fulfilled through the marketplace card, not the storefront controls.
  const marketplace: OrderChannel | null = isOrderChannel(order.source) ? order.source : null
  const mpSummary = marketplace ? await marketplaceOrderSummary(order.id).catch(() => null) : null
  const canFulfilMarketplace = !!marketplace && hasScope(role, scopes, `${marketplace}_orders:write`)
  // AJIO's own invoice number: we hold no PDF of it, so none is offered.
  const ajioInvoice = order.ajio_invoice === true
  const canOverrideStatus = isPlatformOwner(role)
  // Session scopes are already narrowed to the tenant's plan, so these hide modules the plan
  // does not include instead of showing controls whose API would refuse them.
  const canMail = hasScope(role, scopes, 'mailer:write')
  const canPackingSlips = hasScope(role, scopes, 'packing_slips:read')
  const canRemitCod = hasScope(role, scopes, 'financial:write')
  const canSeeProfit = hasScope(role, scopes, 'orders:read') && hasScope(role, scopes, 'financial:read')
  const { inventoryValidationEnabled: inventoryFlag, razorpayEnabled } = await getFeatureFlags()
  const inventoryValidationEnabled = inventoryFlag && hasScope(role, scopes, 'inventory:read')

  const returnRequest = await getReturnRequest(id).catch(() => null)
  // Razorpay refunds, with their bank status. A replacement's payments sit on the original order.
  const paymentOrderIds = [order.id, order.original_order_id].filter(Boolean)
  // Route stores are paid out by transfer; settlements belong to the flagship and own-key stores.
  const showSettlement = isFlagship(tenant) || ownRazorpay
  const [refunds, disputes, settlements, upiPending] = await Promise.all([
    orderRefunds(paymentOrderIds),
    orderDisputes(paymentOrderIds),
    showSettlement ? orderSettlements(paymentOrderIds) : Promise.resolve([]),
    order.payment_status === 'unpaid' || order.payment_status === 'failed' ? pendingUpiConfirmation(order.id).catch(() => null) : Promise.resolve(null),
  ])
  const settledByPayment = new Map(settlements.map(s => [s.payment_id, s]))
  const routePayouts =
    !showSettlement && tenant?.tenantId
      ? new Map(
          (
            await routePayoutsFor(
              tenant.tenantId,
              ((order.payments ?? []) as any[]).map(p => p.transaction_id).filter((x: any) => typeof x === 'string' && x.startsWith('pay_'))
            )
          ).map(r => [r.payment_id, r])
        )
      : new Map()
  const addressChangeRequests = (await listAddressChangeRequests(id)).map(r => ({
    id: r.id,
    status: r.status,
    oldAddress: r.old_address_snapshot,
    newAddress: r.new_address_snapshot,
    adminNotes: r.admin_notes,
    createdAt: new Date(r.created_at).toISOString(),
    reviewedAt: r.reviewed_at ? new Date(r.reviewed_at).toISOString() : null,
  }))
  const isReturnStatus = RETURN_STATUSES.includes(order.status)
  const digitalLines = await queryMany<DigitalAccessLine & { access_revoked_at: string | null }>(
    `SELECT oi.id AS order_item_id, oi.product_name, oi.access_revoked_at,
            ve.status, COALESCE(ve.granted_at, oi.granted_at) AS granted_at, ve.revoked_at, ve.revoke_reason,
            ve.access_expires_at
       FROM order_items oi
       LEFT JOIN vault_entitlements ve ON ve.order_item_id = oi.id
      WHERE oi.order_id = $1 AND oi.is_digital = TRUE
      ORDER BY oi.created_at, oi.id`,
    [id]
  ).catch(() => [])
  const digitalItemIds = new Set(digitalLines.map(l => l.order_item_id))
  const isAllDigital =
    digitalLines.length > 0 &&
    (order.order_items?.length ?? 0) > 0 &&
    order.order_items.every((i: any) => digitalItemIds.has(i.id))
  // Shipped with the store's own carrier: tracking the merchant types (lib/shipping/manual-tracking).
  const manualShipment = hasManualTracking(order) ? { carrier: String(order.courier_name ?? ''), number: String(order.awb_number), url: order.tracking_url ?? null } : null
  const manualUpdates = manualShipment ? await listTrackingUpdates(order.id).catch(() => []) : []
  const canAddTracking = canWrite && !marketplace && !isAllDigital && !order.awb_number && MANUAL_SHIPPABLE.includes(order.status)
  // The online invoice has a host of its own; an order without a view token gets the PDF.
  const invoiceHref = order.view_token ? await documentUrl('invoice', order.view_token) : `/api/orders/${order.id}/invoice`
  // Delhivery and Shiprocket ship from India only: abroad staff add the carrier's tracking by hand.
  const region = await getStoreRegion()
  const india = region.isIndia
  // Stores abroad: whether Ship24 sends this own-carrier parcel's updates.
  const autoTrack = manualShipment && !india ? await autoTracking(order.id).catch(() => null) : null
  const orderCurrency = order.currency || region.currency
  const rs = (n: unknown) => f.money(Number(n), { currency: orderCurrency })
  // Declarations of withdrawal on this order (stores in Europe), open until staff mark them handled.
  const withdrawals = isEuropeanStore(region.country)
    ? await queryMany<{ open: boolean }>('SELECT handled_at IS NULL AS open FROM withdrawal_requests WHERE order_id = $1', [order.id]).catch(() => [])
    : []
  const withdrawalOpen = withdrawals.some(w => w.open)
  // Abroad, a pending address change shows the new address's zone charge beside what the order paid; the price stays.
  const pendingChange = !india ? addressChangeRequests.find(r => r.status === 'pending') : undefined
  const changeQuote = pendingChange ? await addressZoneCharge(order.id, pendingChange.newAddress, Number(order.subtotal) || 0).catch(() => null) : null
  const changeDelivery = pendingChange
    ? { paid: Number(order.shipping_amount) || 0, charge: changeQuote ? changeQuote.charge : null, currency: order.currency || region.currency }
    : null
  // Redraws the tracking widget after an edit.
  const manualKey = manualShipment
    ? [manualShipment.carrier, manualShipment.number, manualShipment.url, ...manualUpdates.map(u => [u.id, u.status, u.happenedAt, u.location, u.note].join(':'))].join('|')
    : undefined
  // When each line of a confirmed order was last asked about as unavailable, and whether the customer replied.
  const askedAbout = new Map(
    order.status === 'confirmed'
      ? (
          await queryMany<{ ref_id: string; asked_at: string; answered_at: string | null }>(
            `SELECT ref_id::text, max(last_sent_at) AS asked_at, max(answered_at) AS answered_at
               FROM reply_contexts WHERE entity_type = 'orders' AND entity_id = $1 AND scenario = 'out_of_stock' AND ref_id IS NOT NULL
              GROUP BY ref_id`,
            [id]
          ).catch(() => [])
        ).map(r => [r.ref_id, { askedAt: new Date(r.asked_at).toISOString(), answeredAt: r.answered_at ? new Date(r.answered_at).toISOString() : null }])
      : []
  )
  const refundableAmount = await computeRefundableAmount(order, returnRequest).catch(() => Number(order.total_amount))
  const unpaidReturn = await unpaidPart(order, returnRequest).catch(() => null)
  const nothingPaid = await closedUnpaid(order, returnRequest).catch(() => false)
  const processPlan = await refundPlan(order, returnRequest, !!razorpayEnabled).catch(() => null)
  // A withdrawal from the whole order (stores in Europe): everything paid goes back, the delivery included.
  const withdrawalRefund = returnRequest?.type === 'refund' ? await wholeWithdrawal(order, returnRequest).catch(() => null) : null
  const returnStandardCharge = returnRequest?.type === 'refund' ? await returnChargeFor(order.id).catch(() => 0) : 0
  const moneyIn = order.payment_status === 'paid' || order.payment_status === 'cod_collected'
  // Razorpay can only refund a captured Razorpay payment; COD, cash and hand-marked payments are recorded.
  // A replacement order's payments sit on the original, which the refund route resolves.
  const razorpayPaid =
    !!order.original_order_id ||
    (order.payments ?? []).some((p: any) => p.payment_gateway === 'razorpay' && p.status === 'completed' && p.transaction_id)
  // A card on the store's own Stripe account, or its own PayPal, refunds through the same route (refundAcrossPayments).
  const stripePaid = (order.payments ?? []).some((p: any) => (p.payment_gateway === 'stripe' || p.payment_gateway === 'paypal') && p.status === 'completed' && p.transaction_id)
  const showRetryEmailButton =
    (order.payment_status === 'failed' || order.payment_status === 'unpaid') &&
    !upiPending &&
    (Date.now() - new Date(order.created_at).getTime()) / 3600000 < 24

  const eddDateStr = order.estimated_delivery_date
    ? order.estimated_delivery_date instanceof Date
      ? order.estimated_delivery_date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      : String(order.estimated_delivery_date).slice(0, 10)
    : null
  const edd = eddDateStr
    ? f.date(eddDateStr, { day: 'numeric', month: 'long', year: 'numeric' })
    : null
  const rawEdd: string | null = eddDateStr ?? null
  const courierEddStr: string | null = order.courier_edd
    ? order.courier_edd instanceof Date
      ? order.courier_edd.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
      : String(order.courier_edd).slice(0, 10)
    : null
  const courierEddNote = courierEddStr
    ? courierEddStr === eddDateStr
      ? t('orders.view.courierEstimate')
      : t('orders.view.delhiveryEstimate', { date: f.date(courierEddStr, { day: 'numeric', month: 'short' }) })
    : null

  let eddLabel = t('orders.view.edd.expected')
  let eddLabelColor = 'text-foreground-muted'
  if (eddDateStr) {
    if (order.status === 'delivered') {
      eddLabel = t('orders.view.edd.delivered')
      eddLabelColor = 'text-green-500'
    } else if (order.status === 'out_for_delivery') {
      eddLabel = t('orders.view.edd.today')
      eddLabelColor = 'text-accent-500'
    } else {
      const today = new Date(new Date().toLocaleString('en-US', { timeZone: region.timeZone }))
      today.setHours(0, 0, 0, 0)
      const eddDate = new Date(eddDateStr + 'T00:00:00Z')
      const diffDays = Math.round((eddDate.getTime() - today.getTime()) / 86400000)
      if (diffDays === 0) {
        eddLabel = t('orders.view.edd.today')
        eddLabelColor = 'text-accent-500'
      } else if (diffDays === 1) {
        eddLabel = t('orders.view.edd.tomorrow')
        eddLabelColor = 'text-accent-500'
      } else if (diffDays < 0) {
        eddLabel = t('orders.view.edd.delayed')
        eddLabelColor = 'text-amber-600 dark:text-amber-400'
      }
    }
  }

  const customerName = order.users
    ? `${order.users.first_name || ''} ${order.users.last_name || ''}`.trim() || order.customer_name || t('orders.guest')
    : order.customer_name || t('orders.guest')
  // Without an account the order itself has them, as typed on an invoice or given by a guest.
  const customerEmail: string | null = order.users?.email || order.customer_email
  const customerPhone: string | null = order.users?.phone || order.customer_phone
  const changeVersion = order.updated_at ? new Date(order.updated_at).toISOString() : null
  const placedAt = `${f.date(order.created_at, { day: 'numeric', month: 'numeric', year: 'numeric' })} ${f.date(order.created_at, { hour: '2-digit', minute: '2-digit' })}`
  // Paid, or on its way: a cash or credit order gets its number at Processing.
  const canGenerateInvoice =
    canWrite &&
    (!marketplace || order.source === 'ajio' || order.export_type) &&
    ((order.payment_status === 'paid' && !['pending', 'cancelled'].includes(order.status)) ||
      ['processing', 'shipped', 'out_for_delivery', 'delivered'].includes(order.status))

  const orderNo = String(order.order_number || order.id.slice(0, 8))
  const header = (
    <DetailHeader
      back={{ href: ap(backUrl, host), label: t('orders.page.title') }}
      title={
        <span className="flex min-w-0 flex-col">
          <span className="text-xs font-medium uppercase tracking-wide text-foreground-muted">{t('orders.columns.orderId')}</span>
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span className="min-w-0 font-mono text-lg font-semibold tabular-nums [overflow-wrap:anywhere] md:text-2xl">{orderNo}</span>
            <CopyValue value={orderNo} />
          </span>
        </span>
      }
      status={
        <>
          {marketplace && <Badge tone={sourceTone(marketplace)}>{sourceLabel(marketplace, t)}</Badge>}
          {mpSummary && <Badge tone={MARKET_STATUS[mpSummary.status]?.tone ?? 'muted'}>{`${sourceLabel(marketplace!, t)}: ${MARKET_STATUS[mpSummary.status]?.label ?? mpSummary.status}`}</Badge>}
          {order.subscription_id && (
            <Link href={ap(`/admin/subscriptions/${order.subscription_id}`, host)}>
              <SubscriptionOrderBadge subscriptionId={order.subscription_id} cycle={order.subscription_cycle} />
            </Link>
          )}
          {withdrawals.length > 0 && (
            <Link href={ap('/admin/returns?tab=withdrawals', host)}>
              <Badge tone={withdrawalOpen ? 'amber' : 'muted'}>{t(withdrawalOpen ? 'orders.view.withdrawalOpen' : 'orders.view.withdrawalHandled')}</Badge>
            </Link>
          )}
        </>
      }
      states={
        <>
          <StatusBadge status={order.status} map={orderStatuses} />
          <StatusBadge status={order.payment_status} map={paymentStatuses} label={t('orders.view.paymentStatus', { status: String(paymentStatuses[order.payment_status]?.label ?? order.payment_status) })} />
        </>
      }
      subtitle={
        order.original_order_id && order.original_order_number ? (
          <>
            {t.rich('orders.view.replacementFor', {
              number: String(order.original_order_number),
              link: chunks => (
                <Link href={ap(`/admin/orders/${order.original_order_id}`, host)} className="text-accent-500 underline hover:text-accent-600">
                  {chunks}
                </Link>
              ),
            })}
          </>
        ) : undefined
      }
      identifiers={[{ label: t('orders.view.placed'), value: placedAt }, ...(order.external_order_id ? [{ label: t('orders.view.sourceOrder', { source: sourceLabel(order.source, t) }), value: String(order.external_order_id), copy: true }] : []), ...(mpSummary?.settlement ? [{ label: t('orders.view.settled'), value: mpSummary.settlement.settledOn ? t('orders.view.amountOnDate', { amount: rs(mpSummary.settlement.net), date: String(mpSummary.settlement.settledOn) }) : rs(mpSummary.settlement.net) }] : []), ...(order.invoice_number ? [{ label: ajioInvoice ? t('orders.list.ajioInvoice') : t('orders.mobile.invoice'), value: String(order.invoice_number), copy: true }] : [])]}
      actions={
        <>
          {order.order_number && <NumberExplainButton number={String(order.order_number)} />}
          <ShareMenu record={{ kind: 'order', id: order.id }} title={String(order.order_number || order.id.slice(0, 8))} />
          {canPackingSlips && !isAllDigital && (
            <span className={phonePair} data-tour="orderDetail.documents">
              <a href={`/api/admin/packing-slips/${order.id}`} download title={t('orders.view.downloadPackingSlip')} aria-label={t('orders.view.downloadPackingSlip')} className={`${pill} ${phoneIcon}`}>
                <Download className="h-4 w-4 max-md:hidden" />
                <Package className="h-4 w-4 md:hidden" /> {t('orders.actions.packingSlip')}
              </a>
              <a href={`/api/admin/packing-slips/${order.id}?inline=1`} target="_blank" rel="noopener noreferrer" title={t('orders.view.printPackingSlip')} aria-label={t('orders.view.printPackingSlip')} className={pillIcon}>
                <Printer className="h-4 w-4" />
              </a>
            </span>
          )}
          {order.awb_number && !manualShipment && (
            <span className={phonePair}>
              <a href={`/api/admin/orders/${order.id}/shipping-label?size=4R`} download title={t('orders.view.downloadShippingLabel')} aria-label={t('orders.view.downloadShippingLabel')} className={`${pill} ${phoneIcon}`}>
                <Truck className="h-4 w-4" /> {t('orders.actions.shippingLabel')}
              </a>
              <a href={`/api/admin/orders/${order.id}/shipping-label?size=4R&print=1`} target="_blank" rel="noopener noreferrer" title={t('orders.view.printShippingLabel')} aria-label={t('orders.view.printShippingLabel')} className={pillIcon}>
                <Printer className="h-4 w-4" />
              </a>
            </span>
          )}
          {canWrite && !marketplace && (manualShipment || canAddTracking) && <ManualTrackingActions orderId={order.id} shipment={manualShipment} canAdd={canAddTracking} />}
          {!order.original_order_id && !ajioInvoice &&
            (order.invoice_number ? (
              <span className={phonePair}>
                <a
                  href={invoiceHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={t('orders.view.viewInvoice', { number: String(order.invoice_number) })}
                  aria-label={t('orders.view.viewInvoice', { number: String(order.invoice_number) })}
                  className={`${pill} ${phoneIcon}`}
                >
                  <Eye className="h-4 w-4 max-md:hidden" />
                  <FileText className="h-4 w-4 md:hidden" /> {t('orders.mobile.invoice')}
                </a>
                <a href={`/api/orders/${order.id}/invoice`} target="_blank" rel="noopener noreferrer" title={t('orders.view.downloadPdf')} aria-label={t('orders.view.downloadInvoicePdf')} className={pillIcon}>
                  <Download className="h-4 w-4" />
                </a>
              </span>
            ) : (
              canGenerateInvoice && <GenerateInvoiceButton orderId={order.id} />
            ))}
          {showRetryEmailButton && <RetryPaymentEmailButton orderId={order.id} />}
          {!order.original_order_id && (order.customer_phone || order.users?.phone) && <TextOnWhatsAppButton kind="order" id={order.id} className={pill} />}
        </>
      }
    />
  )

  const main = (
    <>
          {changedAfterIrn && (
            <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
              {t('orders.adjust.einvoiceMismatch', { date: f.date(changedAfterIrn, { day: 'numeric', month: 'short', year: 'numeric' }) })}
            </div>
          )}
          <PaymentConfirmationCard
            upi={upiPending}
            bankOrderId={order.payment_mode === 'bank_transfer' || order.payment_mode === 'manual_method' ? order.id : null}
            paymentStatus={order.payment_status}
            orderStatus={order.status}
            manual={order.payment_mode === 'manual_method'}
          />
          <div data-tour="orderDetail.items"><Card title={t('orders.view.orderItems')}>
              <div className="space-y-4">
                {order.order_items && order.order_items.length > 0 ? (
                  <FirstItems>{order.order_items.map((item: any) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap gap-x-3 gap-y-1 items-start pb-4 border-b border-border-default last:border-0 max-md:last:pb-0"
                    >
                      {item.products?.image_url ? (
                        <img
                          src={item.products.image_url}
                          alt={item.product_name || item.products?.name || ''}
                          className="w-14 h-14 rounded-lg object-cover border border-border-default shrink-0"
                        />
                      ) : (
                        <div className="w-14 h-14 rounded-lg bg-surface-secondary border border-border-default shrink-0 flex items-center justify-center"><ImageIcon className="h-6 w-6 text-foreground-muted" /></div>
                      )}
                      <div className="flex-1 min-w-0">
                        <h3 className="font-medium text-foreground break-words">
                          {item.product_id ? (
                            <ProductLink
                              productId={item.product_id}
                              name={item.product_name || item.products?.name}
                              sku={lineSku(item)}
                              className="hover:underline text-accent-500"
                            >
                              {item.product_name || item.products?.name || t('orders.items.product')}
                            </ProductLink>
                          ) : (
                            item.product_name || item.products?.name || t('orders.items.product')
                          )}
                        </h3>
                        <p className="text-sm text-foreground-muted mt-1 break-words">
                          SKU: {lineSku(item)}
                          <CopySku sku={lineSku(item)} className="ms-1" />
                        </p>
                        {item.variant_name && (
                          <span className="mt-1 inline-block max-w-full rounded bg-accent-500/10 px-1.5 py-0.5 text-[11px] font-medium text-accent-600 [overflow-wrap:anywhere]">
                            {item.variant_name}
                          </span>
                        )}
                        {item.sub_variant?.sub_variant_name && (
                          <span className="ms-1 mt-1 inline-block max-w-full rounded bg-surface-secondary px-1.5 py-0.5 text-[11px] font-medium text-foreground-secondary [overflow-wrap:anywhere]">
                            {item.sub_variant.sub_variant_name}
                          </span>
                        )}
                        <AddonLineList addons={addonsByItem.get(String(item.id))} />
                        <div className="mt-1">
                          <ProductWarningBadges
                            fragile={item.fragile}
                            hazardous={item.hazardous}
                            flammable={item.flammable}
                            size="xs"
                          />
                          {digitalItemIds.has(item.id) && (
                            <Badge tone="green">{t('orders.items.digital')}</Badge>
                          )}
                        </div>
                        <p className="text-sm text-foreground-secondary mt-1">
                          {(() => {
                            const isFractional =
                              (item.buy_mode && item.buy_mode !== 'unit') || (item.buy_unit && item.buy_unit !== 'unit')
                            const displayUnit =
                              item.buy_unit && item.buy_unit !== 'unit'
                                ? item.buy_unit
                                : item.buy_mode !== 'unit'
                                  ? item.buy_mode
                                  : null
                            const qty = isFractional ? Number(item.quantity) : Math.round(Number(item.quantity))
                            const qtyStr = isFractional
                              ? qty % 1 === 0
                                ? String(Math.round(qty))
                                : qty.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
                              : String(qty)
                            const priceStr = Number(item.unit_price).toLocaleString('en-IN', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })
                            return displayUnit ? (
                              <>
                                {qtyStr} <UnitLabel label={displayUnit} /> × {rs(item.unit_price)}/
                                <UnitLabel label={displayUnit} />
                              </>
                            ) : (
                              <>{india ? t('orders.view.quantityLine', { qty: qtyStr, price: priceStr }) : t('orders.view.abroad.quantityLine', { qty: qtyStr, price: rs(item.unit_price) })}</>
                            )
                          })()}
                        </p>
                        {(() => {
                          const conv = unitConversion(
                            item.quantity,
                            item.sell_unit || item.buy_unit,
                            item.sell_unit_factor
                          )
                          return conv ? (
                            <p className="mt-1 inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded bg-surface-secondary px-2 py-0.5 text-xs font-medium text-foreground-secondary">
                              {conv.perUnit}
                              <span className="text-foreground-muted">·</span>
                              {t('orders.view.totalUnits', { total: String(conv.total) })}
                            </p>
                          ) : null
                        })()}
                      </div>
                      {/* Phones: the line total drops under the item so its text keeps the width. */}
                      <div className="text-end shrink-0 max-sm:basis-full">
                        <p className="font-semibold text-foreground tabular-nums">
                          {rs(item.total_price)}
                        </p>
                      </div>
                    </div>
                  ))}</FirstItems>
                ) : (
                  <p className="text-foreground-muted">{t('orders.view.noItemsInOrder')}</p>
                )}
              </div>

              <div className="mt-6 pt-6 border-t border-border-default space-y-2 max-md:mt-4 max-md:pt-4">
                <div className="flex justify-between text-sm">
                  <span className="text-foreground-secondary">{t('orders.amounts.subtotal')}</span>
                  <span className="text-foreground tabular-nums">
                    {rs(order.subtotal)}
                  </span>
                </div>
                {order.discount_amount > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-foreground-secondary">{t('orders.amounts.discount')}</span>
                    <span className="text-green-600 dark:text-green-400 tabular-nums">
                      -{rs(order.discount_amount)}
                    </span>
                  </div>
                )}
                {india && (
                <div className="flex justify-between text-sm">
                  <span className="text-foreground-secondary">{t('orders.view.gstIncluded')}</span>
                  <span className="text-foreground tabular-nums">
                    {rs(order.tax_amount)}
                  </span>
                </div>
                )}
                {!india && !order.tax_lines && Number(order.tax_amount) > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-foreground-secondary">{t('orders.view.abroad.taxIncluded')}</span>
                    <span className="text-foreground tabular-nums">{rs(order.tax_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm">
                  <span className="text-foreground-secondary">{t('orders.amounts.shipping')}</span>
                  <span className="text-foreground tabular-nums">
                    {rs(order.shipping_amount)}
                  </span>
                </div>
                {Number(order.addons_amount) > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-foreground-secondary">{tAddons('summary')}</span>
                    <span className="text-foreground tabular-nums">
                      {rs(order.addons_amount)}
                    </span>
                  </div>
                )}
                {Number(order.cod_fee_amount) > 0 && (
                  <div className="flex justify-between text-sm">
                    <span className="text-foreground-secondary">{india ? t('orders.view.codFee') : t('orders.view.abroad.codFee')}</span>
                    <span className="text-foreground tabular-nums">
                      {rs(order.cod_fee_amount)}
                    </span>
                  </div>
                )}
                <div className="space-y-2 text-sm empty:hidden">
                  <TaxRows tax={orderTax(order.tax_lines, order.prices_include_tax)} place="above" />
                </div>
                <div className="flex justify-between text-lg font-bold pt-2 border-t border-border-default">
                  <span className="text-foreground">{t('orders.view.total')}</span>
                  <span className="text-foreground tabular-nums">
                    {rs(order.total_amount)}
                  </span>
                </div>
                <TaxRows tax={orderTax(order.tax_lines, order.prices_include_tax)} place="below" />
                {order.tax_lines?.length === 0 && <p className="text-xs text-foreground-muted">{t('orders.view.abroad.noTaxRate')}</p>}
              </div>

              {/* COD remittance — shown once a COD order is delivered & cash collected */}
              {canRemitCod && order.payment_mode === 'cod' && order.payment_status === 'cod_collected' && (
                <div className="mt-4">
                  <CodRemittanceButton
                    orderId={order.id}
                    remittedAt={order.cod_remitted_at ?? null}
                    codAmount={Number(order.total_amount)}
                  />
                </div>
              )}
            </Card></div>

          {!isAllDigital &&
            ![
              'processing',
              'shipped',
              'out_for_delivery',
              'delivered',
              'granted',
              'cancelled',
              'return_requested',
              'return_approved',
              'return_received',
              'returned',
              'return_rejected',
            ].includes(order.status) && (
              <FoldedCard title={t('orders.view.inventoryStatus')}><div className="divide-y divide-border-default border-t border-border-default">
                  {order.order_items && order.order_items.length > 0 ? (
                    order.order_items.map((item: any) => {
                      const inv =
                        item.sub_variant?.inventory_quantity ??
                        item.variant?.inventory_quantity ??
                        item.products?.inventory_quantity ??
                        0
                      const orderedQty = Number(item.quantity)
                      const isCount = item.sell_unit_dimension === 'count' || !item.buy_mode || item.buy_mode === 'unit'
                      const factor = item.sell_unit_factor ? Number(item.sell_unit_factor) : 1
                      // For count dimension: inventory is in individual pieces; ordered qty is in selling units (e.g. boxes)
                      // Show both: "5 box (250 pcs)" where factor=50
                      const deductedQty = isCount ? orderedQty * factor : orderedQty
                      const unitLabel = item.buy_unit && item.buy_unit !== 'unit' ? item.buy_unit : null
                      const isOut = inv < deductedQty
                      const isLow = !isOut && inv < deductedQty * 2
                      return (
                        <div key={item.id} className="flex flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-5">
                          <div className="min-w-0 flex-1 basis-48">
                            <p className="text-sm font-medium text-foreground truncate" title={item.product_name}>
                              {item.product_id ? (
                                <ProductLink
                                  productId={item.product_id}
                                  name={item.product_name}
                                  sku={lineSku(item)}
                                  className="hover:underline text-accent-500"
                                >
                                  {item.product_name}
                                </ProductLink>
                              ) : (
                                item.product_name
                              )}
                            </p>
                            <p className="text-xs text-foreground-muted mt-0.5 break-words">
                              SKU: {lineSku(item)}
                              <CopySku sku={lineSku(item)} className="ms-1" />
                              {' · '}
                              {t('orders.view.ordered', {
                                qty:
                                  isCount && unitLabel
                                    ? factor > 1
                                      ? t('orders.view.qtyPieces', { qty: `${orderedQty} ${unitLabel}`, pieces: String(deductedQty) })
                                      : `${orderedQty} ${unitLabel}`
                                    : `${orderedQty}${unitLabel ? ` ${unitLabel}` : ''}`,
                              })}
                            </p>
                            {item.variant_name && (
                              <span className="mt-1 inline-block max-w-full rounded bg-accent-500/10 px-1.5 py-0.5 text-[11px] font-medium text-accent-600 [overflow-wrap:anywhere]">
                                {item.variant_name}
                              </span>
                            )}
                            {item.sub_variant?.sub_variant_name && (
                              <span className="ms-1 mt-1 inline-block max-w-full rounded bg-surface-secondary px-1.5 py-0.5 text-[11px] font-medium text-foreground-secondary [overflow-wrap:anywhere]">
                                {item.sub_variant.sub_variant_name}
                              </span>
                            )}
                            <AddonLineList addons={addonsByItem.get(String(item.id))} />
                            <div className="mt-1">
                              <ProductWarningBadges
                                fragile={item.fragile}
                                hazardous={item.hazardous}
                                flammable={item.flammable}
                                size="xs"
                              />
                            </div>
                          </div>
                          <div className="ms-auto text-end shrink-0">
                            <p
                              className={`text-sm font-semibold tabular-nums ${isOut ? 'text-red-500' : isLow ? 'text-amber-600 dark:text-amber-400' : 'text-green-600 dark:text-green-400'}`}
                            >
                              {t('orders.unavailable.inStock', { count: String(inv) })}
                            </p>
                            <span className="mt-0.5 inline-block">
                              <Badge tone={isOut ? 'red' : isLow ? 'amber' : 'green'}>{isOut ? t('orders.unavailable.outOfStock') : isLow ? t('orders.view.lowStock') : t('orders.view.inStock')}</Badge>
                            </span>
                            {!marketplace && isOut && canWrite && inventoryValidationEnabled && order.status === 'pending' && (
                              <div className="mt-1.5">
                                <AskItemUnavailableButton
                                  orderId={order.id}
                                  itemId={item.id}
                                  itemName={lineName(item, t('orders.view.thisItem'))}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      )
                    })
                  ) : (
                    <p className="px-4 py-4 text-sm text-foreground-muted sm:px-5">{t('orders.view.noItems')}</p>
                  )}
                </div></FoldedCard>
            )}

          {!marketplace && order.status === 'cancel_requested' && (
            <Card title={<span className="text-amber-600 dark:text-amber-400">{t('orders.view.cancellationRequest')}</span>}>
                {canWrite ? (
                  <CancelReview orderId={order.id} />
                ) : (
                  <p className="text-sm text-foreground-muted">{t('orders.view.readOnlyReview')}</p>
                )}
              </Card>
          )}

          {order.status === 'cancel_rejected' && order.cancellation_note && (
            <Card title={t('orders.view.cancellationRejected')}>
                <p className="text-sm text-foreground-secondary mb-1">{t('orders.view.reasonGiven')}</p>
                <p className="rounded-lg border border-border-default bg-surface px-4 py-3 text-sm text-foreground [overflow-wrap:anywhere]">
                  {order.cancellation_note}
                </p>
              </Card>
          )}

          {!marketplace && isReturnStatus && returnRequest && (
            <Card
              title={
                <span className={order.status === 'return_rejected' || order.status === 'returned' ? '' : 'text-amber-600 dark:text-amber-400'}>
                  {returnRequest.type === 'refund' ? t('orders.view.returnRefundRequest') : t('orders.view.returnReplacementRequest')}
                </span>
              }
            >
                {canWrite ? (
                  <ReturnReview
                    orderId={order.id}
                    returnRequest={returnRequest}
                    replacementOrderNumber={returnRequest.replacement_order_number || null}
                    currency={orderCurrency}
                    orderTotal={Number(order.total_amount)}
                    unpaidPart={unpaidReturn}
                    nothingPaid={nothingPaid}
                    plan={processPlan}
                    withdrawal={withdrawalRefund}
                    returnCharge={returnStandardCharge}
                  />
                ) : (
                  <p className="text-sm text-foreground-muted">{t('orders.view.readOnlyReview')}</p>
                )}
              </Card>
          )}

          {isReturnStatus && returnRequest?.rvp_awb_number && (
            <Card title={t('orders.view.returnTracking')}>
                <DelhiveryTracking
                  orderId={order.id}
                  apiBase="/api/admin/orders"
                  variant="admin"
                  trackPath="track-rvp"
                />
              </Card>
          )}

          {!marketplace &&
            (order.status === 'cancelled' || order.status === 'returned') &&
            moneyIn &&
            returnRequest?.type !== 'replacement' &&
            refundableAmount > 0 &&
            canWrite && (
              <InitiateRefundButton
                orderId={order.id}
                orderNumber={order.order_number || order.id.slice(0, 8)}
                amount={refundableAmount}
                isReturn={order.status === 'returned'}
                gateway={order.payment_status === 'paid' && (razorpayPaid || stripePaid)}
                delivery={order.status === 'returned' ? withdrawalRefund?.delivery : undefined}
              />
            )}

          {!marketplace &&
            canWrite &&
            pendingChangeRefunds.map(r => (
              <InitiateRefundButton
                key={r.id}
                orderId={order.id}
                orderNumber={order.order_number || order.id.slice(0, 8)}
                amount={Number(r.amount)}
                endpoint={`/api/admin/orders/${order.id}/adjustments/${r.id}/refund${r.legacy ? '?legacy=1' : ''}`}
                heading={t('orders.adjust.refundHeading')}
                description={t('orders.view.changeRefundDescription')}
                gateway={razorpayPaid || stripePaid}
              />
            ))}

          {marketplace && <MarketplaceFulfilmentCard orderId={order.id} canWrite={canFulfilMarketplace} />}

          {order.export_type && (
            <ExportPapers
              orderId={order.id}
              type={order.export_type}
              lutNo={order.export_lut_no}
              saved={{ no: order.export_shipping_bill_no ?? '', date: order.export_shipping_bill_date ?? '', port: order.export_port_code ?? '' }}
              canWrite={canWrite}
            />
          )}

          {!marketplace && order.status !== 'cancelled' && (!isReturnStatus || order.status === 'return_rejected') && (
            <div data-tour="orderDetail.status"><Card title={t('orders.view.updateStatus')}>
                {canWrite ? (
                  <UpdateOrderStatus
                    orderId={order.id}
                    currentStatus={order.status}
                    currentPaymentStatus={order.payment_status}
                    canOverride={canOverrideStatus}
                    inventoryValidationEnabled={inventoryValidationEnabled}
                    about={`${order.invoice_number || order.order_number} · ${customerName} · ${rs(order.total_amount)}`}
                    terms={order.payment_mode}
                  />
                ) : (
                  <p className="text-sm text-foreground-muted">{t('orders.view.readOnlyStatus')}</p>
                )}
              </Card></div>
          )}

          {!marketplace && (
          <AddressChangeReview
            orderId={order.id}
            requests={addressChangeRequests}
            canWrite={canWrite}
            blockReason={addressChangeBlockReason(order)}
            delivery={changeDelivery}
          />
          )}

          <RecordReplies entityType="orders" entityId={order.id} canWrite={canWrite} />

          {!marketplace && order.status === 'confirmed' && !order.awb_number && canWrite && (
            <ProductAdjustments
              orderId={order.id}
              items={(order.order_items || []).map((it: any) => ({
                id: it.id,
                productId: it.product_id,
                productName: it.product_name,
                quantity: Number(it.quantity),
                unit: it.sold_unit || (it.buy_unit && it.buy_unit !== 'unit' ? it.buy_unit : null),
                unitPrice: Number(it.unit_price),
                totalPrice: Number(it.total_price),
                isDigital: !!it.is_digital,
              }))}
            />
          )}

          {!marketplace && order.status === 'confirmed' && !isAllDigital && canWrite && (
            <ItemUnavailableCard
              orderId={order.id}
              items={(order.order_items || [])
                .filter((it: any) => !it.is_digital && !digitalItemIds.has(it.id))
                .map((it: any) => ({
                  id: it.id,
                  productId: it.product_id ?? null,
                  name: lineName(it, t('orders.view.thisItem')),
                  quantity: Number(it.quantity),
                  unit: it.sold_unit || (it.buy_unit && it.buy_unit !== 'unit' ? it.buy_unit : null),
                  stock: it.sub_variant?.inventory_quantity ?? it.variant?.inventory_quantity ?? it.products?.inventory_quantity ?? null,
                  askedAt: askedAbout.get(it.id)?.askedAt ?? null,
                  answeredAt: askedAbout.get(it.id)?.answeredAt ?? null,
                }))}
            />
          )}

          {india &&
            !marketplace &&
            order.status === 'processing' &&
            !isAllDigital &&
            !manualShipment &&
            !['cancelled', 'cancel_requested', 'cancel_rejected', ...RETURN_STATUSES].includes(order.status) &&
            canWrite && (
              <Card title={t('orders.view.shipment')}>
                  <CreateShipmentButton orderId={order.id} awbNumber={order.awb_number} />
                </Card>
            )}

          {digitalLines.length > 0 && <DigitalAccessCard orderId={order.id} initial={digitalLines} />}

          {!marketplace && !isAllDigital && <OrderWarehouseCard orderId={order.id} />}
          {!isAllDigital && <PackingProofCard orderId={order.id} />}

          {order.awb_number && (
            <Card title={t('orders.view.shipmentTracking')}>
                <p className="mb-2 text-xs text-foreground-secondary">
                  {manualShipment ? t('orders.tracking.shippedWith', { carrier: manualShipment.carrier || '—', number: manualShipment.number }) : t('orders.view.shippedVia', {
                    carrier: order.shipping_provider === 'shiprocket' ? 'Shiprocket' : 'Delhivery',
                    courier: order.courier_name || '—',
                    awb: String(order.awb_number),
                  })}
                </p>
                {/* Staff only: the newest update is an exception to act on; a newer update without the mark clears it. */}
                {manualUpdates[0]?.needsAttention && (
                  <p className="mb-2">
                    <Badge tone="red">{t('orders.tracking.needsAttention')}</Badge>
                  </p>
                )}
                {autoTrack && <Ship24Status tracking={autoTrack} />}
                <DelhiveryTracking key={manualKey} orderId={order.id} apiBase="/api/admin/orders" variant="admin" />
                {manualShipment && <ManualTrackingUpdates orderId={order.id} updates={manualUpdates} canWrite={canWrite && !marketplace} />}
              </Card>
          )}

          {order.user_id && (
            <Card title={t('orders.view.orderNotes')}>
              <CustomerNotes
                customerId={order.user_id}
                orderId={order.id}
                returnRequestId={returnRequest?.id ?? null}
                initialNotes={await listNotes({ userId: order.user_id, orderId: order.id })}
                canWrite={canWrite}
              />
            </Card>
          )}

          {!marketplace && canMail && (
            <CustomerMailPanel
              orderId={order.id}
              orderNumber={order.order_number || order.id.slice(0, 8)}
              customerName={
                order.users
                  ? `${order.users.first_name || ''} ${order.users.last_name || ''}`.trim() ||
                    order.customer_name ||
                    'Customer'
                  : order.customer_name || 'Customer'
              }
              customerEmail={customerEmail || ''}
            />
          )}

          <ChangeLog kind="order" id={order.id} preset="order" version={changeVersion} />

          <MailLogsPanel orderId={order.id} />
    </>
  )

  const aside = (
    <>
          <OrderStatusHistory orderId={order.id} placedAt={new Date(order.created_at).toISOString()} version={changeVersion} />
          {canSeeProfit && <OrderProfitCard orderId={order.id} version={changeVersion} />}
          <div data-tour="orderDetail.customer"><Card title={t('orders.columns.customer')}>
              <Fields cols={1}>
                <Field label={t('orders.view.name')} value={<span className="font-medium">{customerName}</span>} />
                <Field label={t('orders.view.email')} value={customerEmail} copy={customerEmail || undefined} />
                {customerPhone && <Field label={t('orders.view.phone')} value={india ? `+91 ${customerPhone.replace(/^\+91|^91/, '')}` : customerPhone} />}
              </Fields>
            </Card></div>

          <Card title={t('orders.view.billingAddress')}>
              {order.billing_address ? (
                <div className="text-sm text-foreground [overflow-wrap:anywhere]">
                  <p className="font-medium">{order.billing_address.full_name}</p>
                  <p className="mt-2"><bdi>{order.billing_address.address_line1}</bdi></p>
                  {order.billing_address.address_line2 && <p><bdi>{order.billing_address.address_line2}</bdi></p>}
                  {order.billing_address.landmark && (
                    <p className="text-foreground-secondary">{t('orders.addressChange.landmark', { landmark: order.billing_address.landmark })}</p>
                  )}
                  <p>
                    <bdi>{townLine(order.billing_address, region.country)}</bdi>
                  </p>
                  <p>{india ? order.billing_address.country || 'India' : countryLine(order.billing_address, locale, region.country)}</p>
                  {order.billing_address.phone && (
                    <p className="mt-2">{t('orders.addressChange.phone', { phone: india ? `+91 ${order.billing_address.phone.replace(/^\+91|^91/, '')}` : ltrText(order.billing_address.phone, locale) })}</p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-foreground-muted">{t('orders.view.noBillingAddress')}</p>
              )}
            </Card>

          <Card title={t('orders.view.shippingAddress')}>
              {order.shipping_address ? (
                <div className="text-sm text-foreground [overflow-wrap:anywhere]">
                  <p className="font-medium">{order.shipping_address.full_name}</p>
                  <p className="mt-2"><bdi>{order.shipping_address.address_line1}</bdi></p>
                  {order.shipping_address.address_line2 && <p><bdi>{order.shipping_address.address_line2}</bdi></p>}
                  {order.shipping_address.landmark && (
                    <p className="text-foreground-secondary">{t('orders.addressChange.landmark', { landmark: order.shipping_address.landmark })}</p>
                  )}
                  <p>
                    <bdi>{townLine(order.shipping_address, region.country)}</bdi>
                  </p>
                  <p>{india ? order.shipping_address.country || 'India' : countryLine(order.shipping_address, locale, region.country)}</p>
                  {order.shipping_address.phone && (
                    <p className="mt-2">{t('orders.addressChange.phone', { phone: india ? `+91 ${order.shipping_address.phone.replace(/^\+91|^91/, '')}` : ltrText(order.shipping_address.phone, locale) })}</p>
                  )}
                  {!isAllDigital && (
                    <div data-card="" className="mt-4 rounded-lg border border-border-default bg-surface p-3">
                      {edd ? (
                        <div className="flex items-center gap-3">
                          <Truck className="h-7 w-7 shrink-0 text-green-600 dark:text-green-400" />
                          <div className="flex-1 min-w-0">
                            <p className={`text-xs font-medium ${eddLabelColor}`}>{eddLabel}</p>
                            <p className="font-bold text-foreground">{edd}</p>
                            {courierEddNote && <p className="text-xs text-foreground-muted">{courierEddNote}</p>}
                            <DeliveryPromise
                              speed={order.delivery_speed}
                              promiseAt={order.delivery_promise_at ? new Date(order.delivery_promise_at).toISOString() : null}
                              className="text-xs font-medium text-accent-600 dark:text-accent-400"
                            />
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-foreground-muted">{t('orders.view.noEdd')}</p>
                      )}
                      {!marketplace && order.status !== 'delivered' && canWrite && (
                        <ExtendEddButton orderId={order.id} currentEdd={rawEdd} />
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-foreground-muted">{t('orders.view.noShippingAddress')}</p>
              )}
            </Card>

          <div data-tour="orderDetail.payment"><Card title={t('orders.columns.payment')}>
              <div className="flex items-center justify-between text-sm">
                <span className="text-foreground-secondary">{t('orders.columns.status')}</span>
                <StatusBadge status={order.payment_status} map={paymentStatuses} />
              </div>

              {/* All payment transactions on this order (initial charge, variant-change
                  top-ups, etc.) — the transaction IDs feed the refund flow. */}
              {order.payments && order.payments.length > 0 && (
                <div className="mt-3 space-y-3">
                  {order.payments.map((p: any, idx: number) => {
                    const resp =
                      typeof p.gateway_response === 'string'
                        ? (() => {
                            try {
                              return JSON.parse(p.gateway_response)
                            } catch {
                              return {}
                            }
                          })()
                        : p.gateway_response || {}
                    const isVariantChange = resp?.purpose === 'variant_change'
                    const isAdjustment = resp?.purpose === 'order_adjustment'
                    const isRecordedRefund = resp?.purpose === 'external_refund'
                    const partial: Array<{ id: string; amount: number; purpose?: string; at?: string; method?: string; reference?: string | null; note?: string | null }> = Array.isArray(resp?.partial_refunds) ? resp.partial_refunds : []
                    const partialTotal = partial.reduce((s2, r) => s2 + (Number(r.amount) || 0), 0)
                    const refunded = resp?.refund || resp?.variantChangeRefund
                    const external = resp?.external_refund
                    const returnCharge = resp?.returnCharge
                    return (
                      <div key={p.id || idx} data-list-card="" className="rounded-lg border border-border-default p-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-3">
                          <span className="min-w-0 text-xs font-semibold text-foreground">
                            {isRecordedRefund ? t('orders.view.refundRecorded') : isVariantChange ? t('orders.view.variantTopUp') : isAdjustment ? t('orders.view.changesTopUp') : idx === 0 ? t('orders.view.orderPayment') : t('orders.columns.payment')}
                          </span>
                          <span className="shrink-0"><Badge tone={p.status === 'completed' ? 'green' : p.status === 'refunded' ? 'red' : 'amber'}>{recordStatuses[p.status] ?? p.status}</Badge></span>
                        </div>
                        <div className="flex justify-between gap-3 text-sm">
                          <span className="text-foreground-secondary">{t('orders.view.method')}</span>
                          <span className="text-foreground capitalize">
                            {isRecordedRefund || p.payment_method === 'manual_method' ? (typeof resp?.method?.name === 'string' ? resp.method.name : externalRefundLabel(p.payment_method)) : p.payment_method}
                          </span>
                        </div>
                        {p.transaction_id && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.view.transactionId')}</span>
                            <span className="min-w-0 text-end text-foreground font-mono text-xs [overflow-wrap:anywhere]">{p.transaction_id}</span>
                          </div>
                        )}
                        {p.payment_gateway && p.payment_gateway !== 'manual_method' && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.view.gateway')}</span>
                            <span className="text-foreground capitalize">{p.payment_gateway}</span>
                          </div>
                        )}
                        {p.payment_gateway === 'razorpay' && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.view.collectedVia')}</span>
                            <span className="min-w-0 text-end text-foreground">{collectedViaLabel}</span>
                          </div>
                        )}
                        {paidWith(p) && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.view.paidWith')}</span>
                            <span className="min-w-0 text-end text-foreground [overflow-wrap:anywhere]">{paidWith(p)}</span>
                          </div>
                        )}
                        {/* Shown only when a fee was taken, in any country; abroad without the gateway's name. */}
                        {Number(p.fee) > 0 && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{india ? t('orders.view.razorpayFee') : t('orders.view.abroad.paymentFee')}</span>
                            <span className="text-foreground tabular-nums">{rs(p.fee)}</span>
                          </div>
                        )}
                        {p.captured_at && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.view.captured')}</span>
                            <span className="min-w-0 text-end text-foreground">{f.date(p.captured_at, fullDate)}</span>
                          </div>
                        )}
                        {showSettlement && p.payment_gateway === 'razorpay' && p.status === 'completed' && String(p.transaction_id || '').startsWith('pay_') && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.view.settlement')}</span>
                            {settledByPayment.get(p.transaction_id) ? (
                              <span className="min-w-0 text-end text-foreground">
                                {t('orders.view.settledOn', { date: f.date(settledByPayment.get(p.transaction_id)!.settled_at || '', { dateStyle: 'medium' }) })}
                                {settledByPayment.get(p.transaction_id)!.utr ? (
                                  <span className="block font-mono text-[11px] text-foreground-muted">UTR {settledByPayment.get(p.transaction_id)!.utr}</span>
                                ) : null}
                              </span>
                            ) : (
                              <span className="text-end text-foreground-muted">
                                {p.captured_at || p.created_at
                                  ? t('orders.view.awaitingEstimate', { date: f.date(estimatedSettlement(new Date(p.captured_at || p.created_at)), { dateStyle: 'medium' }) })
                                  : t('orders.view.awaiting')}
                              </span>
                            )}
                          </div>
                        )}
                        {routePayouts.get(p.transaction_id) && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.view.yourShare')}</span>
                            <span className="min-w-0 text-end text-foreground">
                              {rs(routePayouts.get(p.transaction_id).tenant_share)}
                              <span className="block text-[11px] text-foreground-muted">
                                {routePayouts.get(p.transaction_id).payout_at
                                  ? `${t('orders.view.paidOut', { date: f.date(routePayouts.get(p.transaction_id).payout_at, { dateStyle: 'medium' }) })}${routePayouts.get(p.transaction_id).payout_utr ? ` · UTR ${routePayouts.get(p.transaction_id).payout_utr}` : ''}`
                                  : routePayouts.get(p.transaction_id).transferred_at
                                    ? t('orders.view.transferred')
                                    : t('orders.view.awaitingTransfer')}
                              </span>
                            </span>
                          </div>
                        )}
                        {p.status === 'failed' && (p.error_description || p.error_reason) && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.paymentStatus.failed')}</span>
                            <span className="min-w-0 text-end text-red-600 dark:text-red-400">{p.error_description || p.error_reason}</span>
                          </div>
                        )}
                        <div className="flex justify-between gap-3 text-sm">
                          <span className="text-foreground-secondary">{t('orders.view.amount')}</span>
                          <span className="text-foreground font-semibold">
                            {rs(p.amount)}
                          </span>
                        </div>
                        {partial.map(r => (
                          <div key={r.id} className="flex justify-between gap-3 text-sm">
                            <span className="min-w-0 text-foreground-secondary [overflow-wrap:anywhere]">
                              {r.purpose === 'order_adjustment'
                                ? t('orders.view.partialRefundChanges')
                                : r.purpose === 'variant_change'
                                  ? t('orders.view.partialRefundVariant')
                                  : r.purpose === 'dispute'
                                    ? t('orders.view.partialRefundDispute')
                                    : t('orders.view.partialRefund')}
                              {r.method ? <span className="block text-[11px] text-foreground-muted">{t('orders.view.via', { method: externalRefundLabel(r.method) })}{r.note ? ` — ${r.note}` : ''}</span> : null}
                              {r.at ? <span className="block text-[11px] text-foreground-muted">{f.date(r.at, fullDate)}</span> : null}
                            </span>
                            <span className="min-w-0 text-end">
                              <span className="block font-semibold tabular-nums text-red-600 dark:text-red-400">− {rs(r.amount)}</span>
                              {!r.method || r.reference ? (
                                <span className="block text-foreground-muted font-mono text-[11px] [overflow-wrap:anywhere]">{r.method ? r.reference : r.id}</span>
                              ) : null}
                            </span>
                          </div>
                        ))}
                        {(partialTotal > 0 || p.fee != null) && (
                          <div className="flex justify-between text-sm border-t border-border-default pt-1.5">
                            <span className="text-foreground-secondary">{p.fee != null ? t('orders.view.netToYou') : t('orders.view.netReceived')}</span>
                            <span className="text-foreground font-semibold">
                              {rs(Number(p.amount) - partialTotal - Number(p.fee ?? 0))}
                            </span>
                          </div>
                        )}
                        {external && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="min-w-0 text-foreground-secondary [overflow-wrap:anywhere]">
                              {t('orders.view.refundedVia', { method: externalRefundLabel(external.method) })}
                              {external.note ? <span className="block text-[11px] text-foreground-muted">{external.note}</span> : null}
                              {external.at ? <span className="block text-[11px] text-foreground-muted">{f.date(external.at, fullDate)}</span> : null}
                            </span>
                            <span className="min-w-0 text-end">
                              <span className="block font-semibold tabular-nums text-red-600 dark:text-red-400">− {rs(external.amount)}</span>
                              {external.reference ? <span className="block text-foreground-muted font-mono text-[11px] [overflow-wrap:anywhere]">{external.reference}</span> : null}
                            </span>
                          </div>
                        )}
                        {refunded?.id && (
                          <div className="flex justify-between gap-3 text-sm">
                            <span className="text-foreground-secondary">{t('orders.view.refund')}</span>
                            <span className="min-w-0 text-end text-foreground font-mono text-xs [overflow-wrap:anywhere]">
                              {refunded.id}
                              {refunded.amount ? ` · ${rs(Number(refunded.amount) / 100)}` : ''}
                            </span>
                          </div>
                        )}
                        {!refunded?.id && returnCharge && Number(returnCharge.netRefund) <= 0 && (
                          <div className="flex justify-between text-sm gap-3">
                            <span className="text-foreground-secondary">{t('orders.view.refund')}</span>
                            <span className="text-end text-foreground-muted">
                              {t('orders.view.waived', { charge: Number(returnCharge.charge).toFixed(2), amount: Number(returnCharge.grossRefund).toFixed(2) })}
                            </span>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              {refunds.length > 0 && (
                <div data-card="" className="mt-3 rounded-lg border border-border-default p-3 space-y-2">
                  <span className="text-xs font-semibold text-foreground">{t('orders.view.refunds')}</span>
                  {refunds.map(r => (
                    <div key={r.id} className="space-y-1 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="tabular-nums text-foreground">{rs(r.amount)}</span>
                        <Badge tone={r.status === 'processed' ? 'green' : r.status === 'failed' ? 'red' : 'amber'}>
                          {r.status === 'processed' ? t('orders.view.atBank') : r.status === 'failed' ? (r.retried ? t('orders.view.failedRetried') : t('orders.paymentStatus.failed')) : t('orders.paymentStatus.pending')}
                        </Badge>
                      </div>
                      <div className="text-[11px] text-foreground-muted">
                        <span className="font-mono [overflow-wrap:anywhere]">{r.razorpay_refund_id}</span>
                        {r.initiated_by !== 'app' ? ` · ${r.initiated_by === 'dashboard' ? t('orders.view.razorpayDashboard') : r.initiated_by}` : ''}
                        {r.speed_processed ? ` · ${r.speed_processed}` : ''}
                        {` · ${f.date(r.processed_at || r.failed_at || r.created_at, fullDate)}`}
                      </div>
                      {r.arn && <div className="text-[11px] text-foreground-muted">{t('orders.view.bankReference')} <span className="font-mono">{r.arn}</span></div>}
                      {r.status === 'failed' && r.failure_reason && <div className="[overflow-wrap:anywhere] text-[11px] text-red-600 dark:text-red-400">{r.failure_reason}</div>}
                      {!marketplace && r.status === 'failed' && !r.retried && canWrite && <RetryRefundButton orderId={order.id} refundId={r.id} amount={Number(r.amount)} />}
                    </div>
                  ))}
                </div>
              )}
              {disputes.length > 0 && (
                <div className="mt-3 rounded-lg border border-red-500/40 bg-red-500/5 p-3 space-y-2">
                  <span className="text-xs font-semibold text-foreground">{t('orders.view.chargebacks')}</span>
                  {disputes.map(d => {
                    const daysLeft = d.respond_by ? Math.floor((new Date(d.respond_by).getTime() - Date.now()) / 86400000) : null
                    return (
                      <div key={d.id} className="space-y-1 text-sm">
                        <div className="flex items-center justify-between gap-3">
                          <span className="tabular-nums text-foreground">{rs(d.amount)}</span>
                          <Badge tone={d.status === 'won' ? 'green' : d.status === 'closed' ? 'muted' : d.status === 'under_review' ? 'amber' : 'red'}>
                            {d.status === 'open' ? t('orders.view.dispute.needsResponse') : d.status === 'under_review' ? t('orders.view.dispute.underReview') : d.status === 'won' ? t('orders.view.dispute.won') : d.status === 'lost' ? t('orders.view.dispute.lost') : t('orders.view.dispute.closed')}
                          </Badge>
                        </div>
                        <div className="text-[11px] text-foreground-muted">
                          <span className="font-mono [overflow-wrap:anywhere]">{d.razorpay_dispute_id}</span>
                          {d.reason_description || d.reason_code ? ` · ${d.reason_description || d.reason_code}` : ''}
                        </div>
                        {d.status === 'open' && d.respond_by && (
                          <div className={`text-[11px] ${daysLeft != null && daysLeft < 3 ? 'text-red-600 dark:text-red-400 font-medium' : 'text-foreground-muted'}`}>
                            {t('orders.view.dispute.respondBy', { date: f.date(d.respond_by, fullDate) })}
                            {daysLeft != null ? ` ${daysLeft < 0 ? t('orders.view.dispute.overdue') : daysLeft === 0 ? t('orders.view.dispute.today') : t('orders.view.dispute.daysLeft', { days: String(daysLeft) })}` : ''}
                          </div>
                        )}
                        {/* Route stores' payments sit on the platform account, which answers their disputes. */}
                        {showSettlement ? (
                          <a
                            href={`https://dashboard.razorpay.com/app/disputes/${d.razorpay_dispute_id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-accent-500 hover:underline"
                          >
                            {d.status === 'open' ? t('orders.view.dispute.respondOnRazorpay') : t('orders.view.dispute.viewOnRazorpay')}
                          </a>
                        ) : (
                          <span className="text-[11px] text-foreground-muted">{t('orders.view.dispute.handledByPlatform')}</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
              {!marketplace && canWrite && moneyIn && order.status !== 'cancelled' && order.status !== 'returned' && Number(order.total_amount) > 0 && (
                <RecordRefundLink orderId={order.id} amount={Number(order.total_amount)} razorpayPaid={razorpayPaid} />
              )}
            </Card></div>
    </>
  )

  return <EntityPage header={header} main={main} aside={aside} />
}
