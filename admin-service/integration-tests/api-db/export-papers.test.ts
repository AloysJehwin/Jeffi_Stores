// @vitest-environment node
//
// DB-backed (jeffi_test): a shipping bill typed on an order abroad stands in table 6A of GSTR-1, and the paper is drawn anew.
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

describe.skipIf(!API_DB_ENABLED)('the shipping bill of an order abroad (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let route: typeof import('@admin/app/api/(admin)/admin/orders/[id]/route')
  let sid = ''
  let id = ''
  const no = `EXP-${uniqueSuffix()}`

  const save = async (body: object) => {
    const req = await apiRequest('PATCH', `http://localhost/api/admin/orders/${id}`, { sid, body })
    return (await route.PATCH(req, { params: Promise.resolve({ id }) })).status
  }
  const inReturn = async () => {
    const { table6a } = await (await import('@/lib/gst/returns')).getGstr1('2031-05-01', '2031-05-31')
    return table6a.filter(r => r.invoiceNumber === no).map(r => [r.exportType, r.portCode, r.shippingBillNo, r.shippingBillDate, r.invoiceValue])
  }

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    route = await import('@admin/app/api/(admin)/admin/orders/[id]/route')
    ;({ sid } = await makeAdminSession(await import('@/lib/auth/auth-sessions'), FIXTURES.adminId, ['orders:read', 'orders:write'], 'manager'))
    const row = await db.queryOne<{ id: string }>(
      `INSERT INTO orders (order_number, invoice_number, invoice_date, status, payment_status, source, subtotal, total_amount, taxable_amount, export_type, created_at)
       VALUES ($1, $1, '2031-05-10T06:00:00Z', 'shipped', 'paid', 'amazon', 3359, 3359, 3359, 'lut', '2031-05-10T06:00:00Z') RETURNING id`,
      [no]
    )
    id = row!.id
    await db.query(
      `INSERT INTO order_items (order_id, product_name, quantity, unit_price, total_price, gst_rate, taxable_amount) VALUES ($1, 'Lathe', 1, 3359, 3359, 0, 3359)`,
      [id]
    )
    await db.query(`INSERT INTO invoices (order_id, invoice_number, pdf_url) VALUES ($1, $2, 'https://example.test/old.pdf')`, [id, no])
  })

  afterAll(async () => {
    for (const table of ['invoices', 'order_items']) await db.query(`DELETE FROM ${table} WHERE order_id = $1`, [id])
    await db.query(`DELETE FROM orders WHERE id = $1`, [id])
    await endPool()
  })

  it('keeps number, day and port, and lets each be cleared', async () => {
    expect(await inReturn()).toEqual([['WOPAY', null, null, null, 3359]])
    expect(await save({ export_shipping_bill_no: ' 1234567 ', export_shipping_bill_date: '2031-05-12', export_port_code: 'inmaa4' })).toBe(200)
    expect(await inReturn()).toEqual([['WOPAY', 'INMAA4', '1234567', '2031-05-12', 3359]])
    expect(await db.queryOne(`SELECT pdf_url FROM invoices WHERE order_id = $1`, [id])).toEqual({ pdf_url: null })
    const { getOrder } = await import('@/lib/queries')
    expect((await getOrder(id)).export_shipping_bill_date).toBe('2031-05-12')
    expect(await save({ export_port_code: 'INMA' })).toBe(400)
    expect(await save({ export_shipping_bill_date: '12.05.2031' })).toBe(400)
    expect(await save({ export_port_code: '' })).toBe(200)
    expect(await inReturn()).toEqual([['WOPAY', null, '1234567', '2031-05-12', 3359]])
  })
})
