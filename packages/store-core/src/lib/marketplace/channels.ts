// One description per sales channel. Types, menu, scopes, country policy, jobs, routes and pages read this list: a new
// marketplace adds an entry here, its adapter kit (registry.ts), its texts and nothing else. Client-safe: no imports.

export type ChannelFeed = 'push' | 'poll'
/** Who carries the parcel: the channel's courier with its label, or the store's own courier. */
export type ChannelCourier = 'marketplace' | 'self'
export type ConsoleTab =
  | 'overview'
  | 'products'
  | 'orders'
  | 'returns'
  | 'listings'
  | 'conversions'
  | 'brands'
  | 'inventory'
  | 'settlements'
  | 'alerts'
  | 'changes'
  | 'runs'
  | 'import'

/** Photos a channel takes: with `height` padded onto that exact canvas, without it the short edge is at least `width`. */
export interface ImageSpec {
  width: number
  height: number | null
  minBytes: number
  maxBytes: number
  maxImages: number
  publicUrls: boolean
}

export interface SalesChannelSpec {
  id: string
  name: string
  /** Our order numbers: <prefix>-<their order id>. */
  orderPrefix: string
  /** integration_credentials provider that holds the store's own keys. */
  provider: string
  /** 'IN': offered to stores in India only. */
  countries: 'IN' | 'all'
  /** 'file': sheets up and down, no API. */
  connection: 'api' | 'file'
  /** Unapproved brands are never sent (channel_brand_approvals). */
  brandApproval: boolean
  /** It sells sub-options one by one. */
  subOptions: boolean
  couriers: readonly ChannelCourier[]
  orders: readonly ChannelFeed[]
  tabs: readonly ConsoleTab[]
  /** Plans that grant its scopes (controller-service seeds/seed-plans.sql). */
  plans: readonly string[]
  /** The order on the seller's portal, `{orderId}` filled in: the order page's link. */
  orderUrl?: string
  /** Its photo rules when lib/marketplace/images.ts has none. */
  images?: ImageSpec
  /** Its logo: letters on its colour. */
  mark: { letters: string; color: string }
  /** Routes, pages, a job and a webhook of its own (the first ones); the others share /marketplaces/[channel]. */
  own?: true
  /** Orders only, through its own module (Amazon): no adapter, listings or stock here. */
  ordersOnly?: true
  /** It may issue the order's invoice number itself: such a number is never ours to render or replace. */
  issuesInvoiceNumbers?: true
  /** Where the seller downloads the marketplace's own invoice. */
  portalName?: string
}

const CONSOLE: readonly ConsoleTab[] = ['overview', 'products', 'orders', 'returns', 'listings', 'conversions', 'brands', 'inventory', 'settlements', 'alerts', 'changes', 'runs']

const BUILT_IN = [
  {
    id: 'amazon',
    name: 'Amazon',
    orderPrefix: 'AMZ',
    provider: 'amazon_seller',
    countries: 'IN',
    connection: 'api',
    brandApproval: true,
    subOptions: true,
    couriers: ['marketplace', 'self'],
    orders: ['poll'],
    tabs: [],
    plans: ['pro', 'enterprise'],
    mark: { letters: 'A', color: '#FF9900' },
    own: true,
    ordersOnly: true,
  },
  {
    id: 'myntra',
    name: 'Myntra',
    orderPrefix: 'MYN',
    provider: 'myntra_seller',
    countries: 'IN',
    connection: 'api',
    brandApproval: true,
    subOptions: true,
    couriers: ['marketplace'],
    orders: ['push', 'poll'],
    tabs: CONSOLE,
    plans: ['pro', 'enterprise'],
    mark: { letters: 'M', color: '#FF3F6C' },
    own: true,
  },
  {
    id: 'ajio',
    name: 'AJIO',
    orderPrefix: 'AJI',
    provider: 'ajio_seller',
    countries: 'IN',
    connection: 'file',
    brandApproval: true,
    subOptions: true,
    couriers: ['marketplace'],
    orders: ['push'],
    tabs: ['overview', 'products', 'import', ...CONSOLE.slice(2)],
    plans: ['pro', 'enterprise'],
    mark: { letters: 'AJ', color: '#2C4152' },
    own: true,
    issuesInvoiceNumbers: true,
    portalName: 'AJIO Seller Central',
  },
  {
    id: 'flipkart',
    name: 'Flipkart',
    orderPrefix: 'FKT',
    provider: 'flipkart_seller',
    countries: 'IN',
    connection: 'api',
    brandApproval: true,
    subOptions: true,
    couriers: ['marketplace', 'self'],
    orders: ['push', 'poll'],
    tabs: CONSOLE,
    plans: ['pro', 'enterprise'],
    mark: { letters: 'F', color: '#2874F0' },
    own: true,
  },
  {
    id: 'ebay',
    name: 'eBay',
    orderPrefix: 'EBY',
    provider: 'ebay_seller',
    // Indian stores selling abroad for now; stores abroad need their own currency, VAT and signed payout calls first.
    countries: 'IN',
    connection: 'api',
    brandApproval: false,
    subOptions: true,
    couriers: ['self'],
    orders: ['poll', 'push'],
    tabs: ['overview', 'products', 'orders', 'returns', 'listings', 'inventory', 'settlements', 'alerts', 'changes', 'runs'],
    plans: ['pro', 'enterprise'],
    orderUrl: 'https://www.ebay.com/sh/ord/details?orderid={orderId}',
    // Longest side at least 500 px, up to 12 MB, 24 pictures (fewer on some sites), on https addresses.
    images: { width: 500, height: null, minBytes: 1, maxBytes: 12 * 1024 * 1024, maxImages: 24, publicUrls: true },
    mark: { letters: 'eb', color: '#E53238' },
  },
  {
    id: 'jiomart',
    name: 'JioMart (Reliance)',
    orderPrefix: 'JIO',
    provider: 'jiomart_seller',
    countries: 'IN',
    connection: 'api',
    brandApproval: true,
    subOptions: true,
    couriers: ['marketplace', 'self'],
    orders: ['poll', 'push'],
    tabs: ['overview', 'products', 'import', ...CONSOLE.slice(2).filter(t => t !== 'conversions')],
    plans: ['pro', 'enterprise'],
    mark: { letters: 'JM', color: '#0078AD' },
    issuesInvoiceNumbers: true,
    portalName: 'the JioMart seller portal',
  },
] as const satisfies readonly SalesChannelSpec[]

export type SalesChannelId = (typeof BUILT_IN)[number]['id']
export type MarketplaceChannelId = Exclude<(typeof BUILT_IN)[number], { ordersOnly: true }>['id']

// The channel columns are varchar(16), and their checks (constraints.sql, *_channel_format) take small letters and _.
export const CHANNEL_ID = /^[a-z][a-z_]{1,15}$/

const LIST: SalesChannelSpec[] = [...BUILT_IN]

/** Made-up channels of the tests join here, before anything that reads the list is imported. */
export function registerSalesChannel(spec: SalesChannelSpec): void {
  if (!CHANNEL_ID.test(spec.id)) throw new Error(`Channel id "${spec.id}" must be 2 to 16 small letters or _`)
  if (!LIST.some(c => c.id === spec.id)) LIST.push(spec)
}

export const salesChannels = (): readonly SalesChannelSpec[] => LIST
export const salesChannel = (id: unknown): SalesChannelSpec | undefined => LIST.find(c => c.id === id)
/** Channels whose own invoice number can stand on an order. */
export const invoiceIssuingChannels = (): string[] => LIST.filter(c => c.issuesInvoiceNumbers).map(c => c.id)
/** Channels whose listings, stock and orders run through the marketplace pipeline. */
export const marketplaceSpecs = (): readonly SalesChannelSpec[] => LIST.filter(c => !c.ordersOnly)
/** The ones without routes of their own: served by /api/admin/marketplaces/[channel] and /admin/channels/[channel]. */
export const sharedRouteSpecs = (): readonly SalesChannelSpec[] => LIST.filter(c => !c.own)

export const channelScopes = (id: string) => ({ read: `${id}:read`, write: `${id}:write`, orders: `${id}_orders:write` })

export const offeredIn = (spec: SalesChannelSpec, india: boolean): boolean => spec.countries === 'all' || india
export const channelsOfferedIn = (india: boolean): SalesChannelSpec[] => salesChannels().filter(s => offeredIn(s, india))

/** Admin page, without the /admin prefix. */
export const channelPagePath = (spec: SalesChannelSpec): string => (spec.own ? `/${spec.id}` : `/channels/${spec.id}`)
export const channelApiBase = (spec: SalesChannelSpec): string => (spec.own ? `/api/admin/${spec.id}` : `/api/admin/marketplaces/${spec.id}`)
/** The console's API base for a channel id: its own routes, or the shared ones. */
export function consoleApiBase(id: string): string {
  const spec = salesChannel(id)
  return spec ? channelApiBase(spec) : `/api/admin/${id}`
}

/** The console page of a channel id. */
export function consolePagePath(id: string): string {
  const spec = salesChannel(id)
  return `/admin${spec ? channelPagePath(spec) : `/${id}`}`
}

export const channelWebhookPath = (spec: SalesChannelSpec): string => (spec.own ? `/api/webhooks/${spec.id}` : `/api/webhooks/marketplaces/${spec.id}`)
