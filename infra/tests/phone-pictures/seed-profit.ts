// One order for the profit card (walks/admin-dec31.json): a line with a serial number, one from two batches of two
// suppliers, one sold in packs with only a list of suppliers, one with no buying price; and a product of many options sold
// in packs, for the product window. Ids 1200 to 1299. Made-up data only.
type Row = Record<string, unknown>
type Helpers = {
  add: (table: string, rows: Row[]) => Promise<void>
  id: (n: number) => string
  ago: (days: number) => Date
  day: (ahead: number) => string
  r2: (n: number) => number
  idOf: (sql: string) => Promise<string>
}

export default async function seedProfit({ add, id, ago, day, r2, idOf }: Helpers) {
  const product = (n: number, sku: string, name: string, price: number, cost: number, more: Row = {}): Row => ({
    id: id(n), category_id: id(11), sku, name, slug: sku.toLowerCase(), description: 'Made-up product for testing.', base_price: price, price_ex_gst: r2(price / 1.18),
    gst_percentage: 18, hsn_code: '7318', cost_price: cost, inventory_quantity: 400, stock_status: 'In Stock', is_active: true, created_at: ago(50), ...more,
  })
  const [GRINDER, SEALANT, SCREWS, TAPE] = [1201, 1202, 1203, 1204]
  const [HOSE, HOSE_20, HOSE_20_RED] = [1206, 1207, 1208]
  await add('products', [
    product(GRINDER, 'TEST-GRINDER-4', 'Test Angle Grinder 4 Inch, 850 W', 2950, 1850, { serialized: true }),
    product(SEALANT, 'TEST-SEALANT', 'Test Silicone Sealant, Clear, 280 ml', 236, 130, { perishable: true }),
    product(SCREWS, 'TEST-SHCS-M3-129', 'Test Socket Head Cap Screw M3, Grade 12.9, Black Oxide Finish', 14.21, 0, { has_variants: true }),
    product(TAPE, 'TEST-TAPE', 'Test Masking Tape', 59, 30, { made_by_us: true }),
    product(HOSE, 'TEST-HOSE', 'Test Garden Hose', 590, 0, { has_variants: true }),
  ])
  // A supplier's list price and discount at each level: a product, an option and a sub-option.
  await add('product_variants', [{ made_by_us: true, id: id(HOSE_20), product_id: id(HOSE), sku: 'TEST-HOSE-20', variant_name: '20 m', price: 590, price_ex_gst: 500, sub_variant_type_on: true, sub_variant_type: 'Colour', is_active: true }])
  await add('product_sub_variants', [{ id: id(HOSE_20_RED), product_id: id(HOSE), variant_id: id(HOSE_20), sku: 'TEST-HOSE-20-RED', sub_variant_name: 'Red', price: 590, price_ex_gst: 500, is_active: true }])
  await add('product_units', [{ id: id(1205), product_id: id(SCREWS), unit: 'pack', factor: 20, display_label: 'Pack of 20', dimension: 'count' }])
  await add('product_variants', [5, 6, 8, 10, 12, 16, 20, 25].map((mm, k) => ({
    id: id(1210 + k), product_id: id(SCREWS), sku: `TEST-SHCS-M3-129-BLACK-${String(mm).padStart(3, '0')}`, variant_name: `M3 × ${mm}mm`, price: r2(14.21 - k * 0.79), cost_price: 0, inventory_quantity: k % 3 ? 400 : 0, is_active: true,
  })))
  await add('product_suppliers', [
    { id: id(1221), product_id: id(SCREWS), supplier_id: id(51), unit_cost: 6, currency: 'INR', gst_inclusive: false, purchase_unit: 'pack', purchase_unit_factor: 20, is_preferred: true, is_active: true, source: 'manual' },
    { id: id(1222), product_id: id(SCREWS), supplier_id: id(52), unit_cost: 6.4, currency: 'INR', gst_inclusive: false, purchase_unit: 'box', purchase_unit_factor: 100, is_preferred: false, is_active: true, source: 'price_list' },
    { id: id(1223), product_id: id(SCREWS), supplier_id: id(53), unit_cost: 9.5, currency: 'INR', gst_inclusive: false, is_preferred: false, is_active: true, source: 'manual' },
  ])

  const listed = (n: number, supplier: number, leaf: Row, list: number, discount: number, more: Row = {}): Row => ({
    id: id(n), supplier_id: id(supplier), ...leaf, list_price: list, discount_pct: discount, unit_cost: r2((list * (100 - discount)) / 100), currency: 'INR', gst_inclusive: false, is_active: true, source: 'manual', ...more,
  })
  await add('product_suppliers', [
    listed(1224, 52, { product_id: id(GRINDER) }, 3200, 40, { is_preferred: true, moq: 5, lead_time_days: 4 }),
    { id: id(1225), product_id: id(GRINDER), supplier_id: id(53), unit_cost: 2010, currency: 'INR', gst_inclusive: false, is_active: true, source: 'manual' },
    listed(1226, 51, { product_id: id(SCREWS), variant_id: id(1210) }, 10.5, 42.5, { is_preferred: true }),
    listed(1227, 53, { product_id: id(HOSE), sub_variant_id: id(HOSE_20_RED) }, 480, 35),
  ])

  // Two receipts of the sealant from two suppliers, one of the grinder.
  const got = async (n: number, supplier: number, productId: number, pieces: number, cost: number, lot: string | null) => {
    await add('purchase_orders', [{ id: id(n), po_number: `PO-TEST-P${n - 1230}`, supplier_id: id(supplier), status: 'received', order_date: day(-30), subtotal: r2(pieces * cost), tax_amount: r2(pieces * cost * 0.18), total_amount: r2(pieces * cost * 1.18) }])
    await add('grns', [{ id: id(n + 10), grn_number: `GRN-TEST-P${n - 1230}`, po_id: id(n), supplier_id: id(supplier), received_date: day(-20) }])
    await add('grn_items', [{ id: id(n + 20), grn_id: id(n + 10), product_id: id(productId), quantity_received: pieces, unit_cost: cost }])
    await add('product_batches', [{ id: id(n + 30), product_id: id(productId), lot_number: lot, expiry_date: lot ? day(300 + n) : null, quantity: pieces, quantity_remaining: pieces, grn_id: id(n + 10) }])
  }
  await got(1231, 51, SEALANT, 24, 118, 'LOT-A24')
  await got(1232, 53, SEALANT, 48, 131.5, 'LOT-B07')
  await got(1233, 52, GRINDER, 5, 1795, null)

  const lines = [
    { n: 1271, p: GRINDER, name: 'Test Angle Grinder 4 Inch, 850 W', qty: 1, each: 2950, pieces: 1 },
    { n: 1272, p: SEALANT, name: 'Test Silicone Sealant, Clear, 280 ml', qty: 6, each: 236, pieces: 6 },
    { n: 1273, p: SCREWS, name: 'Test Socket Head Cap Screw M3, Grade 12.9, Black Oxide Finish - M3 × 5mm', qty: 4, each: 284.2, pieces: 80, unit: 'pack', variant: id(1210) },
    { n: 1274, p: TAPE, name: 'Test Masking Tape', qty: 2, each: 59, pieces: 2 },
  ]
  const total = r2(lines.reduce((s, l) => s + l.qty * l.each, 0))
  const net = r2(total / 1.18)
  const place = JSON.stringify({ full_name: 'Test Runner', address_line1: '4 Test Street', city: 'Bengaluru', state: 'Karnataka', country: 'India', postal_code: '560038' })
  await add('orders', [{
    id: id(1200), order_number: 'ORD-1798300000000-7KQ2MA', user_id: id(33), customer_email: 'test-customer-two@example.com', customer_name: 'Test Customer Two', customer_phone: '9876500003', payment_mode: 'online', subtotal: total,
    tax_amount: r2(total - net), shipping_amount: 0, total_amount: total, taxable_amount: net, cgst_amount: r2((total - net) / 2), sgst_amount: r2((total - net) / 2), is_igst: false, shipping_address_snapshot: place, billing_address_snapshot: place,
    status: 'delivered', payment_status: 'paid', delivered_at: ago(1), created_at: ago(4),
  }])
  await add('order_items', lines.map(l => {
    const sum = r2(l.qty * l.each)
    return {
      id: id(l.n), order_id: id(1200), product_id: id(l.p), variant_id: l.variant ?? null, product_name: l.name, product_sku: `TEST-${l.n}`, quantity: l.qty, unit_price: l.each, total_price: sum, hsn_code: '7318', gst_rate: 18,
      taxable_amount: r2(sum / 1.18), tax_amount: r2(sum - sum / 1.18), sold_unit: l.unit ?? null, sold_unit_factor: l.pieces / l.qty, base_quantity: l.pieces, buy_unit: l.unit ?? null,
    }
  }))
  await add('product_serials', [{ id: id(1281), product_id: id(GRINDER), batch_id: id(1263), grn_id: id(1243), serial_number: 'TESTSN-850-000417', status: 'sold', order_id: id(1200), order_item_id: id(1271), sold_at: ago(3) }])
  const out = (n: number, p: number, batch: number, lot: string | null, pieces: number, serial: string | null = null): Row => ({
    id: id(n), product_id: id(p), transaction_type: 'sale', quantity_change: -pieces, quantity_after: 10, reference_type: 'order', reference_id: id(1200), batch_id: id(batch), lot_number: lot, serial_number: serial, created_at: ago(3),
  })
  await add('inventory_transactions', [out(1291, GRINDER, 1263, null, 1, 'TESTSN-850-000417'), out(1292, SEALANT, 1261, 'LOT-A24', 4), out(1293, SEALANT, 1262, 'LOT-B07', 2)])
  // The admin's own drafts of three of them, so that their forms open.
  const admin = await idOf(`SELECT id FROM admins WHERE role = 'super_admin' ORDER BY created_at LIMIT 1`)
  await add('product_drafts', [GRINDER, TAPE, HOSE].map((p, k) => ({ id: id(1294 + k), product_id: id(p), author_admin_id: admin, title: 'Made here', fields: '{}', created_at: ago(1), updated_at: ago(0.1) })))
}
