// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): switching a category or brand off takes its products off sale, switching it
// on brings back those it took off and no others (lib/catalog/on-sale-switch.ts, products.off_with).
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }))

const MIGRATION = fs.readFileSync(path.resolve(__dirname, '../../database/migrations/2026-12-26_products_off_with.sql'), 'utf8')

const id = () => crypto.randomUUID()
const tools = id() // the category
const drills = id() // its sub-category
const saws = id() // another one, off before
const acme = id() // the brand
const sheds = id() // a category of its own
const categories = [drills, saws, tools, sheds]

describe.skipIf(!API_DB_ENABLED)('switching a category or brand off and on (real DB)', () => {
  let db: typeof import('@/lib/shared/db')
  let sid = ''
  let routes: Record<'category' | 'brand', { PATCH: any; PUBLISH: any }>
  let start: Record<'category' | 'brand', (entityId: string) => Promise<string>>

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    const { createDraft } = await import('@/lib/admin/draft-branches')
    const { categoryDrafts } = await import('@/lib/catalog/category-draft')
    const { brandDrafts } = await import('@/lib/catalog/brand-draft')
    routes = {
      category: {
        PATCH: (await import('@admin/app/api/(admin)/admin/categories/[id]/route')).PATCH,
        PUBLISH: (await import('@admin/app/api/(admin)/admin/categories/[id]/publish/route')).POST,
      },
      brand: {
        PATCH: (await import('@admin/app/api/(admin)/admin/brands/[id]/route')).PATCH,
        PUBLISH: (await import('@admin/app/api/(admin)/admin/brands/[id]/publish/route')).POST,
      },
    }
    start = {
      category: c => createDraft(categoryDrafts, { adminId: FIXTURES.adminId }, c),
      brand: b => createDraft(brandDrafts, { adminId: FIXTURES.adminId }, b),
    }
    // No AI scope, so nothing is asked of the gateway.
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['categories:write', 'brands:write'], 'manager'))
  })

  async function clear() {
    await db.query(`DELETE FROM products WHERE category_id = ANY($1::uuid[]) OR brand_id = $2`, [categories, acme])
    for (const [table, key] of [['category_drafts', 'category_id'], ['brand_drafts', 'brand_id']])
      await db.query(`DELETE FROM ${table} WHERE ${key} = ANY($1::uuid[])`, [[...categories, acme]])
    await db.query(`DELETE FROM entity_revisions WHERE resource_id = ANY($1::uuid[])`, [[...categories, acme]])
    for (const c of categories) await db.query(`DELETE FROM categories WHERE id = $1`, [c])
    await db.query(`DELETE FROM brands WHERE id = $1`, [acme])
  }
  beforeEach(async () => {
    await clear()
    const tag = tools.slice(0, 8)
    await db.query(
      `INSERT INTO categories (id, name, slug, parent_category_id, is_active)
       VALUES ($1, 'Tools', 'tools-' || $5, NULL, true), ($2, 'Drills', 'drills-' || $5, $1, true),
              ($3, 'Saws', 'saws-' || $5, $1, false), ($4, 'Sheds', 'sheds-' || $5, NULL, true)`,
      [tools, drills, saws, sheds, tag]
    )
    await db.query(`INSERT INTO brands (id, name, slug, is_active) VALUES ($1, 'Acme', 'acme-' || $2, true)`, [acme, tag])
    const row = (sku: string, category: string | null, brand: string | null, onSale: boolean, neverPublished = false) =>
      db.query(
        `INSERT INTO products (sku, name, slug, base_price, category_id, brand_id, is_active, is_draft)
         VALUES ($1::text, $1::text, lower($1::text), 10, $2, $3, $4, $5)`,
        [`${sku}-${tag}`, category, brand, onSale, neverPublished]
      )
    await row('HAMMER', tools, null, true)
    await row('PLIERS', tools, null, false) // taken off sale by the merchant
    await row('DRILL', drills, null, true)
    await row('SAW', saws, null, false)
    await row('LEVEL', tools, acme, true)
    await row('SHED', sheds, acme, true)
    await row('NEW', tools, acme, false, true) // never published
  })
  afterAll(async () => {
    await clear().catch(() => {})
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type='admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  const onSale = async () =>
    (await db.query<{ sku: string }>(
      `SELECT split_part(sku, '-', 1) AS sku FROM products WHERE (category_id = ANY($1::uuid[]) OR brand_id = $2) AND is_active ORDER BY sku`,
      [categories, acme]
    )).rows.map(r => r.sku).join(' ')
  const isOn = async (c: string) => (await db.queryOne<{ is_active: boolean }>(`SELECT is_active FROM categories WHERE id = $1`, [c]))!.is_active
  const byHand = (sku: string, on: boolean) => db.query(`UPDATE products SET is_active = $2 WHERE sku LIKE $1 || '-%'`, [sku, on])

  type Way = (kind: 'category' | 'brand', entityId: string, on: boolean) => Promise<void>
  const inTheList: Way = async (kind, entityId, on) => {
    const res = await routes[kind].PATCH(
      await apiRequest('PATCH', `http://localhost/api/admin/x/${entityId}`, { sid, body: { is_active: on } }),
      { params: Promise.resolve({ id: entityId }) }
    )
    expect(res.status).toBe(200)
  }
  const withADraft: Way = async (kind, entityId, on) => {
    const draft = await start[kind](entityId)
    await db.query(`UPDATE ${kind}_drafts SET fields = fields || jsonb_build_object('is_active', $2::boolean) WHERE id = $1`, [draft, on])
    const res = await routes[kind].PUBLISH(
      await apiRequest('POST', `http://localhost/api/admin/x/${entityId}/publish?draft=${draft}`, { sid, body: {} }),
      { params: Promise.resolve({ id: entityId }) }
    )
    expect(res.status).toBe(200)
  }

  describe.each([['in the list', inTheList], ['with a published draft', withADraft]] as [string, Way][])('%s', (_way, flip) => {
    it('a category brings back what it took off sale: not what the merchant had, nor what was never published', async () => {
      await flip('category', tools, false)
      expect(await onSale()).toBe('SHED')
      expect(await isOn(drills)).toBe(false)
      await flip('category', tools, true)
      expect(await onSale()).toBe('DRILL HAMMER LEVEL SHED')
      // The sub-category goes and comes with it; one that was off before stays off.
      expect(await isOn(drills)).toBe(true)
      expect(await isOn(saws)).toBe(false)
    })

    it('a brand does the same', async () => {
      await byHand('SHED', false)
      await flip('brand', acme, false)
      expect(await onSale()).toBe('DRILL HAMMER')
      await flip('brand', acme, true)
      expect(await onSale()).toBe('DRILL HAMMER LEVEL')
    })
  })

  it('the list of brands opens, with what each one has on sale', async () => {
    const { default: BrandsPage } = await import('@admin/app/(admin)/admin/brands/page')
    const within = (node: any): any[] => (Array.isArray(node) ? node.flatMap(within) : node?.props ? [node, ...within(node.props.children)] : [])
    const part = (node: any, name: string) => within(node).find(n => n.type?.name === name)
    const section = part(await BrandsPage({ searchParams: Promise.resolve({ tab: 'list', search: 'acme' }) }), 'BrandsListSection')
    const list = part(section.type(section.props), 'BrandsListContent')
    const { brands } = (await list.type(list.props)).props
    expect(brands.find((b: { id: string }) => b.id === acme)).toMatchObject({ name: 'Acme', on_sale: 2 })
  })

  it('the switch changes nothing else about a brand; a new name does not switch it off', async () => {
    const brand = () => db.queryOne(`SELECT name, slug, description, website, logo_url, is_active, return_allowed, return_window_days FROM brands WHERE id = $1`, [acme])
    await db.query(`UPDATE brands SET logo_url = 'https://cdn.test/acme.png', website = 'https://acme.test', return_window_days = 14 WHERE id = $1`, [acme])
    const before = await brand()
    await inTheList('brand', acme, false)
    expect(await brand()).toEqual({ ...before, is_active: false })
    await inTheList('brand', acme, true)
    expect(await brand()).toEqual(before)

    const res = await routes.brand.PATCH(
      await apiRequest('PATCH', `http://localhost/api/admin/brands/${acme}`, { sid, body: { name: 'Acme Tools', slug: before!.slug } }),
      { params: Promise.resolve({ id: acme }) }
    )
    expect(res.status).toBe(200)
    expect(await brand()).toEqual({ ...before, name: 'Acme Tools' })
    expect(await onSale()).toBe('DRILL HAMMER LEVEL SHED')
  })

  it('a product of an off category and an off brand comes back with the second of them, in any order', async () => {
    for (const [first, second] of [['category', 'brand'], ['brand', 'category']] as const) {
      const of = { category: tools, brand: acme }
      for (const [back, last] of [[first, second], [second, first]] as const) {
        await inTheList(first, of[first], false)
        await inTheList(second, of[second], false)
        await inTheList(back, of[back], true)
        expect(await onSale()).not.toContain('LEVEL')
        await inTheList(last, of[last], true)
        expect(await onSale()).toBe('DRILL HAMMER LEVEL SHED')
      }
    }
  })

  it('a sub-category can be switched on while its category is off, and its products of an off brand wait for that', async () => {
    await db.query(`UPDATE products SET brand_id = $1 WHERE category_id = $2`, [acme, drills])
    await inTheList('brand', acme, false)
    await inTheList('category', tools, false)
    await inTheList('category', drills, true)
    expect(await onSale()).toBe('')
    await inTheList('brand', acme, true)
    expect(await onSale()).toBe('DRILL SHED')
    await inTheList('category', tools, true)
    expect(await onSale()).toBe('DRILL HAMMER LEVEL SHED')
  })

  it('a product switched by hand in between is the merchant’s again; saved unchanged it is not', async () => {
    await inTheList('category', tools, false)
    await byHand('HAMMER', true)
    await byHand('HAMMER', false)
    await byHand('LEVEL', false)
    await inTheList('category', tools, true)
    expect(await onSale()).toBe('DRILL LEVEL SHED')
  })

  it('a product set inactive in the bulk changes while its category is off stays off', async () => {
    await inTheList('category', tools, false)
    const { POST } = await import('@admin/app/api/(admin)/admin/controls/route')
    const { sid: owner } = await makeAdminSession(await import('@/lib/auth/auth-sessions'), FIXTURES.adminId, ['*'], 'administrator')
    const hammer = await db.queryOne<{ id: string }>(`SELECT id FROM products WHERE sku LIKE 'HAMMER-%' AND category_id = ANY($1::uuid[])`, [categories])
    const res = await POST(await apiRequest('POST', 'http://localhost/api/admin/controls', { sid: owner, body: { operation: 'set_active', value: 'false', product_ids: [hammer!.id] } }))
    expect(res.status).toBe(200)
    await inTheList('category', tools, true)
    expect(await onSale()).toBe('DRILL LEVEL SHED')
  })

  it('the change log says the product was switched, not with what', async () => {
    const { getChangeLog } = await import('@/lib/admin/change-log')
    const drill = await db.queryOne<{ id: string }>(`SELECT id FROM products WHERE sku LIKE 'DRILL-%' AND category_id = ANY($1::uuid[])`, [categories])
    await inTheList('category', tools, false)
    const { items } = await getChangeLog('product', drill!.id)
    expect(items.flatMap(i => i.parts).filter(x => x.action === 'update').map(x => x.changes.map(c => c.field))).toEqual([['is_active']])
  })

  it('the migration can run twice; what was off with its category or brand comes back with it', async () => {
    // As the switches left things before: every product off, the sub-category still on.
    await byHand('HAMMER', false)
    await byHand('DRILL', false)
    await byHand('SHED', false)
    await db.query(`UPDATE categories SET is_active = false WHERE id = $1`, [tools])
    await db.query(`UPDATE brands SET is_active = false WHERE id = $1`, [acme])
    await db.query(MIGRATION)
    await db.query(MIGRATION)
    const { rows } = await db.query<{ sku: string; off_with: string | null }>(
      `SELECT split_part(sku, '-', 1) AS sku, off_with FROM products WHERE category_id = ANY($1::uuid[]) ORDER BY sku`,
      [categories]
    )
    expect(Object.fromEntries(rows.map(r => [r.sku, r.off_with]))).toEqual({
      DRILL: tools, HAMMER: tools, LEVEL: null, NEW: null, PLIERS: tools, SAW: saws, SHED: acme,
    })
    await inTheList('category', tools, true)
    expect(await onSale()).toBe('DRILL HAMMER LEVEL PLIERS SAW')
    expect(await isOn(saws)).toBe(true)
    await inTheList('brand', acme, true)
    expect(await onSale()).toBe('DRILL HAMMER LEVEL PLIERS SAW SHED')
  })
})
