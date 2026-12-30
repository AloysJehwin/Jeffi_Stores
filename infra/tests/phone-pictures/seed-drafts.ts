// Drafts for the round of 30 December (walks/admin-r30.json): the one drafts list on each page, with rows held by a
// colleague, two people's changes to one product, never-published items, a refused publish (the new product has no
// weight), long names. Two made-up colleagues. Ids 1000 to 1099.
type Row = Record<string, unknown>
type H = {
  add: (table: string, rows: Row[]) => Promise<void>
  id: (n: number) => string
  J: (v: unknown) => string
  ago: (days: number) => Date
  day: (ahead: number) => string
  r2: (n: number) => number
  extra: (what: string, f: () => Promise<unknown>) => Promise<void>
  idOf: (sql: string, args?: unknown[]) => Promise<string>
}

// The write scopes of every kind of draft.
const EDITOR = ['products', 'brands', 'categories', 'inventory', 'invoices', 'quotations', 'coupons', 'campaigns', 'mailer', 'settings', 'business_rfqs', 'google_ads_campaigns', 'meta_ads_campaigns'].map(s => `${s}:write`)

export default async function seedDrafts({ add, id, J, ago, day, r2, extra, idOf }: H) {
  const me = await idOf(`SELECT id FROM admins WHERE role = 'super_admin' ORDER BY created_at LIMIT 1`)
  const one = id(1003)
  const two = id(1004)
  await add('users', [
    { id: id(1001), email: 'test-colleague-one@example.com', first_name: 'Test Colleague', last_name: 'One', user_type: 'customer', created_at: ago(200) },
    { id: id(1002), email: 'test-colleague-two@example.com', first_name: 'Test Colleague With a Longer Name', last_name: 'Two', user_type: 'customer', created_at: ago(150) },
  ])
  await add('admins', [
    { id: one, user_id: id(1001), role: 'admin', scopes: J(EDITOR), is_active: true, created_at: ago(200) },
    { id: two, user_id: id(1002), role: 'admin', scopes: J(EDITOR), is_active: true, created_at: ago(150) },
  ])
  const lock = (type: string, n: number, owner: string, started: number, active: number): Row => ({
    resource_type: type, resource_id: id(n), owner_admin_id: owner, started_by_admin_id: owner, started_at: ago(started), acquired_at: ago(started), last_active_at: ago(active), updated_at: ago(active),
  })

  await extra('product drafts', async () => {
    await add('product_drafts', [
      // Held by a colleague.
      { id: id(1010), product_id: id(22), author_admin_id: one, title: 'New price', fields: J({ base_price: 2399, mrp: 2899 }), created_at: ago(0.3), updated_at: ago(0.05) },
      // Two people change the same product.
      { id: id(1011), product_id: id(24), author_admin_id: me, title: 'Spring offer', fields: J({ base_price: 119999, mrp: 139999, description: 'Made-up product for testing, now with a two-year warranty.' }), created_at: ago(1), updated_at: ago(0.2) },
      { id: id(1012), product_id: id(24), author_admin_id: two, title: 'Longer warranty text for the product page', fields: J({ description: 'Made-up product for testing, delivered and installed.', inventory_quantity: 3 }), created_at: ago(0.8), updated_at: ago(0.25) },
      // Free: nobody holds it.
      { id: id(1014), product_id: id(21), author_admin_id: two, title: 'Pack of 250 instead of 100, with a new name and pictures', fields: J({ name: 'Test Steel Bolt Set, 250 Pieces', base_price: 329 }), created_at: ago(3), updated_at: ago(2) },
    ])
    // Never published and the newest, so its Publish comes first; without a weight the publish is refused.
    await add('products', [{
      id: id(1013), category_id: id(12), sku: 'TEST-GRINDER-125', name: 'Test Heavy Duty Cordless Angle Grinder With Two Batteries, Charger and a Carry Case, 125 mm', slug: 'test-grinder-125',
      description: 'Made-up product for testing.', base_price: 6499, price_ex_gst: r2(6499 / 1.18), mrp: 7999, gst_percentage: 18, hsn_code: '8467', is_active: false, is_draft: true, created_at: ago(0.01),
    }])
    await add('draft_locks', [lock('product', 1010, one, 0.3, 0.05), lock('product', 1011, me, 1, 0.2)])
    await add('draft_presence', [{ resource_type: 'product', resource_id: id(1011), admin_id: two, tab_id: 'test-tab-two', mode: 'view', seen_at: ago(0.001) }])
  })

  await extra('brand drafts', async () => {
    await add('brands', [
      { id: id(1020), name: 'Test Brand With a Rather Long Trading Name Private Limited', slug: 'test-brand-long', is_active: false, is_draft: true, created_at: ago(0.5) },
      { id: id(1021), name: 'Test Tools Co', slug: 'test-tools-co', is_active: true, created_at: ago(90) },
    ])
    await add('brand_drafts', [{ id: id(1022), brand_id: id(1021), author_admin_id: one, title: 'New logo and story', fields: J({ tagline: 'Made-up tagline for testing', story: 'Made-up story.' }), created_at: ago(2), updated_at: ago(1) }])
    await add('draft_locks', [lock('brand', 1022, one, 2, 1)])
  })

  await extra('coupon drafts', async () => {
    await add('coupons', [
      { id: id(1025), code: 'TESTNEWYEAR25', description: 'Made-up coupon for testing', discount_type: 'percentage', discount_value: 25, is_active: false, is_draft: true, valid_until: ago(-10), created_at: ago(0.4) },
      { id: id(1026), code: 'TESTWELCOME10', description: 'Made-up coupon for testing', discount_type: 'percentage', discount_value: 10, is_active: true, created_at: ago(60) },
    ])
    await add('coupon_drafts', [{ id: id(1027), coupon_id: id(1026), author_admin_id: me, title: '', fields: J({ discount_value: 12 }), created_at: ago(1.5), updated_at: ago(1.2) }])
  })

  await extra('supplier drafts', async () => {
    await add('supplier_drafts', [
      { id: id(1030), supplier_id: id(51), author_admin_id: me, title: 'New bank account', fields: J({ payment_terms: 45, phone: '9876500019' }), created_at: ago(1), updated_at: ago(0.5) },
      { id: id(1031), supplier_id: id(53), author_admin_id: two, title: 'Address after the move to the new industrial estate', fields: J({ address: '9 Test Industrial Estate, Phase Two, Bengaluru' }), created_at: ago(2), updated_at: ago(0.1) },
    ])
    await add('draft_locks', [lock('supplier', 1030, me, 1, 0.5), lock('supplier', 1031, two, 2, 0.1)])
  })

  await extra('quotation draft', async () => {
    await add('quotations', [{
      id: id(1035), quote_number: 'QT/TEST/DRAFT-1', quote_date: day(0), status: 'draft', consignee_name: 'Test Builders, Contractors and Interior Decorators of Greater Bengaluru', consignee_addr1: '5 Test Street',
      consignee_city: 'Bengaluru', consignee_state: 'Karnataka', subtotal: 24990, cgst_amount: 2249.1, sgst_amount: 2249.1, total_amount: 29488.2, created_by: me, created_at: ago(0.6), updated_at: ago(0.15),
    }])
    await add('draft_locks', [lock('quotation', 1035, me, 0.6, 0.15)])
  })

  await extra('purchase order drafts', async () => {
    await add('purchase_orders', [{ id: id(1040), po_number: 'PO-TEST-DRAFT-1', supplier_id: id(53), status: 'draft', order_date: day(0), expected_date: day(10), subtotal: 12400, tax_amount: 2232, total_amount: 14632, created_at: ago(0.7), updated_at: ago(0.3) }])
    await add('po_drafts', [{ id: id(1041), admin_id: one, supplier_id: id(52), order_date: day(0), notes: 'Made-up order for testing', line_items: J([{ product_id: id(23), product_name: 'Test Water Pump 1 HP', quantity: 4, unit_cost: 9100 }]), created_at: ago(0.4), updated_at: ago(0.08) }])
    await add('draft_locks', [lock('po_new', 1041, one, 0.4, 0.08)])
  })

  await extra('invoice drafts', async () => {
    const inv = (n: number, no: string, name: string, total: number, days: number, more: Row = {}): Row => ({
      id: id(n), order_number: no, customer_name: name, customer_email: 'test-customer-two@example.com', customer_phone: '9876500003', status: 'draft', payment_status: 'pending', source: 'offline',
      subtotal: total, tax_amount: r2(total - total / 1.18), shipping_amount: 0, total_amount: total, created_at: ago(days), updated_at: ago(days), ...more,
    })
    const line = (n: number, o: number, p: number, name: string, sku: string, qty: number, price: number, hsn: string): Row => ({
      id: id(n), order_id: id(o), product_id: id(20 + p), product_name: name, product_sku: sku, quantity: qty, unit_price: price, total_price: qty * price, tax_amount: r2(qty * price - (qty * price) / 1.18), hsn_code: hsn, gst_rate: 18, taxable_amount: r2((qty * price) / 1.18),
    })
    await add('orders', [
      inv(1045, 'INV-TEST-DRAFT-1', 'Test Customer With a Very Long Business Name and Branch Office', 4998, 0.2),
      // An amendment of a finished invoice: AMD- number, draft_of_id on the original.
      inv(1047, 'AMD-TEST-0001', 'Test Customer Three', 149, 0.9, { draft_of_id: id(42) }),
    ])
    await add('order_items', [
      line(1046, 1045, 2, 'Test Cordless Drill 18 V', 'TEST-DRILL-18', 2, 2499, '8467'),
      line(1048, 1047, 1, 'Test Steel Bolt Set, 100 Pieces', 'TEST-BOLT-SET', 1, 149, '7318'),
    ])
    await add('draft_locks', [lock('invoice', 1045, me, 0.2, 0.2)])
  })

  await extra('campaign drafts', async () => {
    await add('campaigns', [{ kind: 'test_win_back', name: 'Test Win-back Campaign for Customers Who Have Not Ordered in Ninety Days', subject_template: 'We miss you (test)', body_template: 'Made-up message for testing.', enabled: false }])
    await add('campaign_drafts', [{ campaign_id: id(1050), kind: 'test_win_back', fields: J({ subject_template: 'Come back for 10% off (test)' }), updated_at: ago(0.7) }])
    await add('scenario_drafts', [{ id: id(1051), admin_id: two, title: 'Test Festival Scenario With a Long Name', fields: J({ name: 'Test Festival Scenario' }), created_at: ago(1), updated_at: ago(0.9) }])
    await add('draft_locks', [lock('scenario', 1051, two, 1, 0.9)])
  })

  await extra('held bills', async () => {
    const item = (p: number, name: string, price: number, quantity: number) => ({ product_id: id(20 + p), name, price, quantity })
    await add('cash_sale_drafts', [
      { id: id(1055), admin_id: me, label: 'Test Walk-in Customer With a Long Name', items: J([item(1, 'Test Steel Bolt Set, 100 Pieces', 149, 3), item(5, 'Test Adjustable Spanner', 349, 1)]), total_estimate: 796, created_at: ago(0.1), updated_at: ago(0.05) },
      { id: id(1056), admin_id: two, label: 'Test Counter Two', items: J([item(2, 'Test Cordless Drill 18 V', 2499, 1)]), total_estimate: 2499, created_at: ago(0.2), updated_at: ago(0.15) },
    ])
    await add('draft_locks', [lock('cash_sale', 1055, me, 0.1, 0.05), lock('cash_sale', 1056, two, 0.2, 0.15)])
  })

  await extra('homepage drafts', async () => {
    await add('homepage_draft_branches', [
      { id: id(1060), author_admin_id: me, title: 'Test Festive Homepage', created_at: ago(2), updated_at: ago(0.4) },
      { id: id(1061), author_admin_id: one, title: 'Test New Hero Pictures for the Monsoon Sale', created_at: ago(1), updated_at: ago(0.1) },
    ])
    await add('draft_locks', [lock('homepage', 1060, me, 2, 0.4), lock('homepage', 1061, one, 1, 0.1)])
  })
}
