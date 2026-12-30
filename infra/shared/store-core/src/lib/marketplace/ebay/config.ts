// eBay facts in one place: hosts, sites, scopes, limits and the error codes we explain. Anything eBay
// changes, or that only a real account can prove, is corrected here and nowhere else.

export type EbayEnv = 'sandbox' | 'production'

export interface EbayHosts {
  auth: string
  api: string
  apiz: string
  apim: string
  graphql: string
}

export const EBAY_HOSTS: Record<EbayEnv, EbayHosts> = {
  production: {
    auth: 'https://auth.ebay.com',
    api: 'https://api.ebay.com',
    apiz: 'https://apiz.ebay.com',
    apim: 'https://apim.ebay.com',
    graphql: 'https://graphqlapi.ebay.com/graphql',
  },
  sandbox: {
    auth: 'https://auth.sandbox.ebay.com',
    api: 'https://api.sandbox.ebay.com',
    apiz: 'https://apiz.sandbox.ebay.com',
    apim: 'https://apim.sandbox.ebay.com',
    // not verified: eBay names no Sandbox GraphQL host; returns and cancellations don't run there anyway.
    graphql: 'https://graphqlapi.sandbox.ebay.com/graphql',
  },
}

/** Where each API lives. The spec names apiz for fulfillment, eBay's guide uses api: we follow the guide. */
export const EBAY_API_HOST: Record<string, keyof EbayHosts> = {
  inventory: 'api',
  account: 'api',
  taxonomy: 'api',
  metadata: 'api',
  fulfillment: 'api',
  refund: 'api',
  finances: 'apiz',
  billing: 'api',
  dispute: 'apiz',
  media: 'apim',
  notification: 'api',
  identity: 'apiz',
  feed: 'api',
}

export interface EbaySite {
  id: string
  name: string
  currency: string
  language: string
  /** Shipping service codes for "from abroad into this site's country", where eBay publishes them. */
  fromAbroadServices?: string[]
  /** EU and Northern Ireland: the offer needs manufacturer and responsible person (GPSR). */
  gpsr?: boolean
}

// EBAY_IN is gone ("no longer a functioning eBay marketplace"): never offered.
export const EBAY_SITES: EbaySite[] = [
  { id: 'EBAY_US', name: 'eBay United States', currency: 'USD', language: 'en-US', fromAbroadServices: ['EconomyShippingFromOutsideUS', 'StandardShippingFromOutsideUS', 'ExpeditedShippingFromOutsideUS'] },
  { id: 'EBAY_GB', name: 'eBay United Kingdom', currency: 'GBP', language: 'en-GB', fromAbroadServices: ['UK_EconomyShippingFromOutside', 'UK_StandardShippingFromOutside', 'UK_ExpeditedShippingFromOutside'], gpsr: true },
  { id: 'EBAY_DE', name: 'eBay Germany', currency: 'EUR', language: 'de-DE', fromAbroadServices: ['DE_SparversandAusDemAusland', 'DE_StandardversandAusDemAusland', 'DE_ExpressversandAusDemAusland'], gpsr: true },
  { id: 'EBAY_AU', name: 'eBay Australia', currency: 'AUD', language: 'en-AU', fromAbroadServices: ['AU_StandardDeliveryFromOutsideAU'] },
  { id: 'EBAY_CA', name: 'eBay Canada', currency: 'CAD', language: 'en-CA' },
  { id: 'EBAY_FR', name: 'eBay France', currency: 'EUR', language: 'fr-FR', gpsr: true },
  { id: 'EBAY_IT', name: 'eBay Italy', currency: 'EUR', language: 'it-IT', gpsr: true },
  { id: 'EBAY_ES', name: 'eBay Spain', currency: 'EUR', language: 'es-ES', gpsr: true },
  { id: 'EBAY_AT', name: 'eBay Austria', currency: 'EUR', language: 'de-AT', gpsr: true },
  { id: 'EBAY_BE', name: 'eBay Belgium', currency: 'EUR', language: 'nl-BE', gpsr: true },
  { id: 'EBAY_CH', name: 'eBay Switzerland', currency: 'CHF', language: 'de-CH' },
  { id: 'EBAY_IE', name: 'eBay Ireland', currency: 'EUR', language: 'en-IE', gpsr: true },
  { id: 'EBAY_NL', name: 'eBay Netherlands', currency: 'EUR', language: 'nl-NL', gpsr: true },
  { id: 'EBAY_PL', name: 'eBay Poland', currency: 'PLN', language: 'pl-PL', gpsr: true },
]

export const siteById = (id: string): EbaySite | undefined => EBAY_SITES.find(s => s.id === id)

/** Sites named in a comma list, known ones only, in the order given. */
export function parseSites(list: string | null | undefined): EbaySite[] {
  const seen = new Set<string>()
  const out: EbaySite[] = []
  for (const raw of String(list ?? '').split(/[\s,]+/)) {
    const s = siteById(raw.trim().toUpperCase())
    if (s && !seen.has(s.id)) {
      seen.add(s.id)
      out.push(s)
    }
  }
  return out
}

const SCOPE_BASE = 'https://api.ebay.com/oauth/api_scope'

/** What the store's consent covers. */
export const EBAY_USER_SCOPES = [
  SCOPE_BASE,
  ...[
    'sell.inventory',
    'sell.account',
    'sell.fulfillment',
    'sell.finances',
    'sell.payment.dispute',
    'sell.return',
    'sell.cancellation',
    'sell.inquiry',
    'sell.refund.read',
    'sell.resolution.read',
    'sell.listing.read',
    'commerce.post_order.document',
    'commerce.notification.subscription',
    'commerce.identity.readonly',
  ].map(s => `${SCOPE_BASE}/${s}`),
]

/** The app token, for categories, metadata and notification keys. */
export const EBAY_APP_SCOPE = SCOPE_BASE

export const EBAY_LIMITS = {
  title: 80,
  description: 4000,
  aspectName: 40,
  aspectValue: 50,
  groupKey: 50,
  sku: 50,
  bulk: 25,
  picturesPerListing: 24,
  picturesPerOption: 12,
  /** Price and stock changes eBay takes per listing and day. */
  revisionsPerListingDay: 250,
  /** Refresh token life eBay states (about 18 months); remind this long before it ends. */
  refreshTokenSecs: 47_304_000,
  reminderDays: 30,
  verificationToken: { min: 32, max: 80 },
}

/** Calls per day and application, from eBay's reference pages; each store has its own keys, so its own budget. */
export const EBAY_DAILY_CALLS: Record<string, number> = {
  inventory: 2_000_000,
  fulfillment: 100_000,
  account: 25_000,
  finances: 15_000,
  notification: 10_000,
  taxonomy: 5_000,
  metadata: 5_000,
  media: 200_000,
  feed: 100_000,
  graphql: 5_000,
  'graphql:createOrderCancellation': 300,
  'graphql:declineContractCancellation': 300,
}

/** Calls per second we allow ourselves per store and API family: well inside the daily budgets. */
export const EBAY_PACE_PER_SECOND = 4

/** Carrier codes from eBay's list; the live list comes from Metadata get_shipping_carriers. */
export const EBAY_CARRIERS: Record<string, string> = {
  'india post': 'IndiaPost',
  indiapost: 'IndiaPost',
  aramex: 'ARAMEX',
  fedex: 'FedEx',
  dhl: 'DHL',
  'dhl express': 'DHL',
  ups: 'UPS',
  usps: 'USPS',
  'royal mail': 'RoyalMail',
  'deutsche post': 'DeutschePost',
  dpd: 'DPD',
}

/** Inventory API error codes, as eBay lists them, with what staff should do. */
export const EBAY_ERRORS: Record<number, string> = {
  25026: 'Your eBay selling limit is reached. Ask eBay for a higher limit or end other listings first.',
  25129: 'eBay does not accept your own value for one of the details. Pick one of the values eBay lists for this category.',
  25029: 'This category needs a detail that is missing. Fill in the required details and try again.',
  25007: 'The shipping policy is missing or not valid for this site. Pick a shipping policy in the eBay settings.',
  25008: 'The payment policy is missing or not valid for this site. Pick a payment policy in the eBay settings.',
  25009: 'The return policy is missing or not valid for this site. Pick a return policy in the eBay settings.',
  25012: 'The place your goods lie is missing at eBay. Save the stock location in the eBay settings.',
  25014: 'A picture could not be used. Use pictures at https addresses, JPG or PNG, at least 500 pixels wide.',
  25015: 'A picture is too large or broken. Replace it and try again.',
  25020: 'Weight or size of the parcel is missing or not valid. Fill in the product\'s weight and size.',
  25021: 'The condition is not allowed in this category. Pick another condition.',
  25018: 'Your eBay account is not complete. Finish the seller setup at eBay (for India: GSTIN and IEC in the profile).',
  25019: 'eBay does not allow this listing to be changed now. Try again later or change it at eBay.',
  25025: 'eBay is busy. It will be tried again shortly.',
  25703: 'This SKU is already in another group at eBay. Remove it there first.',
  25704: 'This SKU is already in another listing at eBay. End that listing first.',
  25707: 'The SKU may only hold letters and digits, up to 50. It is changed for eBay automatically.',
  25713: 'The offer no longer exists at eBay. It will be created again.',
  25718: 'This listing cannot be brought over from eBay. List the product here instead.',
  25115: 'Sales into the EU need the manufacturer and a responsible person. Fill them in for this product.',
}

/** A listing block named only in words (missing GSTIN or IEC): code not published. */
export const EBAY_TEXT_ERRORS: { match: RegExp; message: string }[] = [
  { match: /\bGSTIN\b|\bIEC\b/, message: 'eBay blocks listing until your GSTIN and IEC are in your eBay profile. Add them at eBay, then try again.' },
]

/** One eBay SKU per site (our SKU + site letters). eBay's texts disagree whether one SKU can carry offers on
 *  two sites; per site is the safe reading. Set false once the Sandbox shows one SKU works. */
export const EBAY_SKU_PER_SITE = true

/** Options per listing and dimensions they may vary by (eBay's published limits; not verified per category). */
export const EBAY_MAX_VARIATIONS = 250
export const EBAY_MAX_VARIES_BY = 5

/** Where HS code and country of origin go: item details by these names (not verified: the Inventory API has
 *  no field of its own for them). */
export const EBAY_ORIGIN_ASPECT = 'Country/Region of Manufacture'
export const EBAY_HS_ASPECT = 'Harmonized System Code'
