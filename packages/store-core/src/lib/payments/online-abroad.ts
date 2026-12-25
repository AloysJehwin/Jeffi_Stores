// Which online payment methods a store abroad has connected, for what follows from one: digital products may be
// offered, and the automatic PayPal hides the manual one. Each company's switch is read first, so nothing is queried
// while both are off.
import 'server-only'
import { stripeMode } from './stripe/mode'
import { paypalMode } from './paypal/mode'

export interface OnlineMethods {
  stripe: boolean
  paypal: boolean
}

export const NO_ONLINE_METHODS: OnlineMethods = Object.freeze({ stripe: false, paypal: false })

export const onlineSwitchesOff = (): boolean => stripeMode() === 'off' && paypalMode() === 'off'

export async function onlineMethodsAbroad(tenantId?: string | null): Promise<OnlineMethods> {
  if (onlineSwitchesOff()) return NO_ONLINE_METHODS
  const [stripe, paypal] = await Promise.all([
    stripeMode() === 'off'
      ? false
      : import('./stripe/account').then(m => m.stripeConnected(tenantId)).catch(() => false),
    paypalMode() === 'off' ? false : import('./paypal/account').then(m => m.paypalConnected(tenantId)).catch(() => false),
  ])
  return { stripe, paypal }
}

/** Any online payment method is connected. */
export const onlinePaymentAbroad = (tenantId?: string | null): Promise<boolean> => onlineMethodsAbroad(tenantId).then(m => m.stripe || m.paypal)
