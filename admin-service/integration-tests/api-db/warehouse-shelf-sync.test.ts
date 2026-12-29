// @vitest-environment node
//
// DB-backed (jeffi_test): a warehouse and its open shelf stay one synced set through both sections' routes, and
// 2026-12-15_warehouse_shelf_sync.sql folds the duplicate pair. Migration cases run in a rolled-back transaction.
import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES, uniqueSuffix } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

// No delivery provider and no routing pass from a test run.
vi.mock('@/lib/warehouses/provider-sync', () => ({
  syncWarehouseToProviders: vi.fn(async () => []),
  deactivateWarehouseAtProviders: vi.fn(async () => {}),
  setDefaultAtProviders: vi.fn(async () => ({ ok: true })),
}))
vi.mock('@/lib/warehouses/routing', () => ({ recomputeOpenOrders: vi.fn(async () => 0) }))

const MIGRATION = fs.readFileSync(
  path.resolve(__dirname, '../../database/migrations/2026-12-15_warehouse_shelf_sync.sql'),
  'utf8'
)
const OPEN = `aisle_code = 'OPEN' AND rack_code = 'SHELF' AND shelf_code = '01' AND bin_code IS NULL`

describe.skipIf(!API_DB_ENABLED)('warehouses ⇄ shelf locations (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let wh: typeof import('@admin/app/api/(admin)/admin/warehouses/route')
  let whId: typeof import('@admin/app/api/(admin)/admin/warehouses/[id]/route')
  let shelving: typeof import('@admin/app/api/(admin)/admin/shelving/warehouses/route')
  let shelvingId: typeof import('@admin/app/api/(admin)/admin/shelving/warehouses/[id]/route')
  let sid = ''
  const tag = uniqueSuffix().slice(0, 6).toUpperCase()
  const baseId = '00000000-0000-4000-d000-' + uniqueSuffix().padEnd(12, '0').slice(0, 12)
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
  const url = (p: string) => `http://localhost/api/admin/${p}`
  const shelves = (id: string) =>
    db.queryMany<{ display_code: string; is_active: boolean; open: boolean }>(
      `SELECT display_code, is_active, (${OPEN}) AS open FROM shelf_locations WHERE warehouse_id = $1 ORDER BY display_code`,
      [id]
    )

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    wh = await import('@admin/app/api/(admin)/admin/warehouses/route')
    whId = await import('@admin/app/api/(admin)/admin/warehouses/[id]/route')
    shelving = await import('@admin/app/api/(admin)/admin/shelving/warehouses/route')
    shelvingId = await import('@admin/app/api/(admin)/admin/shelving/warehouses/[id]/route')
    ;({ sid } = await makeAdminSession(
      auth,
      FIXTURES.adminId,
      ['warehouses:read', 'warehouses:write', 'shelving:read', 'shelving:write'],
      'manager'
    ))
    // An existing default, so the warehouses made here are not the default.
    await db.query(
      `INSERT INTO warehouses (id, name, code, is_default) VALUES ($1, $2, $3, NOT EXISTS (SELECT 1 FROM warehouses WHERE is_default))`,
      [baseId, `Base ${tag}`, `B${tag}`]
    )
  })

  afterAll(async () => {
    await db.query(`DELETE FROM warehouses WHERE code LIKE $1 OR code LIKE $2 OR id = $3`, [`S${tag}%`, `W${tag}%`, baseId]).catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type = 'admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  it('a warehouse made in the Warehouses section gets its open shelf', async () => {
    const res = await wh.POST(await apiRequest('POST', url('warehouses'), { sid, body: { name: 'North', code: `W${tag}` } }))
    expect(res.status).toBe(201)
    const { warehouse } = await res.json()
    expect(await shelves(warehouse.id)).toEqual([{ display_code: `W${tag}-OPEN`, is_active: true, open: true }])
  })

  it('a warehouse made in Shelving is the same warehouse, open shelf included, and a taken code is refused', async () => {
    const res = await shelving.POST(await apiRequest('POST', url('shelving/warehouses'), { sid, body: { name: 'South', code: `S${tag}` } }))
    expect(res.status).toBe(201)
    const { warehouse } = await res.json()
    expect(await shelves(warehouse.id)).toEqual([{ display_code: `S${tag}-OPEN`, is_active: true, open: true }])
    const list = await (await wh.GET(await apiRequest('GET', url('warehouses'), { sid }))).json()
    expect(list.warehouses.find((w: { id: string }) => w.id === warehouse.id)).toMatchObject({ bin_count: 0, code_locked: false })

    const dup = await shelving.POST(await apiRequest('POST', url('shelving/warehouses'), { sid, body: { name: 'Again', code: `S${tag}` } }))
    expect(dup.status).toBe(409)
  })

  it('a code change before any bin recodes the open shelf; after a bin the code is locked', async () => {
    const w = await db.queryOne<{ id: string }>(`SELECT id FROM warehouses WHERE code = $1`, [`W${tag}`])
    const id = w!.id
    const recode = await whId.PATCH(await apiRequest('PATCH', url(`warehouses/${id}`), { sid, body: { code: `W${tag}X` } }), ctx(id))
    expect(recode.status).toBe(200)
    expect((await shelves(id)).map(s => s.display_code)).toEqual([`W${tag}X-OPEN`])

    await db.query(
      `INSERT INTO shelf_locations (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code) VALUES ($1, 'A', '01', 'B', '01', $2)`,
      [id, `W${tag}X-A-01-B-01`]
    )
    const locked = await whId.PATCH(await apiRequest('PATCH', url(`warehouses/${id}`), { sid, body: { name: 'North 2', code: `W${tag}Y` } }), ctx(id))
    expect(locked.status).toBe(409)
    const viaShelving = await shelvingId.PATCH(await apiRequest('PATCH', url(`shelving/warehouses/${id}`), { sid, body: { code: `W${tag}Y` } }), ctx(id))
    expect(viaShelving.status).toBe(409)
    const row = await db.queryOne<{ name: string; code: string }>(`SELECT name, code FROM warehouses WHERE id = $1`, [id])
    expect(row).toEqual({ name: 'North', code: `W${tag}X` })

    // The same code alongside other edits is fine.
    const rename = await whId.PATCH(await apiRequest('PATCH', url(`warehouses/${id}`), { sid, body: { name: 'North 2', code: `W${tag}X` } }), ctx(id))
    expect(rename.status).toBe(200)
  })

  it('deactivating takes the open shelf with it; delete refuses bins, then removes the open shelf too', async () => {
    const { id } = (await db.queryOne<{ id: string }>(`SELECT id FROM warehouses WHERE code = $1`, [`W${tag}X`]))!
    const off = await shelvingId.PATCH(await apiRequest('PATCH', url(`shelving/warehouses/${id}`), { sid, body: { is_active: false } }), ctx(id))
    expect(off.status).toBe(200)
    expect((await shelves(id)).find(s => s.open)?.is_active).toBe(false)
    expect((await shelves(id)).find(s => !s.open)?.is_active).toBe(true)

    expect((await shelvingId.DELETE(await apiRequest('DELETE', url(`shelving/warehouses/${id}`), { sid }), ctx(id))).status).toBe(409)
    await db.query(`DELETE FROM shelf_locations WHERE warehouse_id = $1 AND NOT (${OPEN})`, [id])
    expect((await whId.DELETE(await apiRequest('DELETE', url(`warehouses/${id}`), { sid }), ctx(id))).status).toBe(200)
    expect(await shelves(id)).toEqual([])
  })

  describe('2026-12-15_warehouse_shelf_sync.sql', () => {
    // Runs the migration on a store holding only the given warehouses, inside a transaction rolled back after.
    async function inStore(seed: (c: import('pg').PoolClient) => Promise<void>, check: (c: import('pg').PoolClient) => Promise<void>) {
      const c = await db.getClient()
      try {
        await c.query('BEGIN')
        await c.query(`DELETE FROM warehouses`)
        await seed(c)
        await check(c)
      } finally {
        await c.query('ROLLBACK').catch(() => {})
        c.release()
      }
    }
    const SHELF = '00000000-0000-4000-d100-000000000001'
    const DL = '00000000-0000-4000-d100-000000000002'
    const snapshot = async (c: import('pg').PoolClient) =>
      (
        await c.query(
          `SELECT json_agg(t ORDER BY t::text)::text AS s FROM (
             SELECT row_to_json(w)::text AS t FROM warehouses w
             UNION ALL SELECT row_to_json(s)::text FROM shelf_locations s
             UNION ALL SELECT row_to_json(p)::text FROM warehouse_provider_locations p) x`
        )
      ).rows[0].s

    async function seedPair(c: import('pg').PoolClient) {
      await c.query(`INSERT INTO warehouses (id, name, code) VALUES ($1, 'Raipur Junction', 'RJS1')`, [SHELF])
      await c.query(
        `INSERT INTO shelf_locations (warehouse_id, aisle_code, rack_code, shelf_code, bin_code, display_code)
         VALUES ($1, 'A', '01', 'B', '01', 'RJS1-A-01-B-01')`,
        [SHELF]
      )
      await c.query(
        `INSERT INTO warehouses (id, name, code, address, phone, pincode, city, is_default)
         VALUES ($1, 'Jeffi Stores', 'DL-JEFFISTORES-E39A', 'Station Road', '9999999999', '492001', 'Raipur', true)`,
        [DL]
      )
      await c.query(`INSERT INTO warehouse_provider_locations (warehouse_id, provider, remote_name, status) VALUES ($1, 'delhivery', 'Jeffi Stores', 'synced')`, [DL])
      await c.query(`INSERT INTO product_warehouses (warehouse_id, product_id) VALUES ($1, $2)`, [DL, FIXTURES.product1])
    }

    it('folds the DL ship-from warehouse into the shelving one, which keeps its id and code', async () => {
      await inStore(seedPair, async c => {
        await c.query(MIGRATION)
        const rows = (await c.query(`SELECT id, name, code, address, pincode, phone, is_default FROM warehouses`)).rows
        expect(rows).toEqual([
          { id: SHELF, name: 'Jeffi Stores', code: 'RJS1', address: 'Station Road', pincode: '492001', phone: '9999999999', is_default: true },
        ])
        const provider = (await c.query(`SELECT warehouse_id, remote_name FROM warehouse_provider_locations`)).rows
        expect(provider).toEqual([{ warehouse_id: SHELF, remote_name: 'Jeffi Stores' }])
        expect((await c.query(`SELECT warehouse_id FROM product_warehouses WHERE product_id = $1`, [FIXTURES.product1])).rows).toEqual([
          { warehouse_id: SHELF },
        ])
        const codes = (await c.query(`SELECT display_code FROM shelf_locations ORDER BY display_code`)).rows.map(r => r.display_code)
        expect(codes).toEqual(['RJS1-A-01-B-01', 'RJS1-OPEN'])

        const once = await snapshot(c)
        await c.query(MIGRATION)
        expect(await snapshot(c)).toBe(once)
      })
    })

    it('leaves any other mix alone and only adds the missing open shelves', async () => {
      await inStore(
        async c => {
          await seedPair(c)
          await c.query(`INSERT INTO warehouses (name, code, address, pincode) VALUES ('Bengaluru', 'BLR', 'MG Road', '560001')`)
        },
        async c => {
          await c.query(MIGRATION)
          const codes = (await c.query(`SELECT code FROM warehouses ORDER BY code`)).rows.map(r => r.code)
          expect(codes).toEqual(['BLR', 'DL-JEFFISTORES-E39A', 'RJS1'])
          const open = (await c.query(`SELECT display_code FROM shelf_locations WHERE ${OPEN} ORDER BY display_code`)).rows.map(r => r.display_code)
          expect(open).toEqual(['BLR-OPEN', 'DL-JEFFISTORES-E39A-OPEN', 'RJS1-OPEN'])
        }
      )
    })

    it('leaves a pair alone when both list the same product', async () => {
      await inStore(
        async c => {
          await seedPair(c)
          await c.query(`INSERT INTO product_warehouses (warehouse_id, product_id, stock_quantity) VALUES ($1, $2, 3)`, [SHELF, FIXTURES.product1])
        },
        async c => {
          await c.query(MIGRATION)
          const codes = (await c.query(`SELECT code FROM warehouses ORDER BY code`)).rows.map(r => r.code)
          expect(codes).toEqual(['DL-JEFFISTORES-E39A', 'RJS1'])
          expect((await c.query(`SELECT COUNT(*)::int AS n FROM product_warehouses WHERE product_id = $1`, [FIXTURES.product1])).rows[0].n).toBe(2)
        }
      )
    })
  })
})
