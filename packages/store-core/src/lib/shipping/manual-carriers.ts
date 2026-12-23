// Carriers a merchant can pick when shipping with their own carrier, each with its public tracking link when one is
// known ({number} is replaced). Client-safe: the admin dialog fills the link from it. Any other name may be typed.

export interface ManualCarrier {
  id: string
  name: string
  url?: string
}

export const MANUAL_CARRIERS: ManualCarrier[] = [
  { id: 'dhl_express', name: 'DHL Express', url: 'https://www.dhl.com/global-en/home/tracking/tracking-express.html?submit=1&tracking-id={number}' },
  { id: 'fedex', name: 'FedEx', url: 'https://www.fedex.com/fedextrack/?trknbr={number}' },
  { id: 'ups', name: 'UPS', url: 'https://www.ups.com/track?tracknum={number}' },
  { id: 'usps', name: 'USPS', url: 'https://tools.usps.com/go/TrackConfirmAction?tLabels={number}' },
  { id: 'royal_mail', name: 'Royal Mail', url: 'https://www.royalmail.com/track-your-item#/tracking-results/{number}' },
  { id: 'canada_post', name: 'Canada Post', url: 'https://www.canadapost-postescanada.ca/track-reperage/en#/search?searchFor={number}' },
  { id: 'purolator', name: 'Purolator', url: 'https://www.purolator.com/en/shipping/tracker?pin={number}' },
  { id: 'australia_post', name: 'Australia Post', url: 'https://auspost.com.au/mypost/track/details/{number}' },
  { id: 'nz_post', name: 'NZ Post', url: 'https://www.nzpost.co.nz/tools/tracking/item/{number}' },
  { id: 'aramex', name: 'Aramex', url: 'https://www.aramex.com/us/en/track/results?mode=0&ShipmentNumber={number}' },
  { id: 'dpd', name: 'DPD', url: 'https://tracking.dpd.de/status/en_US/parcel/{number}' },
  { id: 'gls', name: 'GLS', url: 'https://gls-group.com/GROUP/en/parcel-tracking?match={number}' },
  { id: 'postnl', name: 'PostNL', url: 'https://jouw.postnl.nl/track-and-trace/{number}' },
  { id: 'deutsche_post', name: 'Deutsche Post DHL', url: 'https://www.dhl.de/en/privatkunden/pakete-empfangen/verfolgen.html?piececode={number}' },
  { id: 'la_poste', name: 'La Poste / Colissimo', url: 'https://www.laposte.fr/outils/suivre-vos-envois?code={number}' },
  { id: 'tnt', name: 'TNT', url: 'https://www.tnt.com/express/en_gc/site/shipping-tools/tracking.html?searchType=con&cons={number}' },
  { id: 'evri', name: 'Evri', url: 'https://www.evri.com/track/parcel/{number}' },
  { id: 'japan_post', name: 'Japan Post', url: 'https://trackings.post.japanpost.jp/services/srv/search/direct?reqCodeNo1={number}&locale=en' },
  { id: 'sf_express', name: 'SF Express', url: 'https://www.sf-express.com/chn/en/waybill/waybill-detail/{number}' },
  { id: 'india_post', name: 'India Post' },
  { id: 'blue_dart', name: 'Blue Dart' },
  { id: 'dtdc', name: 'DTDC' },
]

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
  return key ? (MANUAL_CARRIERS.find(c => c.name.toLowerCase() === key) ?? null) : null
}

export function cleanTrackingNumber(v: string): string {
  return v.trim().replace(/\s+/g, ' ')
}

/** The carrier's tracking page for a number, when its link is known. */
export function trackingLink(carrier: ManualCarrier | null, number: string): string | null {
  const n = cleanTrackingNumber(number).replace(/\s/g, '')
  return carrier?.url && n ? carrier.url.replace('{number}', encodeURIComponent(n)) : null
}

export function isTrackingUrl(v: string): boolean {
  try {
    const u = new URL(v)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}
