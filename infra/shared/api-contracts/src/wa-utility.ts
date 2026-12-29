// Workflows send UTILITY WhatsApp templates only: Meta caps how often one person gets the others. The editor and the
// publish check run without messaging-service, so the catalog's other slugs are listed here;
// messaging-service/test/catalog.test.ts keeps the list equal to the catalog.
export const NON_UTILITY_WA_SLUGS: readonly string[] = [
  'otp/verify',
  'cart/abandoned',
  'winback',
  'restock',
  'promo/offer',
  'promo/new-arrivals',
  'promo/festive',
  'promo/reorder',
  'customer/winback',
  'lead/intro',
  'lead/nurture_followup',
  'owner/winback',
]

export const UTILITY_ONLY_MESSAGE = 'Workflows send utility templates only'
