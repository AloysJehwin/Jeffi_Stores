// How a store pays Jeffi. Client-safe; the controller decides it (its lib/region/intl-billing).

/** india: every Indian method. card: an international card, in rupees without GST. ask: not online yet, its owner writes to us. */
export type PlatformPay = 'india' | 'card' | 'ask'

export const JEFFI_SUPPORT_EMAIL = 'support@jeffistores.in'
