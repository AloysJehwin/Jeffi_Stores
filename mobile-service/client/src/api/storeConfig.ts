import type { StoreRegion } from '@jeffi/i18n'
import { api } from './client'
import type { ManualMethod } from './manualPay'
import { useRegionStore } from '../stores/regionStore'

/** GET /api/store-config: the same public settings the web's useStoreConfig reads. Fields an older backend may leave
 *  out are optional, and installed apps read only what they know. */
export interface StoreConfig {
  slug: string | null
  identity: {
    name: string
    email: string
    phone: string
    web: string
    logoUrl: string | null
    /** The store's address and opening hours; empty until the owner enters them. */
    address?: string
    hours?: { label: string; value: string }[]
  }
  flags: {
    razorpayEnabled: boolean
    codEnabled: boolean
    gstEnabled: boolean
    digitalProductsEnabled: boolean
    subscriptionsEnabled: boolean
    /** UPI collection (PhonePe or the store's UPI ID) beside Razorpay; same flag as /api/feature-flags. */
    upiEnabled?: boolean
    /** Transfer to the store's own account, with a proof sent afterwards. */
    bankTransferEnabled?: boolean
    /** PayPal, Wise and the like (Site Controls → Payments), paid outside the store. */
    manualPaymentsEnabled?: boolean
  }
  /** Payee details of each manual method; empty while they are off. */
  manualMethods?: ManualMethod[]
  /** Country, currency, zone and tax regime; none means India. */
  region?: StoreRegion
  /** A store in Europe that can charge for delivery: its prices say that delivery is extra. */
  deliveryExtra?: boolean
}

export async function getStoreConfig(): Promise<StoreConfig> {
  const config = await api<StoreConfig>('/api/store-config')
  useRegionStore.getState().set(config?.region)
  // Abroad the app takes no online payment, so it sells no digital products there; the web shop may (Stripe).
  if (config?.region && !config.region.isIndia) return { ...config, flags: { ...config.flags, digitalProductsEnabled: false } }
  return config
}
