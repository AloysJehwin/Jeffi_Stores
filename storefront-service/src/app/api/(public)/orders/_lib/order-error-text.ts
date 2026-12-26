import { getTranslations } from 'next-intl/server'

// The order libraries answer in English (admin and the support assistant read them too), so the route words them
// for the customer. A message not listed here goes out as it is.
export async function orderErrorText(message: string): Promise<string> {
  const t = await getTranslations('account')

  const fixed: Record<string, () => string> = {
    'Order not found': () => t('errors.orders.notFound'),
    'The delivery address can only be changed while the order is confirmed.': () => t('errors.orders.addressOnlyConfirmed'),
    'A shipment has already been created for this order.': () => t('errors.orders.shipmentCreated'),
    'An e-invoice has already been issued for this order.': () => t('errors.orders.einvoiceIssued'),
    'An e-way bill has already been issued for this order.': () => t('errors.orders.ewayBillIssued'),
    'Address not found': () => t('errors.orders.addressNotFound'),
    'This is already the delivery address for this order.': () => t('errors.orders.sameAddress'),
    'Delivery is not available to this pincode.': () => t('errors.orders.noDelivery'),
    'Delivery is not available to this address.': () => t('errors.orders.noDeliveryAddress'),
    'Cash on delivery is not available to this pincode.': () => t('errors.orders.noCod'),
    'An address change request is already pending for this order.': () => t('errors.orders.addressPending'),
    'Change request not found.': () => t('errors.orders.changeNotFound'),
    'This order does not belong to you.': () => t('errors.orders.notYourOrder'),
    'This change is no longer open.': () => t('errors.orders.changeClosed'),
    'This order can no longer be changed (it has moved to fulfilment).': () => t('errors.orders.movedToFulfilment'),
    'There is not enough stock for this change any more.': () => t('errors.orders.changeOutOfStock'),
    'Payment gateway not configured.': () => t('errors.orders.gatewayNotConfigured'),
    'Only storefront orders are cancelled automatically': () => t('errors.orders.cancelNotStorefront'),
    'A UPI payment for this order is still being confirmed. Please wait a few minutes, or contact the store to cancel.': () =>
      t('errors.orders.upiPending'),
    'Invalid type. Must be refund or replacement.': () => t('errors.orders.returnInvalidType'),
    'Invalid reason.': () => t('errors.orders.returnInvalidReason'),
    'Please select at least one item to return.': () => t('errors.orders.returnNoSelection'),
    'Only delivered orders can be returned.': () => t('errors.orders.returnNotDelivered'),
    'One or more selected items do not belong to this order.': () => t('errors.orders.returnForeignItems'),
    'Digital items cannot be returned.': () => t('errors.orders.returnDigital'),
    'Order has no items': () => t('errors.orders.noItems'),
    'None of the selected items were found on this order': () => t('errors.orders.selectionNotFound'),
    'A return request already exists for this order.': () => t('errors.orders.returnExists'),
    'You have already used your return or replacement for this month. Only 1 is allowed per month.': () =>
      t('errors.orders.returnMonthlyLimit'),
    'Tracking service not configured': () => t('errors.orders.trackingNotConfigured'),
    'Tracking unavailable': () => t('errors.orders.trackingUnavailable'),
  }
  if (Object.hasOwn(fixed, message)) return fixed[message]()

  const cancel = message.match(/^Cancellation cannot be requested — current status is "(.*)"$/)
  if (cancel) {
    const key = `errors.orders.statusName.${cancel[1].replace(/_([a-z])/g, (_, c) => c.toUpperCase())}`
    // i18n-keys: account.errors.orders.statusName.*
    return t('errors.orders.cancelBlocked', { status: t.has(key) ? t(key) : cancel[1] })
  }

  const apply = message.match(/^Could not apply the change: (.*)$/)
  if (apply) return t('errors.orders.applyChangeFailed', { reason: apply[1] })

  const refused = message.match(/^(Returns|Replacements) are not allowed for "(.*)"\.$/)
  if (refused) {
    const name = refused[2]
    return refused[1] === 'Returns'
      ? t('errors.orders.returnsRefused', { name })
      : t('errors.orders.replacementsRefused', { name })
  }

  const closed = message.match(/^(Return|Replacement) window has closed\. The window for this order was (\d+) days? from delivery\.$/)
  if (closed) {
    const days = Number(closed[2])
    return closed[1] === 'Return'
      ? t('errors.orders.returnWindowOver', { days })
      : t('errors.orders.replacementWindowOver', { days })
  }

  return message
}
