/* eslint-disable no-console */
import type { Pool, PoolClient } from 'pg'

// The runner's made-up orders and quote, for the order and quotation pages: straight into the tables, so nothing is
// sent (their triggers only fill the search index and the change log; SMS and WhatsApp are off here, mail stays in
// Mailpit). Prices include GST, as at checkout; the store and both addresses are in Karnataka, so CGST + SGST. No AWB:
// one makes every view of the order ask the courier. Each status move is its own statement, so the order's history
// shows each step, and runs only from the status before it: a rerun adds what is missing and leaves a tester's changes.
const PLACE = { city: 'Bengaluru', state: 'Karnataka', country: 'India' }
const SHOPPER = { name: 'Test Runner', address: { full_name: 'Test Runner', address_line1: '3 Test Street', address_line2: 'Indiranagar', ...PLACE, postal_code: '560038' } }
const BUYER = {
  name: 'Test Buyer', company: 'Test Buyer Trading', gstin: '29AAAPB1234B1ZQ',
  address: { full_name: 'Test Buyer Trading', address_line1: '2 Test Street', address_line2: null, ...PLACE, postal_code: '560001' },
}
type Move = Record<string, string | boolean> // columns to set; `*_at: true` is now()
const SHIPPED: Move = { status: 'shipped', shipped_at: true, courier_name: 'Test Courier' }
const RUNNER_ORDERS: { n: string; business?: true; lines: [number, number][]; cod?: true; shipping?: number; moves: Move[] }[] = [
  { n: 'ORD-TEST-RUNNER-1', lines: [[0, 1]], cod: true, shipping: 49, moves: [] },
  { n: 'ORD-TEST-RUNNER-2', lines: [[1, 1], [2, 2]], moves: [{ payment_status: 'paid' }, { status: 'confirmed', confirmed_at: true }, { status: 'processing' }, { ...SHIPPED, tracking_number: 'TEST-TRK-0002' }] },
  {
    n: 'ORD-TEST-RUNNER-3', lines: [[0, 1], [1, 2], [2, 1]], cod: true,
    moves: [{ status: 'confirmed', confirmed_at: true }, { status: 'processing' }, { ...SHIPPED, tracking_number: 'TEST-TRK-0003' }, { status: 'delivered', delivered_at: true, payment_status: 'cod_collected' }],
  },
  { n: 'ORD-TEST-RUNNER-4', lines: [[2, 1], [0, 1]], cod: true, moves: [{ status: 'cancelled', payment_status: 'cancelled', cancelled_at: true, cancellation_note: 'Cancelled by the customer (test data)' }] },
  { n: 'ORD-TEST-BUYER-1', business: true, lines: [[0, 5], [1, 10]], moves: [{ payment_status: 'paid' }, { status: 'confirmed', confirmed_at: true }] },
  {
    n: 'ORD-TEST-BUYER-2', business: true, lines: [[2, 20]],
    moves: [{ payment_status: 'paid' }, { status: 'confirmed', confirmed_at: true }, { status: 'processing' }, { ...SHIPPED, tracking_number: 'TEST-TRK-0006' }, { status: 'delivered', delivered_at: true }],
  },
]

export async function runnerOrders(pool: Pool, email: string) {
  const { calculateGST, round2 } = await import('@/lib/catalog/gst')
  const db = await pool.connect()
  try {
    await db.query(`SET audit.actor = 'service:Test data'`) // the change log's "who"
    const user = async (type: string) => (await db.query(`SELECT id FROM users WHERE lower(email) = $1 AND user_type = $2`, [email, type])).rows[0]?.id as string | undefined
    const ids = { shop: await user('customer'), business: await user('business') }
    const products: { id: string; name: string; sku: string; hsn_code: string | null; mrp: string | null; price: number; gst: number }[] = (
      await db.query(
        `SELECT id, name, sku, hsn_code, mrp, base_price::float8 AS price, COALESCE(gst_percentage, 0)::float8 AS gst
           FROM products WHERE is_active AND NOT is_digital AND base_price > 0 ORDER BY created_at, id LIMIT 3`
      )
    ).rows
    if (!ids.shop || !ids.business || products.length < 3) return console.log('runner orders: skipped (no runner shopper, buyer or 3 products)')
    let added = 0
    for (const o of RUNNER_ORDERS) {
      const lines = o.lines.map(([i, qty]) => {
        const p = products[i]
        const total = round2(p.price * qty)
        return { p, qty, total, ...calculateGST(total, p.gst, false) }
      })
      const sum = (k: 'total' | 'taxableAmount' | 'cgst' | 'sgst' | 'totalTax') => round2(lines.reduce((s, l) => s + l[k], 0))
      const who = o.business ? BUYER : SHOPPER
      const shipping = o.shipping ?? 0
      const total = round2(sum('total') + shipping)
      const paidBy = o.cod ? 'cod' : 'bank_transfer'
      let state = { status: 'pending', payment_status: o.cod ? 'cod_pending' : 'pending' }
      await db.query('BEGIN')
      const made = await db.query(
        `INSERT INTO orders (order_number, user_id, customer_email, customer_name, status, payment_status, payment_mode, subtotal, tax_amount,
           shipping_amount, total_amount, taxable_amount, cgst_amount, sgst_amount, is_igst, buyer_gstin, shipping_method, admin_notes,
           shipping_address_snapshot, billing_address_snapshot)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, false, $15, 'Standard', 'Made-up order for testing (infra/deploy/test-store/provision.ts)', $16, $16)
         ON CONFLICT (order_number) DO NOTHING RETURNING id`,
        [o.n, o.business ? ids.business : ids.shop, email, who.name, state.status, state.payment_status, paidBy, sum('total'), sum('totalTax'),
          shipping, total, sum('taxableAmount'), sum('cgst'), sum('sgst'), o.business ? BUYER.gstin : null, JSON.stringify(who.address)]
      )
      const orderId = made.rows[0]?.id as string | undefined
      for (const l of orderId ? lines : [])
        await db.query(
          `INSERT INTO order_items (order_id, product_id, product_name, product_sku, quantity, unit_price, total_price, tax_amount, hsn_code,
             gst_rate, taxable_amount, cgst_amount, sgst_amount, mrp)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
          [orderId, l.p.id, l.p.name, l.p.sku, l.qty, l.p.price, l.total, l.totalTax, l.p.hsn_code, l.p.gst, l.taxableAmount, l.cgst, l.sgst, l.p.mrp]
        )
      await db.query('COMMIT')
      if (orderId) added++
      for (const m of o.moves) {
        const set = Object.entries(m).filter(([k]) => !k.endsWith('_at'))
        const stamps = Object.keys(m).filter(k => k.endsWith('_at')).map(k => `, ${k} = NOW()`).join('')
        await db.query('BEGIN')
        const moved = await db.query(
          `UPDATE orders SET ${set.map(([k], i) => `${k} = $${i + 4}`).join(', ')}${stamps}
            WHERE order_number = $1 AND status = $2 AND payment_status = $3`,
          [o.n, state.status, state.payment_status, ...set.map(([, v]) => v)]
        )
        if (moved.rowCount && m.payment_status === 'paid')
          await db.query(
            `INSERT INTO payments (order_id, payment_method, payment_gateway, transaction_id, amount, status, captured_at)
             SELECT id, 'bank_transfer', 'manual', $2, total_amount, 'completed', NOW() FROM orders WHERE order_number = $1
             ON CONFLICT (transaction_id) DO NOTHING`,
            [o.n, `TEST-UTR-${o.n.slice(4)}`]
          )
        await db.query('COMMIT')
        state = { status: String(m.status ?? state.status), payment_status: String(m.payment_status ?? state.payment_status) }
      }
    }
    if (added) console.log(`runner orders: ${added} made-up orders for ${email}`)
    await runnerQuote(db, products, ids.business, email)
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    await db.query('RESET audit.actor').catch(() => {})
    db.release()
  }
}

/** A quote request from the runner buyer, turned into a quotation as the admin's Convert does: rates without GST. */
async function runnerQuote(db: PoolClient, products: { id: string; name: string; hsn_code: string | null; price: number; gst: number }[], buyerId: string, email: string) {
  const { calculateGST, round2 } = await import('@/lib/catalog/gst')
  const lines = products.map((p, i) => {
    const qty = [10, 25, 5][i]
    const rate = calculateGST(p.price, p.gst, false).taxableAmount
    const amount = round2(qty * rate)
    return { p, qty, rate, amount, half: round2((amount * p.gst) / 200) }
  })
  const subtotal = round2(lines.reduce((s, l) => s + l.amount, 0))
  const half = round2(lines.reduce((s, l) => s + l.half, 0))
  await db.query('BEGIN')
  const quote = await db.query(
    `INSERT INTO quotations (quote_number, status, consignee_name, consignee_addr1, consignee_city, consignee_state, consignee_pincode,
       consignee_gstin, consignee_email, buyer_same, notes, subtotal, cgst_amount, sgst_amount, total_amount)
     VALUES ('QT/TEST/RUNNER/1', 'final', $1, $2, $3, $4, $5, $6, $7, true, 'Converted from RFQ RFQ-TEST-RUNNER-1', $8, $9, $9, $10)
     ON CONFLICT (quote_number) DO NOTHING RETURNING id`,
    [BUYER.company, BUYER.address.address_line1, PLACE.city, PLACE.state, BUYER.address.postal_code, BUYER.gstin, email, subtotal, half, round2(subtotal + 2 * half)]
  )
  const quoteId = quote.rows[0]?.id as string | undefined
  if (quoteId) {
    const rfq = await db.query(
      `INSERT INTO business_rfqs (rfq_number, user_id, status, notes, converted_quotation_id)
       VALUES ('RFQ-TEST-RUNNER-1', $1, 'converted', 'Restock for the shop (test data)', $2) ON CONFLICT (rfq_number) DO NOTHING RETURNING id`,
      [buyerId, quoteId]
    )
    for (const [i, l] of lines.entries()) {
      await db.query(
        `INSERT INTO quotation_items (quotation_id, position, description, hsn_code, gst_rate, quantity, unit, rate, amount, product_id)
         VALUES ($1, $2, $3, $4, $5, $6, 'PCS', $7, $8, $9)`,
        [quoteId, i, l.p.name, l.p.hsn_code, l.p.gst, l.qty, l.rate, l.amount, l.p.id]
      )
      if (rfq.rows[0])
        await db.query(`INSERT INTO business_rfq_items (rfq_id, product_id, description, quantity, unit, position) VALUES ($1, $2, $3, $4, 'Nos', $5)`, [
          rfq.rows[0].id, l.p.id, l.p.name, l.qty, i,
        ])
    }
  }
  await db.query('COMMIT')
  if (quoteId) console.log(`runner quote: QT/TEST/RUNNER/1 for ${BUYER.company}`)
}
