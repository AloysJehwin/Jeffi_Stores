// @vitest-environment node
//
// DB-backed (jeffi_test): the outreach build on real tables. A draft held by the outreach owner wears a ready-made
// design at once (no AI), with a working preview token; the brief fills the site's details and, once a person has
// spoken, starts (here: claims) one background run for its words; publish refuses before a full design and, after one, puts the site live with its trial,
// cuts the preview link to 30 minutes and stores only the claim token's hash. The generation itself is AI and stays
// mocked (startRun); the unit tests cover it.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import crypto from 'crypto'
import { API_DB_ENABLED, requireTestDb } from '../../../infra/shared/store-core/integration-tests/db/harness'
import { endPool } from '../../../infra/shared/store-core/integration-tests/db/helpers'

const startRun = vi.hoisted(() => vi.fn())
vi.mock('@controller/lib/outreach/build/run', async orig => ({ ...(await orig<typeof import('@controller/lib/outreach/build/run')>()), startRun }))
// The draft looks for its own pictures: none are found or made here.
vi.mock('@/lib/ai/stock', async orig => ({ ...(await orig<typeof import('@/lib/ai/stock')>()), stockPicture: async () => null, pictureFor: async () => null }))

describe.skipIf(!API_DB_ENABLED)('outreach build pipeline (real DB)', () => {
  let cp: any
  let build: typeof import('@controller/lib/outreach/build')
  let previewToken: typeof import('@/lib/showcase/preview-token')
  const contactId = crypto.randomUUID()
  const tenantId = crypto.randomUUID()
  const suffix = crypto.randomBytes(3).toString('hex')
  const phone = `+9199${String(parseInt(suffix, 16)).padStart(8, '0').slice(0, 8)}`
  const name = `Apitest Bakery ${suffix}`
  let systemOwnerExisted = true
  let systemOwnerId = ''
  let ownerId = ''
  let siteId = ''

  beforeAll(async () => {
    const url = requireTestDb()
    const cpUrl = process.env.CONTROL_PLANE_DATABASE_URL
    if (cpUrl && new URL(cpUrl).pathname.replace(/^\//, '') !== 'jeffi_test') throw new Error('CONTROL_PLANE_DATABASE_URL must be jeffi_test for this test')
    process.env.CONTROL_PLANE_DATABASE_URL = url
    cp = (await import('@/lib/tenant-registry')).controlPlanePool()
    systemOwnerExisted = !!(await cp.query(`SELECT 1 FROM owners WHERE lower(email) = lower($1)`, [(await import('@/lib/auth/system-owners')).outreachSystemEmail()])).rowCount
    build = await import('@controller/lib/outreach/build')
    previewToken = await import('@/lib/showcase/preview-token')
    await cp.query(
      `INSERT INTO outreach_contacts (id, program, phone, business_name, category, city, language, source, status)
       VALUES ($1, 'showcase-offer', $2, $3, 'Bakery', 'Pune', 'hi', 'apitest', 'interested')`,
      [contactId, phone, name]
    )
    await cp.query(`INSERT INTO tenants (id, slug, display_name, status, service_types) VALUES ($1, $2, 'Apitest Outreach', 'active', '{showcase}'::text[])`, [tenantId, `apitest-outreach-${suffix}`])
  }, 60_000)

  afterAll(async () => {
    if (!cp) return
    if (siteId) {
      await cp.query(`DELETE FROM showcase_preview_tokens WHERE site_id = $1`, [siteId]).catch(() => {})
      await cp.query(`DELETE FROM site_studio_sessions WHERE site_id = $1`, [siteId]).catch(() => {})
    }
    await cp.query(`DELETE FROM outreach_contacts WHERE id = $1`, [contactId]).catch(() => {})
    await cp.query(`DELETE FROM billing_lines WHERE tenant_id = $1`, [tenantId]).catch(() => {})
    if (siteId) await cp.query(`DELETE FROM showcase_sites WHERE id = $1`, [siteId]).catch(() => {})
    await cp.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]).catch(() => {})
    if (!systemOwnerExisted && systemOwnerId) await cp.query(`DELETE FROM owners WHERE id = $1`, [systemOwnerId]).catch(() => {})
    if (ownerId) await cp.query(`DELETE FROM owners WHERE id = $1`, [ownerId]).catch(() => {})
    await endPool()
  })

  const contact = async () => (await cp.query(`SELECT * FROM outreach_contacts WHERE id = $1`, [contactId])).rows[0]
  const site = async () => (await cp.query(`SELECT * FROM showcase_sites WHERE id = $1`, [siteId])).rows[0]
  const kinds = async () => (await cp.query(`SELECT kind, data FROM outreach_events WHERE contact_id = $1 ORDER BY id`, [contactId])).rows

  it('starts a draft held by the outreach owner, wearing a sketch at once, with a working preview link', async () => {
    const r = await build.startDraft(contactId, { businessName: name, language: 'hi' })
    siteId = r.siteId
    const s = await site()
    systemOwnerId = s.owner_id
    const owner = (await cp.query(`SELECT email FROM owners WHERE id = $1`, [s.owner_id])).rows[0]
    expect(owner.email).toMatch(/^outreach-system@/)
    expect(s.status).toBe('draft')
    expect(s.business).toMatchObject({ name, profession: 'Bakery', city: 'Pune' })
    // The sketch: a real page and theme, no AI.
    expect(s.page.order.length).toBeGreaterThan(3)
    expect(s.theme).toBeTruthy()
    const session = (await cp.query(`SELECT direction, generated_at, free_used_at, spent_inr FROM site_studio_sessions WHERE site_id = $1`, [siteId])).rows[0]
    expect(session.direction.id).toMatch(/^design:/)
    expect([session.generated_at, session.free_used_at, Number(session.spent_inr)]).toEqual([null, null, 0])
    const token = new URL(r.previewUrl).searchParams.get('t')
    expect(await previewToken.verifyShowcasePreviewToken(token)).toMatchObject({ siteId })
    const c = await contact()
    expect(c).toMatchObject({ showcase_site_id: siteId, status: 'building' })
    const events = await kinds()
    const started = events.find((e: any) => e.kind === 'draft_started').data
    expect(started).toMatchObject({ site_id: siteId, previewUrl: r.previewUrl })
    // The sketch is there within seconds, without AI.
    expect(started.ms).toBeLessThan(15_000)

    const again = await build.startDraft(contactId, { businessName: name, language: 'hi' })
    expect(again.siteId).toBe(siteId)
    expect((await cp.query(`SELECT count(*)::int AS n FROM showcase_sites WHERE owner_id = $1 AND business->>'name' = $2`, [s.owner_id, name])).rows[0].n).toBe(1)
  }, 60_000)

  it('still owes a link asked for again on a later call when that send failed, until the next one goes', async () => {
    const { siteLinkSent } = await import('@controller/lib/outreach/agent/site-state')
    const { notePendingPreview } = await import('@controller/lib/outreach/agent/runtime')
    const { recordEvent } = await import('@controller/lib/outreach/events')
    const went = () => siteLinkSent({ contact: { id: contactId } } as never, null)
    const linkAt = async (ago: string) => {
      await cp.query(`INSERT INTO outreach_messages (contact_id, direction, template_slug, body, status, created_at) VALUES ($1, 'out', 'outreach/preview_ready', 'link', 'sent', now() - $2::interval)`, [contactId, ago])
      await cp.query(`INSERT INTO outreach_events (contact_id, kind, data, created_at) VALUES ($1, 'whatsapp_out', '{"template": "preview_ready", "status": "sent"}'::jsonb, now() - $2::interval)`, [contactId, ago])
    }
    const call = async () => (await cp.query(`INSERT INTO outreach_calls (contact_id, language, status) VALUES ($1, 'hi', 'in_progress') RETURNING id`, [contactId])).rows[0].id as string
    // The rows a workflow's own step leaves: the tool's, with what came of it, then the step's.
    const asked = async (callId: string, row: { ok: boolean; error?: string; detail: object }) => {
      await recordEvent(contactId, 'tool_call', { callId, data: { tool: 'startPreview', ...row } })
      await recordEvent(contactId, 'tool_call', { callId, data: { tool: 'startPreview', ok: row.ok, custom: 'node' } })
    }
    const notSent = { ok: true, detail: { previewReady: true, linkSent: false, whatsapp: 'failed' } }
    expect(await went()).toBe(false)
    await linkAt('2 hours')
    expect(await went()).toBe(true)

    // Nothing is owed for a site that is live, nor to someone who now says no to WhatsApp.
    for (const row of [{ ok: true, detail: { alreadySent: true, alreadyLive: true } }, { ok: false, error: 'no_whatsapp_consent', detail: { reason: 'no_whatsapp_consent' } }]) {
      const callId = await call()
      await asked(callId, row)
      expect(await notePendingPreview(callId, contactId), JSON.stringify(row)).toBe(false)
    }
    expect(await went()).toBe(true)

    const failed = await call()
    await asked(failed, notSent)
    expect(await notePendingPreview(failed, contactId)).toBe(true)
    expect((await kinds()).filter((e: any) => e.kind === 'preview_pending').map((e: any) => e.data.reason)).toEqual(['failed'])
    expect(await went()).toBe(false)
    await linkAt('0 seconds')
    expect(await went()).toBe(true)

    // The send failed first, then the link went on the same call.
    const recovered = await call()
    await asked(recovered, notSent)
    await linkAt('0 seconds')
    expect(await notePendingPreview(recovered, contactId)).toBe(false)
    expect(await went()).toBe(true)
    await cp.query(`DELETE FROM outreach_messages WHERE contact_id = $1`, [contactId])
    await cp.query(`DELETE FROM outreach_calls WHERE contact_id = $1`, [contactId])
    await cp.query(`DELETE FROM outreach_events WHERE contact_id = $1 AND kind IN ('whatsapp_out', 'tool_call', 'preview_pending')`, [contactId])
  }, 30_000)

  it("takes the listing's address and map off the lead and its draft once Google's cache limit has passed", async () => {
    const { sweepPlacesCache } = await import('@controller/lib/outreach/places/leads')
    const mapsUrl = 'https://maps.google.com/?cid=1'
    const said = (await contact()).extra.provenance ?? {}
    const stale = (address: string, extra: object) =>
      cp.query(
        `UPDATE outreach_contacts SET address = $2, place_id = $3, place_fetched_at = now() - interval '31 days', extra = COALESCE(extra, '{}'::jsonb) || $4::jsonb WHERE id = $1`,
        [contactId, address, `apitest-${suffix}`, JSON.stringify({ google_maps_url: mapsUrl, facts: { address, mapsUrl }, ...extra })]
      )
    const onSite = (address: string) => cp.query(`UPDATE showcase_sites SET business = business || $2::jsonb WHERE id = $1`, [siteId, JSON.stringify({ address, mapUrl: mapsUrl })])

    // An address a person gave is not Google's: only the map link goes.
    await stale('9 MG Road, Pune', { provenance: { ...said, address: { source: 'call' } } })
    await onSite('9 MG Road, Pune')
    await sweepPlacesCache()
    let c = await contact()
    expect([c.address, c.place_fetched_at, c.extra.google_maps_url, c.extra.facts]).toEqual(['9 MG Road, Pune', null, undefined, { address: '9 MG Road, Pune' }])
    expect((await site()).business).toMatchObject({ address: '9 MG Road, Pune', mapUrl: '' })

    await stale('4 FC Road, Pune', { provenance: said })
    await onSite('4 FC Road, Pune')
    await sweepPlacesCache()
    c = await contact()
    expect([c.address, c.place_fetched_at, c.extra.google_maps_url, c.extra.facts]).toEqual([null, null, undefined, {}])
    expect((await site()).business).toMatchObject({ name, city: 'Pune', address: '', mapUrl: '' })

    // Handed to its owner and still a draft: what they changed stays, what is still the listing's goes.
    ownerId = (await cp.query(`INSERT INTO owners (email) VALUES ($1) RETURNING id`, [`apitest-owner-${suffix}@example.test`])).rows[0].id
    const holder = (id: string) => cp.query(`UPDATE showcase_sites SET owner_id = $2 WHERE id = $1`, [siteId, id])
    await holder(ownerId)
    for (const [onIt, after] of [['Shop 2, FC Road, Pune', 'Shop 2, FC Road, Pune'], ['4 FC Road, Pune', '']]) {
      await stale('4 FC Road, Pune', { provenance: said })
      await onSite(onIt)
      await sweepPlacesCache()
      expect((await contact()).address, onIt).toBeNull()
      expect((await site()).business, onIt).toMatchObject({ address: after, mapUrl: '' })
    }
    await holder(systemOwnerId)
  }, 30_000)

  it('fills the site from the brief at once and starts one generation as soon as a person says what they do', async () => {
    // What a list or a form brought in only fills the page: the words wait until somebody has spoken.
    expect(await build.mergeBrief(contactId, { whatTheyDo: 'Bakery' })).toMatchObject({ building: false, design: 'sketch' })
    expect(startRun).not.toHaveBeenCalled()
    const first = await build.mergeBrief(contactId, { whatTheyDo: 'Eggless cakes and fresh breads, baked every morning.', hours: 'Tue-Sun 8am-9pm', contact: { phone: '9822012345' } }, undefined, { source: 'call' })
    expect(first).toEqual({ building: true, missing: ['audience', 'highlights', 'address', 'style'], design: 'designing', aiDown: false, owned: false })
    expect((await site()).business).toMatchObject({ tagline: 'Eggless cakes and fresh breads, baked every morning', hours: 'Tue-Sun 8am-9pm', phone: '9822012345' })
    let c = await contact()
    expect(c.extra.build).toMatchObject({ state: 'running', builds: 1 })
    expect(startRun).toHaveBeenCalledTimes(1)
    expect(startRun).toHaveBeenCalledWith(contactId, c.extra.build.runId)

    // A detail while it runs goes onto the page; the words are not written again for it.
    const second = await build.mergeBrief(contactId, { audience: 'Families and offices in Kothrud' }, undefined, { source: 'call' })
    expect(second.building).toBe(true)
    c = await contact()
    expect(c.extra.brief).toMatchObject({ audience: 'Families and offices in Kothrud', contact: { phone: '9822012345' } })
    expect(c.extra.build).toMatchObject({ state: 'running', builds: 1, queued: false })
    expect(startRun).toHaveBeenCalledTimes(1)
    const said = (await kinds()).map((e: any) => e.kind)
    expect(said).toContain('build_started')
    expect(said).not.toContain('build_queued')
    await expect(build.publish(contactId)).rejects.toMatchObject({ code: 'building' })
  }, 60_000)

  it('publishes after a full design: live, the trial started, the preview cut to 30 minutes, a claim link', async () => {
    // The generation's own result, as the runner leaves it.
    await cp.query(`UPDATE outreach_contacts SET extra = jsonb_set(extra, '{build}', $2::jsonb) WHERE id = $1`, [contactId, JSON.stringify({ state: 'done', builds: 1, builtAt: new Date().toISOString() })])
    await cp.query(`UPDATE showcase_sites SET tenant_id = $2 WHERE id = $1`, [siteId, tenantId])
    const r = await build.publish(contactId)
    const s = await site()
    expect(r.liveUrl).toContain(`site-${s.slug}`)
    // The owner's link: the sign-in that knows their number and lands on the claim.
    const { readSignInLink } = await import('@controller/lib/ecom/sign-in-link')
    const link = await readSignInLink(new URL(r.claimUrl!).searchParams.get('k'))
    expect(link).toMatchObject({ phone, next: expect.stringMatching(/^\/claim\/[0-9a-z]+\.[A-Za-z0-9_-]{43}$/) })
    const token = link!.next!.split('/claim/')[1]
    expect(s.status).toBe('live')
    expect(new Date(s.trial_ends_at).getTime()).toBeGreaterThan(Date.now() + 6 * 86400_000)
    const c = await contact()
    expect(c.status).toBe('published')
    expect(c.claim_token_hash).toBe(crypto.createHash('sha256').update(token).digest('hex'))
    const tokens = (await cp.query(`SELECT expires_at FROM showcase_preview_tokens WHERE site_id = $1 AND revoked_at IS NULL`, [siteId])).rows
    for (const t of tokens) expect(new Date(t.expires_at).getTime()).toBeLessThanOrEqual(Date.now() + 31 * 60_000)
    const published = (await kinds()).find((e: any) => e.kind === 'published')
    expect(published.data).toMatchObject({ liveUrl: r.liveUrl, first: true })
    expect(JSON.stringify(published.data)).not.toContain(token)
    expect(JSON.stringify(published.data)).not.toContain('signin')
  }, 60_000)

  it("counts a workflow's lead whose site went live as converted, though its status stays new", async () => {
    const { loadChannelCounts } = await import('@controller/lib/outreach/kpis/load')
    const program = `apitest-${suffix}`
    await cp.query(`UPDATE outreach_contacts SET status = 'new', program = $2 WHERE id = $1`, [contactId, program])
    await cp.query(`INSERT INTO outreach_messages (contact_id, direction, body, status) VALUES ($1, 'out', 'Your preview', 'sent')`, [contactId])
    const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    const whatsapp = async () => (await loadChannelCounts({ program }, { from: day, to: day })).whatsapp
    expect(await whatsapp()).toMatchObject({ sent: 1, reached: 1, converted: 1 })
    await cp.query(`DELETE FROM outreach_events WHERE contact_id = $1 AND kind = 'published'`, [contactId])
    expect(await whatsapp()).toMatchObject({ sent: 1, reached: 1, converted: 0 })
  }, 30_000)
})
