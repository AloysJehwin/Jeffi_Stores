// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// A Showcase site's new version from an outreach call: only the site's owner reads, publishes or discards it, and the
// outreach contact's timeline records what they decided.

const { getOwnedShowcase, ownerApi, openRevision, publishRevision, discardRevision, recordEvent } = vi.hoisted(() => ({
  getOwnedShowcase: vi.fn(), ownerApi: vi.fn(), openRevision: vi.fn(), publishRevision: vi.fn(), discardRevision: vi.fn(), recordEvent: vi.fn(),
}))

vi.mock('@controller/lib/ecom/owner-api', () => ({ ownerApi }))
vi.mock('@/lib/showcase/store', () => ({ getOwnedShowcase }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({ openRevision, publishRevision, discardRevision }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent }))
vi.mock('@/lib/i18n/api-text', () => ({ controllerApi: async (k: string) => k }))

import { GET, POST } from '@controller/app/api/(ecom)/ecom/showcase/[siteId]/revision/route'

const SITE_ID = '6f1e2d3c-4b5a-4968-8776-655443322110'
const REV_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
const SITE = { id: SITE_ID, tenantId: 't-1', ownerId: 'o-1', status: 'live' }
const READY = { id: REV_ID, status: 'ready', source: 'call', asked: ['sweet shop'], createdAt: '2026-12-09T10:00:00.000Z', readyAt: '2026-12-09T10:03:00.000Z' }
const params = (siteId: string) => ({ params: Promise.resolve({ siteId }) })
const url = `https://ecom.jeffistores.in/api/ecom/showcase/${SITE_ID}/revision`
const post = (body: unknown, siteId = SITE_ID) => POST(new NextRequest(url, { method: 'POST', body: JSON.stringify(body) }), params(siteId))

describe('/api/ecom/showcase/[siteId]/revision', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ownerApi.mockResolvedValue({ owner: { id: 'o-1', email: 'a@b.in', name: 'A' }, tenant: { id: 't-1' }, tenants: [] })
    getOwnedShowcase.mockResolvedValue(SITE)
    openRevision.mockResolvedValue(READY)
    recordEvent.mockResolvedValue(undefined)
  })

  it('answers the caller check as is', async () => {
    ownerApi.mockResolvedValueOnce(NextResponse.json({ error: 'Not signed in' }, { status: 401 }))
    expect((await GET(new NextRequest(url), params(SITE_ID))).status).toBe(401)
  })

  it("404s a site that is not the owner's, and a malformed id", async () => {
    getOwnedShowcase.mockResolvedValueOnce(null)
    expect((await GET(new NextRequest(url), params(SITE_ID))).status).toBe(404)
    expect((await post({ action: 'discard', id: REV_ID }, 'nope')).status).toBe(404)
    expect(publishRevision).not.toHaveBeenCalled()
    expect(discardRevision).not.toHaveBeenCalled()
  })

  it("reads the site's open version", async () => {
    const res = await GET(new NextRequest(url), params(SITE_ID))
    expect(await res.json()).toEqual({ revision: READY })
    expect(openRevision).toHaveBeenCalledWith(SITE_ID)
  })

  it('publishes the version onto the site and logs it on the contact', async () => {
    publishRevision.mockResolvedValue({ ok: true, site: SITE, contactId: 'c-1' })
    openRevision.mockResolvedValue(null)
    const res = await post({ action: 'publish', id: REV_ID })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, revision: null })
    expect(publishRevision).toHaveBeenCalledWith('o-1', SITE, REV_ID)
    expect(recordEvent).toHaveBeenCalledWith('c-1', 'revision_published', { actor: 'owner:o-1', data: { site_id: SITE_ID, revision_id: REV_ID } })
  })

  it("passes on a publish refused, with the version as it stands", async () => {
    publishRevision.mockResolvedValue({ ok: false, status: 409, error: 'This version is still being made.', code: 'building' })
    const res = await post({ action: 'publish', id: REV_ID })
    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'building', revision: READY })
    expect(recordEvent).not.toHaveBeenCalled()
  })

  it('discards the version, and 409s one already decided', async () => {
    discardRevision.mockResolvedValueOnce({ contactId: 'c-1' })
    openRevision.mockResolvedValueOnce(null)
    expect((await post({ action: 'discard', id: REV_ID })).status).toBe(200)
    expect(discardRevision).toHaveBeenCalledWith('o-1', SITE_ID, REV_ID)
    expect(recordEvent).toHaveBeenCalledWith('c-1', 'revision_discarded', expect.objectContaining({ actor: 'owner:o-1' }))
    discardRevision.mockResolvedValueOnce(null)
    expect((await post({ action: 'discard', id: REV_ID })).status).toBe(409)
  })

  it('rejects an unknown action or a version id that is no id', async () => {
    expect((await post({ action: 'x', id: REV_ID })).status).toBe(400)
    expect((await post({ action: 'publish', id: 'v1' })).status).toBe(400)
  })
})
