import { api } from './client'

/** GET /api/store-config: the same public settings the web's useStoreConfig reads. */
export interface StoreConfig {
  slug: string | null
  identity: { name: string; email: string; phone: string; web: string; logoUrl: string | null }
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
  }
}

export function getStoreConfig(): Promise<StoreConfig> {
  return api<StoreConfig>('/api/store-config')
}
