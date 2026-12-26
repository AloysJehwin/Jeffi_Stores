// Carriers a merchant can pick when shipping with their own carrier, each with its public tracking link when one is
// known ({number} is replaced; a link without it is the carrier's tracking page, where the number is typed). Links
// follow WooCommerce's provider data where that page still opens: each was opened on 2026-12-26 with a made-up number,
// except USPS, which refuses visitors from here. Client-safe: the admin dialog fills the link from it. Any other name
// may be typed.

export interface ManualCarrier {
  id: string
  name: string
  url?: string
  /** Its own page in the store's country, where it has one per country. */
  byCountry?: Record<string, string>
  /** Names it was listed under before, so an order saved with one still finds it. */
  aliases?: string[]
}

const DHL_EXPRESS = 'https://www.dhl.com/en/express/tracking.html?AWB={number}'
const DHL_PAKET = 'https://www.dhl.de/en/privatkunden/dhl-sendungsverfolgung.html?piececode={number}'
const DHL_ECOMMERCE = 'https://webtrack.dhlglobalmail.com/?trackingnumber={number}'
const dpdGroup = (country: string) => `https://www.dpdgroup.com/${country}/mydpd/my-parcels/search?lang=en&parcelNumber={number}`

export const MANUAL_CARRIERS: ManualCarrier[] = [
  { id: 'dhl_express', name: 'DHL Express', url: DHL_EXPRESS },
  { id: 'dhl_paket', name: 'DHL Paket', url: DHL_PAKET, aliases: ['Deutsche Post DHL'] },
  { id: 'dhl_ecommerce', name: 'DHL eCommerce', url: DHL_ECOMMERCE },
  { id: 'fedex', name: 'FedEx', url: 'https://www.fedex.com/fedextrack/?trknbr={number}' },
  { id: 'ups', name: 'UPS', url: 'https://www.ups.com/track?tracknum={number}' },
  { id: 'usps', name: 'USPS', url: 'https://tools.usps.com/go/TrackConfirmAction?tLabels={number}' },
  { id: 'royal_mail', name: 'Royal Mail', url: 'https://www.royalmail.com/track-your-item#/tracking-results/{number}' },
  { id: 'canada_post', name: 'Canada Post', url: 'https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor={number}' },
  { id: 'purolator', name: 'Purolator', url: 'https://www.purolator.com/en/shipping/tracker?pin={number}' },
  { id: 'australia_post', name: 'Australia Post', url: 'https://auspost.com.au/mypost/track/details/{number}' },
  { id: 'nz_post', name: 'NZ Post', url: 'https://www.nzpost.co.nz/tools/tracking?trackid={number}' },
  { id: 'aramex', name: 'Aramex', url: 'https://www.aramex.com/track/results?ShipmentNumber={number}' },
  {
    id: 'dpd', name: 'DPD', url: dpdGroup('be'),
    byCountry: {
      DE: 'https://my.dpd.de/redirect.aspx?action=1&pno={number}',
      FR: dpdGroup('fr'),
      GB: 'https://track.dpd.co.uk/search?reference={number}',
      IE: 'https://www.dpd.ie/tracking/?deviceType=5&consignmentNumber={number}',
      NL: dpdGroup('nl'),
    },
  },
  { id: 'gls', name: 'GLS', url: 'https://gls-group.com/track/{number}' },
  // Germany's Hermes (Evri in Britain). Its page was opened with curl only: it loads, and its script reads the number
  // after #.
  { id: 'hermes', name: 'Hermes', url: 'https://www.myhermes.de/empfangen/sendungsverfolgung/sendungsinformation/#{number}' },
  // Asks for the postcode too.
  { id: 'postnl', name: 'PostNL', url: 'https://jouw.postnl.nl/track-and-trace/' },
  { id: 'deutsche_post', name: 'Deutsche Post', url: 'https://www.deutschepost.de/sendung/simpleQuery.html?piececode={number}' },
  { id: 'la_poste', name: 'La Poste / Colissimo', url: 'https://www.laposte.fr/outils/suivre-vos-envois?code={number}' },
  { id: 'tnt', name: 'TNT', url: 'https://www.tnt.com/express/en_gc/site/shipping-tools/tracking.html?searchType=con&cons={number}' },
  { id: 'evri', name: 'Evri', url: 'https://www.evri.com/track/parcel/{number}/details' },
  { id: 'japan_post', name: 'Japan Post', url: 'https://trackings.post.japanpost.jp/services/srv/search/direct?reqCodeNo1={number}&searchKind=S002&locale=en' },
  { id: 'sf_express', name: 'SF Express', url: 'https://www.sf-express.com/chn/en/waybill/waybill-detail/{number}' },
  { id: 'india_post', name: 'India Post' },
  { id: 'blue_dart', name: 'Blue Dart' },
  { id: 'dtdc', name: 'DTDC' },
]

// Where a carrier is a home parcel service, so a store there sees it first. India keeps the list's order.
const HOME_COUNTRIES: Record<string, string[]> = {
  dhl_paket: ['DE'], deutsche_post: ['DE'], hermes: ['DE'], dpd: ['BE', 'DE', 'FR', 'GB', 'IE', 'NL'], gls: ['AT', 'BE', 'DE', 'DK', 'NL'],
  postnl: ['BE', 'NL'], la_poste: ['FR'], royal_mail: ['GB'], evri: ['GB'], usps: ['US'], ups: ['US'], fedex: ['US'],
  dhl_ecommerce: ['US'], canada_post: ['CA'], purolator: ['CA'], australia_post: ['AU'], nz_post: ['NZ'],
  aramex: ['AE', 'BH', 'JO', 'KW', 'OM', 'QA', 'SA'], japan_post: ['JP'], sf_express: ['CN', 'HK'],
}

/** The carriers for a picker: those at home in the store's country first, each group in the list's order. */
export function carriersFor(country?: string | null): ManualCarrier[] {
  const home = (c: ManualCarrier) => !!country && !!HOME_COUNTRIES[c.id]?.includes(country)
  return [...MANUAL_CARRIERS.filter(home), ...MANUAL_CARRIERS.filter(c => !home(c))]
}

// Input limits the admin form and the server share.
export const MAX_CARRIER_NAME = 80
export const MAX_TRACKING_NUMBER = 64
export const MAX_LOCATION = 120
export const MAX_NOTE = 500

export function carrierById(id: string | null | undefined): ManualCarrier | null {
  return MANUAL_CARRIERS.find(c => c.id === id) ?? null
}

/** The listed carrier with this name (case and spacing ignored), for a name already saved on an order. */
export function carrierByName(name: string | null | undefined): ManualCarrier | null {
  const key = (name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
  return key ? (MANUAL_CARRIERS.find(c => [c.name, ...(c.aliases ?? [])].some(n => n.toLowerCase() === key)) ?? null) : null
}

export function cleanTrackingNumber(v: string): string {
  return v.trim().replace(/\s+/g, ' ')
}

/** DHL's own service for a number its prefix names (as WooCommerce routes them); null leaves the picked one. A 10-digit
 *  Express waybill never matches. */
function dhlServiceUrl(n: string): string | null {
  if (/^3S[A-Z0-9]{8,12}$/i.test(n)) return DHL_PAKET
  if (/^(?:GM|LX|RX|CN|SG|MY|HK|AU|TH)/i.test(n) || /^420\d{8,}$/.test(n)) return DHL_ECOMMERCE
  return null
}

/** The carrier's tracking page for a number, when its link is known: the one of the store's country where it has one. */
export function trackingLink(carrier: ManualCarrier | null, number: string, country?: string | null): string | null {
  const n = cleanTrackingNumber(number).replace(/\s/g, '')
  const own = (country && carrier?.byCountry?.[country]) || carrier?.url
  const url = carrier?.id.startsWith('dhl_') ? (dhlServiceUrl(n) ?? own) : own
  return url && n ? url.replace('{number}', encodeURIComponent(n)) : null
}

/** A saved link is the automatic one when it is the carrier's link for the number, or holds the number (saved before
 *  the carrier's link changed form, as old DHL ones were); a correction to the number then moves it. */
export function isAutoTrackingLink(carrier: ManualCarrier | null, number: string, url: string | null | undefined): boolean {
  const auto = trackingLink(carrier, number) ?? ''
  const saved = url ?? ''
  const n = encodeURIComponent(cleanTrackingNumber(number).replace(/\s/g, ''))
  return saved === auto || (!!auto && !!n && saved.includes(n))
}

export function isTrackingUrl(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}
