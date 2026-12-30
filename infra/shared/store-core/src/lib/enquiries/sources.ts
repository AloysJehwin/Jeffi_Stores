// Sites that send a store enquiries (leads): a buyer asks for a product, a price or a call back. They bring no orders and
// take no stock or listings. Client-safe: read by the Enquiries pages and by the page that offers every sales channel.
// The words are message keys under admin.customers.

export const ENQUIRY_SOURCE_IDS = ['indiamart', 'tradeindia', 'justdial'] as const
export type EnquirySource = (typeof ENQUIRY_SOURCE_IDS)[number]

export interface EnquiryKeyField {
  key: string
  /** Shown as dots, never sent back to the browser. */
  secret?: boolean
  optional?: boolean
}

export interface EnquirySourceInfo {
  id: EnquirySource
  name: string
  /** A picture under public/; without one the initials stand in its place. */
  logo: string | null
  initials: string
  lineKey: `enquiries.sources.${EnquirySource}.line`
  needsKey: `enquiries.sources.${EnquirySource}.needs`
  settingsPath: string
  /** The seller's own page where the key or the address is entered; null when only the site's staff can. */
  sellerUrl: string | null
  /** The site calls an address of the store. */
  push: boolean
  /** The store asks the site with the seller's own key. */
  pull: boolean
  fields: EnquiryKeyField[]
}

export const ENQUIRIES_PATH = '/admin/enquiries'
export const ENQUIRY_SOURCES_PATH = '/admin/enquiries/sources'

export const ENQUIRY_SOURCES: readonly EnquirySourceInfo[] = [
  {
    id: 'indiamart',
    name: 'IndiaMART',
    logo: null,
    initials: 'IM',
    lineKey: 'enquiries.sources.indiamart.line',
    needsKey: 'enquiries.sources.indiamart.needs',
    settingsPath: `${ENQUIRY_SOURCES_PATH}?source=indiamart`,
    sellerUrl: 'https://seller.indiamart.com/leadmanager/crmapi',
    push: true,
    pull: true,
    fields: [{ key: 'crm_key', secret: true, optional: true }],
  },
  {
    id: 'tradeindia',
    name: 'TradeIndia',
    logo: null,
    initials: 'TI',
    lineKey: 'enquiries.sources.tradeindia.line',
    needsKey: 'enquiries.sources.tradeindia.needs',
    settingsPath: `${ENQUIRY_SOURCES_PATH}?source=tradeindia`,
    sellerUrl: 'https://www.tradeindia.com/',
    push: false,
    pull: true,
    fields: [{ key: 'userid' }, { key: 'profile_id' }, { key: 'key', secret: true }],
  },
  {
    id: 'justdial',
    name: 'JustDial',
    logo: null,
    initials: 'JD',
    lineKey: 'enquiries.sources.justdial.line',
    needsKey: 'enquiries.sources.justdial.needs',
    settingsPath: `${ENQUIRY_SOURCES_PATH}?source=justdial`,
    sellerUrl: null,
    push: true,
    pull: false,
    fields: [],
  },
]

export const isEnquirySource = (v: unknown): v is EnquirySource => (ENQUIRY_SOURCE_IDS as readonly unknown[]).includes(v)
export const enquirySource = (id: EnquirySource): EnquirySourceInfo => ENQUIRY_SOURCES.find(s => s.id === id)!
export const sourceName = (id: string): string => ENQUIRY_SOURCES.find(s => s.id === id)?.name ?? id

export const ENQUIRY_KINDS = ['message', 'buy_lead', 'call', 'catalogue', 'whatsapp'] as const
export type EnquiryKind = (typeof ENQUIRY_KINDS)[number]

export const ENQUIRY_STATUSES = ['new', 'in_work', 'quoted', 'won', 'lost', 'spam'] as const
export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number]
/** Nothing more to do. */
export const CLOSED_STATUSES: readonly EnquiryStatus[] = ['won', 'lost', 'spam']

/** Hours without anybody touching it after which an enquiry needs attention. */
export const WAITING_HOURS = 24

/** Trouble only the store can end (a new key, a missing field); the rest passes by itself. */
export const needsStore = (problem: string | null | undefined): boolean => problem === 'key' || problem === 'missing' || problem === 'refused'

/** Days an old address goes on working after a change: JustDial's staff enter the new one by hand. */
export const OLD_ADDRESS_DAYS = 7
