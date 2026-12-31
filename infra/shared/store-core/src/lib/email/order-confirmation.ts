import 'server-only'
import { taxLineName } from '@jeffi/i18n'
import { getTranslator } from '@jeffi/i18n/load'
import {
  sendAuditedMail,
  mailShell,
  createAdminNotification,
  getAdminNotificationEmails,
  customerMailFromAsync,
  adminMailFrom,
  currentBrandNameAsync,
  currentAdminBaseUrlAsync,
  storeContactLine,
  storeAddressLine,
} from './shared'
import { orderUrlById } from '@/lib/shared/customer-links'
import { mailFor, sendStaffMail, type Mail } from './recipient'
import { forRecipient } from '@/lib/messaging/content'
import { LINE_NAME } from '@/lib/i18n/content/entities/messaging'
import { poweredByEmailLine } from '@/lib/branding/powered-by-server'
import { loadOrderAddons, type OrderAddonRow } from '@/lib/catalog/product-addons'
import { linesWithPacks, packOf, packWords } from '@/lib/orders/pack-text'
import { moneyText } from '@/lib/orders/store-money'
import { storeGstin } from '@/lib/catalog/brand'
import type { PublicManualMethod } from '@/lib/payments/manual-methods/catalog'
import { orderContract } from './contract-terms'
import { payToBox } from './pay-to'

/** The manual method (PayPal, Wise…) an order pays with; null for every other order. */
async function manualMethodOf(order: any): Promise<PublicManualMethod | null> {
  if (order?.payment_mode !== 'manual_method' || !order.id) return null
  const method = await import('@/lib/payments/manual-methods/settings').then(m => m.orderManualMethod(order.id)).catch(() => null)
  return method?.name ? method : null
}

async function addonsFor(order: any): Promise<Map<string, OrderAddonRow[]>> {
  const by = new Map<string, OrderAddonRow[]>()
  if (!order?.id || !(Number(order.addons_amount) > 0)) return by
  for (const a of await loadOrderAddons(String(order.id)).catch(() => [] as OrderAddonRow[])) {
    by.set(String(a.order_item_id), [...(by.get(String(a.order_item_id)) ?? []), a])
  }
  return by
}

/** Its words: email.newOrder.mode. payment_mode defaults to 'cash' for online (Razorpay) orders. */
function paymentModeKey(order: any): string {
  const keys: Record<string, string> = { cod: 'cod', upi_qr: 'upiQr', credit: 'credit', bank_transfer: 'bankTransfer' }
  return keys[order.payment_mode] ?? 'online'
}

/** What the total is made of, in both order mails; a discount is negative. */
function charges(order: any, t: (k: string) => string): Row[] {
  const all: Row[] = [
    [t('newOrder.subtotal'), Number(order.subtotal)],
    [t('newOrder.discount'), -(Number(order.discount_amount || 0) + Number(order.business_discount_amount || 0))],
    [t('newOrder.shipping'), Number(order.shipping_amount)],
    [t('core.addonsTotal'), Number(order.addons_amount)],
    [t('newOrder.codFee'), Number(order.cod_fee_amount)],
  ]
  return all.filter(([, amount]) => amount)
}

type Row = [label: string, amount: number]

const packNote = (text: string | null) => (text ? `<br><span style="font-size: 12px; color: #666;">${text}</span>` : '')

/** The tax a store abroad charged on the order: rows that come on top of the prices, else what the total holds. */
async function ownTax(order: any, m: Mail): Promise<{ onTop: Row[]; held: Row[] }> {
  const lines = (order.tax_lines ?? []) as { name: string; rate: number; amount: number }[]
  const rows = lines.map((l): Row => [taxLineName(l, m.locale), l.amount])
  if (!rows.length || order.prices_include_tax === false) return { onTop: rows, held: [] }
  const taxWords = await getTranslator(m.locale, 'common.tax')
  return { onTop: [], held: rows.map(([tax, amount]) => [taxWords('including', { tax }), amount]) }
}

function addonName(a: OrderAddonRow, t: (k: string, v?: any) => string): string {
  const m = Number(a.duration_months) || 0
  const cover = a.kind === 'warranty' && m ? ` (${t(a.cover_type === 'guarantee' ? 'core.guaranteeMonths' : 'core.warrantyMonths', { months: m })})` : ''
  return `+ ${a.name}${cover}`
}

export async function sendOrderConfirmationEmail(email: string, order: any, given: any[]) {
  const orderItems = await linesWithPacks(order?.id, given)
  const contactLine = await storeContactLine().then(c => (c ? `<p>${c}</p>` : ''))
  const orderPage = order?.id ? await orderUrlById(String(order.id)) : null
  const from = await customerMailFromAsync()
  const brand = await currentBrandNameAsync()
  const address = await storeAddressLine()
  const gst = order.taxable_amount > 0 && !order.tax_lines
  const gstin = gst ? await storeGstin() : ''
  const m = await mailFor('email', { kind: 'customer', userId: order?.user_id, email })
  const { t, f } = m
  const tax = await ownTax(order, m)
  const lines = await forRecipient(orderItems, m.locale, LINE_NAME)
  const addons = await addonsFor(order)
  const packs = await packWords(m.locale, f.number)
  const orderLink = orderPage ? await m.url(orderPage) : null
  const money = (n: unknown) => f.money(Number(n || 0))
  const small = ([label, n]: Row) => `<p style="margin: 3px 0; font-size: 14px;">${label}: ${n < 0 ? `− ${money(-n)}` : money(n)}</p>`
  const subject = t('orderConfirmation.subject', { number: order.order_number })
  // Digital lines are delivered to the vault, not dispatched.
  const allDigital = order.status === 'granted' || (orderItems.length > 0 && orderItems.every((i: any) => i.is_digital))
  const hasDigital = allDigital || orderItems.some((i: any) => i.is_digital)
  const vaultLink = hasDigital ? await import('@/lib/vault/links').then(m => m.vaultLibraryUrl()) : null
  const awaitingTransfer = order.payment_mode === 'bank_transfer' && order.payment_status !== 'paid'
  // A shopper of a store in Europe also reads how they pay, when it comes, each charge and the terms.
  const contract = await orderContract(order, m)
  const unpaid = order.payment_status !== 'paid'
  const method = contract || unpaid ? await manualMethodOf(order) : null
  const manualMethod = unpaid ? method : null
  const payTo = manualMethod || awaitingTransfer ? await payToBox(order, manualMethod, m).catch(() => '') : ''
  // The terms below say the order is accepted when it is dispatched: until then it is received, not confirmed.
  const received = !!contract && !allDigital
  const nextSteps = manualMethod
    ? t('manualPay.next', { method: manualMethod.name })
    : t(`orderConfirmation.${awaitingTransfer ? 'nextBankTransfer' : allDigital ? 'nextDigital' : hasDigital ? 'nextMixed' : unpaid ? 'nextUnpaid' : 'next'}`)
  const html = mailShell({
    brand,
    ...m.frame,
    kicker: t('orderConfirmation.kicker'),
    title: t('orderConfirmation.title'),
    preheader: received ? t('orderStatus.states.pending.message') : t(`orderConfirmation.${allDigital ? 'preheaderDigital' : 'preheader'}`),
    extraCss: `
      .order-box { background-color: #e3f2fd; border: 2px solid #2563eb; padding: 20px; border-radius: 8px; margin: 20px 0; }
      .total { background-color: #fff3cd; padding: 15px; border-radius: 5px; margin: 20px 0; text-align: right; }
    `,
    content: `
      <p>${t('core.hello', { name: order.customer_name ?? '' })}</p>
      <p>${t(`orderConfirmation.${allDigital ? 'thanksDigital' : unpaid ? 'thanksUnpaid' : 'thanks'}`)}</p>

      <div class="order-box">
        <h3 style="margin-top: 0;">${t('core.orderDetails')}</h3>
        <p><strong>${t('core.orderNumber')}</strong> ${order.order_number}</p>
        <p><strong>${t('core.orderDate')}</strong> ${f.date(order.created_at)}</p>
        ${received ? '' : `<p><strong>${t('core.status')}</strong> <span style="color: #16a34a; font-weight: bold;">${t(`orderConfirmation.${allDigital ? 'badgeGranted' : 'badgeConfirmed'}`)}</span></p>`}
        ${gstin ? `<p><strong>GSTIN:</strong> ${gstin}</p>` : ''}
        ${contract ? `<p><strong>${t('newOrder.payment')}</strong> ${method?.name ?? t(`newOrder.mode.${paymentModeKey(order)}`)}</p>` : ''}
        ${contract?.due ? `<p><strong>${t('orderConfirmation.expectedDelivery')}</strong> ${f.date(contract.due)}</p>` : ''}
      </div>

      <h3>${t('core.orderItems')}</h3>
      <table class="rows">
        <thead>
          <tr>
            <th>${t('core.item')}</th>
            <th>${t('core.qty')}</th>
            <th>${t('core.price')}</th>
          </tr>
        </thead>
        <tbody>
          ${lines
            .map(
              item => `
            <tr>
              <td>${item.product_name}${packNote(packs.sum(packOf(item)))}</td>
              <td>${item.buy_mode === 'weight' || item.buy_mode === 'length' ? `${Number(item.quantity).toFixed(3)} ${item.buy_unit ?? ''}` : Math.round(Number(item.quantity))}</td>
              <td>${money(item.total_price)}</td>
            </tr>
            ${(addons.get(String(item.id)) ?? [])
              .map(a => `<tr><td style="padding-left: 16px; color: #555;">${addonName(a, t)}</td><td>${Math.round(Number(a.quantity))}</td><td>${money(a.total_price)}</td></tr>`)
              .join('')}
          `
            )
            .join('')}
        </tbody>
      </table>

      <div class="total">
        ${
          gst
            ? `
        <p style="margin: 3px 0; font-size: 14px;">${t('orderConfirmation.taxable', { amount: money(order.taxable_amount) })}</p>
        ${
          order.is_igst
            ? `<p style="margin: 3px 0; font-size: 14px;">IGST: ${money(order.igst_amount)}</p>`
            : `<p style="margin: 3px 0; font-size: 14px;">CGST: ${money(order.cgst_amount)}</p>
             <p style="margin: 3px 0; font-size: 14px;">SGST: ${money(order.sgst_amount)}</p>`
        }
        <hr style="border: none; border-top: 1px solid #ccc; margin: 8px 0;">
        `
            : ''
        }
        ${[...(contract || tax.onTop.length ? charges(order, t) : []), ...tax.onTop].map(small).join('')}
        <h3 style="margin: 0;">${t('orderConfirmation.total', { amount: money(order.total_amount) })}</h3>
        ${tax.held.map(small).join('')}
      </div>

      <div class="success">
        <h4 style="margin-top: 0;">${t('orderConfirmation.whatNext')}</h4>
        <p style="margin: 5px 0;">${nextSteps}</p>
      </div>
      ${payTo}

      ${vaultLink ? `<div class="cta"><a href="${vaultLink}" class="button" style="color:#ffffff;">${t('core.openVault')}</a></div>` : ''}

      ${orderLink ? `<div class="cta"><a href="${orderLink}" class="button" style="color:#ffffff;">${t('orderConfirmation.viewOrder')}</a></div>` : ''}

      <p>${t('orderConfirmation.questions')}</p>
      ${contactLine}
      ${contract?.html ?? ''}
    `,
    footerLines: [address, await poweredByEmailLine(m)],
  })
  try {
    const info = await sendAuditedMail({
      from,
      to: email,
      subject,
      html,
      attachments: [],
      kind: 'order',
      templateName: 'order_confirmation',
      entityType: 'orders',
      entityId: order?.id ?? null,
      userId: order?.user_id ?? null,
      locale: m.locale,
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}

export async function sendNewOrderNotification(order: any, given: any[], _user: any) {
  const adminEmail = await getAdminNotificationEmails()

  createAdminNotification({
    type: 'order_paid',
    category: 'orders',
    title: `New order ${order.order_number}`,
    message:
      order.total_amount != null
        ? `Total ${moneyText(order.total_amount, order.currency, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : null,
    link: order.id ? `/admin/orders/${order.id}` : '/admin/orders',
    entityType: 'order',
    entityId: order.id ? String(order.id) : null,
    scope: 'orders:read',
  }).catch(() => {})

  const orderItems = await linesWithPacks(order?.id, given)
  const from = adminMailFrom()
  const brand = await currentBrandNameAsync()
  const adminBase = await currentAdminBaseUrlAsync()
  const qtyText = (item: any) =>
    item.buy_mode === 'weight' || item.buy_mode === 'length'
      ? `${Number(item.quantity).toFixed(3)} ${item.buy_unit ?? ''}`
      : `${Math.round(Number(item.quantity))}${item.sold_unit && item.sold_unit !== 'unit' ? ` ${item.sold_unit}` : ''}`
  const isCod = order.payment_mode === 'cod'
  const paid = order.payment_status === 'paid' || order.payment_status === 'cod_collected'
  const status = String(order.status || 'pending')
  const statusColor = order.status === 'cancelled' ? '#ef4444' : order.status === 'pending' ? '#d97706' : '#16a34a'
  const mode = paymentModeKey(order)
  const payState = paid ? (isCod ? 'collected' : 'paid') : String(order.payment_status || 'pending')
  const manualMethod = (await manualMethodOf(order))?.name

  try {
    const info = await sendStaffMail(adminEmail, 'email', async (to, m) => {
      const { t, f } = m
      const lines = await forRecipient(orderItems, m.locale, LINE_NAME)
      const addons = await addonsFor(order)
      const packs = await packWords(m.locale, f.number)
      const inr = (n: unknown) => f.money(Number(n || 0))
      const tax = await ownTax(order, m)
      const statusText = t.has(`newOrder.statusBadge.${status}`) ? t(`newOrder.statusBadge.${status}`) : status.replace(/_/g, ' ').toUpperCase()
      const paymentText = t('newOrder.paymentLine', {
        mode: manualMethod ? t('manualPay.mode', { method: manualMethod }) : t(`newOrder.mode.${mode}`),
        state: t.has(`newOrder.state.${payState}`) ? t(`newOrder.state.${payState}`) : payState.replace(/_/g, ' '),
      })
      const sumRow = (label: string, value: string) =>
        `<tr><td style="text-align: right; color: #666;">${label}</td><td style="text-align: right;">${value}</td></tr>`
      const html = mailShell({
        brand,
        ...m.frame,
        kicker: t('core.adminNotification'),
        title: t('newOrder.title'),
        content: `
      <div class="success">
        <p style="font-size: 18px; margin: 0;"><strong>${t('newOrder.orderHash', { number: order.order_number })}</strong></p>
      </div>

      <div class="card">
        <h3>${t('newOrder.customerInfo')}</h3>
        <p><strong>${t('core.name')}</strong> ${order.customer_name}</p>
        <p><strong>${t('core.email')}</strong> ${order.customer_email}</p>
        <p><strong>${t('core.phone')}</strong> ${order.customer_phone || t('core.notProvided')}</p>
      </div>

      <div class="card">
        <h3>${t('newOrder.orderInfo')}</h3>
        <p><strong>${t('core.orderNumber')}</strong> ${order.order_number}</p>
        <p><strong>${t('core.orderDate')}</strong> ${f.dateTime(order.created_at)}</p>
        <p><strong>${t('core.status')}</strong> <span style="color: ${statusColor}; font-weight: bold;">${statusText}</span></p>
        <p><strong>${t('newOrder.payment')}</strong> ${paymentText}</p>
        ${order.notes ? `<p><strong>${t('newOrder.notes')}</strong> ${order.notes}</p>` : ''}
      </div>

      <h3>${t('core.orderItems')}</h3>
      <table class="rows" style="width: 100%; table-layout: fixed; border-collapse: collapse;">
        <thead>
          <tr>
            <th style="width: 62%;">${t('core.item')}</th>
            <th style="width: 38%; text-align: right;">${t('core.amount')}</th>
          </tr>
        </thead>
        <tbody>
          ${lines
            .map(
              item => `
            <tr>
              <td style="word-break: break-word; overflow-wrap: anywhere;">
                <strong>${item.product_name}</strong>
                ${item.product_sku ? `<br><span style="font-size: 12px; color: #888;">SKU: ${item.product_sku}</span>` : ''}
                <br><span style="font-size: 12px; color: #888;">${packs.amount(packOf(item)) ?? qtyText(item)} × ${inr(item.unit_price)}</span>${packNote(packs.sum(packOf(item)))}
              </td>
              <td style="text-align: right; white-space: nowrap;">${inr(item.total_price)}</td>
            </tr>
            ${(addons.get(String(item.id)) ?? [])
              .map(a => `<tr><td style="padding-left: 16px; color: #555;">${addonName(a, t)} × ${Math.round(Number(a.quantity))}</td><td style="text-align: right; white-space: nowrap;">${inr(a.total_price)}</td></tr>`)
              .join('')}
          `
            )
            .join('')}
          ${[...charges(order, t), ...tax.onTop].map(([label, n]) => sumRow(label, n < 0 ? `− ${inr(-n)}` : inr(n))).join('')}
          <tr style="background-color: #fff3cd; font-weight: bold;">
            <td style="text-align: right;">${t('newOrder.total')}</td>
            <td style="text-align: right; white-space: nowrap;">${inr(order.total_amount)}</td>
          </tr>
          ${tax.held.map(([label, n]) => sumRow(label, inr(n))).join('')}
        </tbody>
      </table>

      <div class="${paid ? 'success' : 'warning'}">
        <h4 style="margin-top: 0;">${paid ? t('newOrder.ready') : t('core.actionRequired')}</h4>
        <p>${t(`newOrder.${paid ? 'readyText' : isCod ? 'codText' : 'unpaidText'}`)}</p>
      </div>

      <div class="cta">
        <a href="${adminBase}/orders/${order.id}" class="button">
          ${t('newOrder.viewInAdmin')}
        </a>
      </div>
    `,
      })
      return sendAuditedMail({
        from,
        to,
        subject: t('newOrder.subject', { number: order.order_number }),
        html,
        kind: 'admin_notification',
        templateName: 'new_order_admin',
        entityType: 'orders',
        entityId: order?.id ?? null,
        userId: null,
        locale: m.locale,
      })
    })
    return { success: true, messageId: info.messageId }
  } catch (error) {
    return { success: false, error }
  }
}
