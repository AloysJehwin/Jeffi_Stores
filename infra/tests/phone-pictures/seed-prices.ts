// A product whose prices moved over four months, with sales before and after each change, and one with two options
// (walks/admin-jan01.json): the price history in the product form and the product's analysis page. Ids 1300 to 1799. Made-up data only.
type Row = Record<string, unknown>
type Helpers = {
  add: (table: string, rows: Row[]) => Promise<void>
  id: (n: number) => string
  ago: (days: number) => Date
  r2: (n: number) => number
}

export default async function seedPrices({ add, id, ago, r2 }: Helpers) {
  const [DRILL, BITS, BITS_6, BITS_8] = [1301, 1302, 1303, 1304]
  const product = (n: number, sku: string, name: string, price: number, mrp: number, off: number, cost: number, more: Row = {}): Row => ({
    id: id(n), category_id: id(11), sku, name, slug: sku.toLowerCase(), description: 'Made-up product for testing.', base_price: price, price_ex_gst: r2(price / 1.18), mrp, mrp_ex_gst: r2(mrp / 1.18),
    discount_pct: off, gst_percentage: 18, hsn_code: '8467', cost_price: cost, inventory_quantity: 34, stock_status: 'In Stock', is_active: true, created_at: ago(130), ...more,
  })
  await add('products', [
    product(DRILL, 'TEST-DRILL-18V', 'Test Cordless Drill 18 V, Two Batteries', 4602, 5900, 22, 2980),
    product(BITS, 'TEST-BITS', 'Test Masonry Drill Bit', 118, 147.5, 20, 0, { has_variants: true }),
  ])
  // Square, wide and tall: the frame holds each of them.
  const drawn = (w: number, h: number, fill: string) =>
    `data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${w} ${h}'%3E%3Crect width='${w}' height='${h}' fill='%23${fill}'/%3E%3Ccircle cx='${w / 2}' cy='${h / 2}' r='90' fill='%23fff'/%3E%3C/svg%3E`
  const picture = (n: number, p: number, k: number, url: string): Row => ({ id: id(n), product_id: id(p), image_url: url, file_name: `test-${n}.svg`, mime_type: 'image/svg+xml', display_order: k, is_primary: k === 0 })
  await add('product_images', [
    picture(1790, DRILL, 0, drawn(400, 400, 'f59e0b')),
    picture(1791, DRILL, 1, drawn(600, 300, '0ea5e9')),
    picture(1792, DRILL, 2, drawn(300, 600, '10b981')),
    picture(1793, BITS, 0, drawn(400, 400, '64748b')),
  ])
  await add('product_variants', [
    { id: id(BITS_6), product_id: id(BITS), sku: 'TEST-BITS-6', variant_name: '6 mm', price: 118, price_ex_gst: 100, mrp: 147.5, mrp_ex_gst: 125, discount_pct: 20, cost_price: 58, inventory_quantity: 120, stock_status: 'In Stock', is_active: true },
    { id: id(BITS_8), product_id: id(BITS), sku: 'TEST-BITS-8', variant_name: '8 mm', price: 141.6, price_ex_gst: 120, mrp: 177, mrp_ex_gst: 150, discount_pct: 20, cost_price: 71, inventory_quantity: 80, stock_status: 'In Stock', is_active: true },
  ])
  await add('product_suppliers', [
    { id: id(1305), product_id: id(DRILL), supplier_id: id(52), list_price: 4200, discount_pct: 29, unit_cost: 2982, currency: 'INR', gst_inclusive: false, is_preferred: true, is_active: true, source: 'manual' },
    { id: id(1306), product_id: id(DRILL), supplier_id: id(51), unit_cost: 3060, currency: 'INR', gst_inclusive: false, is_preferred: false, is_active: true, source: 'manual' },
  ])
  await add('product_units', [{ id: id(1307), product_id: id(DRILL), unit: 'set', factor: 2, display_label: 'Set of 2', dimension: 'count', price_override: 8850 }])

  // The versions from before today; the last of each is today's price.
  let n = 1310
  const prices = (p: number, kind: string, steps: [number, number][], more: Row = {}) =>
    steps.map(([days, value], k) => ({
      id: id(n++), product_id: id(p), kind, scope: '', value, ex_tax: ['discount', 'supplier_discount'].includes(kind) ? null : ['cost', 'supplier_cost', 'supplier_list'].includes(kind) ? value : r2(value / 1.18),
      admin_id: null, actor: k ? ['Test Owner', 'Test Manager'][k % 2] : null, source: k ? null : 'history', change_id: 900000 + days, recorded_at: ago(days), ...more,
    }))
  const from = (n: number, name: string) => ({ scope: id(n), scope_name: name, currency: 'INR' })
  await add('price_versions', [
    ...prices(DRILL, 'selling', [[120, 4720], [82, 4425], [47, 4779], [18, 4602]]),
    ...prices(DRILL, 'mrp', [[120, 5900]]),
    ...prices(DRILL, 'discount', [[120, 20], [82, 25], [47, 19], [18, 22]]),
    ...prices(DRILL, 'cost', [[120, 2840], [60, 2980]]),
    ...prices(DRILL, 'supplier_list', [[120, 4000], [60, 4200]], from(52, 'Test Supplier Two')),
    ...prices(DRILL, 'supplier_discount', [[120, 29]], from(52, 'Test Supplier Two')),
    ...prices(DRILL, 'supplier_cost', [[120, 2840], [60, 2982]], from(52, 'Test Supplier Two')),
    ...prices(DRILL, 'supplier_cost', [[90, 2990], [30, 3060]], from(51, 'Test Supplier One')),
    ...prices(DRILL, 'unit', [[82, 8500], [18, 8850]], { scope: 'set:2', scope_name: 'Set of 2' }),
    ...prices(BITS, 'selling', [[120, 106.2], [40, 118]], { variant_id: id(BITS_6) }),
    ...prices(BITS, 'selling', [[120, 129.8], [40, 141.6]], { variant_id: id(BITS_8) }),
    ...prices(BITS, 'cost', [[120, 52], [55, 58]], { variant_id: id(BITS_6) }),
  ])

  const place = JSON.stringify({ full_name: 'Test Runner', address_line1: '4 Test Street', city: 'Bengaluru', state: 'Karnataka', country: 'India', postal_code: '560038' })
  const drillPrice = (days: number) => (days > 82 ? 4720 : days > 47 ? 4425 : days > 18 ? 4779 : 4602)
  // Busier while it was cheaper, calmer after the rise.
  const sales: { days: number; p: number; qty: number; each: number; variant?: number }[] = []
  for (let d = 118; d >= 1; d--) {
    const gap = d > 82 ? 5 : d > 47 ? 3 : d > 18 ? 6 : 4
    if (d % gap === 0) sales.push({ days: d, p: DRILL, qty: d % 9 === 0 ? 2 : 1, each: drillPrice(d) })
    if (d % 7 === 2) sales.push({ days: d, p: BITS, qty: 4 + (d % 5), each: d > 40 ? 106.2 : 118, variant: BITS_6 })
    if (d % 11 === 3) sales.push({ days: d, p: BITS, qty: 2, each: d > 40 ? 129.8 : 141.6, variant: BITS_8 })
  }
  await add('orders', sales.map((s, k) => {
    const total = r2(s.qty * s.each)
    const net = r2(total / 1.18)
    const mine = k % 3 === 0
    return {
      id: id(1400 + k), order_number: `ORD-17983${String(k).padStart(8, '0')}-TESTPR`, user_id: mine ? id(33) : null, customer_email: mine ? 'test-customer-two@example.com' : `test-guest-${k % 17}@example.com`,
      customer_name: mine ? 'Test Customer Two' : `Test Guest ${k % 17}`, customer_phone: '9876500003', payment_mode: 'online', subtotal: total, tax_amount: r2(total - net), shipping_amount: 0, total_amount: total,
      taxable_amount: net, cgst_amount: r2((total - net) / 2), sgst_amount: r2((total - net) / 2), is_igst: false, shipping_address_snapshot: place, billing_address_snapshot: place,
      status: s.days > 4 ? 'delivered' : 'confirmed', payment_status: 'paid', delivered_at: s.days > 4 ? ago(s.days - 3) : null, created_at: ago(s.days),
    }
  }))
  await add('order_items', sales.map((s, k) => {
    const total = r2(s.qty * s.each)
    return {
      id: id(1600 + k), order_id: id(1400 + k), product_id: id(s.p), variant_id: s.variant ? id(s.variant) : null, product_name: s.p === DRILL ? 'Test Cordless Drill 18 V, Two Batteries' : 'Test Masonry Drill Bit',
      product_sku: `TEST-PR-${k}`, quantity: s.qty, unit_price: s.each, total_price: total, gst_rate: 18, taxable_amount: r2(total / 1.18), tax_amount: r2(total - total / 1.18), base_quantity: s.qty,
      discount_amount: 0, created_at: ago(s.days),
    }
  }))
  await add('return_requests', [{ id: id(1390), order_id: id(1410), user_id: id(33), type: 'return', status: 'pending', reason: 'Made-up reason', created_at: ago(20) }])
  await add('product_reviews', [5, 4, 4, 3].map((rating, k) => ({ id: id(1391 + k), product_id: id(DRILL), user_id: k ? null : id(33), rating, title: 'Test review', comment: 'Made-up words.', is_approved: true, created_at: ago(70 - k * 18) })))
  await add('wishlist_items', [{ id: id(1396), user_id: id(33), product_id: id(DRILL), created_at: ago(12) }])
  // Looked at two to six times a day.
  const views: Row[] = []
  for (let d = 119; d >= 0; d--) for (let v = 0; v < 2 + ((d * 7) % 5); v++) views.push({ product_id: id(v % 4 ? DRILL : BITS), session_id: `test-${d}-${v}`, created_at: ago(d + v / 24) })
  await add('product_views', views)
  await add('cart_items', [{ id: id(1397), user_id: id(33), product_id: id(DRILL), quantity: 1, price_at_addition: 4602, created_at: ago(2) }])
}
