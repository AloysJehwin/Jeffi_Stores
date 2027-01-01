// Listings on two sales channels and an Amazon order that comes back (walks/admin-r31.json): the channels' stock numbers
// with stock validation on and off. Uses the products of seed-prices.ts. Ids 1900 to 1999. Made-up data only.
type Row = Record<string, unknown>
type Helpers = {
  add: (table: string, rows: Row[]) => Promise<void>
  id: (n: number) => string
  ago: (days: number) => Date
  J: (v: unknown) => string
  extra: (what: string, f: () => Promise<unknown>) => Promise<void>
}

export default async function seedChannelStock({ add, id, ago, J, extra }: Helpers) {
  const [DRILL, BITS, BITS_6, BITS_8] = [1301, 1302, 1303, 1304]
  await extra('channel listings', async () => {
    const units: [string, number, number | null][] = [['TEST-DRILL-18V', DRILL, null], ['TEST-BITS-6', BITS, BITS_6], ['TEST-BITS-8', BITS, BITS_8]]
    await add('marketplace_listings', units.map(([sku, p, v], i) => ({ id: id(1900 + i), channel: 'flipkart', product_id: id(p), variant_id: v ? id(v) : null, marketplace_sku: sku, status: 'live' })))
    await add('amazon_listing_status', units.map(([sku]) => ({ sku, title: sku, status: 'live', summaries: J([{ productType: 'TOOLS', fulfillmentChannel: 'DEFAULT', status: ['BUYABLE'] }]) })))
  })
  await extra('amazon return', () =>
    add('marketplace_returns', [{ id: id(1910), channel: 'amazon', external_return_id: 'RET-TEST-000-0000001', marketplace_order_id: id(345), order_id: id(344), status: 'in_transit', reason: 'Not as expected', refund_amount: 2499, created_at: ago(0.1) }])
  )
}
