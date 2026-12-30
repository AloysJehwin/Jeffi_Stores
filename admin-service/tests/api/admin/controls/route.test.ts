import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// The route answers at once and leaves the work to a job: these tests check what it refuses and what it queues.
// The operations themselves are in product-ops / taxonomy-ops / image-op tests, the runner in jobs.test.ts.
const h = vi.hoisted(() => ({ region: null as null | Record<string, unknown> }))
vi.mock('@/lib/region/store-region-server', async () => {
  const { INDIA_REGION } = await import('@/lib/region/store-region')
  return { getStoreRegion: async () => h.region ?? INDIA_REGION }
})
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(), queryOne: vi.fn(), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@/lib/shared/after-response', () => ({ afterResponse: vi.fn() }))
vi.mock('@admin/app/api/(admin)/admin/controls/jobs', () => ({
  ControlsBusyError: class ControlsBusyError extends Error {},
  startJob: vi.fn(),
  jobBusy: vi.fn(),
  runTick: vi.fn(),
}))
vi.mock('@admin/app/api/(admin)/admin/controls/image-op', () => ({ readImageForm: vi.fn(), stageImage: vi.fn() }))

import core from '../../../../../infra/shared/i18n/messages/en/admin.core.json'
import { GET, POST } from '@admin/app/api/(admin)/admin/controls/route'
import { ControlsBusyError, jobBusy, runTick, startJob } from '@admin/app/api/(admin)/admin/controls/jobs'
import { readImageForm, stageImage } from '@admin/app/api/(admin)/admin/controls/image-op'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { queryMany, query } from '@/lib/shared/db'
import { afterResponse } from '@/lib/shared/after-response'
import { defaultsForCountry } from '@/lib/region/store-region'

const msg = core.api.controls
const OWNER = { adminId: 'a1', username: 'owner', email: 'owner@shop.test', role: 'super_admin', scopes: ['controls:read', 'controls:write'] }
const P1 = '11111111-1111-4111-8111-111111111111'
const P2 = '22222222-2222-4222-8222-222222222222'
const CAT = '33333333-3333-4333-8333-333333333333'
const CAT2 = '44444444-4444-4444-8444-444444444444'
const BRAND = '55555555-5555-4555-8555-555555555555'
const GERMANY = { country: 'DE', isIndia: false, ...defaultsForCountry('DE') }

beforeEach(() => {
  vi.clearAllMocks()
  h.region = null
  vi.mocked(authenticateAdmin).mockResolvedValue(OWNER as any)
  vi.mocked(queryMany).mockResolvedValue([{ id: P1, name: 'Bolt' }] as any)
  vi.mocked(query).mockResolvedValue({ rows: [] } as any)
  vi.mocked(jobBusy).mockResolvedValue(false)
  vi.mocked(startJob).mockResolvedValue('job-1')
})

function makeGet(params: Record<string, string> = {}) {
  const url = new URL('http://localhost/api/admin/controls')
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  return new NextRequest(url.toString())
}
const makePost = (body: unknown) =>
  new NextRequest('http://localhost/api/admin/controls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
function makeImagePost(fields: Record<string, string> = { operation: 'set_images', product_ids: JSON.stringify([P1]), slot: '1' }) {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) fd.append(k, v)
  fd.append('image_0', new File([new Uint8Array([1, 2, 3])], 'x.jpg', { type: 'image/jpeg' }))
  return new NextRequest('http://localhost/api/admin/controls', { method: 'POST', body: fd })
}
const asRole = (role: string, scopes = OWNER.scopes) => vi.mocked(authenticateAdmin).mockResolvedValue({ ...OWNER, role, scopes } as any)

describe('GET /api/admin/controls', () => {
  it('answers 401 without a session and 403 to anyone but the store owner', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await GET(makeGet())).status).toBe(401)
    asRole('admin')
    const res = await GET(makeGet())
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: msg.jobs.ownerOnly, code: 'owner_only' })
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('lists the products matching the filters', async () => {
    const res = await GET(makeGet())
    expect(await res.json()).toEqual({ products: [{ id: P1, name: 'Bolt' }] })
  })

  it.each([
    [{ is_active: 'false' }, 'p.is_active = false'],
    [{ category_id: CAT }, 'parent_category_id = ANY($1::uuid[])'],
    [{ brand_id: BRAND }, 'p.brand_id = ANY($1::uuid[])'],
    [{ stock: 'out' }, 'p.stock_status = ANY($1::text[])'],
    [{ product_ids: 'p1,p2' }, 'p.id = ANY($1::uuid[])'],
    [{ grade: 'A' }, 'p.is_active = true'],
    [{ condition: 'new' }, 'p.is_active = true'],
    [{ hsn_code: '7318' }, 'p.is_active = true'],
  ])('filters by %o', async (params, fragment) => {
    expect((await GET(makeGet(params))).status).toBe(200)
    expect(vi.mocked(queryMany).mock.calls[0][0]).toContain(fragment)
  })

  it('lists active and inactive products together, never unpublished drafts', async () => {
    await GET(makeGet({ is_active: 'any', brand_id: BRAND, product_ids: '' }))
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('p.is_draft = false')
    expect(sql).not.toMatch(/p\.is_active = (true|false)/)
    expect(params).toEqual([[BRAND]])
  })

  it('takes several categories, brands and stock states at once, and every state ticked is still a filter', async () => {
    await GET(makeGet({ category_id: `${CAT}|${CAT2}`, brand_id: `${BRAND}|${CAT2}`, stock: 'low|out' }))
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('p.stock_status = ANY($1::text[])')
    expect(sql).toContain('(SELECT id FROM categories WHERE id = ANY($2::uuid[]) OR parent_category_id = ANY($2::uuid[]))')
    expect(sql).toContain('p.brand_id = ANY($3::uuid[])')
    expect(params).toEqual([['Low Stock', 'Out of Stock'], [CAT, CAT2], [BRAND, CAT2]])
  })

  it('matches nothing for a choice nobody knows instead of listing everything', async () => {
    await GET(makeGet({ category_id: 'gone', brand_id: 'gone', stock: 'gone' }))
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toMatch(/stock_status = ANY\(\$1[^]*id = ANY\(\$2[^]*brand_id = ANY\(\$3/)
    expect(params).toEqual([[], [], []])
  })

  it('refuses more choices than one filter takes', async () => {
    const res = await GET(makeGet({ brand_id: Array.from({ length: 201 }, (_, i) => BRAND.slice(0, -3) + String(i).padStart(3, '0')).join('|') }))
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'filter_limit' })
    expect(queryMany).not.toHaveBeenCalled()
  })

  it('filters by stock level, several picked values and technical specs, and searches name or SKU', async () => {
    await GET(makeGet({ stock: 'low', search: 'hex bolt' }))
    expect(vi.mocked(queryMany).mock.calls[0][1]![0]).toEqual(['Low Stock'])
    await GET(makeGet({ category_id: CAT, grade: '8.8|10.9', 'spec.thread_type': 'BSW' }))
    const [sql, params] = vi.mocked(queryMany).mock.calls[1]
    expect(sql).toContain('lower(s.val) IN (lower($2), lower($3))')
    expect(params).toEqual([[CAT], '8.8', '10.9', 'grade', 'material grade', 'BSW', 'thread type'])
  })

  it('lists the categories to choose from, with their parent and product count', async () => {
    const res = await GET(makeGet({ target: 'categories', is_active: 'true', search: '50%_off' }))
    expect(await res.json()).toEqual({ rows: [{ id: P1, name: 'Bolt' }] })
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('FROM categories t LEFT JOIN categories p ON p.id = t.parent_category_id')
    expect(sql).toContain('x.category_id = t.id AND NOT x.is_draft')
    expect(sql).toContain('NOT t.is_draft AND t.is_active = $1 AND t.name ILIKE $2')
    expect(params).toEqual([true, '%50\\%\\_off%'])
  })

  it('lists the brands to choose from', async () => {
    await GET(makeGet({ target: 'brands' }))
    const [sql, params] = vi.mocked(queryMany).mock.calls[0]
    expect(sql).toContain('FROM brands t')
    expect(sql).toContain('NULL AS parent_name')
    expect(sql).toContain('x.brand_id = t.id')
    expect(params).toEqual([])
  })
})

describe('POST /api/admin/controls', () => {
  it('lets nobody but the store owner start a change', async () => {
    vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
    expect((await POST(makePost({ operation: 'set_featured', value: 'true', product_ids: [P1] }))).status).toBe(401)
    for (const role of ['admin', 'moderator', 'administrator', 'service_account']) {
      asRole(role)
      const res = await POST(makePost({ operation: 'set_featured', value: 'true', product_ids: [P1] }))
      expect(res.status).toBe(403)
      expect((await res.json()).code).toBe('owner_only')
    }
    asRole('super_admin', ['controls:read'])
    expect((await POST(makePost({ operation: 'set_featured', value: 'true', product_ids: [P1] }))).status).toBe(403)
    expect(startJob).not.toHaveBeenCalled()
  })

  it('asks for the operation and for something to change', async () => {
    const answer = async (body: unknown) => {
      const res = await POST(makePost(body))
      return [res.status, (await res.json()).error]
    }
    expect(await answer({ product_ids: [P1] })).toEqual([400, msg.operationRequired])
    expect(await answer({ operation: 'set_featured', value: 'true' })).toEqual([400, msg.productIdsRequired])
    expect(await answer({ operation: 'set_featured', value: 'true', product_ids: ['p1', 'x'] })).toEqual([400, msg.productIdsRequired])
    expect(await answer({ operation: 'set_featured', value: 'true', target: 'brands', ids: [] })).toEqual([400, msg.jobs.idsRequired])
    expect(startJob).not.toHaveBeenCalled()
  })

  it('wants a new picture as a file, not as JSON', async () => {
    const res = await POST(makePost({ operation: 'set_images', value: { slot: 1 }, product_ids: [P1] }))
    expect([res.status, (await res.json()).error]).toEqual([400, msg.imageRequired])
  })

  it('refuses a value the operation cannot take before queueing anything', async () => {
    const product = await POST(makePost({ operation: 'inflate_price', value: '0', product_ids: [P1] }))
    expect([product.status, (await product.json()).error]).toEqual([400, msg.percentagePositive])
    const unknown = await POST(makePost({ operation: 'unknown_op', value: '1', product_ids: [P1] }))
    expect([unknown.status, (await unknown.json()).error]).toEqual([400, msg.unknownOperation.replace('{operation}', 'unknown_op')])
    const category = await POST(makePost({ operation: 'set_default_handling_days', value: '90', target: 'categories', ids: [P1] }))
    expect([category.status, (await category.json()).error]).toEqual([400, msg.bulk.invalidValue])
    expect(startJob).not.toHaveBeenCalled()
  })

  it('queues the change and starts on it right after answering', async () => {
    vi.mocked(runTick).mockResolvedValue({ job: 'job-1' })
    const res = await POST(makePost({ operation: 'set_discount', value: '10', product_ids: [P1, P2, P1, 'nope'] }))
    expect(await res.json()).toEqual({ success: true, log_id: 'job-1', status: 'queued', total: 2 })
    expect(startJob).toHaveBeenCalledWith({
      operation: 'set_discount',
      target: 'products',
      value: '10',
      options: { input: '10', inherit_to_variants: true },
      ids: [P1, P2],
      actor: { email: 'owner@shop.test', adminId: 'a1' },
    })
    expect(afterResponse).toHaveBeenCalledTimes(1)
    await vi.mocked(afterResponse).mock.calls[0][0]()
    expect(runTick).toHaveBeenCalledWith(4 * 60_000)
  })

  it('queues a change of categories or brands, and keeps "not for variants"', async () => {
    await POST(makePost({ operation: 'set_featured', value: 'true', target: 'brands', ids: [P2] }))
    expect(startJob).toHaveBeenLastCalledWith(expect.objectContaining({ operation: 'set_featured', target: 'brands', ids: [P2], options: { input: 'true', inherit_to_variants: true } }))
    const unit = { unit: 'box', factor: 10, dimension: 'count', display_label: null, min_qty: 1, max_qty: null, qty_step: 1 }
    expect((await POST(makePost({ operation: 'set_selling_unit', value: unit, product_ids: [P1], inherit_to_variants: false }))).status).toBe(200)
    expect(startJob).toHaveBeenLastCalledWith(expect.objectContaining({ options: { input: unit, inherit_to_variants: false } }))
  })

  it('waits for the running change: one at a time', async () => {
    vi.mocked(jobBusy).mockResolvedValue(true)
    const res = await POST(makePost({ operation: 'set_featured', value: 'true', product_ids: [P1] }))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: msg.jobs.busy, code: 'busy' })
    expect(startJob).not.toHaveBeenCalled()
  })

  it('answers busy when another change got in first, and 500 when the job cannot be queued', async () => {
    vi.mocked(startJob).mockRejectedValueOnce(new ControlsBusyError())
    const race = await POST(makePost({ operation: 'set_featured', value: 'true', product_ids: [P1] }))
    expect([race.status, (await race.json()).code]).toEqual([409, 'busy'])
    vi.mocked(startJob).mockRejectedValueOnce(new Error('connection reset'))
    const broken = await POST(makePost({ operation: 'set_featured', value: 'true', product_ids: [P1] }))
    expect([broken.status, (await broken.json()).error]).toEqual([500, 'connection reset'])
    expect(afterResponse).not.toHaveBeenCalled()
  })
})

describe('POST /api/admin/controls outside India', () => {
  // A GST rate would add tax to every price there; HSN codes and ex-GST MRPs mean nothing there.
  it.each([
    ['set_gst_percentage', '18', core.controls.abroad.indiaOnly],
    ['set_hsn_code', '7318', core.controls.abroad.indiaOnly],
    ['set_mrp_ex_gst', '100', core.controls.abroad.indiaOnly],
    ['set_cod_allowed', 'true', core.controls.abroad.codIndiaOnly],
  ])('%s: refused in a German store before anything is queued, allowed in an Indian one', async (operation, value, text) => {
    h.region = GERMANY
    const refused = await POST(makePost({ operation, value, product_ids: [P1] }))
    expect(refused.status).toBe(409)
    expect(await refused.json()).toEqual({ error: text, code: 'india_only' })
    expect(startJob).not.toHaveBeenCalled()
    h.region = null
    expect((await POST(makePost({ operation, value, product_ids: [P1] }))).status).toBe(200)
    expect(startJob).toHaveBeenCalledTimes(1)
  })

  it('refuses the categories’ GST and HSN defaults there too', async () => {
    h.region = GERMANY
    for (const [operation, value] of [['set_default_gst_rate', '18'], ['set_default_hsn_code', '7318'], ['set_cod_allowed', 'true']]) {
      const res = await POST(makePost({ operation, value, target: 'categories', ids: [P1] }))
      expect([res.status, (await res.json()).code]).toEqual([409, 'india_only'])
    }
    h.region = null
    expect((await POST(makePost({ operation: 'set_default_gst_rate', value: '18', target: 'categories', ids: [P1] }))).status).toBe(200)
  })

  it('lets every other operation through in a German store', async () => {
    h.region = GERMANY
    expect((await POST(makePost({ operation: 'set_featured', value: 'true', product_ids: [P1] }))).status).toBe(200)
    expect((await POST(makePost({ operation: 'set_show_in_nav', value: 'false', target: 'categories', ids: [P1] }))).status).toBe(200)
  })
})

describe('POST /api/admin/controls with a new picture', () => {
  const READ = { ids: [P1], skipped: 2, slot: 3, alt: null, file: new File(['x'], 'x.jpg', { type: 'image/jpeg' }), gallery: null }
  const STAGED = { slot: 3, alt: null, upload: { key: 'imports/x.jpg', name: 'x.jpg', type: 'image/jpeg' } }

  beforeEach(() => {
    vi.mocked(readImageForm).mockResolvedValue(READ as any)
    vi.mocked(stageImage).mockResolvedValue(STAGED as any)
  })

  it('passes a refusal of the form on as it is', async () => {
    vi.mocked(readImageForm).mockResolvedValue({ error: 'Gallery image not found', status: 404 })
    const res = await POST(makeImagePost())
    expect([res.status, await res.json()]).toEqual([404, { error: 'Gallery image not found' }])
    expect(jobBusy).not.toHaveBeenCalled()
  })

  it('stages the picture and queues one product at a time, counting the skipped ones', async () => {
    const res = await POST(makeImagePost())
    expect(await res.json()).toEqual({ success: true, log_id: 'job-1', status: 'queued', total: 1, skipped: 2 })
    expect(stageImage).toHaveBeenCalledWith(READ)
    expect(startJob).toHaveBeenCalledWith({
      operation: 'set_images', target: 'products', value: { slot: 3 }, options: STAGED, ids: [P1], actor: { email: 'owner@shop.test', adminId: 'a1' },
    })
    expect(afterResponse).toHaveBeenCalledTimes(1)
  })

  it('uploads nothing while another change runs', async () => {
    vi.mocked(jobBusy).mockResolvedValue(true)
    const res = await POST(makeImagePost())
    expect([res.status, (await res.json()).code]).toEqual([409, 'busy'])
    expect(stageImage).not.toHaveBeenCalled()
  })

  it('refuses a form it cannot read', async () => {
    const req = makeImagePost()
    vi.spyOn(req, 'formData').mockRejectedValue(new TypeError('Failed to parse body as FormData.'))
    const res = await POST(req)
    expect([res.status, (await res.json()).error]).toEqual([400, msg.invalidFormData])
    expect(readImageForm).not.toHaveBeenCalled()
  })
})
