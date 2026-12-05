import { sendByTemplate } from '@/lib/shared/send-by-template'
import { orderUrlById } from '@/lib/shared/customer-links'
import { mailFor } from '@/lib/email/recipient'
import type { Translate } from '@jeffi/i18n'
import type { AddressSnapshot } from '@/lib/orders/address-change'

function addressText(a: AddressSnapshot, t: Translate): string {
  return [
    a.full_name,
    a.address_line1,
    a.address_line2,
    a.landmark ? t('landmark', { value: a.landmark }) : '',
    `${a.city}, ${a.state} ${a.postal_code}`,
    a.phone ? t('phone', { value: a.phone }) : '',
  ].filter(Boolean).join(', ')
}

export async function sendAddressChangeDecisionEmail(params: {
  customerEmail: string
  customerName: string
  orderNumber: string
  orderId: string
  decision: 'approved' | 'rejected'
  newAddress: AddressSnapshot
  adminNotes?: string | null
}): Promise<{ success: boolean; error?: unknown }> {
  const orderUrl = await orderUrlById(params.orderId)
  const slug = params.decision === 'approved' ? 'order/address-change-approved' : 'order/address-change-rejected'
  const m = await mailFor('email.addressChange', { kind: 'customer', email: params.customerEmail })
  const res = await sendByTemplate({
    channel: 'email',
    slug,
    to: params.customerEmail,
    variables: {
      customer_name: params.customerName || m.t('there'),
      order_number: params.orderNumber,
      order_url: await m.url(orderUrl),
      address_block: addressText(params.newAddress, m.t),
      reason: params.decision === 'rejected' && params.adminNotes ? m.t('reason', { note: params.adminNotes }) : '',
    },
    reference: params.orderId,
    locale: m.locale,
  })
  return res.status === 'failed' ? { success: false, error: res.error } : { success: true }
}
