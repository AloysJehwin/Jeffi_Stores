// @vitest-environment node
//
// DB-backed (jeffi_test): whatever speaks about an order shows the address it was placed with, also after the shopper
// edited or deleted that address in their account. An order without a copy of its own has only the row.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { orderAddressJoinSql, orderAddressSql, writeOrderAddress, writeOrderBilling } from '@jeffi/gst'
import { API_DB_ENABLED, FIXTURES, requireTestDb, uniqueSuffix } from '../db/harness'
import { cleanupRows, endPool } from '../db/helpers'

// The slip isn't drawn here (its pictures come over the network): what it is given counts.
const printed = vi.hoisted(() => vi.fn())
vi.mock('@/lib/documents/packing-slip-pdf', () => ({
  loadStoreSettings: async () => ({}),
  generatePackingSlipPDF: async (order: unknown) => {
    printed(order)
    const pdf = await (await import('pdf-lib')).PDFDocument.create()
    pdf.addPage()
    return pdf.save()
  },
}))

type Address = Record<string, string | null>

describe.skipIf(!API_DB_ENABLED)('the address an order was placed with (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  const tag = uniqueSuffix()
  // A postcode and towns of its own, so the lists find this file's orders only.
  const pin = 100000 + (parseInt(tag.slice(0, 5), 16) % 800000)
  const OLD: Address = {
    full_name: 'Asha Rao', phone: '9000000001', address_line1: '12 Old Road', address_line2: 'Flat 4', landmark: 'Near the lake',
    city: `Kochi ${tag}`, state: 'Kerala', state_code: null, postal_code: String(pin), country: 'India', country_code: 'IN',
  }
  const NEW: Address = { ...OLD, address_line1: '9 New Road', address_line2: null, landmark: null, city: `Pune ${tag}`, state: 'Maharashtra', postal_code: String(pin + 1) }
  const NONE: Address = Object.fromEntries(Object.keys(OLD).map(k => [k, null]))

  const made: Record<'order_items' | 'orders' | 'addresses' | 'warehouses', string[]> = { order_items: [], orders: [], addresses: [], warehouses: [] }
  const insert = async (table: keyof typeof made, values: Record<string, unknown>) => {
    const cols = Object.keys(values)
    const row = await db.queryOne<{ id: string }>(
      `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      Object.values(values)
    )
    made[table].push(row!.id)
    return row!.id
  }
  const address = (a: Address) => insert('addresses', a)
  const order = (values: Record<string, unknown>) =>
    insert('orders', { order_number: `ADR-${tag}-${made.orders.length + 1}`, subtotal: 100, total_amount: 100, ...values })

  const edit = async (id: string) => {
    await db.query(
      `UPDATE addresses SET address_line1 = $2, address_line2 = $3, landmark = $4, city = $5, state = $6, postal_code = $7 WHERE id = $1`,
      [id, NEW.address_line1, NEW.address_line2, NEW.landmark, NEW.city, NEW.state, NEW.postal_code]
    )
  }
  const remove = async (id: string) => {
    await db.query(`UPDATE orders SET shipping_address_id = NULL, billing_address_id = NULL WHERE shipping_address_id = $1`, [id])
    await cleanupRows(db, [{ table: 'addresses', ids: [id] }])
    expect(await db.queryOne(`SELECT 1 FROM addresses WHERE id = $1`, [id])).toBeFalsy()
  }
  const CHANGES: [string, (row: string) => Promise<void>][] = [
    ['edited', edit],
    ['deleted', remove],
  ]
  /** A parcel ready to leave, placed with OLD, whose row in the address book changed afterwards. */
  const placed = async (code: string, change: (row: string) => Promise<void>, values: Record<string, unknown>) => {
    const warehouse = await insert('warehouses', { name: code, code })
    const row = await address(OLD)
    const id = await order({
      shipping_address_id: row, shipping_address_snapshot: OLD, billing_address_id: row, billing_address_snapshot: OLD,
      status: 'processing', payment_status: 'paid', warehouse_id: warehouse, awb_number: code, ...values,
    })
    await insert('order_items', { order_id: id, product_name: 'Bolt', quantity: 1, unit_price: 100, total_price: 100 })
    await change(row)
    return { id, warehouse }
  }
  const read = async (id: string, side: 'shipping' | 'billing' = 'shipping') => {
    const { json, ...columns } = (await db.queryOne<any>(
      `SELECT ${orderAddressSql('o', side)} AS json, a.* FROM orders o ${orderAddressJoinSql('a', 'o', side)} WHERE o.id = $1`,
      [id]
    ))!
    return { json, columns }
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
  })
  afterAll(async () => {
    await cleanupRows(db, [
      { table: 'order_items', ids: made.order_items },
      { table: 'orders', ids: made.orders },
      { table: 'addresses', ids: made.addresses },
      { table: 'warehouses', ids: made.warehouses },
    ])
    await endPool()
  })

  it('is the copy on the order after the row was edited, and after it was deleted', async () => {
    const row = await address(OLD)
    const id = await order({ shipping_address_id: row, shipping_address_snapshot: OLD })
    await edit(row)
    expect(await read(id)).toEqual({ json: OLD, columns: OLD })
    await remove(row)
    expect(await read(id)).toEqual({ json: OLD, columns: OLD })
  })

  it('is the row for an order without a copy, an empty copy counting as none', async () => {
    const row = await address(OLD)
    for (const copy of [null, {}]) {
      const { json, columns } = await read(await order({ shipping_address_id: row, shipping_address_snapshot: copy }))
      expect(json).toMatchObject({ ...OLD, id: row })
      expect(columns).toEqual(OLD)
    }
  })

  it('is one of the two whole, never a mix', async () => {
    const row = await address({ ...OLD, landmark: 'Behind the mall' })
    const copy = { ...OLD, landmark: null }
    expect((await read(await order({ shipping_address_id: row, shipping_address_snapshot: copy }))).columns).toEqual(copy)
  })

  it("is the town a marketplace gave, a postcode saved as 'pincode' included, and nothing where there is nothing", async () => {
    const town = { city: 'Pune', state: 'Maharashtra', postal_code: '411001', country: 'IN' }
    expect(await read(await order({ shipping_address_snapshot: town }))).toEqual({ json: town, columns: { ...NONE, ...town } })
    expect((await read(await order({ shipping_address_snapshot: { city: 'Pune', pincode: '411002' } }))).columns.postal_code).toBe('411002')
    expect(await read(await order({}))).toEqual({ json: null, columns: NONE })
  })

  it('keeps delivery and billing apart', async () => {
    const id = await order({ shipping_address_snapshot: OLD, billing_address_id: await address(NEW) })
    expect((await read(id)).columns).toEqual(OLD)
    expect((await read(id, 'billing')).columns).toEqual(NEW)
  })

  describe('typed anew by staff', () => {
    const TYPED = { name: 'Asha R. Rao', line1: '14 Old Road', city: 'Kottayam', state: 'Kerala', postalCode: '686001' }
    const WRITTEN = { full_name: 'Asha R. Rao', address_line1: '14 Old Road', address_line2: null, city: 'Kottayam', state: 'Kerala', postal_code: '686001' }
    const write = (id: string) => db.withTransaction(client => writeOrderAddress(client, id, TYPED))
    const row = async (id: string) => (await db.queryOne<Address>(`SELECT * FROM addresses WHERE id = $1`, [id]))!

    it("goes into the order's copy, the billing copy with it while both say the same, and never into a shopper's row", async () => {
      const own = await insert('addresses', { ...OLD, user_id: FIXTURES.customerId })
      const links = { shipping_address_id: own, billing_address_id: own }
      const same = await order({ ...links, shipping_address_snapshot: OLD, billing_address_snapshot: OLD })
      const apart = await order({ ...links, shipping_address_snapshot: OLD, billing_address_snapshot: NEW })
      const without = await order(links)
      for (const id of [same, apart, without]) {
        await write(id)
        expect((await read(id)).columns).toEqual({ ...OLD, ...WRITTEN })
      }
      expect((await read(same, 'billing')).columns).toEqual({ ...OLD, ...WRITTEN })
      expect((await read(apart, 'billing')).columns).toEqual(NEW)
      expect(await row(own)).toMatchObject(OLD)
    })

    it("goes into an offline invoice's own row, which is all it has", async () => {
      const typed = await address(OLD)
      const id = await order({ shipping_address_id: typed, source: 'offline' })
      await write(id)
      expect(await row(typed)).toMatchObject({ ...OLD, ...WRITTEN })
      expect(await db.queryOne(`SELECT shipping_address_snapshot AS copy FROM orders WHERE id = $1`, [id])).toEqual({ copy: null })
    })

    it('takes the phone when one is typed, on the row and on the copy', async () => {
      const typed = await address(OLD)
      const offline = await order({ shipping_address_id: typed, billing_address_id: typed, source: 'offline' })
      const copied = await order({ shipping_address_snapshot: OLD, billing_address_snapshot: OLD })
      for (const id of [offline, copied]) {
        await db.withTransaction(client => writeOrderAddress(client, id, { ...TYPED, phone: '9000000099' }))
        expect((await read(id)).columns).toEqual({ ...OLD, ...WRITTEN, phone: '9000000099' })
        expect((await read(id, 'billing')).columns).toEqual({ ...OLD, ...WRITTEN, phone: '9000000099' })
      }
    })

    describe('the buyer apart from the consignee', () => {
      const BUYER = { name: 'Asha Traders', phone: '9000000002', line1: '4 Mount Road', city: 'Chennai', state: 'Tamil Nadu', postalCode: '600002' }
      const BILLED = { full_name: 'Asha Traders', phone: '9000000002', address_line1: '4 Mount Road', address_line2: null, city: 'Chennai', state: 'Tamil Nadu', postal_code: '600002' }
      const bill = (id: string, b: typeof BUYER | null) => db.withTransaction(client => writeOrderBilling(client, id, b))
      const links = async (id: string) =>
        (await db.queryOne<{ ship: string; bill: string | null }>(`SELECT shipping_address_id AS ship, billing_address_id AS bill FROM orders WHERE id = $1`, [id]))!

      it('gets a row of its own on an offline invoice, written again in place, and goes with it when there is none', async () => {
        const typed = await address(OLD)
        const id = await order({ shipping_address_id: typed, billing_address_id: typed, source: 'offline' })
        await bill(id, BUYER)
        const first = await links(id)
        expect(first.ship).toBe(typed)
        expect(first.bill).not.toBe(typed)
        made.addresses.push(first.bill!)
        expect(await row(first.bill!)).toMatchObject({ ...BILLED, user_id: null, address_type: 'billing', country: 'India', country_code: 'IN' })
        expect((await read(id)).columns).toEqual(OLD)
        expect((await read(id, 'billing')).columns).toEqual({ ...OLD, ...BILLED, address_line2: null, landmark: null })

        await bill(id, { ...BUYER, line1: '5 Mount Road', phone: undefined as any })
        expect(await links(id)).toEqual(first)
        expect(await row(first.bill!)).toMatchObject({ ...BILLED, address_line1: '5 Mount Road' })

        await bill(id, null)
        expect(await links(id)).toEqual({ ship: typed, bill: typed })
        expect(await db.queryOne(`SELECT 1 FROM addresses WHERE id = $1`, [first.bill])).toBeFalsy()
        expect(await row(typed)).toMatchObject(OLD)
      })

      it('is made for a converted quotation, which had no billing link', async () => {
        const typed = await address(OLD)
        const id = await order({ shipping_address_id: typed, source: 'offline' })
        await bill(id, BUYER)
        const { bill: own } = await links(id)
        made.addresses.push(own!)
        expect(await row(own!)).toMatchObject(BILLED)
        await bill(id, null)
        expect(await links(id)).toEqual({ ship: typed, bill: typed })
      })

      it("goes into the billing copy where the order keeps copies, never into a shopper's row", async () => {
        const own = await insert('addresses', { ...OLD, user_id: FIXTURES.customerId })
        const copied = await order({ shipping_address_snapshot: OLD, billing_address_snapshot: OLD })
        const shoppers = await order({ shipping_address_id: own, billing_address_id: own })
        for (const id of [copied, shoppers]) {
          await bill(id, BUYER)
          expect((await read(id)).columns).toEqual(OLD)
          expect((await read(id, 'billing')).columns).toEqual({ ...NONE, ...BILLED, country: 'India', country_code: 'IN' })
          await bill(id, { ...BUYER, city: 'Madurai' })
          expect((await read(id, 'billing')).columns).toEqual({ ...NONE, ...BILLED, city: 'Madurai', country: 'India', country_code: 'IN' })
          await bill(id, null)
          expect((await read(id, 'billing')).columns).toEqual(OLD)
        }
        expect(await row(own)).toMatchObject(OLD)
        expect(await links(shoppers)).toEqual({ ship: own, bill: own })
      })
    })
  })

  it.each(CHANGES)('shows in the lists and on the papers of the order after the row was %s', async (what, change) => {
    const { getOrder, getFilteredOrders } = await import('@/lib/queries/orders')
    const { eligibleOrders } = await import('@/lib/warehouses/pickups')
    const { packQueue } = await import('@/lib/packing/queue')
    const { loadGstInvoices } = await import('@/lib/gst/returns')

    const code = `ADR-${tag}-${what}`
    const { id, warehouse } = await placed(code, change, { invoice_number: code, invoice_date: '2026-01-15T06:00:00Z' })

    const full = await getOrder(id)
    expect([full.shipping_address, full.billing_address]).toEqual([OLD, OLD])
    const found = async (postcode: string | null) => (await getFilteredOrders({ pincode: postcode!, limit: 100 })).orders.some((o: { id: string }) => o.id === id)
    expect([await found(OLD.postal_code), await found(NEW.postal_code)]).toEqual([true, false])
    expect(await eligibleOrders(warehouse, [id])).toMatchObject([{ id, city: OLD.city, state: OLD.state, postal_code: OLD.postal_code }])
    expect((await packQueue(warehouse)).find(q => q.id === id)?.city).toBe(OLD.city)
    expect((await loadGstInvoices('2026-01-15', '2026-01-15')).find(i => i.invoice_number === code)?.buyer_state).toBe(OLD.state)
  })

  // SQL put together at run time, which infra/scripts/check-sql.mjs can't follow.
  it.each(CHANGES)('shows on the packing slip, in the pickup lists and in the reports after the row was %s', async (what, change) => {
    const { buildOrderDocuments } = await import('@/lib/documents/order-documents')
    const { loadPickupLists } = await import('@/lib/shipping/delhivery-pickups')
    const { OPERATIONS_TOOLS } = await import('@/lib/admin-agent/tools/operations')
    const { runWidgetQuery } = await import('@/lib/dashboards/run')
    const { crmWindow, geographySql } = await import('@/lib/shared/crm-insights-sql')

    // The total puts its town among the ten the customer report shows.
    const { id, warehouse } = await placed(`ADP-${tag}-${what}`, change, { user_id: FIXTURES.customerId, total_amount: 5_000_000 })

    await buildOrderDocuments({ orderIds: [id], docs: ['packing_slip'], labelSize: '4x6', admin: {} as any })
    expect(printed).toHaveBeenLastCalledWith(expect.objectContaining({ id, shipping_address: OLD }))

    const town = expect.objectContaining({ id, city: OLD.city, state: OLD.state })
    expect((await loadPickupLists()).orders).toContainEqual(town)
    const pickups = OPERATIONS_TOOLS.find(t => t.name === 'list_pending_pickups')!
    expect(await pickups.handler({ daysBack: 1, limit: 100 })).toMatchObject({ orders: expect.arrayContaining([town]) })

    const widget = { series: [{ measure: 'orders.placed' }], dim: 'city', filters: [{ dim: 'warehouse', op: 'is', values: [warehouse] }] }
    expect((await runWidgetQuery(widget, { role: 'manager', scopes: ['orders:read'] })).labels).toEqual([OLD.city])
    const towns = (await db.queryMany<{ name: string }>(geographySql(crmWindow('30d'), 'all', 'city'))).map(r => r.name)
    expect([towns.includes(OLD.city!), towns.includes(NEW.city!)]).toEqual([true, false])
  })
})
