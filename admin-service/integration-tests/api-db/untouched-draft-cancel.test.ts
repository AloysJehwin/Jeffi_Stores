// @vitest-environment node
//
// DB-backed API test (jeffi_test tier): "Edit" makes a draft as the editor opens (lib/admin/untouched-draft.ts).
// Cancelled it leaves none; a draft that was changed before, or has a name, goes back to how it was.
import crypto from 'crypto'
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { API_DB_ENABLED, requireTestDb, FIXTURES } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { makeAdminSession, apiRequest, endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

vi.mock('next/navigation', () => ({ redirect: () => {} }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }))
vi.mock('@/lib/auth/action-scope', () => ({ requireActionScope: async () => {} }))

type Start = (entityId: string, title?: string) => Promise<string>
interface Kind {
  table: string
  /** The live row, with $1 id, $2 name, $3 slug; none = one that is there already. */
  live?: { table: string; insert: string }
  entity?: string
  /** A column the editor saves into and a change to it. */
  column: string
  change: unknown
}

const row = (table: string, cols: string, values: string) => ({ table, insert: `INSERT INTO ${table} (id, ${cols}) VALUES ($1::uuid, ${values})` })
const KINDS: Record<string, Kind> = {
  category: { table: 'category_drafts', live: row('categories', 'name, slug', '$2, $3'), column: 'fields', change: { name: 'Changed' } },
  brand: { table: 'brand_drafts', live: row('brands', 'name, slug', '$2, $3'), column: 'fields', change: { name: 'Changed' } },
  coupon: {
    table: 'coupon_drafts',
    live: row('coupons', 'description, code, discount_type, discount_value, valid_from', `$2, $3, 'percentage', 12.50, now()`),
    column: 'fields',
    change: { code: 'CHANGED' },
  },
  review_form: {
    table: 'review_form_drafts',
    live: row('review_forms', 'title, slug, google_review_url', `$2, $3, 'https://example.com/review'`),
    column: 'fields',
    change: { title: 'Changed' },
  },
  supplier: { table: 'supplier_drafts', live: row('suppliers', 'name, notes', '$2, $3'), column: 'fields', change: { name: 'Changed' } },
  offer: { table: 'offer_drafts', live: row('product_offers', 'title, slug, starts_at', '$2, $3, now()'), column: 'fields', change: { title: 'Changed' } },
  product: { table: 'product_drafts', entity: FIXTURES.product1, column: 'fields', change: { name: 'Changed' } },
  homepage: {
    table: 'homepage_draft_branches',
    live: row('homepage_sections', 'type, is_active, config', `'about', false, jsonb_build_object('title', $2::text, 'link', $3::text)`),
    column: 'sections',
    change: [{ id: crypto.randomUUID(), type: 'about' }],
  },
}
const names = Object.keys(KINDS)

describe.skipIf(!API_DB_ENABLED)('cancelling an editor that made its draft as it opened (real DB)', () => {
  let OPEN: (req: any) => Promise<Response>
  let CLOSE: (req: any, ctx: any) => Promise<Response>
  let db: typeof import('@/lib/shared/db')
  let start: Record<string, Start>
  let sid = ''
  const made: { type: string; id: string }[] = []
  const live: { table: string; id: string }[] = []

  beforeAll(async () => {
    requireTestDb()
    db = await import('@/lib/shared/db')
    const auth = await import('@/lib/auth/auth-sessions')
    OPEN = (await import('@admin/app/api/(admin)/admin/editor-sessions/route')).POST as any
    CLOSE = (await import('@admin/app/api/(admin)/admin/editor-sessions/[id]/close/route')).POST as any
    ;({ sid } = await makeAdminSession(auth, FIXTURES.adminId, ['*'], 'administrator'))

    const actor = { adminId: FIXTURES.adminId }
    const { createDraft } = await import('@/lib/admin/draft-branches')
    const { categoryDrafts } = await import('@/lib/catalog/category-draft')
    const { brandDrafts } = await import('@/lib/catalog/brand-draft')
    const { couponDrafts } = await import('@/lib/catalog/coupon-draft')
    const { reviewFormDrafts } = await import('@/lib/catalog/review-form-draft')
    const { supplierDrafts } = await import('@/lib/admin/supplier-drafts')
    const { offerDrafts } = await import('@/lib/admin/offer-drafts')
    const { startProductDraft } = await import('@/lib/catalog/product-draft-id')
    const { createHomepageDraft } = await import('@/lib/catalog/homepage-draft')
    const branch = (adapter: any): Start => (entityId, title) => createDraft(adapter, actor, entityId, { title })
    start = {
      category: branch(categoryDrafts),
      brand: branch(brandDrafts),
      coupon: branch(couponDrafts),
      review_form: branch(reviewFormDrafts),
      supplier: branch(supplierDrafts),
      offer: branch(offerDrafts),
      product: async (entityId, title) => (await startProductDraft(actor, entityId, { fresh: true, title })).draftId,
      homepage: (_entityId, title) => createHomepageDraft(actor, title),
    }
  })
  afterAll(async () => {
    for (const { type, id } of made) {
      await db.query(`DELETE FROM editor_sessions WHERE resource_type = $1 AND resource_id = $2`, [type, id])
      await db.query(`DELETE FROM draft_locks WHERE resource_type = $1 AND resource_id = $2`, [type, id])
      if (KINDS[type]) await db.query(`DELETE FROM ${KINDS[type].table} WHERE id = $1`, [id])
    }
    for (const { table, id } of live) await db.query(`DELETE FROM ${table} WHERE id = $1`, [id])
    await db.query(`DELETE FROM auth_sessions WHERE principal_id = $1 AND principal_type='admin'`, [FIXTURES.adminId]).catch(() => {})
    await endPool()
  })

  /** A new draft of a live entity, as "Edit" makes it. */
  async function edit(type: string, title?: string) {
    const kind = KINDS[type]
    let entityId = kind.entity ?? ''
    if (kind.live) {
      entityId = crypto.randomUUID()
      await db.query(kind.live.insert, [entityId, `Test ${type} ${entityId}`, `test-${entityId}`])
      live.push({ table: kind.live.table, id: entityId })
    }
    const id = await start[type](entityId, title)
    made.push({ type, id })
    return id
  }
  const content = (type: string, id: string) =>
    db.queryOne<{ c: unknown }>(`SELECT ${KINDS[type].column} AS c FROM ${KINDS[type].table} WHERE id = $1`, [id]).then(r => r?.c ?? null)
  const save = (type: string, id: string, change: unknown) =>
    db.query(`UPDATE ${KINDS[type].table} SET ${KINDS[type].column} = ${KINDS[type].column} || $2::jsonb WHERE id = $1`, [id, JSON.stringify(change)])

  /** Opens the editor's session, lets `autosave` write, presses Cancel. */
  async function cancelled(type: string, id: string, autosave: () => Promise<unknown>) {
    const open = await OPEN(await apiRequest('POST', 'http://localhost/api/admin/editor-sessions', { sid, body: { resource_type: type, resource_id: id } }) as any)
    expect(open.status).toBe(200)
    const { session_id } = await open.json()
    await autosave()
    const close = await CLOSE(
      await apiRequest('POST', `http://localhost/api/admin/editor-sessions/${session_id}/close`, { sid, body: { action: 'cancel' } }) as any,
      { params: Promise.resolve({ id: session_id }) }
    )
    expect(close.status).toBe(200)
  }
  /** Whether the Drafts list still shows the draft as one somebody works on. */
  const held = async (type: string, id: string) =>
    !!(await db.queryOne(`SELECT 1 FROM draft_locks WHERE resource_type = $1 AND resource_id = $2 AND closed_at IS NULL`, [type, id]))

  it.each(names)('%s: the draft that Edit made goes, and nobody holds it', async type => {
    const id = await edit(type)
    expect(await content(type, id)).not.toBeNull()
    await cancelled(type, id, () => save(type, id, KINDS[type].change))
    expect(await content(type, id)).toBeNull()
    expect(await held(type, id)).toBe(false)
  })

  it.each(names)('%s: a draft changed before goes back to that change', async type => {
    const id = await edit(type)
    await save(type, id, KINDS[type].change)
    const before = await content(type, id)
    await cancelled(type, id, () => save(type, id, Array.isArray(before) ? [{ id: crypto.randomUUID(), type: 'text' }] : { note: 'later' }))
    expect(await content(type, id)).toEqual(before)
    expect(await held(type, id)).toBe(true)
  })

  it.each(names)('%s: a draft with a name stays', async type => {
    const id = await edit(type, 'Diwali')
    const before = await content(type, id)
    await cancelled(type, id, () => save(type, id, KINDS[type].change))
    expect(await content(type, id)).toEqual(before)
  })

  describe('a campaign, which has one draft', () => {
    const kind = `test_${crypto.randomBytes(4).toString('hex')}`
    let id = ''
    const fields = () => db.queryOne<{ fields: any }>(`SELECT fields FROM campaign_drafts WHERE kind = $1`, [kind]).then(r => r?.fields)
    const change = (f: unknown) => () => db.query(`UPDATE campaign_drafts SET fields = fields || $2::jsonb WHERE kind = $1`, [kind, JSON.stringify(f)])

    beforeAll(async () => {
      const { startCampaignDraft } = await import('@admin/app/(admin)/admin/campaigns/[kind]/view/actions')
      await db.query(
        `INSERT INTO campaigns (kind, name, subject_template, body_template, discount_percent) VALUES ($1, 'Test', 'Hello', '<p>Hello</p>', 12.50)`,
        [kind]
      )
      await startCampaignDraft(kind, new FormData())
      id = (await db.queryOne<{ campaign_id: string }>(`SELECT campaign_id FROM campaign_drafts WHERE kind = $1`, [kind]))!.campaign_id
      made.push({ type: 'campaign', id })
    })
    afterAll(async () => {
      await db.query(`DELETE FROM campaign_drafts WHERE kind = $1`, [kind])
      await db.query(`DELETE FROM campaigns WHERE kind = $1`, [kind])
    })

    it('changed before it goes back to that change, untouched it is none', async () => {
      const copy = await fields()
      expect(copy).toMatchObject({ subject_template: 'Hello' })
      await change({ subject_template: 'Good morning' })()
      await cancelled('campaign', id, change({ subject_template: 'Good evening' }))
      expect(await fields()).toEqual({ ...copy, subject_template: 'Good morning' })

      await change({ subject_template: 'Hello' })()
      await cancelled('campaign', id, change({ subject_template: 'Good evening' }))
      expect(await fields()).toEqual({})
      expect(await held('campaign', id)).toBe(false)
    })
  })
})
