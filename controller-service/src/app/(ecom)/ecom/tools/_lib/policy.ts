// Plain-language store policy templates (English; merchants usually publish policies in English). A template, not legal advice.

export type RefundMethod = 'original' | 'credit' | 'either'

export interface PolicyInput {
  business: string
  contact: string
  returnDays: number
  refund: RefundMethod
  regions: string
  dispatchDays: string
  deliveryDays: string
  cod: boolean
}

export interface Policies { returns: string; shipping: string; privacy: string }

const REFUND: Record<RefundMethod, string> = {
  original: 'to your original payment method',
  credit: 'as store credit',
  either: 'to your original payment method or as store credit, whichever you prefer',
}

const or = (s: string, fallback: string) => s.trim() || fallback

export function buildPolicies(i: PolicyInput): Policies {
  const name = or(i.business, '[Your business name]')
  const contact = or(i.contact, '[Your email or phone]')
  const days = Number.isFinite(i.returnDays) && i.returnDays > 0 ? Math.round(i.returnDays) : 7
  const regions = or(i.regions, 'all of India')
  const dispatch = or(i.dispatchDays, '1-2')
  const delivery = or(i.deliveryDays, '3-7')

  const returns = [
    `RETURNS AND REFUNDS POLICY - ${name}`,
    '',
    `You can ask to return an item within ${days} day${days === 1 ? '' : 's'} of delivery.`,
    '',
    'What can be returned',
    '- Items that arrived damaged, defective or different from what you ordered.',
    '- Items that are unused, unwashed and in their original packaging with tags attached.',
    '',
    'How to return',
    `1. Contact us at ${contact} within ${days} day${days === 1 ? '' : 's'} of delivery with your order number and a photo of the item.`,
    '2. We will confirm whether the item qualifies and explain how to send it back.',
    '3. Once we receive and check the item, we will approve your refund.',
    '',
    'Refunds',
    `Approved refunds are made ${REFUND[i.refund]}. Refunds to the original payment method usually reach you within 5-7 working days after approval, depending on your bank.`,
    ...(i.cod ? ['For cash-on-delivery orders, we will ask for your bank or UPI details to send the refund.'] : []),
    '',
    'Items that cannot be returned',
    '- Items that were used, damaged by the customer or returned without original packaging.',
    '- Items made to order or personalised for you, unless they arrive faulty.',
    '',
    `Questions? Write to ${contact}.`,
  ].join('\n')

  const shipping = [
    `SHIPPING POLICY - ${name}`,
    '',
    `We ship to: ${regions}.`,
    '',
    'Timelines',
    `- Orders are dispatched within ${dispatch} working days of payment.`,
    `- Delivery takes about ${delivery} working days after dispatch, depending on your location.`,
    '- You will get tracking details by email, SMS or WhatsApp once your order ships.',
    '',
    'Payment',
    i.cod ? '- You can pay online or choose cash on delivery where it is offered at checkout.' : '- We accept prepaid orders only. Cash on delivery is not available.',
    '',
    'Delays and problems',
    '- Weather, strikes and courier delays can slow a delivery. We will keep you informed.',
    `- If your parcel arrives damaged or does not arrive, contact ${contact} and we will sort it out.`,
  ].join('\n')

  const privacy = [
    `PRIVACY NOTICE - ${name}`,
    '',
    'What we collect',
    'Your name, phone number, email, delivery address and order details, so we can process and deliver your order.',
    '',
    'How we use it',
    '- To confirm, ship and support your orders.',
    '- To send order updates. We send offers only if you agree to receive them.',
    '',
    'Sharing',
    'We share your details only with the couriers and payment providers needed to complete your order, or when the law requires it. We do not sell your data.',
    '',
    'Payments',
    'Online payments are handled by our payment provider. We do not see or store your card or UPI PIN details.',
    '',
    'Your choices',
    `You can ask us to correct or delete your details, or stop messages, by writing to ${contact}.`,
  ].join('\n')

  return { returns, shipping, privacy }
}
