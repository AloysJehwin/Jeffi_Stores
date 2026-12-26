import { queryOne } from '@/lib/shared/db'
import { resolveMarketplaceCreds, type MarketplaceCreds } from '@/lib/integrations/resolve'
import type { MarketplaceAdapter } from './adapter'
import { ajioAdapter } from './ajio'
import { flipkartAdapter } from './flipkart'
import { jiomartAdapter } from './jiomart/adapter'
import { JIOMART_FIELDS } from './jiomart/channel'
import { JIOMART_FILE_KINDS, jiomartListingStates } from './jiomart/files'
import { jiomartInvoiceFor, recordJiomartInvoice } from './jiomart/gst'
import { mockAdapter, mockTestOrder } from './mock'
import { myntraAdapter } from './myntra'
import { AMAZON_PUSH_DISABLED } from '@/lib/amazon/client'
import { amazonOrdersMode } from './amazon'
import { orderNumberFor } from './upsert'
import { CHANNEL_LABEL, type Logistics, type MarketplaceChannel, type NormalizedOrder, type OrderChannel } from './types'

// Adapter per channel and mode, the credential fields each marketplace asks for, and the connect
// panel's "Send test order". The live/sandbox adapters read their addresses and field names from
// endpoints.ts and their mapping objects, so partner-doc corrections are config edits. A channel of
// the description (channels.ts) brings one kit here: its fields and its adapter.

export interface MarketplaceField {
  key: string
  /** A fixed choice; the first is the default. */
  options?: { value: string; label: string }[]
  optional?: boolean
  label: string
  secret?: boolean
  placeholder?: string
  /** Not needed once the store signed in on the marketplace. */
  optionalWhenSignedIn?: boolean
  /** Asked only while another field holds this value (JioMart: by API or with files). */
  showWhen?: { key: string; value: string }
}

type PushSecret = 'push_token' | 'push_token_prev' | 'push_token_rotated_at'
export type AdapterCreds = Pick<MarketplaceCreds, 'mode' | 'fields'> & Partial<Pick<MarketplaceCreds, 'endpoints' | 'session' | PushSecret>>

/** A file the seller brings from the marketplace's portal: read in, or filled and handed back (files-route.ts). */
export interface ChannelFileKind {
  direction: 'in' | 'out'
  /** Columns to map; empty when the file is read without a map. */
  fields: { key: string; label: string; required?: boolean }[]
  inspect(buf: Buffer): Promise<{ headers: string[]; rows: number; samples: Record<string, string> }>
  suggest(headers: string[]): Record<string, string | null | undefined>
  problems(mapping: Record<string, string | null | undefined>, headers: string[]): string[]
  /** `commit` false: what would happen; true: imports, or gives the filled file. */
  run(input: { buf: Buffer; mapping: Record<string, string | null | undefined>; creds: MarketplaceCreds; commit: boolean; filename: string }): Promise<ChannelFileOutcome>
}

export type ChannelFileOutcome =
  | { ready: number; errors: string[]; summary?: Record<string, unknown> }
  | { file: Buffer; filename: string; counts: Record<string, number | string[]> }

export interface ListingStateRow {
  sku: string
  state: string
  sentence: string
}

export interface MarketplaceKit {
  fields: MarketplaceField[]
  adapter: (creds: AdapterCreds) => MarketplaceAdapter
  /** Runs after each order event of this channel (order-events.ts): JioMart records whose invoice counts. */
  afterOrder?: (order: NormalizedOrder) => Promise<unknown>
  files?: Record<string, ChannelFileKind>
  /** The marketplace's own view of each SKU: listed, matched, active, with what to do. */
  listingStates?: (creds: AdapterCreds, skus: string[]) => Promise<ListingStateRow[]>
}

const KITS: Record<MarketplaceChannel, MarketplaceKit> = {
  myntra: {
    adapter: myntraAdapter,
    fields: [
      { key: 'merchant_id', label: 'Merchant ID', placeholder: 'Issued by Myntra for API access' },
      { key: 'secret_key', label: 'Secret Key', secret: true },
      { key: 'warehouse_ids', label: 'Store (warehouse) codes', placeholder: 'Comma-separated; the first carries stock' },
      {
        key: 'fulfilment_model',
        label: 'Integration model',
        optional: true,
        options: [
          { value: 'ppmp', label: 'PPMP: orders arrive ready to pack' },
          { value: 'omni', label: 'Omni: accept or reject each order' },
        ],
      },
      { key: 'processing_days', label: 'Days to dispatch', optional: true, placeholder: 'Sent with stock; 1 if blank' },
      { key: 'partner_email', label: 'Partner email', optional: true, placeholder: 'Your Myntra partner login email; needed to upload listing sheets' },
    ],
  },
  // AJIO has no seller API: only the dropship account's ID, nothing secret.
  ajio: { adapter: ajioAdapter, fields: [{ key: 'pob_id', label: 'POB ID', placeholder: 'DV… (the ID AJIO gave your dropship account)' }] },
  flipkart: {
    adapter: flipkartAdapter,
    fields: [
      { key: 'app_id', label: 'Application ID', placeholder: 'Seller Hub › Manage Profile › Developer Access', optionalWhenSignedIn: true },
      { key: 'app_secret', label: 'Application Secret', secret: true, optionalWhenSignedIn: true },
      { key: 'location_id', label: 'Location ID', placeholder: 'LOC…' },
    ],
  },
  jiomart: {
    adapter: creds => jiomartAdapter(creds, { invoiceFor: jiomartInvoiceFor }),
    fields: JIOMART_FIELDS.map(({ only, ...f }) => (only ? { ...f, showWhen: { key: 'connect_via', value: only } } : f)),
    afterOrder: recordJiomartInvoice,
    files: JIOMART_FILE_KINDS,
    listingStates: jiomartListingStates,
  },
}

export const MARKETPLACE_FIELDS = Object.fromEntries(Object.entries(KITS).map(([c, k]) => [c, k.fields])) as Record<MarketplaceChannel, MarketplaceField[]>

/** A made-up channel of the tests brings its kit here (its description goes to channels.ts first). */
export function registerMarketplaceKit(channel: string, kit: MarketplaceKit): void {
  const c = channel as MarketplaceChannel
  KITS[c] = kit
  MARKETPLACE_FIELDS[c] = kit.fields
}

export const hasMarketplaceKit = (channel: string): boolean => Object.hasOwn(KITS, channel)

export const marketplaceKit = (channel: string): MarketplaceKit | undefined => (Object.hasOwn(KITS, channel) ? KITS[channel as MarketplaceChannel] : undefined)

/** The channel's own step after an order event, if its kit has one. */
export const afterOrderHook = (channel: string): MarketplaceKit['afterOrder'] => (Object.hasOwn(KITS, channel) ? KITS[channel as MarketplaceChannel].afterOrder : undefined)

/** Mock, or the live/sandbox adapter driven by endpoints.ts and the store's credentials. */
export function getAdapter(channel: MarketplaceChannel, creds: Pick<MarketplaceCreds, 'mode'> & Partial<Pick<MarketplaceCreds, 'fields' | 'endpoints' | 'session' | PushSecret>>): MarketplaceAdapter {
  if (creds.mode === 'mock') return mockAdapter(channel)
  const c: AdapterCreds = { mode: creds.mode, fields: creds.fields ?? {}, endpoints: creds.endpoints, session: creds.session }
  // An adapter that checks its own notices (verifyPush) needs the push token, the previous one and its day.
  if (creds.push_token) Object.assign(c, { push_token: creds.push_token, push_token_prev: creds.push_token_prev, push_token_rotated_at: creds.push_token_rotated_at })
  const kit = KITS[channel]
  if (!kit) throw new Error(`No adapter for ${channel}`)
  return kit.adapter(c)
}

/** A sellable unit with stock and a SKU: a mapped listing first, then any leaf unit. */
async function testSku(channel: OrderChannel): Promise<{ sku: string; price: number } | null> {
  return queryOne<{ sku: string; price: number }>(
    `SELECT sku, price::float8 AS price FROM (
       SELECT l.marketplace_sku AS sku, COALESCE(sv.price, v.price, p.base_price) AS price,
              COALESCE(sv.inventory_quantity, v.inventory_quantity, p.inventory_quantity) AS qty, 0 AS rank
         FROM marketplace_listings l JOIN products p ON p.id = l.product_id
         LEFT JOIN product_variants v ON v.id = l.variant_id LEFT JOIN product_sub_variants sv ON sv.id = l.sub_variant_id
        WHERE l.channel = $1 AND l.marketplace_sku IS NOT NULL AND NOT p.is_digital
       UNION ALL
       SELECT sv.sku, COALESCE(sv.price, v.price, p.base_price), sv.inventory_quantity, 1
         FROM product_sub_variants sv JOIN product_variants v ON v.id = sv.variant_id JOIN products p ON p.id = sv.product_id
        WHERE sv.is_active AND v.is_active AND COALESCE(p.is_active, true) AND NOT p.is_digital
       UNION ALL
       SELECT v.sku, COALESCE(v.price, p.base_price), v.inventory_quantity, 2
         FROM product_variants v JOIN products p ON p.id = v.product_id
        WHERE v.is_active AND COALESCE(p.is_active, true) AND NOT p.is_digital
          AND NOT EXISTS (SELECT 1 FROM product_sub_variants sv WHERE sv.variant_id = v.id AND sv.is_active)
       UNION ALL
       SELECT p.sku, p.base_price, p.inventory_quantity, 3 FROM products p
        WHERE COALESCE(p.is_active, true) AND NOT p.is_digital
          AND NOT EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active)
     ) u
     WHERE sku IS NOT NULL AND sku <> '' AND qty >= 1
     ORDER BY rank LIMIT 1`,
    [channel]
  )
}

/** Records a fake order push through the normal ingest path and processes it, so stock really moves.
 * Mock and sandbox modes only. */
export async function sendMockTestOrder(channel: OrderChannel, opts: { logistics?: Logistics } = {}): Promise<{ orderNumber: string; externalOrderId: string }> {
  let mode: string
  if (channel === 'amazon') mode = AMAZON_PUSH_DISABLED ? 'mock' : await amazonOrdersMode()
  else {
    const creds = await resolveMarketplaceCreds(channel)
    if (!creds) throw new Error(`Connect ${CHANNEL_LABEL[channel]} first.`)
    mode = creds.mode
  }
  if (mode === 'live') throw new Error('Test orders are only available in mock or sandbox mode.')
  const unit = await testSku(channel)
  if (!unit) throw new Error('A test order needs at least one product with a SKU and stock.')
  const orderId = `TEST-${Date.now().toString(36).toUpperCase()}`
  const adapter = mockAdapter(channel)
  const events = adapter.parsePush(mockTestOrder(unit.sku, Number(unit.price) || 0, orderId, new Date(), opts.logistics), new Headers())
  const { recordEvents, processEvent } = await import('./ingest')
  const { ids } = await recordEvents(channel, events, 'mock')
  for (const id of ids) {
    const r = await processEvent(id)
    if (r.outcome !== 'done') throw new Error(r.error ?? 'The test order could not be processed.')
  }
  const row = await queryOne<{ order_number: string }>(`SELECT order_number FROM orders WHERE source = $1 AND external_order_id = $2`, [channel, orderId]).catch(() => null)
  return { orderNumber: row?.order_number ?? orderNumberFor(channel, orderId), externalOrderId: orderId }
}
