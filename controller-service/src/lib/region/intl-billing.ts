import 'server-only'
import type { PlatformPay } from '@/lib/billing/platform-pay'
import { platformSwitch } from './platform-switch'
import { readTenantRegion } from './tenant-region'

// Whether a store outside India pays Jeffi with an international card, on the central Razorpay account. Off by default:
// that account has to be open for such cards, and the tax adviser has to confirm the export invoice first.
export const INTL_BILLING_SETTING = 'intl_billing_enabled'

export const intlBillingEnabled = (): Promise<boolean> => platformSwitch(INTL_BILLING_SETTING, 'INTL_BILLING_ENABLED')

/** Thrown where a store abroad would have to pay online while that is off. */
export class PaymentAbroadOff extends Error {
  constructor() {
    super('Online payments are off for stores outside India')
  }
}

export async function platformPay(tenantId: string): Promise<PlatformPay> {
  if ((await readTenantRegion(tenantId)).isIndia) return 'india'
  return (await intlBillingEnabled()) ? 'card' : 'ask'
}
