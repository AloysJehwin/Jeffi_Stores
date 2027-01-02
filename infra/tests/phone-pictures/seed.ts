/* eslint-disable no-console */
// Made-up rows for the phone pictures (.github/workflows/phone-pictures.yml): each page of walks/*.json gets something
// to show. Test databases only, after infra/scripts/seed-test-db.sql, seed-plans.sql and seed-provider-registry.sql. A second
// run adds only what is missing. With --sessions it also signs in the admin, the controller and the portal's owner.
//   npx tsx --tsconfig infra/tests/responsive/tsconfig.sweep.json infra/tests/phone-pictures/seed.ts [--sessions]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Pool } from 'pg'
import { runnerOrders } from '../../deploy/test-store/runner-data'

const url = process.env.DATABASE_URL ?? ''
if (!url || !/test/i.test(new URL(url).pathname)) throw new Error('refusing to seed: DATABASE_URL must name a test database')

const pool = new Pool({ connectionString: url, max: 3 })
const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`
const J = (v: unknown) => JSON.stringify(v)
const ago = (days: number) => new Date(Date.now() - days * 864e5)
const day = (ahead: number) => new Date(Date.now() + ahead * 864e5).toISOString().slice(0, 10)
const r2 = (n: number) => Math.round(n * 100) / 100
const FLAGSHIP = '00000000-0000-0000-0000-000000000000'
const RUNNER = 'test-runner@example.com'
const OWNER = 'test-owner-four@example.com'

type Row = Record<string, unknown>
async function add(table: string, rows: Row[]) {
  for (const r of rows) {
    const cols = Object.keys(r)
    await pool
      .query(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) ON CONFLICT DO NOTHING`, Object.values(r))
      .catch(e => { throw new Error(`${table}: ${e.message}`) })
  }
}
/** A page's extra: it warns instead of stopping the seed. */
const extra = async (what: string, f: () => Promise<unknown>) => {
  try { await f() } catch (e) { console.log(`::warning::${what}: ${e instanceof Error ? e.message : e}`) }
}
const idOf = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0]?.id as string

const LONG_REVIEW =
  'I bought this for a small workshop and have used it every working day for two months. The body feels solid, the finish has not worn, and it starts at the first try even on cold mornings. ' +
  'The box was packed well, with the manual, the spare parts and the bill inside. Two things could be better: the cable is short, so I needed an extension, and the case closes only with some force. ' +
  'I asked the shop about a spare part and had an answer the same afternoon. For the price it does more than I hoped, and I have since ordered a second one for my brother. If you work at home on weekends only, the smaller model is probably enough. ' +
  '(Made-up review for testing.)'

async function store(plans: Record<string, string>) {
  await add('tenants', [{ id: FLAGSHIP, slug: 'platform', display_name: 'Test Shop', plan_id: plans.enterprise, status: 'active', subscription_status: 'active', kind: 'flagship', payment_required: false, service_types: ['store', 'messaging', 'documents'], messaging_addon: 'both' }])
  await add('warehouses', [{ id: id(1), code: 'TEST-WH', name: 'Test Warehouse', address: '1 Test Street', city: 'Bengaluru', state: 'Karnataka', pincode: '560001', country: 'India', contact_name: 'Test Packer', phone: '9876500009', is_default: true, is_active: true }])

  await add('categories', [
    { id: id(11), name: 'Test Hand Tools', slug: 'test-hand-tools', sku_prefix: 'THT', is_active: true },
    { id: id(12), name: 'Test Power Tools', slug: 'test-power-tools', sku_prefix: 'TPT', is_active: true },
    { id: id(13), name: 'Test Pumps', slug: 'test-pumps', sku_prefix: 'TPM', is_active: false },
  ])
  // Older than the API tests' two, so runnerOrders sells the first three.
  const product = (n: number, cat: number, sku: string, name: string, price: number, cost: number, qty: number, hsn: string, stock = 'In Stock'): Row => ({
    id: id(20 + n), category_id: id(cat), sku, name, slug: sku.toLowerCase(), description: 'Made-up product for testing.', base_price: price, price_ex_gst: r2(price / 1.18),
    mrp: r2(price * 1.2), gst_percentage: 18, hsn_code: hsn, cost_price: cost, inventory_quantity: qty, low_stock_threshold: 5, stock_status: stock, is_active: true, created_at: ago(100 - n),
  })
  await add('products', [
    product(1, 11, 'TEST-BOLT-SET', 'Test Steel Bolt Set, 100 Pieces', 149, 92, 240, '7318'),
    product(2, 12, 'TEST-DRILL-18', 'Test Cordless Drill 18 V', 2499, 1650, 35, '8467'),
    product(3, 13, 'TEST-PUMP-1HP', 'Test Water Pump 1 HP', 12500.05, 9100, 12, '8413'),
    product(4, 12, 'TEST-COMPRESSOR', 'Test Industrial Air Compressor With a Rather Long Product Name, 300 Litres', 125000.5, 98000, 2, '8414', 'Low Stock'),
    product(5, 11, 'TEST-SPANNER', 'Test Adjustable Spanner', 349, 210, 0, '8204', 'Out of Stock'),
    product(6, 13, 'TEST-DRIP-KIT', 'Test Drip Irrigation Kit', 1899, 1240, 4, '8424', 'Low Stock'),
    { ...product(7, 11, 'TEST-REFILL', 'Test Tool Oil, Refill', 299, 180, 90, '2710'), is_subscription: true, subscription_intervals: ['monthly', 'quarterly'], subscription_price: 279, subscription_prices: J({ monthly: 279, quarterly: 269 }) },
  ])

  const user = (n: number, type: string, email: string, first: string, last: string, phone: string, days: number): Row => ({ id: id(n), email, phone, first_name: first, last_name: last, user_type: type, created_at: ago(days) })
  await add('users', [
    user(31, 'customer', RUNNER, 'Test', 'Runner', '9876500001', 60),
    user(32, 'business', RUNNER, 'Test', 'Buyer', '9876500002', 45),
    user(33, 'customer', 'test-customer-two@example.com', 'Test Customer', 'Two', '9876500003', 20),
    user(34, 'customer', 'test-customer-three@example.com', 'Test Customer', 'Three', '9876500004', 90),
  ])
  await add('business_profiles', [{ id: id(35), user_id: id(32), company_name: 'Test Buyer Trading', gst_number: '29AAAPB1234B1ZQ', business_address: '2 Test Street, Bengaluru', industry: 'Retail', approval_status: 'approved', approved_at: ago(44) }])

  await runnerOrders(pool, RUNNER)
  await pool.query(`UPDATE orders SET notes = 'Gift: please pack without the price list (test data)' WHERE order_number = 'ORD-TEST-BUYER-1' AND notes IS NULL`)
  const place = J({ full_name: 'Test Customer', address_line1: '4 Test Street', address_line2: 'Near the Test Park', city: 'Bengaluru', state: 'Karnataka', country: 'India', postal_code: '560038' })
  const order = (n: number, no: string, uid: number, email: string, name: string, total: number, days: number, more: Row): Row => {
    const net = r2(total / 1.18), half = r2((total - net) / 2)
    return { id: id(n), order_number: no, user_id: id(uid), customer_email: email, customer_name: name, customer_phone: '9876500003', payment_mode: 'bank_transfer', subtotal: total, tax_amount: r2(total - net), shipping_amount: 0, total_amount: total, taxable_amount: net, cgst_amount: half, sgst_amount: half, is_igst: false, shipping_method: 'Standard', shipping_address_snapshot: place, billing_address_snapshot: place, created_at: ago(days), ...more }
  }
  await add('orders', [
    order(41, 'ORD-TEST-BIG-1', 33, 'test-customer-two@example.com', 'Test Customer Two', 125000.5, 0.2, { status: 'pending', payment_status: 'pending' }),
    // The period before: one small sale, so this month's change is above 999%.
    order(42, 'ORD-TEST-OLD-1', 34, 'test-customer-three@example.com', 'Test Customer Three', 149, 40, { status: 'delivered', payment_status: 'paid', delivered_at: ago(36) }),
  ])
  await extra('orders to pay by hand', async () => {
    const METHOD = { id: 'test-bank', type: 'intl_bank', name: 'International bank transfer', payee: { account: 'DE02120300000000202051', holder: 'Test Shop', bankName: 'Test Bank', swift: 'TESTDEFFXXX', routing: '', bankAddress: '1 Test Street' }, link: '', qrUrl: '', instructions: 'Made-up account for testing.', requireReference: true, requireScreenshot: false }
    const set = { locales_enabled: 'en,de,pt,ar', feature_bank_transfer_enabled: 'true', bank_holder_name: 'Test Shop', bank_account: '000000000001', bank_ifsc: 'TEST0000001', bank_name: 'Test Bank', bank_branch: 'Bengaluru', manual_payment_methods: J([{ ...METHOD, enabled: true }]) }
    await add('site_settings', Object.entries(set).map(([key, value]) => ({ key, value })))
    await add('orders', [
      order(341, 'ORD-TEST-PAY-1', 31, RUNNER, 'Test Runner', 2499, 0.5, { status: 'pending', payment_status: 'pending' }),
      order(342, 'ORD-TEST-PAY-2', 31, RUNNER, 'Test Runner', 1899, 0.5, { status: 'pending', payment_status: 'pending', payment_mode: 'manual_method' }),
    ])
    await add('payments', [{ id: id(343), order_id: id(342), payment_method: 'manual_method', payment_gateway: 'manual_method', amount: 1899, status: 'pending', gateway_response: J({ method: METHOD }) }])
  })
  await extra('marketplace order', async () => {
    await add('orders', [order(344, 'ORD-TEST-MARKET-1', 33, 'test-customer-two@example.com', 'Test Customer Two', 2499, 0.5, { status: 'confirmed', payment_status: 'paid', source: 'amazon' })])
    await add('marketplace_orders', [{ id: id(345), channel: 'amazon', external_order_id: 'TEST-000-0000001', order_id: id(344), status: 'accepted', placed_at: ago(0.5), dispatch_by: ago(-1), order_total: 2499, logistics: 'self' }])
  })
  const item = (n: number, o: number, p: number, name: string, sku: string, price: number, hsn: string): Row => ({ id: id(n), order_id: id(o), product_id: id(20 + p), product_name: name, product_sku: sku, quantity: 1, unit_price: price, total_price: price, tax_amount: r2(price - price / 1.18), hsn_code: hsn, gst_rate: 18, taxable_amount: r2(price / 1.18) })
  await add('order_items', [
    item(43, 41, 4, 'Test Industrial Air Compressor With a Rather Long Product Name, 300 Litres', 'TEST-COMPRESSOR', 125000.5, '8414'),
    item(44, 42, 1, 'Test Steel Bolt Set, 100 Pieces', 'TEST-BOLT-SET', 149, '7318'),
  ])

  const supplier = (n: number, word: string, terms: number, more: Row = {}): Row => ({ id: id(50 + n), name: `Test Supplier ${word}`, contact_name: 'Test Contact', phone: `987650001${n}`, email: `test-supplier-${n}@example.com`, address: `${n} Test Industrial Area, Bengaluru`, payment_terms: terms, is_active: true, ...more })
  await add('suppliers', [
    supplier(1, 'One', 30, { gstin: '29AAAPS1234S1ZQ', bank_name: 'Test Bank', account_number: '000000000001', ifsc: 'TEST0000001' }),
    supplier(2, 'Two', 15, { gstin: '27AAAPS1234S1ZQ' }),
    supplier(3, 'Three With a Longer Trading Name', 0),
  ])
  const link = (n: number, p: number, s: number, cost: number, more: Row = {}): Row => ({ id: id(60 + n), product_id: id(20 + p), supplier_id: id(50 + s), unit_cost: cost, gst_inclusive: false, moq: 5, lead_time_days: 4, is_preferred: true, is_active: true, supplier_sku: `S${s}-${100 + p}`, source: 'manual', ...more })
  await add('product_suppliers', [
    link(1, 1, 1, 92), link(2, 2, 1, 1650), link(3, 3, 2, 9100), link(4, 4, 1, 98000.5, { moq: 1, lead_time_days: 21 }),
    link(5, 5, 2, 210, { source: 'price_list' }), link(6, 6, 3, 1240), link(7, 2, 2, 1702, { is_preferred: false }),
  ])
  await add('purchase_orders', [
    { id: id(71), po_number: 'PO-TEST-1', supplier_id: id(51), status: 'sent', order_date: day(-3), expected_date: day(6), subtotal: 125000.5, tax_amount: 22500.09, total_amount: 147500.59 },
    { id: id(72), po_number: 'PO-TEST-2', supplier_id: id(52), status: 'partial', order_date: day(-20), expected_date: day(-4), subtotal: 45500, tax_amount: 8190, total_amount: 53690 },
  ])
  const poLine = (n: number, po: number, p: number, name: string, sku: string, qty: number, cost: number, got: number): Row => ({ id: id(n), po_id: id(po), product_id: id(20 + p), product_name: name, sku, quantity: qty, unit_cost: cost, tax_rate: 18, total_cost: r2(qty * cost), quantity_received: got, line_total_incl_gst: r2(qty * cost * 1.18) })
  await add('purchase_order_items', [
    poLine(73, 71, 4, 'Test Industrial Air Compressor With a Rather Long Product Name, 300 Litres', 'TEST-COMPRESSOR', 1, 98000.5, 0),
    poLine(74, 71, 2, 'Test Cordless Drill 18 V', 'TEST-DRILL-18', 16, 1687.5, 0),
    poLine(75, 72, 3, 'Test Water Pump 1 HP', 'TEST-PUMP-1HP', 5, 9100, 2),
  ])
  await add('expenses', [
    { id: id(81), expense_number: 'EXP-TEST-1', supplier_name: 'Test Supplier Two', supplier_gstin: '27AAAPS1234S1ZQ', description: 'Water pumps, first part (test data)', amount: 45500, tax_amount: 8190, total_amount: 53690, expense_date: day(-20), due_date: day(-5), status: 'unpaid', po_id: id(72) },
    { id: id(82), expense_number: 'EXP-TEST-2', supplier_name: 'Test Supplier One', supplier_gstin: '29AAAPS1234S1ZQ', description: 'Air compressor (test data)', amount: 125000.5, tax_amount: 22500.09, total_amount: 147500.59, expense_date: day(-3), due_date: day(27), status: 'unpaid', po_id: id(71) },
  ])
  await add('expense_payments', [{ id: id(83), expense_id: id(81), amount: 20000, payment_date: day(-6), payment_method: 'bank_transfer', reference: 'TEST-UTR-0001', notes: 'First part' }])

  await add('tenant_wallets', [{ id: id(90), tenant_id: FLAGSHIP, balance: 125000.5, min_balance: 500, unlimited: false }])
  const entry = (n: number, type: string, category: string, amount: number, days: number, note: string, more: Row = {}): Row => ({ id: id(n), tenant_id: FLAGSHIP, entry_type: type, category, amount, note, occurred_at: ago(days), ...more })
  await add('wallet_ledger', [
    entry(91, 'recharge', 'recharge', 125000, 12, 'Wallet top-up (test data)', { external_ref: 'pay_TEST0001' }),
    entry(92, 'debit', 'shipping_forward', -186.4, 6, 'Courier charge', { order_ref: 'ORD-TEST-RUNNER-2', awb: 'TESTAWB0001' }),
    entry(93, 'debit', 'shipping_forward', -1240.75, 4, 'Courier charge', { order_ref: 'ORD-TEST-BUYER-2', awb: 'TESTAWB0002' }),
    entry(94, 'debit', 'ai', -20, 3, 'Product description', { external_ref: 'ai-test-1' }),
    entry(95, 'debit', 'whatsapp', -0.86, 2, 'Order confirmation on WhatsApp', { external_ref: 'wa-test-1' }),
    entry(96, 'debit', 'sms', -0.44, 2, 'Sign-in code by SMS', { external_ref: 'sms-test-1' }),
    entry(97, 'debit', 'infra', -640.12, 1, 'Servers, one day', { external_ref: 'infra-test-1' }),
    entry(98, 'adjustment', 'adjustment', 250, 1, 'Correction of a courier charge (test data)', { external_ref: 'adj-test-1' }),
    entry(99, 'debit', 'infra', -12.5, 41, 'Servers, one day', { external_ref: 'infra-test-0' }),
  ])
  await add('ai_usage', [
    { id: id(101), feature: 'product_description', capability: 'text', provider: 'anthropic', model: 'claude-test', cost_inr: 1.2, price_inr: 1.8, status: 'ok', wallet_ref: 'ai-test-1', created_at: ago(3) },
    { id: id(102), feature: 'studio_picture', capability: 'image', provider: 'azure', model: 'image-test', cost_inr: 12.1, price_inr: 18.2, status: 'ok', created_at: ago(2) },
  ])

  const quote = (n: number, no: string, name: string, days: number, subtotal: number): Row => ({ id: id(n), quote_number: no, quote_date: day(-days), status: 'final', consignee_name: name, consignee_addr1: '5 Test Street', consignee_city: 'Bengaluru', consignee_state: 'Karnataka', consignee_pincode: '560001', consignee_phone: '9876500005', consignee_email: 'test-quote@example.com', buyer_same: true, subtotal, cgst_amount: r2(subtotal * 0.09), sgst_amount: r2(subtotal * 0.09), total_amount: r2(subtotal * 1.18), created_at: ago(days) })
  // Valid for 30 days: the first has 3 left.
  await add('quotations', [quote(111, 'QT/TEST/2', 'Test Builders and Contractors', 27, 105932.63), quote(112, 'QT/TEST/3', 'Test Garden Centre', 8, 9495)])
  await add('quotation_items', [
    { id: id(113), quotation_id: id(111), position: 0, description: 'Test Industrial Air Compressor With a Rather Long Product Name, 300 Litres', hsn_code: '8414', gst_rate: 18, quantity: 1, unit: 'PCS', rate: 105932.63, amount: 105932.63, product_id: id(24) },
    { id: id(114), quotation_id: id(112), position: 0, description: 'Test Drip Irrigation Kit', hsn_code: '8424', gst_rate: 18, quantity: 5, unit: 'PCS', rate: 1899, amount: 9495, product_id: id(26) },
  ])

  await add('product_reviews', [
    { id: id(121), product_id: id(22), user_id: id(31), rating: 5, title: 'Does more than I hoped', comment: LONG_REVIEW, is_verified_purchase: true, is_approved: false, created_at: ago(1) },
    { id: id(122), product_id: id(21), user_id: id(33), rating: 4, title: 'Good bolts', comment: 'As described, and quick to arrive.', is_verified_purchase: true, is_approved: true, created_at: ago(5) },
    { id: id(123), product_id: id(23), user_id: id(34), rating: 2, title: 'Louder than expected', comment: 'It pumps well but is loud at night.', is_verified_purchase: false, is_approved: true, created_at: ago(9) },
  ])

  const y = new Date().getUTCMonth() >= 3 ? new Date().getUTCFullYear() : new Date().getUTCFullYear() - 1
  const fy = `${y}-${String(y + 1).slice(2)}`
  for (const [i, [no, status]] of ([['ORD-TEST-RUNNER-3', 'finalized'], ['ORD-TEST-BUYER-2', 'finalized'], ['ORD-TEST-RUNNER-2', 'draft']] as const).entries())
    await add('invoices', [{ id: id(131 + i), order_id: await idOf(`SELECT id FROM orders WHERE order_number = $1`, [no]), invoice_number: `TEST/${fy}/${i + 1}`, financial_year: fy, sequence_number: 9001 + i, status, generated_at: ago(2 - i * 0.5) }])

  const mail = (n: number, email: string, subject: string, template: string, days: number, more: Row = {}): Row => ({ id: id(n), email, subject, template_name: template, status: 'sent', sent_at: ago(days), from_email: 'shop@example.com', body_html: `<p>${subject} (test data)</p>`, body_text: `${subject} (test data)`, ...more })
  await add('email_logs', [
    mail(141, RUNNER, 'Your order ORD-TEST-RUNNER-2 is on its way', 'order_shipped', 3, { user_id: id(31) }),
    mail(142, RUNNER, 'Order ORD-TEST-RUNNER-3 confirmed', 'order_confirmation', 2, { user_id: id(31) }),
    mail(143, 'test-customer-two@example.com', 'We received your order ORD-TEST-BIG-1 and are waiting for your bank transfer', 'order_confirmation', 0.2, { user_id: id(33) }),
    mail(144, 'test-customer-three@example.com', 'Your invoice', 'invoice', 1, { user_id: id(34), status: 'failed', error: 'Mailbox does not exist (test data)' }),
  ])
  const admin = await idOf(`SELECT id FROM admins WHERE role = 'super_admin' ORDER BY created_at LIMIT 1`)
  const act = (n: number, action: string, type: string, entity: number, summary: string, days: number, diff: unknown): Row => ({ id: id(n), admin_id: admin, action, entity_type: type, entity_id: id(entity), summary, diff: J(diff), ip_address: '192.0.2.10', user_agent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Test', created_at: ago(days) })
  await add('admin_audit_log', [
    act(151, 'update', 'product', 24, 'Changed the price of Test Industrial Air Compressor With a Rather Long Product Name', 0.1, { base_price: { from: 119000, to: 125000.5 } }),
    act(152, 'create', 'supplier', 53, 'Added Test Supplier Three With a Longer Trading Name', 0.5, { name: { from: null, to: 'Test Supplier Three' } }),
    act(153, 'update', 'order', 41, 'Changed the note on ORD-TEST-BIG-1', 1, { admin_notes: { from: '', to: 'Call before delivery' } }),
    act(154, 'delete', 'category', 13, 'Removed a test category', 2, {}),
  ])
  await add('customer_activity_log', [
    { id: id(161), user_id: id(31), kind: 'order_placed', summary: 'Placed order ORD-TEST-RUNNER-3', created_at: ago(2) },
    { id: id(162), user_id: id(31), kind: 'login', summary: 'Signed in', created_at: ago(1) },
  ])
  await add('support_sessions', [{ id: id(171), user_id: id(31), status: 'open', ticket_number: 'TEST-0001', channel: 'chat', handler: 'human', admin_name: 'Test Admin', contact_name: 'Test Runner', contact_email: RUNNER, contact_phone: '9876500001', created_at: ago(3.1), last_message_at: ago(3) }])
  await add('support_messages', [
    { id: id(172), session_id: id(171), sender: 'customer', message: 'Hello, can I still change the delivery address of my order?', channel: 'chat', created_at: ago(3.1) },
    { id: id(173), session_id: id(171), sender: 'admin', message: 'Yes, it has not left yet. Please send me the new address.', channel: 'chat', created_at: ago(3) },
  ])
  // The site builder's pages from the built-in homepage, as its Set up button makes them.
  await extra('site pages', async () => (await import('@/lib/site/store')).importLegacyLayouts(null))
}

async function platform(plans: Record<string, string>) {
  await add('owners', [
    { id: id(201), email: 'test-owner-one@example.com', name: 'Test Owner One', phone: '+919876500021', email_verified_at: ago(70), created_at: ago(70) },
    { id: id(202), email: 'test-owner-two@example.com', name: 'Test Owner Two', phone: '+919876500022', email_verified_at: ago(3), created_at: ago(3) },
    { id: id(203), email: 'test-owner-three@example.com', name: 'Test Owner Three', phone: '+919876500023', email_verified_at: ago(130), created_at: ago(130) },
    { id: id(204), email: OWNER, name: 'Test Owner Four', phone: '+919876500024', phone_verified_at: ago(30), email_verified_at: ago(30), created_at: ago(30) },
  ])
  const tenant = (n: number, slug: string, name: string, plan: string, status: string, days: number, more: Row = {}): Row => ({ id: id(210 + n), slug, display_name: name, plan_id: plans[plan], status, billing_interval: 'monthly', service_types: ['store'], created_at: ago(days), ...more })
  await add('tenants', [
    tenant(1, 'test-store-one', 'Test Store One', 'growth', 'active', 60, { subscription_status: 'active', instance_state: 'running' }),
    tenant(2, 'test-store-two', 'Test Store Two With a Longer Shop Name', 'basic', 'pending_approval', 2, { store_request: 'pending_approval' }),
    tenant(3, 'test-store-three', 'Test Store Three', 'pro', 'suspended', 120, { subscription_status: 'halted', billing_interval: 'yearly' }),
    tenant(4, 'test-showcase-four', 'Test Studio Four', 'services', 'active', 29, { service_types: ['showcase', 'messaging'] }),
  ])
  await add('owner_tenants', [1, 2, 3, 4].map(n => ({ id: id(220 + n), owner_id: id(200 + n), tenant_id: id(210 + n), role: 'owner', created_at: ago(2) })))
  await extra('server sizes', async () => {
    const { presetSpec } = await import('@/lib/compute/presets')
    const compute = (n: number, preset: 'small' | 'medium' | 'basic', price: number): Row => ({ tenant_id: id(210 + n), preset, desired: J(presetSpec(preset)), applied: J(presetSpec(preset)), status: 'applied', price_inr_month: price, applied_at: ago(50) })
    await add('tenant_compute', [compute(1, 'small', 3499), compute(3, 'medium', 125000)])
  })
  await add('tenant_wallets', [
    { id: id(231), tenant_id: id(211), balance: 4120.35, min_balance: 500 },
    { id: id(232), tenant_id: id(213), balance: -86.2, min_balance: 500 },
    { id: id(233), tenant_id: id(214), balance: 640, min_balance: 0 },
  ])
  const debit = (n: number, t: number, category: string, amount: number, days: number, note: string): Row => ({ id: id(n), tenant_id: id(210 + t), entry_type: category === 'recharge' ? 'recharge' : 'debit', category, amount, note, external_ref: `test-${n}`, occurred_at: ago(days) })
  await add('wallet_ledger', [
    debit(234, 1, 'recharge', 10000, 15, 'Wallet top-up (test data)'), debit(235, 1, 'ai', -1499, 9, 'Site design by AI'), debit(236, 1, 'whatsapp', -212.4, 6, 'Campaign on WhatsApp'),
    debit(237, 1, 'infra', -3120.6, 4, 'Servers'), debit(238, 1, 'sms', -48.2, 3, 'Sign-in codes'), debit(239, 3, 'infra', -5400, 12, 'Servers'), debit(240, 1, 'ai', -20, 44, 'Picture'),
    debit(241, 4, 'recharge', 1000, 20, 'Wallet top-up (test data)'), debit(242, 4, 'ai', -360, 10, 'Pictures'),
  ])
  await add('ai_usage', [
    { id: id(243), feature: 'studio_design', capability: 'text', provider: 'anthropic', model: 'claude-test', cost_inr: 940.2, price_inr: 1499, status: 'ok', wallet_ref: 'test-235', created_at: ago(9) },
    { id: id(244), feature: 'showcase_picture', capability: 'image', provider: 'azure', model: 'image-test', cost_inr: 210.5, price_inr: 360, status: 'ok', wallet_ref: 'test-242', created_at: ago(10) },
  ])

  const sub = (n: number, t: number, status: string, paise: number, interval: string, lines: unknown): Row => ({ id: id(n), tenant_id: id(210 + t), razorpay_subscription_id: `sub_TEST${n}`, mode: 'test', status, is_current: true, billing_interval: interval, amount_paise: paise, lines: J(lines), start_at: ago(58), current_start: ago(10), current_end: ago(-20), created_at: ago(58) })
  const PLAN = [{ kind: 'store_plan', ref: '', label: 'Grow plan', amountPaise: 349900 }, { kind: 'messaging_addon', ref: '', label: 'SMS and WhatsApp', amountPaise: 50000 }]
  const YEAR = [{ kind: 'store_plan', ref: '', label: 'Pro plan', amountPaise: 12500050 }]
  const SHOWCASE = [{ kind: 'showcase_site', ref: id(260), label: 'Showcase site', amountPaise: 9900 }]
  await add('billing_subscriptions', [sub(251, 1, 'active', 399900, 'monthly', PLAN), sub(252, 3, 'halted', 12500050, 'yearly', YEAR), sub(253, 4, 'active', 9900, 'monthly', SHOWCASE)])
  const bill = (n: number, t: number, kind: string, paise: number, s: number, more: Row = {}): Row => ({ id: id(n), tenant_id: id(210 + t), kind, ref: '', amount_paise: paise, status: 'active', subscription_id: id(s), created_at: ago(28), ...more })
  await add('billing_lines', [
    bill(254, 1, 'store_plan', 349900, 251), bill(255, 1, 'messaging_addon', 50000, 251), bill(256, 3, 'store_plan', 12500050, 252, { status: 'ending', ends_at: ago(-12) }),
    bill(257, 4, 'showcase_site', 9900, 253, { ref: id(260) }),
  ])
  const charge = (n: number, t: number, s: number, paise: number, lines: unknown, days: number): Row => ({ id: id(n), tenant_id: id(210 + t), subscription_id: id(s), razorpay_payment_id: `pay_TEST${n}`, amount_paise: paise, lines: J(lines), period_start: ago(days), period_end: ago(days - 30), charged_at: ago(days) })
  await add('billing_charges', [
    charge(261, 1, 251, 399900, PLAN, 10), charge(262, 1, 251, 399900, PLAN, 40), charge(263, 3, 252, 12500050, YEAR, 8), charge(264, 4, 253, 9900, SHOWCASE, 9),
  ])
  const bill2 = (n: number, t: number, kind: string, no: number, total: number, days: number): Row => ({ id: id(n), tenant_id: id(210 + t), kind, external_ref: `pay_TEST${n}`, number: `TEST/${no}`, taxable_inr: r2(total / 1.18), gst_inr: r2(total - total / 1.18), total_inr: total, emailed_to: `test-owner-${t}@example.com`, sent_at: ago(days), created_at: ago(days) })
  await add('platform_invoices', [
    bill2(265, 1, 'subscription', 1, 3999, 10), bill2(266, 3, 'subscription', 2, 125000.5, 8), bill2(267, 4, 'subscription', 3, 99, 9), bill2(268, 4, 'wallet_topup', 4, 1180, 20),
  ])
  const sale = (n: number, gross: number, fee: number, days: number): Row => ({ id: id(n), tenant_id: id(211), order_ref: `TEST-SALE-${n}`, gross_amount: gross, platform_commission: r2(gross * 0.02), gateway_fee: fee, tenant_share: r2(gross * 0.98 - fee), gateway: 'razorpay', status: 'settled', occurred_at: ago(days) })
  await add('tenant_transactions', [sale(271, 125000.5, 2500, 5), sale(272, 2499, 58.97, 3), sale(273, 149, 3.5, 1), sale(274, 349, 8.2, 38)])
  const cost = (n: number, source: string, provider: string, service: string, category: string, amount: number, days: number): Row => ({ id: id(n), source, provider, service, category, day: day(-days), amount, currency: 'INR', fx_rate: 1, amount_inr: amount, ref: `test-${n}`, note: 'Made-up cost' })
  await add('platform_costs', [
    cost(281, 'azure', 'azure', 'Virtual Machines', 'cloud', 4210.4, 6), cost(282, 'aws', 'aws', 'CloudFront', 'cloud', 318.75, 6), cost(283, 'anthropic', 'anthropic', 'claude-test', 'ai', 1150.7, 5),
    cost(284, 'manual', 'razorpay', 'Payment fees', 'fees', 2570.67, 4), cost(285, 'azure', 'azure', 'Virtual Machines', 'cloud', 3900, 38),
  ])

  await add('support_incidents', [{ id: id(291), title: 'Checkout shows an old delivery date in some shops (test data)', area: 'checkout', detail: 'Two shops saw yesterday as the delivery date. A reload shows the right day.', severity: 'major', status: 'investigating', first_reported_at: ago(1), created_at: ago(1) }])
  await add('support_incident_events', [
    { id: id(292), incident_id: id(291), kind: 'opened', body: 'Reported by Test Store One', actor_name: 'Test Member', created_at: ago(1) },
    { id: id(293), incident_id: id(291), kind: 'status', from_value: 'new', to_value: 'investigating', actor_name: 'Test Member', created_at: ago(0.9) },
  ])
  await extra('workflow', async () => {
    const { getWorkflowTemplate, WORKFLOW_TEMPLATES } = await import('@controller/lib/outreach/workflows/templates')
    const t = getWorkflowTemplate('lead-nurture-drip') ?? WORKFLOW_TEMPLATES[0]
    const graph = J(t.build({ showcaseAgentId: '', agents: {} } as never))
    await add('workflows', [{ id: id(301), scope: 'outreach', audience: 'lead', slug: 'test-follow-up', name: 'Test follow-up of new leads', description: 'Made-up workflow for testing', status: 'active', draft_graph: graph }])
    await add('workflow_versions', [{ id: id(302), workflow_id: id(301), version: 1, graph, note: 'First version' }])
    await pool.query(`UPDATE workflows SET current_version_id = $2 WHERE id = $1 AND current_version_id IS NULL`, [id(301), id(302)])
    await add('workflow_executions', [{ id: id(303), workflow_id: id(301), version_id: id(302), mode: 'test', status: 'completed', total: 3, started: 3, created_by: 'Test Member', created_at: ago(1), started_at: ago(1), finished_at: ago(0.99) }])
  })
  await add('platform_coupons', [{ id: id(311), code: 'TESTWELCOME20', name: 'Test welcome offer', note: 'Made-up coupon', benefits: J([{ kind: 'plan', percentOff: 20, amountOffInr: null, months: 3, plans: null }, { kind: 'wallet_credit', amountInr: 500 }]), status: 'active', starts_at: ago(5), ends_at: ago(-60), max_claims: 100, audience: 'new', region: 'any' }])
  await add('country_price_sets', [{ id: id(321), country: 'DE', currency: 'EUR', fx_per_inr: 0.0101, fx_as_of: day(-5), fx_source: 'test', factor: 1.8, rounding: 'nine', plan_prices: J({}), item_prices: J({}), note: 'Made-up prices', created_by: 'Test Member', confirmed_by: 'Test Member', confirmed_at: ago(5) }])

  // The portal's owner has only a Showcase workspace, so /onboard offers the first store, with the Store step filled in.
  await add('showcase_sites', [{ id: id(260), tenant_id: id(214), owner_id: id(204), slug: 'test-studio-four', status: 'draft', business: J({ name: 'Test Studio Four', category: 'Photography', city: 'Bengaluru', phone: '+919876500024' }), paid_until: ago(-21), renew: true, created_at: ago(29) }])
  await add('onboarding_drafts', [{
    id: id(331), owner_id: id(204), current_step: 0, status: 'draft',
    data: J({
      stepId: 'store', displayName: 'Test Fourth Store', slug: 'test-fourth-store', planSlug: 'basic', logoS3Key: 'onboarding/test/logo.png', productCats: ['Books & Stationery'],
      compliance: { answers: { restricted: false, import: false }, docs: {} }, tagline: 'Books and paper, made up for testing', about: 'A made-up shop for testing the pages.',
      contact: { phone: '+919876500024', whatsappSame: true, whatsapp: '', email: OWNER, address: '6 Test Street', city: 'Bengaluru', state: 'Karnataka', pincode: '560001' },
    }),
  }])
}

async function sessions() {
  const { writeStorageState, storageStatePath } = await import('../ui-kit/session')
  const { createSession } = await import('@/lib/auth/auth-sessions')
  await writeStorageState('admin')
  await writeStorageState('controller')
  const ttl = 3600
  const { sid } = await createSession({ principalType: 'owner', principalId: id(204), ttlSeconds: ttl, scopes: [] })
  const cookie = { name: 'owner_sid', value: sid, domain: 'ecom.localhost', path: '/', expires: Math.floor(Date.now() / 1000) + ttl, httpOnly: true, secure: false, sameSite: 'Lax' }
  fs.writeFileSync(path.join(path.dirname(storageStatePath('admin')), 'portal-state.json'), J({ cookies: [cookie], origins: [] }))
  const one = await createSession({ principalType: 'owner', principalId: id(201), ttlSeconds: ttl, scopes: [] })
  fs.writeFileSync(path.join(path.dirname(storageStatePath('admin')), 'portal-one-state.json'), J({ cookies: [{ ...cookie, value: one.sid }], origins: [] }))
  const { POLICY_VERSION } = await import('@/lib/legals/policies')
  await pool.query('UPDATE users SET policies_accepted_version = $1, policies_accepted_at = now() WHERE id = $2', [POLICY_VERSION, id(31)])
  const shopper = await createSession({ principalType: 'customer', principalId: id(31), ttlSeconds: ttl, scopes: [] })
  const { issueStaffToken, STAFF_COOKIE } = await import('@/lib/auth/staff-session')
  const member = (await pool.query(`SELECT a.id, u.email FROM admins a JOIN users u ON u.id = a.user_id WHERE a.role = 'super_admin' ORDER BY a.created_at LIMIT 1`)).rows[0]
  const { resolveTenantId } = await import('@/lib/tenancy/tenant-context')
  const staff = await issueStaffToken({ adminId: member.id, tenantId: await resolveTenantId().catch(() => null), email: member.email, name: 'Test Member' })
  const here = (name: string, value: string) => ({ ...cookie, name, value, domain: 'localhost' })
  fs.writeFileSync(path.join(path.dirname(storageStatePath('admin')), 'storefront-state.json'), J({ cookies: [here('user_sid', shopper.sid), here(STAFF_COOKIE, staff)], origins: [] }))
  await pool.query('UPDATE users SET policies_accepted_version = $1, policies_accepted_at = now() WHERE id = $2', [POLICY_VERSION, id(32)])
  const buyer = await createSession({ principalType: 'business', principalId: id(32), ttlSeconds: ttl, approvalStatus: 'approved', scopes: [] })
  fs.writeFileSync(path.join(path.dirname(storageStatePath('admin')), 'business-state.json'), J({ cookies: [here('business_sid', buyer.sid)], origins: [] }))
}

async function main() {
  const plans = Object.fromEntries((await pool.query('SELECT slug, id FROM plans')).rows.map(r => [r.slug, r.id])) as Record<string, string>
  if (!plans.growth) throw new Error('no plans: load controller-service/database/seeds/seed-plans.sql first')
  await store(plans)
  await platform(plans)
  // Rows of one round's pages: seed-<topic>.ts beside this file, each exporting a default function that gets these helpers.
  const here = path.dirname(fileURLToPath(import.meta.url))
  for (const f of fs.readdirSync(here).filter(f => /^seed-.+\.ts$/.test(f)).sort()) await (await import(pathToFileURL(path.join(here, f)).href)).default({ add, id, J, ago, day, r2, pool, extra, idOf })
  if (process.argv.includes('--sessions')) await sessions()
  console.log(`phone pictures: seeded ${new URL(url).pathname.slice(1)}${process.argv.includes('--sessions') ? ', three sessions written' : ''}`)
}

main().then(() => process.exit(0), e => { console.error('phone pictures: seed failed:', e instanceof Error ? e.message : e); process.exit(1) })
