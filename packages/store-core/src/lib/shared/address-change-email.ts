import { sendByTemplate } from '@/lib/shared/send-by-template'
import { orderUrlById } from '@/lib/shared/customer-links'
import { mailFor } from '@/lib/email/recipient'
import { getAppRegion } from '@/lib/i18n/store-formatters'
import { INDIA_REGION } from '@/lib/region/store-region'
import { townLine } from '@/lib/site/address-lines'
import type { Translate } from '@jeffi/i18n'
import type { AddressSnapshot } from '@/lib/orders/address-change'

function addressText(a: AddressSnapshot, home: string, t: Translate): string {
  return [
    a.full_name,
    a.address_line1,
    a.address_line2,
    a.landmark ? t('landmark', { value: a.landmark }) : '',
    townLine(a, home),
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
  const { country } = await getAppRegion().catch(() => INDIA_REGION)
  const res = await sendByTemplate({
    channel: 'email',
    slug,
    to: params.customerEmail,
    variables: {
      customer_name: params.customerName || m.t('there'),
      order_number: params.orderNumber,
      order_url: await m.url(orderUrl),
      address_block: addressText(params.newAddress, country, m.t),
      reason: params.decision === 'rejected' && params.adminNotes ? m.t('reason', { note: params.adminNotes }) : '',
    },
    reference: params.orderId,
    locale: m.locale,
  })
  return res.status === 'failed' ? { success: false, error: res.error } : { success: true }
}
