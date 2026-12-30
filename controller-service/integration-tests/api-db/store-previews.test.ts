// @vitest-environment node
//
// DB-backed (jeffi_test): store previews on real tables. Only the free photo search is made up.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const h = vi.hoisted(() => ({ photo: vi.fn(), later: [] as (() => Promise<unknown>)[], intl: true }))
vi.mock('@/lib/ai/stock', async orig => ({ ...(await orig<typeof import('@/lib/ai/stock')>()), stockPicture: h.photo }))
vi.mock('@/lib/shared/after-response', () => ({ afterResponse: async (job: () => Promise<unknown>) => void h.later.push(job) }))
vi.mock('@controller/lib/region/intl-signups', () => ({ intlSignupsEnabled: async () => h.intl }))

describe.skipIf(!API_DB_ENABLED)('store previews (real DB)', () => {
  let cp: any
  let s: typeof import('@controller/lib/store-preview/store')
  const tag = crypto.randomBytes(3).toString('hex')
  const ACTOR = `apitest-${tag}`
  const PHONE = `+9198${String(parseInt(tag, 16) % 1e8).padStart(8, '0')}`
  const row = async (id: string) => (await cp.query(`SELECT * FROM store_previews WHERE id = $1`, [id])).rows[0]
  const make = (o: Partial<Parameters<typeof s.makePreview>[0]> = {}) => s.makePreview({ name: `Apitest Books ${tag}`, trade: 'books', country: 'IN', ...o }, ACTOR)
  const photo = (query: string) => ({
    url: `https://dm9rri2wgl1e.cloudfront.net/dev/stock/${encodeURIComponent(query)}.webp`, width: 800, height: 800, alt: query,
    credit: { name: 'A. Photographer', url: null, source: 'pexels', pageUrl: 'https://www.pexels.com/photo/1' },
  })
  const runLater = async () => {
    for (const job of h.later.splice(0)) await job()
  }

  beforeAll(async () => {
    requireTestDb()
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    s = await import('@controller/lib/store-preview/store')
  })
  const clear = async () => {
    await cp.query(`DELETE FROM store_previews WHERE created_by = $1`, [ACTOR])
    await cp.query(`DELETE FROM outreach_shops WHERE found_by = $1`, [ACTOR])
    await cp.query(`DELETE FROM outreach_contacts WHERE source = $1`, [ACTOR])
    await cp.query(`DELETE FROM outreach_suppressions WHERE phone = $1`, [PHONE])
    await cp.query(`DELETE FROM owners WHERE email LIKE $1`, [`%-${tag}@example.com`])
  }
  beforeEach(async () => {
    await clear()
    h.later.length = 0
    h.intl = true
    h.photo.mockReset().mockImplementation(async (r: { queries: string[] }) => photo(r.queries[0]))
  })
  afterAll(async () => {
    await clear()
    await endPool()
  })

  it('makes a preview nobody can guess the address of, and finds its pictures afterwards', async () => {
    const { id, token, filling, expiresAt } = await make({ colours: 'maroon', products: [{ name: 'School Atlas', price: 350 }] })
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(filling).toBe(true)
    expect(Math.round((Date.parse(expiresAt) - Date.now()) / 86_400_000)).toBe(30)
    expect((await row(id)).filled_at).toBeNull()
    expect(h.photo).not.toHaveBeenCalled()
    expect(await s.previewByToken(token)).toMatchObject({ filling: true, knowsShop: false })
    await runLater()

    const p = (await s.previewByToken(token))!
    expect(p).toMatchObject({ id, name: `Apitest Books ${tag}`, trade: 'books', country: 'IN', language: 'en', ownProducts: 1, revision: 1, filling: false, look: { primary: '#7b1e3a' } })
    expect(p.catalog.products).toHaveLength(11)
    expect(p.catalog.products.every(x => x.images?.length === 1 && !!x.imageCredit)).toBe(true)
    expect((await row(id)).filled_at).not.toBeNull()
  })

  it('uses the photos an earlier preview found, so the next shop of the trade has its pictures at once', async () => {
    await make()
    await runLater()
    const asked = h.photo.mock.calls.length
    expect(asked).toBeGreaterThan(0)
    const second = await make({ name: `Apitest Paper ${tag}` })
    expect(h.later).toHaveLength(0)
    expect(h.photo.mock.calls.length).toBe(asked)
    expect(second.filling).toBe(false)
    expect((await row(second.id)).filled_at).not.toBeNull()
  })

  it('is finished without the photos the library does not have', async () => {
    h.photo.mockResolvedValue(null)
    const { id, token } = await make()
    await runLater()
    expect((await row(id)).filled_at).not.toBeNull()
    expect((await s.previewByToken(token))!.catalog.products[0].images).toEqual([])
  })

  it('makes the preview of a shop again on the same link, and leaves an old search for its pictures without effect', async () => {
    const from = { source: 'apitest', sourceRef: tag }
    const a = await make(from)
    const [old] = h.later.splice(0)
    const b = await make({ ...from, name: `Apitest Atlas ${tag}` })
    expect([b.id, b.token]).toEqual([a.id, a.token])
    await old()
    const p = (await s.previewByToken(a.token))!
    expect([p.name, p.revision, p.knowsShop]).toEqual([`Apitest Atlas ${tag}`, 2, true])
  })

  it('refuses a shop without a name, and a country where nobody can sign up', async () => {
    await expect(make({ name: '  ' })).rejects.toMatchObject({ code: 'name', status: 400 })
    await expect(make({ country: 'BR' })).rejects.toMatchObject({ code: 'country', status: 409 })
    await expect(make({ country: 'DE' })).resolves.toBeTruthy()
    h.intl = false
    await expect(make({ country: 'DE' })).rejects.toMatchObject({ code: 'country' })
  })

  it("knows the region of a link, whose words the design speaks", async () => {
    const { token } = await make({ country: 'DE' })
    expect(await s.previewStoreRegion(token)).toMatchObject({ country: 'DE', currency: 'EUR', isIndia: false })
    expect(await s.previewStoreRegion('x'.repeat(22))).toBeNull()
    expect(await s.previewStoreRegion('../secrets')).toBeNull()
  })

  it('counts visits, and looks for pictures again when the search was cut short', async () => {
    const { id, token } = await make()
    h.later.length = 0
    expect(await s.noteOpened(token)).toBe(true)
    expect(h.later).toHaveLength(0)
    await cp.query(`UPDATE store_previews SET updated_at = now() - interval '3 minutes' WHERE id = $1`, [id])
    expect(await s.noteOpened(token)).toBe(true)
    await runLater()
    const r = await row(id)
    expect([r.opened, !!r.first_opened_at, !!r.filled_at]).toEqual([2, true, true])
    expect(await s.noteOpened('x'.repeat(22))).toBe(false)
  })

  it('closes after its time, and is deleted when nobody took it', async () => {
    const { id, token } = await make()
    await cp.query(`UPDATE store_previews SET expires_at = now() - interval '1 day' WHERE id = $1`, [id])
    expect(await s.previewByToken(token)).toBeNull()
    expect(await s.noteOpened(token)).toBe(false)
    expect((await s.listPreviews({ q: tag, state: ['ended'] })).rows.map(x => x.id)).toEqual([id])
    await cp.query(`UPDATE store_previews SET expires_at = now() - interval '31 days' WHERE id = $1`, [id])
    await s.sweepPreviews()
    expect(await row(id)).toBeUndefined()
  })

  it('takes a no from the shop: empties the preview, drops the shop, blocks its number and makes no second one', async () => {
    const shop = (
      await cp.query(
        `INSERT INTO outreach_shops (source_ref, name, trade, country, region, language, phone, way, found_by) VALUES ($1, $2, 'books', 'IN', 'IN-TN', 'ta', $3, 'call', $4) RETURNING id`,
        [`node/${parseInt(tag, 16)}`, `Apitest Books ${tag}`, PHONE, ACTOR]
      )
    ).rows[0].id as string
    const from = { source: 'shop_list', sourceRef: shop }
    const { id, token } = await make({ ...from, products: [{ name: 'School Atlas', price: 350 }] })
    expect(await s.removeForShop(token)).toBe(true)
    expect(await s.removeForShop(token)).toBe(false)

    expect(await s.previewByToken(token)).toBeNull()
    expect(await row(id)).toMatchObject({ name: '', city: null, catalog: {}, look: {}, own_products: 0, source_ref: shop })
    expect((await cp.query(`SELECT status FROM outreach_shops WHERE id = $1`, [shop])).rows[0].status).toBe('dropped')
    expect((await cp.query(`SELECT source FROM outreach_suppressions WHERE phone = $1`, [PHONE])).rows).toEqual([{ source: 'store_preview' }])
    await expect(make(from)).rejects.toMatchObject({ code: 'removed', status: 409 })
    // Not even by hand: the empty row is what keeps it from being made again.
    expect(await s.deletePreviews([id])).toBe(0)
  })

  it('makes none for a shop that said no before: off the list, a blocked number, a contact that opted out', async () => {
    const shop = async (status: string, phone: string | null, n: number) =>
      (
        await cp.query(
          `INSERT INTO outreach_shops (source_ref, name, trade, country, region, language, phone, email, way, status, found_by)
           VALUES ($1, $2, 'books', 'IN', 'IN-TN', 'ta', $3, $4, 'call', $5, $6) RETURNING id`,
          [`node/${parseInt(tag, 16) + n}`, `Apitest Books ${tag}`, phone, phone ? null : `shop-${tag}@example.com`, status, ACTOR]
        )
      ).rows[0].id as string
    const from = (source: string, sourceRef: string) => make({ source, sourceRef })
    await expect(from('shop_list', await shop('dropped', null, 1))).rejects.toMatchObject({ code: 'removed', status: 409 })
    const listed = await shop('found', PHONE, 2)
    await expect(from('shop_list', listed)).resolves.toBeTruthy()
    await cp.query(`INSERT INTO outreach_suppressions (phone, source) VALUES ($1, $2)`, [PHONE, ACTOR])
    await expect(from('shop_list', listed)).rejects.toMatchObject({ code: 'removed' })
    await cp.query(`DELETE FROM outreach_suppressions WHERE phone = $1`, [PHONE])

    const contact = (
      await cp.query(`INSERT INTO outreach_contacts (program, phone, business_name, status, source) VALUES ('showcase-offer', $1, 'Apitest', 'opted_out', $2) RETURNING id`, [PHONE, ACTOR])
    ).rows[0].id as string
    await expect(from('contact', contact)).rejects.toMatchObject({ code: 'removed' })
    await cp.query(`UPDATE outreach_contacts SET status = 'new' WHERE id = $1`, [contact])
    await expect(from('contact', contact)).resolves.toBeTruthy()
  })

  it('remembers the owner who took it, and a later removal is then no opt-out', async () => {
    const owner = (await cp.query(`INSERT INTO owners (email) VALUES ($1) RETURNING id`, [`preview-${tag}@example.com`])).rows[0].id as string
    const { id, token } = await make({ source: 'shop_list', sourceRef: crypto.randomUUID() })
    await s.noteTaken(token, owner)
    expect(await row(id)).toMatchObject({ taken_by: owner })
    expect((await s.listPreviews({ q: tag })).rows[0]).toMatchObject({ id, state: 'taken' })
    expect(await s.removeForShop(token)).toBe(true)
    await cp.query(`DELETE FROM owners WHERE id = $1`, [owner])
    expect((await row(id)).taken_by).toBeNull()
  })

  it("starts the owner's sign-up with what it knows, and once the form is sent changes nothing in it", async () => {
    const { takePreview } = await import('@controller/lib/store-preview/take')
    const { getDraft, saveDraft } = await import('@/lib/tenant-registry')
    const owner = (await cp.query(`INSERT INTO owners (email) VALUES ($1) RETURNING id`, [`preview-${tag}@example.com`])).rows[0].id as string
    const a = await make({ city: 'Madhuranagar' })
    await saveDraft(owner, 2, { plan: 'growth' })
    await takePreview((await s.previewByToken(a.token))!, owner)
    const filled = { plan: 'growth', displayName: `Apitest Books ${tag}`, productCats: ['Books & Stationery'], region: { country: 'IN' }, contact: { city: 'Madhuranagar' } }
    expect(await getDraft(owner)).toMatchObject({ current_step: 2, status: 'draft', data: filled })

    await cp.query(`UPDATE onboarding_drafts SET status = 'submitted' WHERE owner_id = $1`, [owner])
    const b = await make({ name: `Apitest Shoes ${tag}`, trade: 'shoes' })
    await takePreview((await s.previewByToken(b.token))!, owner)
    expect((await getDraft(owner))!.data).toEqual(filled)
    expect((await row(b.id)).taken_by).toBe(owner)
  })

  it('lists the newest first, by state, trade, country and name', async () => {
    const a = await make({ city: 'Madhuranagar' })
    const b = await make({ name: `Apitest Shoes ${tag}`, trade: 'shoes', country: 'DE', language: 'de' })
    await s.noteOpened(b.token)
    const ids = async (f: object) => (await s.listPreviews({ q: tag, ...f })).rows.map(x => x.id)
    expect(await ids({})).toEqual([b.id, a.id])
    expect(await ids({ state: ['made'] })).toEqual([a.id])
    expect(await ids({ state: ['opened'] })).toEqual([b.id])
    expect(await ids({ state: ['made', 'opened'], trade: ['shoes', 'books'], country: ['IN', 'DE'] })).toEqual([b.id, a.id])
    expect(await ids({ trade: ['shoes'] })).toEqual([b.id])
    expect(await ids({ country: ['IN'] })).toEqual([a.id])
    expect(await ids({ state: [] })).toEqual([b.id, a.id])
    expect(await ids({ q: '%' })).toEqual([])
    expect(await s.listPreviews({ q: tag, pageSize: 1, page: 2 })).toMatchObject({ total: 2, page: 2, pageSize: 1, rows: [{ id: a.id, city: 'Madhuranagar', filling: true }] })
    expect(await s.deletePreviews([a.id, b.id])).toBe(2)
  })

  it('makes one from the words of a call, and tells where it stands by the shop', async () => {
    const w = await import('@controller/lib/store-preview/words')
    const ref = { source: 'contact', sourceRef: crypto.randomUUID() }
    const words = { name: `Apitest Silks ${tag}`, category: 'Textile shop', city: 'Madurai', language: 'ta', ...ref }
    const first = await w.previewFromWords(words, ACTOR)
    expect(first).toMatchObject({ ok: true, ownProducts: 0 })
    expect(await w.previewStanding({ ...ref, sentAt: new Date().toISOString() })).toMatchObject({ state: 'made', opened: 0, reminder: { kind: 'not_opened' } })
    // Told on the call what sells: the same link, now with their own things.
    const second = await w.previewFromWords({ ...words, sells: ['cotton sarees', 'silk saree 4500'] }, ACTOR)
    expect(second).toMatchObject({ ok: true, ownProducts: 2, url: first.ok ? first.url : '' })
    if (!second.ok) throw new Error('refused')
    expect((await s.previewByToken(second.token))?.ownProducts).toBe(2)
    const { look, name } = (await s.previewByToken(second.token))!
    // Later, in the chat: another product, then only a colour.
    expect(await w.previewFromWords({ name, sells: ['Silk sarees', 'blouses 650'], ...ref }, ACTOR)).toMatchObject({ ok: true, ownProducts: 3 })
    expect((await s.previewByToken(second.token))!.look).toEqual(look)
    expect(await w.previewFromWords({ name, colours: 'maroon', ...ref }, ACTOR)).toMatchObject({ ok: true, ownProducts: 3, url: second.url })
    const now = (await s.previewByToken(second.token))!
    expect(now.look.primary).toBe('#7b1e3a')
    expect(now).toMatchObject({ trade: 'clothes', city: 'Madurai', language: 'ta' })
    expect(now.catalog.products.slice(0, 3).map(p => [p.name, p.price])).toEqual([['Cotton sarees', expect.any(Number)], ['Silk sarees', 4500], ['Blouses', 650]])
    await s.noteOpened(second.token)
    expect(await w.previewStanding({ ...ref, sentAt: new Date().toISOString(), reminders: 1 })).toMatchObject({ state: 'opened', opened: 1, url: second.url, reminder: { kind: 'last' } })
    expect(await w.previewStanding({ source: 'contact', sourceRef: crypto.randomUUID() })).toEqual({ state: 'none' })
    // Taken off by the shop: nothing of it is left to make again.
    await s.removeForShop(second.token)
    expect(await s.previewFor(ref.source, ref.sourceRef)).toMatchObject({ state: 'removed', token: null, made: null })
    expect(await w.previewFromWords({ ...words, sells: ['shirts'] }, ACTOR)).toEqual({ ok: false, error: 'removed' })
  })
})
