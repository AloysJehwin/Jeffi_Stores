// store-core's payment and subscription code answers in English (other apps share it), so shopper routes translate by
// message. An unknown message (provider or technical) is passed through.
// i18n-keys: checkout.errors.payment.*
// i18n-keys: checkout.errors.upi.*
// i18n-keys: checkout.errors.subscription.*
import { NextResponse } from 'next/server'
import { getTranslations } from 'next-intl/server'
import { shopperMessage } from './shopper-messages'

type Translate = (key: string, values?: Record<string, string | number>) => string

const EXACT: Record<string, string> = {
  Unauthorized: 'payment.unauthorized',
  'Validation failed': 'payment.validationFailed',
  'Online payments are not available': 'payment.unavailable',
  'Failed to create payment order': 'payment.createFailed',
  'Invalid or expired checkout session': 'payment.invalidSession',
  'Cart is empty': 'payment.cartEmpty',
  'Cart changed since checkout was started. Please review and try again.': 'payment.cartChanged',
  'Invalid draft': 'payment.invalidDraft',
  'Order total must be greater than zero': 'payment.totalZero',
  'Order not found': 'payment.orderNotFound',
  'Order is already paid': 'payment.alreadyPaid',
  'This order was cancelled and can no longer be paid': 'payment.orderCancelled',
  'Invalid payment signature': 'payment.invalidSignature',
  'Payment verification failed': 'payment.verifyFailed',
  'User not found': 'payment.userNotFound',
  'Product not found': 'payment.productNotFound',
  'Address not found': 'payment.addressNotFound',
  'Digital items must be paid online': 'payment.digitalOnline',
  'Cart changed during payment. Payment captured — contact support to release.': 'payment.cartChangedDuringPayment',
  'Payment does not match this checkout': 'payment.notThisCheckout',
  'Payment received; your order is being created. Check My Orders in a minute.': 'payment.beingCreated',
  'The order total changed during payment. Payment captured — contact support to release.': 'payment.totalChanged',
  'Payment does not match this order': 'payment.notThisOrder',
  'This order was cancelled before the payment arrived. Our team will refund you.': 'payment.cancelledBeforePayment',
  'Payment processing — please wait.': 'payment.processingWait',
  'Payment is being processed. Check My Orders shortly.': 'payment.processingCheckOrders',
  'Payment not yet completed.': 'payment.notCompletedYet',
  'Payment was not completed. Your cart has been restored.': 'payment.notCompleted',
  'Could not check payment status': 'payment.checkStatusFailed',
  'Failed to record payment failure': 'payment.failureRecordFailed',
  'Payment captured but draft expired': 'payment.captured.draftExpired',
  'Payment amount mismatch': 'payment.captured.amountMismatch',
  'Payment captured for a missing customer': 'payment.captured.missingCustomer',
  'Payment captured but the cart is empty': 'payment.captured.cartEmpty',
  'Payment captured but the cart changed': 'payment.captured.cartChanged',
  'Payment captured but the product is gone': 'payment.captured.productGone',
  'Payment captured for an unreadable checkout': 'payment.captured.unreadable',
  'Payment captured but the order failed': 'payment.captured.orderFailed',

  'Change request not found.': 'upi.changeNotFound',
  'This order does not belong to you.': 'upi.notYourOrder',
  'This change is no longer open.': 'upi.changeClosed',
  'This order can no longer be changed (it has moved to fulfilment).': 'upi.inFulfilment',
  'Nothing to collect for this change.': 'upi.nothingForChange',
  'Nothing to collect.': 'upi.nothingToCollect',
  'No pending variant change request for this order.': 'upi.noVariantChange',
  'UPI payments are not available': 'upi.unavailable',
  'Failed to start the UPI payment': 'upi.startFailed',
  'UPI payments are not available for this store': 'upi.unavailableForStore',
  'This store has no UPI ID to pay to': 'upi.noUpiId',
  'UPI is not set up': 'upi.notSetUp',
  'Payment not found': 'upi.notFound',
  'Could not check the payment': 'upi.checkFailed',
  'This payment is confirmed by PhonePe': 'upi.byPhonePe',
  'It is not your turn to pay yet': 'upi.notYourTurn',
  'This payment cannot be cancelled here': 'upi.cannotCancelHere',
  'This payment can no longer be cancelled': 'upi.noLongerCancel',
  'Could not cancel the payment': 'upi.cancelFailed',
  'Could not record the payment': 'upi.recordFailed',
  'Enter the UTR / transaction reference from your UPI app (8–32 letters and digits).': 'upi.enterUtr',
  'This payment does not take a UTR': 'upi.noUtr',
  'This checkout was already placed. Check My Orders.': 'upi.alreadyPlaced',
  'This payment is pending': 'upi.thisPayment.pending',
  'This payment is queued': 'upi.thisPayment.queued',
  'This payment is active': 'upi.thisPayment.active',
  'This payment is processing': 'upi.thisPayment.processing',
  'This payment is awaiting_confirmation': 'upi.thisPayment.awaitingConfirmation',
  'This payment is completed': 'upi.thisPayment.completed',
  'This payment is failed': 'upi.thisPayment.failed',
  'This payment is expired': 'upi.thisPayment.expired',
  'This payment is cancelled': 'upi.thisPayment.cancelled',
  'This payment is rejected': 'upi.thisPayment.rejected',

  'Subscriptions are not available': 'subscription.unavailable',
  'This product is not available on subscription': 'subscription.notOnSubscription',
  'This product is not available': 'subscription.productUnavailable',
  'This subscription interval is not available for this product': 'subscription.intervalUnavailable',
  'Choose an option to subscribe': 'subscription.chooseOption',
  'Subscriptions are available in India only': 'subscription.indiaOnly',
  'Address is required': 'subscription.addressRequired',
  'UPI Autopay is not available for this store right now': 'subscription.autopayUnavailable',
  'Could not start UPI Autopay. Please try again or pick another payment method.': 'subscription.autopayStartFailed',
  'Could not start subscription': 'subscription.startFailed',
  'Could not quote subscription': 'subscription.quoteFailed',
  'Subscription not found': 'subscription.notFound',
  'Subscription verification failed': 'subscription.verifyFailed',
  'Could not check the subscription': 'subscription.checkFailed',
}

const PATTERNS: [RegExp, string, string[]][] = [
  [/^Payment received but change could not be applied: (.+)\. Contact support\.$/, 'payment.changeNotApplied', ['reason']],
  [/^Payment received but the change could not be applied: (.+)\. Contact support\.$/, 'payment.theChangeNotApplied', ['reason']],
  [/^(.+)\. Our team will create your order or refund you — payment ID: (.+)$/, 'payment.teamWillCreate', ['reason', 'id']],
  [/^(.+)\. Please review your cart and try again\.$/, 'upi.reviewCart', ['reason']],
  [/^Quantity must be between 1 and (\d+)$/, 'subscription.quantityRange', ['max']],
  // Amounts arrive already formatted by store-core and pass through as they are.
  [/^Subscriptions are limited to (\S+) per cycle$/, 'subscription.cycleLimit', ['amount']],
  [/^UPI payments need at least (\S+)$/, 'upi.minimum', ['amount']],
]

export function paymentMessage(message: string, t: Translate): string {
  if (Object.hasOwn(EXACT, message)) return t(`errors.${EXACT[message]}`)

  for (const [pattern, key, names] of PATTERNS) {
    const found = pattern.exec(message)
    if (!found) continue
    // A `reason` may itself be one of the messages above; a raw reason code passes through.
    return t(`errors.${key}`, Object.fromEntries(names.map((name, i) => [name, name === 'reason' ? paymentMessage(found[i + 1], t) : found[i + 1]])))
  }
  return shopperMessage(message, t)
}

/** Puts a response's `error` into the shopper's language; status, other fields and headers stay. */
export async function translateError(response: NextResponse): Promise<NextResponse> {
  const body = await response.clone().json().catch(() => null)
  if (typeof body?.error !== 'string') return response
  const error = paymentMessage(body.error, await getTranslations('checkout'))
  if (error === body.error) return response
  return NextResponse.json({ ...body, error }, { status: response.status, headers: response.headers })
}
