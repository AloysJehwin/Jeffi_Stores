import 'server-only'
import { currentPaypalAccount } from '@/lib/payments/paypal/account'
import { currentStripeAccount } from '@/lib/payments/stripe/account'
import type { FeatureFlags } from './site-controls'

/** Whether a shopper can pay this store online now, as checkout decides it: Razorpay or UPI switched on, or the store's
 *  own Stripe or PayPal account abroad. Digital products can be ordered only then. A failed lookup counts as yes, so the
 *  owner is never warned wrongly. */
export async function takesOnlinePayment(flags: Pick<FeatureFlags, 'razorpayEnabled' | 'upiEnabled'>): Promise<boolean> {
  if (flags.razorpayEnabled || flags.upiEnabled) return true
  try {
    const [stripe, paypal] = await Promise.all([currentStripeAccount(), currentPaypalAccount()])
    return !!(stripe || paypal)
  } catch {
    return true
  }
}
