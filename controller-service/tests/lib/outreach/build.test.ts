// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// The in-call build behind the call tools: a draft with an instant sketch and a preview link, a brief that fills the
// sketch at once and starts one background generation (queuing one follow-up), changes through the studio's revise
// paths, and publish with a claim link. The contact row and its events live in an in-memory table; the studio and
// the Showcase store are mocked.

const SYSTEM = { id: '99999999-9999-4999-8999-999999999999', email: 'outreach-system@jeffistores.in' }
const CONTACT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const SITE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'

const h = vi.hoisted(() => {
  const db = {
    contacts: new Map<string, any>(),
    events: [] as { contact_id: string; kind: string; data: any; actor: string }[],
  }
  const run = async (sql: string, p: any[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim()
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(q)) return { rows: [], rowCount: 0 }
    if (q.startsWith('SELECT * FROM outreach_contacts WHERE id = $1')) {
      const c = db.contacts.get(p[0])
      return { rows: c ? [structuredClone(c)] : [], rowCount: c ? 1 : 0 }
    }
    // lead-facts.ts writeFacts: columns, then extra keys and provenance stamps merged in.
    if (/^UPDATE outreach_contacts SET (business_name|owner_name|category|city|address|language) = /.test(q) || q.includes("jsonb_build_object('provenance'")) {
      const c = db.contacts.get(p[0])
      for (const m of q.matchAll(/(?:SET |, )(business_name|owner_name|category|city|address|language) = \$(\d+)/g)) c[m[1]] = p[Number(m[2]) - 1]
      const patch = q.match(/extra = COALESCE\(extra, '\{\}'::jsonb\) \|\| \$(\d+)::jsonb/)
      if (patch) c.extra = { ...c.extra, ...JSON.parse(p[Number(patch[1]) - 1]) }
      const stamps = q.match(/jsonb_build_object\('provenance', .*?\|\| \$(\d+)::jsonb\)/)
      if (stamps) c.extra = { ...c.extra, provenance: { ...c.extra.provenance, ...JSON.parse(p[Number(stamps[1]) - 1]) } }
      return { rows: [], rowCount: 1 }
    }
    if (q.startsWith("UPDATE outreach_contacts SET extra = COALESCE(extra, '{}'::jsonb) || $2::jsonb")) {
      const c = db.contacts.get(p[0])
      c.extra = { ...c.extra, ...JSON.parse(p[1]) }
      if (p[2]) c.showcase_site_id = p[2]
      return { rows: [], rowCount: 1 }
    }
    if (q.startsWith('INSERT INTO outreach_events')) {
      db.events.push({ contact_id: p[0], kind: p[2], data: p[3] ? JSON.parse(p[3]) : null, actor: p[4] })
      return { rows: [], rowCount: 1 }
    }
    if (q.startsWith('SELECT status FROM outreach_contacts WHERE id = $1 FOR UPDATE')) return { rows: [{ status: db.contacts.get(p[0]).status }] }
    if (q.startsWith('UPDATE outreach_contacts SET status = $2')) {
      const c = db.contacts.get(p[0])
      c.status = p[1]
      return { rows: [structuredClone(c)], rowCount: 1 }
    }
    throw new Error(`unexpected SQL: ${q}`)
  }
  const pool = { query: run, connect: async () => ({ query: run, release: () => {} }) }
  return {
    db,
    pool,
    site: null as any,
    session: null as any,
    getShowcaseById: vi.fn(),
    updateShowcase: vi.fn(),
    createShowcaseDraft: vi.fn(),
    checkShowcaseSlug: vi.fn(),
    mintPreview: vi.fn(),
    publishOwnerShowcase: vi.fn(),
    copyStudioPage: vi.fn(),
    startShowcaseStudio: vi.fn(),
    syncShowcaseStudio: vi.fn(),
    applyTheme: vi.fn(),
    getStudioSession: vi.fn(),
    claimRebuild: vi.fn(),
    settleRebuild: vi.fn(),
    saveStudioPage: vi.fn(),
    updateStudioSession: vi.fn(),
    createClaimToken: vi.fn(),
    startRun: vi.fn(),
    pushPage: vi.fn(),
    requestRevision: vi.fn(),
    askJson: vi.fn(),
    tweakSection: vi.fn(),
    stock: vi.fn(),
    resolveMapPin: vi.fn(async (): Promise<unknown> => null),
    models: [] as string[],
    ai: { down: false },
    cp: vi.fn(async () => ({ rows: [] as unknown[], rowCount: 1 })),
  }
})

vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => h.pool }))
vi.mock('@/lib/tenant-registry', async orig => ({ ...(await orig<typeof import('@/lib/tenant-registry')>()), controlPlanePool: () => ({ query: h.cp }) }))
vi.mock('@/lib/showcase/map-link', async orig => ({ ...(await orig<typeof import('@/lib/showcase/map-link')>()), resolveMapPin: h.resolveMapPin }))
vi.mock('@/lib/ai/stock', () => ({ seedOf: () => 7, stockPicture: h.stock, pictureFor: async () => null }))
vi.mock('@controller/lib/outreach/claim', () => ({ ensureOutreachSystemOwner: async () => SYSTEM, siteHolderId: async (c: { owner_id?: string | null }) => c.owner_id || SYSTEM.id, transferOutreachSite: vi.fn(), createClaimToken: h.createClaimToken }))
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: h.getShowcaseById,
  updateShowcase: h.updateShowcase,
  createShowcaseDraft: h.createShowcaseDraft,
  checkShowcaseSlug: h.checkShowcaseSlug,
  recordShowcaseGeneration: vi.fn(),
}))
vi.mock('@/lib/showcase/preview-token', () => ({ mintPreview: h.mintPreview }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ publishOwnerShowcase: h.publishOwnerShowcase, copyStudioPage: h.copyStudioPage }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: h.startShowcaseStudio, syncShowcaseStudio: h.syncShowcaseStudio, detailsAnswers: () => ({}) }))
vi.mock('@controller/lib/site-studio/themes', () => ({ applyTheme: h.applyTheme }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  getStudioSession: h.getStudioSession,
  buildRunning: (s: { status: string }) => s.status === 'building',
  claimRebuild: h.claimRebuild,
  settleRebuild: h.settleRebuild,
  saveStudioPage: h.saveStudioPage,
  updateStudioSession: h.updateStudioSession,
}))
vi.mock('@controller/lib/site-studio/funded', () => ({ funded: (_id: string, _budget: number, fn: () => unknown) => fn() }))
vi.mock('@controller/lib/site-studio/build', () => ({ studioCtx: (s: { brief: unknown }) => ({ brief: s.brief }) }))
vi.mock('@controller/lib/outreach/build/run', () => ({ startRun: h.startRun, pushPage: h.pushPage, outreachModel: () => 'agent', outreachTweakModel: () => 'agent' }))
vi.mock('@controller/lib/outreach/build/revision', () => ({ requestRevision: h.requestRevision }))
vi.mock('@/lib/site/studio/ai', () => ({ askJson: h.askJson }))
vi.mock('@/lib/site/ai-status', () => ({ siteAiKnownDown: () => h.ai.down, AI_UNAVAILABLE_MESSAGE: 'AI site generation isn’t available right now.' }))
vi.mock('@/lib/site/studio', () => ({
  tweakSection: h.tweakSection,
  runStudioWithModel: (m: string, fn: () => unknown) => {
    h.models.push(m)
    return fn()
  },
}))

import { mergeBrief, OutreachBuildError, publish, requestChange, startDraft } from '@controller/lib/outreach/build'
import { directionOf, pickTheme } from '@controller/lib/outreach/build/sketch'
import { templateReady } from '@/lib/site/themes/pages'
import { dropSketchPhotos } from '@controller/lib/outreach/build/sketch-content'
import { kindText, photoQueries } from '@controller/lib/outreach/build/sketch-copy'
import { factStatsOf } from '@controller/lib/outreach/build/facts'
import { MAX_BUILDS } from '@controller/lib/outreach/build/state'
import { STARTER_QUESTIONS } from '@/lib/showcase/starter'

const contact = (over: Record<string, unknown> = {}) => ({
  id: CONTACT,
  status: 'interested',
  business_name: 'Lens & Light',
  category: 'Photographer',
  city: 'Chennai',
  language: 'ta',
  extra: {},
  showcase_site_id: null,
  ...over,
})
// How someone we have no name for is stored: under their number.
const UNNAMED = { phone: '+919876543210', business_name: '+919876543210', category: null, city: null }
const DOC = { order: ['hdr', 'hero', 'svc'], blocks: { hdr: { id: 'hdr', props: { label: 'Header' } }, hero: { id: 'hero', props: { label: 'Opening' } }, svc: { id: 'svc', props: { label: 'Our services', source: 'x' }, visibility: { hidden: false } } } }
const PICTURE = { url: 'https://s/1.jpg', width: 1, height: 1, credit: { name: 'P', source: 'pexels' }, alt: 'x' }
const events = (kind: string) => h.db.events.filter(e => e.kind === kind)
const id = { changeId: expect.any(String) }
const wishEvents = () => h.db.events.filter(e => e.kind.startsWith('change_')).map(e => [e.kind, e.data.label, e.data.change_id])
const row = () => h.db.contacts.get(CONTACT)

beforeEach(async () => {
  vi.clearAllMocks()
  h.stock.mockReset().mockResolvedValue(PICTURE)
  await dropSketchPhotos(SITE)
  h.db.contacts.clear()
  h.db.events.length = 0
  h.models.length = 0
  h.ai.down = false
  h.db.contacts.set(CONTACT, contact())
  h.site = { id: SITE, ownerId: SYSTEM.id, slug: 'lens-light', status: 'draft', page: null, business: { name: 'Lens & Light', profession: 'Photographer', city: 'Chennai' }, content: {} }
  h.session = { id: 'sess-1', status: 'ready', direction: directionOf('minimalist.sage'), pages: { 'showcase:home': DOC }, brief: {} }
  h.getShowcaseById.mockImplementation(async (id: string) => (id === SITE && h.site ? { ...h.site } : null))
  h.updateShowcase.mockImplementation(async (_id: string, patch: any) => (h.site = { ...h.site, ...patch, updatedAt: 'later' }))
  h.checkShowcaseSlug.mockImplementation(async (slug: string) => (slug === 'lens-light' ? { ok: false, error: 'taken' } : { ok: true, slug }))
  h.createShowcaseDraft.mockImplementation(async (input: any) => ({ ok: true, site: (h.site = { ...h.site, slug: input.slug, business: input.business, ownerId: input.ownerId }) }))
  h.mintPreview.mockResolvedValue({ token: 't', jti: 'j', expiresAt: '2026-11-25T10:00:00.000Z', url: 'https://site-lens-light-chennai.jeffistores.in/preview?t=tok' })
  h.startShowcaseStudio.mockResolvedValue(h.session)
  h.applyTheme.mockImplementation(async (s: any, themeId: string) => {
    h.site = { ...h.site, page: DOC }
    return { ok: true, session: { ...s, direction: directionOf(themeId) } }
  })
  h.getStudioSession.mockImplementation(async () => h.session)
  h.syncShowcaseStudio.mockImplementation(async (s: unknown) => s)
  h.claimRebuild.mockImplementation(async () => ({ ...h.session, status: 'building' }))
  h.settleRebuild.mockResolvedValue({ ...h.session, status: 'ready' })
  h.updateStudioSession.mockImplementation(async (_id: string, patch: any) => (h.session = { ...h.session, ...patch }))
  h.pushPage.mockResolvedValue(true)
  h.requestRevision.mockResolvedValue('started')
  h.createClaimToken.mockResolvedValue({ token: 'claim-tok', expiresAt: '2026-12-08T00:00:00.000Z', url: 'https://ecom.jeffistores.in/claim/claim-tok' })
})

// The live case (contact 67c26ef7, docs/plans/SHOWCASE_INPUT_PARITY.md §1): a lead row for a sweet shop, a call about
// "Apple Store" where the owner said refurbished phones in Whitefield (7 Dec), then, the site claimed, a call asking for
// a redesign as a sweet shop (9 Dec).
describe('what the caller says wins over the run’s inputs', () => {
  const inputs = { businessName: 'Apple Store', whatTheyDo: 'Sweet shop', city: 'Madurai' }

  it('builds for what they said, however often a node passes the inputs again', async () => {
    h.db.contacts.set(CONTACT, contact({ business_name: 'Apple Store', category: 'Sweet shop', city: 'Madurai', language: 'en' }))
    h.site = { ...h.site, business: { name: 'Apple Store', profession: 'Sweet shop', city: 'Madurai' } }
    await mergeBrief(CONTACT, { whatTheyDo: 'We sell refurbished phones', city: 'Whitefield, Bangalore' }, undefined, { source: 'call' })
    await mergeBrief(CONTACT, { whatTheyDo: 'Sweet shop.' }, inputs)
    expect(row()).toMatchObject({ business_name: 'Apple Store', city: 'Whitefield, Bangalore', category: expect.stringMatching(/phone/i) })
    expect(row().extra.brief.whatTheyDo).toBe('We sell refurbished phones')
    expect(row().extra.provenance).toMatchObject({ city: { source: 'call', was: 'Madurai' }, whatTheyDo: { source: 'call', was: 'Sweet shop' } })
    expect(h.site.business.city).toBe('Whitefield, Bangalore')
    expect(JSON.stringify([h.site.business, h.site.content.services ?? []])).not.toMatch(/Madurai|sweet/i)
    expect(photoQueries(row().category, row().extra.brief.whatTheyDo)!.flat().join(' ')).toMatch(/smartphones|electronics/i)
  })

  it('a site its owner claimed is theirs: a redesign asked on a call starts a new version for them to review, the live site and their studio untouched', async () => {
    h.db.contacts.set(CONTACT, contact({ status: 'claimed', owner_id: 'owner-1', business_name: 'Apple Store', category: 'Refurbished phone seller', city: 'Whitefield, Bangalore', language: 'en', showcase_site_id: SITE }))
    h.site = { ...h.site, ownerId: 'owner-1', status: 'live', business: { name: 'Apple Store', profession: 'Refurbished phone seller', city: 'Whitefield, Bangalore' } }
    const before = JSON.stringify(h.site)
    const r = await mergeBrief(CONTACT, { whatTheyDo: 'Sweets across Karnataka', style: 'simple and clear' }, undefined, { source: 'call' })
    expect(r).toMatchObject({ owned: true, building: false, revision: 'started' })
    expect(row().extra.brief).toMatchObject({ whatTheyDo: 'Sweets across Karnataka', style: 'simple and clear' })
    expect(h.requestRevision).toHaveBeenCalledWith(CONTACT, 'call')
    expect(events('build_started')).toHaveLength(0)
    expect(events('change_for_owner')[0].data).toMatchObject({ keys: ['whatTheyDo', 'style'], site_id: SITE })
    expect(h.startRun).not.toHaveBeenCalled()
    expect(h.createShowcaseDraft).not.toHaveBeenCalled()
    expect(h.updateShowcase).not.toHaveBeenCalled()
    expect(h.saveStudioPage).not.toHaveBeenCalled()
    expect(h.updateStudioSession).not.toHaveBeenCalled()
    expect(JSON.stringify(h.site)).toBe(before)
  })

  it('on a claimed site only the caller or the chat starts a new version; the team\'s inputs and a held brief are only saved', async () => {
    h.db.contacts.set(CONTACT, contact({ status: 'claimed', owner_id: 'owner-1', language: 'en', showcase_site_id: SITE }))
    h.site = { ...h.site, ownerId: 'owner-1', status: 'live' }
    expect(await mergeBrief(CONTACT, { style: 'warm' }, undefined, { source: 'staff' })).toMatchObject({ owned: true, revision: null })
    expect(await mergeBrief(CONTACT, { style: 'bold' }, undefined, { source: 'chat', hold: true })).toMatchObject({ owned: true, revision: null })
    expect(h.requestRevision).not.toHaveBeenCalled()
    h.requestRevision.mockRejectedValueOnce(new Error('db down'))
    expect(await mergeBrief(CONTACT, { style: 'calm' }, undefined, { source: 'chat' })).toMatchObject({ owned: true, revision: null })
    expect(h.requestRevision).toHaveBeenCalledWith(CONTACT, 'chat')
  })
})

describe('startDraft', () => {
  it('makes a draft held by the outreach owner, wearing a sketch at once, with a preview link', async () => {
    const r = await startDraft(CONTACT, { businessName: ' Lens  & Light ', language: 'ta' })
    expect(r).toEqual({ siteId: SITE, previewUrl: 'https://site-lens-light-chennai.jeffistores.in/preview?t=tok' })
    const draft = h.createShowcaseDraft.mock.calls[0][0]
    expect(draft).toMatchObject({ ownerId: SYSTEM.id, tenantId: null, slug: 'lens-light-chennai', business: { name: 'Lens & Light', profession: 'Photographer', city: 'Chennai' } })
    expect(h.applyTheme).toHaveBeenCalledWith(h.session, expect.stringMatching(/^glass\./), { replace: true })
    expect(row()).toMatchObject({ showcase_site_id: SITE, status: 'building', extra: { build: { state: 'idle', builds: 0, callLanguage: 'ta' } } })
    expect(events('draft_started')[0].data).toMatchObject({ site_id: SITE, slug: 'lens-light-chennai', previewUrl: r.previewUrl })
    expect(events('status_change')[0].data).toMatchObject({ from: 'interested', to: 'building' })
  })

  it('is idempotent per contact: the same site, a fresh link, the name the contact\'s (the one its messages use)', async () => {
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })
    // A name passed in does not rename the site away from the contact; one the caller gave (startPreview sets it first) does.
    await startDraft(CONTACT, { businessName: 'Lens and Light Studio', language: 'ta' })
    expect(h.updateShowcase).not.toHaveBeenCalled()
    h.db.contacts.set(CONTACT, { ...row(), business_name: 'Lens and Light Studio' })
    const again = await startDraft(CONTACT, { businessName: 'Lens and Light Studio', language: 'ta' })
    expect(again.siteId).toBe(SITE)
    expect(h.createShowcaseDraft).toHaveBeenCalledTimes(1)
    expect(h.applyTheme).toHaveBeenCalledTimes(1)
    expect(h.updateShowcase).toHaveBeenCalledWith(SITE, { business: expect.objectContaining({ name: 'Lens and Light Studio' }) })
    expect(events('preview_link')).toHaveLength(2)
    expect(h.mintPreview).toHaveBeenCalledTimes(3)
  })

  it('wears the palette for its kind of business from the first link', async () => {
    h.db.contacts.set(CONTACT, contact({ category: 'Plant nursery' }))
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'en' })
    const worn = h.applyTheme.mock.calls[0][1]
    expect(worn).toBe(pickTheme(undefined, CONTACT, null, kindText('Plant nursery', '')))
    expect(worn).toBe(templateReady('glass', 'showcase') ? 'glass.mint' : 'minimalist.sage')
    // Not the palette the contact's id alone would give.
    expect(worn).not.toBe(pickTheme(undefined, CONTACT))
  })

  it('looks for its pictures at once, and the link waits for none', async () => {
    let found!: (p: unknown) => void
    h.stock.mockReturnValue(new Promise(r => (found = r)))
    expect((await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })).previewUrl).toContain('/preview?t=')
    expect(h.stock).toHaveBeenCalledTimes(4)
    found(PICTURE)
  })

  it('shows the address, hours and map that came with the lead or the run', async () => {
    h.db.contacts.set(CONTACT, contact({ address: '12 Anna Salai' }))
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' }, { address: '9 Other Road', hours: 'Mon-Sat 10-7', mapsUrl: 'https://maps.google.com/?cid=1' })
    expect(h.createShowcaseDraft.mock.calls[0][0].business).toMatchObject({ address: '12 Anna Salai', hours: 'Mon-Sat 10-7', mapUrl: 'https://maps.google.com/?cid=1' })
  })

  it('shows the place a map link names on the first link, and follows a short link after the answer', async () => {
    const full = 'https://www.google.com/maps/place/Lens+%26+Light/@13.05,80.25,17z/data=!3m1!4b1!4m6!3m5!8m2!3d13.0512!4d80.2489'
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' }, { mapsUrl: full })
    expect(h.createShowcaseDraft.mock.calls[0][0].business.mapPin).toEqual({ from: full, lat: 13.0512, lng: 80.2489 })
    expect(h.resolveMapPin).not.toHaveBeenCalled()

    h.db.contacts.set(CONTACT, contact())
    h.createShowcaseDraft.mockClear()
    h.cp.mockClear()
    const short = 'https://maps.app.goo.gl/AbCd1234'
    h.resolveMapPin.mockResolvedValueOnce({ from: short, lat: 13.0512, lng: 80.2489 })
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' }, { mapsUrl: short })
    expect(h.createShowcaseDraft.mock.calls[0][0].business.mapPin).toBeUndefined()
    await vi.waitFor(() => expect(h.cp.mock.calls.some(c => /jsonb_build_object\('mapPin'/.test(String(c[0])))).toBe(true))
    const write = h.cp.mock.calls.find(c => /jsonb_build_object\('mapPin'/.test(String(c[0])))!
    expect(String(write[0])).toContain(`business->>'mapUrl' = $2`)
    expect(write[1]?.slice(1)).toEqual([short, JSON.stringify({ from: short, lat: 13.0512, lng: 80.2489 })])
  })

  it('gives an earlier draft what it lacks of them, never over what it shows', async () => {
    h.db.contacts.set(CONTACT, contact({ showcase_site_id: SITE, address: '12 Anna Salai', extra: { hours: '9-9' } }))
    h.site.business = { ...h.site.business, hours: '10-6' }
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })
    expect(h.site.business).toMatchObject({ address: '12 Anna Salai', hours: '10-6' })
  })

  it('moves a contact still in its call through interested', async () => {
    h.db.contacts.set(CONTACT, contact({ status: 'calling' }))
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'en' })
    expect(events('status_change').map(e => e.data.to)).toEqual(['interested', 'building'])
  })

  it('starts no site named after a phone number: its address is made from the name', async () => {
    h.db.contacts.set(CONTACT, contact(UNNAMED))
    await expect(startDraft(CONTACT, { businessName: UNNAMED.phone, language: 'ta' })).rejects.toMatchObject({ code: 'details' })
    expect(h.createShowcaseDraft).not.toHaveBeenCalled()
    await startDraft(CONTACT, { businessName: 'Ganesh Tailors', language: 'ta' })
    expect(h.createShowcaseDraft.mock.calls[0][0]).toMatchObject({ slug: 'ganesh-tailors', business: { name: 'Ganesh Tailors' } })
  })

  it('refuses an unknown contact, and builds nothing for one that opted out', async () => {
    await expect(startDraft('00000000-0000-4000-8000-000000000000', { businessName: 'X', language: 'en' })).rejects.toBeInstanceOf(OutreachBuildError)
    h.db.contacts.set(CONTACT, contact({ status: 'opted_out', opted_out_at: '2026-11-24T09:00:00Z' }))
    await expect(startDraft(CONTACT, { businessName: 'Lens & Light', language: 'en' })).rejects.toMatchObject({ code: 'opted_out' })
    await expect(mergeBrief(CONTACT, { whatTheyDo: 'x' })).rejects.toMatchObject({ code: 'opted_out' })
    const refused = { ok: false, summary: 'Nothing more can be changed for this business.' }
    expect(await requestChange(CONTACT, 'make it blue')).toEqual({ ...id, ...refused, error: 'opted_out' })
    h.db.contacts.set(CONTACT, contact({ status: 'dnd' }))
    expect(await requestChange(CONTACT, 'make it blue')).toEqual({ ...id, ...refused })
    expect(h.createShowcaseDraft).not.toHaveBeenCalled()
  })
})

describe('mergeBrief', () => {
  beforeEach(async () => {
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })
    h.db.events.length = 0
  })

  it('fills the sketch at once, says what to ask next, and starts the design as soon as it knows what they do', async () => {
    const r = await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography in Chennai.', hours: 'Mon-Sat 10-7', contact: { phone: '9840012345' } })
    expect(r).toEqual({ building: true, missing: ['audience', 'highlights', 'address', 'style'], design: 'designing', aiDown: false, owned: false })
    expect(row().extra.brief).toEqual({ whatTheyDo: 'Wedding photography in Chennai.', hours: 'Mon-Sat 10-7', contact: { phone: '9840012345' } })
    expect(h.site.business).toMatchObject({ name: 'Lens & Light', tagline: 'Wedding photography in Chennai', hours: 'Mon-Sat 10-7', phone: '9840012345' })
    expect(h.syncShowcaseStudio).toHaveBeenCalled()
    expect(h.startRun).toHaveBeenCalledTimes(1)
    expect(events('brief_updated')[0].data.keys).toEqual(['whatTheyDo', 'hours', 'contact'])
  })

  it('keeps the colours of the link they have when what they do comes in', async () => {
    h.session = { ...h.session, direction: directionOf('glass.lagoon') }
    h.applyTheme.mockClear()
    await mergeBrief(CONTACT, { whatTheyDo: 'Sweets and cakes for weddings' })
    expect(h.applyTheme).not.toHaveBeenCalled()
  })

  it('counts nothing as missing that came with the lead or the run, and shows it', async () => {
    h.db.contacts.set(CONTACT, { ...row(), address: '12 Anna Salai' })
    const r = await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography' }, { hours: 'Mon-Sat 10-7' }, { source: 'call' })
    expect(r.missing).toEqual(['audience', 'highlights', 'contact', 'style'])
    expect(h.site.business).toMatchObject({ address: '12 Anna Salai', hours: 'Mon-Sat 10-7' })
  })

  it('keeps the trade they gave as a lead detail (updateLead) over the one the run came with', async () => {
    h.db.contacts.set(CONTACT, { ...row(), category: 'Phone shop', extra: { ...row().extra, brief: {}, provenance: { whatTheyDo: { source: 'call', at: 'a', was: 'Photographer' } } } })
    await mergeBrief(CONTACT, {}, { whatTheyDo: 'Sweet shop' })
    expect(row()).toMatchObject({ category: 'Phone shop', extra: { brief: { whatTheyDo: 'Phone shop' } } })
    expect(JSON.stringify(h.site.business)).not.toMatch(/sweet/i)
  })

  it('looks for other pictures once they name another trade than the lead row', async () => {
    h.stock.mockClear()
    await mergeBrief(CONTACT, { whatTheyDo: 'We bake cakes' }, undefined, { source: 'call' })
    expect(h.stock.mock.calls.map(c => c[0].queries[0])).toEqual(photoQueries('Bakery', 'We bake cakes')!.map(q => q[0]))
  })

  it('starts one background generation once it knows what they do, and queues one follow-up while it runs', async () => {
    const first = await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography' })
    expect(first.building).toBe(true)
    expect(h.startRun).toHaveBeenCalledTimes(1)
    const runId = h.startRun.mock.calls[0][1]
    expect(row().extra.build).toMatchObject({ state: 'running', runId, builds: 1, queued: false })
    await mergeBrief(CONTACT, { audience: 'Couples planning a wedding' })
    await mergeBrief(CONTACT, { highlights: ['Drone shots'] })
    await mergeBrief(CONTACT, { highlights: ['Same-day edits'] })
    expect(h.startRun).toHaveBeenCalledTimes(1)
    expect(row().extra.build).toMatchObject({ queued: true, builds: 1 })
    expect(events('build_started')).toHaveLength(1)
    expect(events('build_queued')).toHaveLength(1)
  })

  it('does not design again for details the page shows live', async () => {
    await mergeBrief(CONTACT, { whatTheyDo: 'Bakery', audience: 'Families' })
    const b = row().extra.build
    h.db.contacts.get(CONTACT).extra.build = { ...b, state: 'done', builtAt: '2026-11-24T10:02:00.000Z' }
    const r = await mergeBrief(CONTACT, { hours: '8-8', address: '12 Anna Salai' })
    expect(r.building).toBe(false)
    expect(h.startRun).toHaveBeenCalledTimes(1)
    expect(h.site.business).toMatchObject({ hours: '8-8', address: '12 Anna Salai' })
  })

  it('starts no doomed run while the site AI is down: the design waits and the preview stays the sketch', async () => {
    h.ai.down = true
    const r = await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography' })
    expect(r).toMatchObject({ building: false, design: 'sketch', aiDown: true })
    expect(h.startRun).not.toHaveBeenCalled()
    expect(row().extra.build).toMatchObject({ state: 'failed', builds: 0, waitingOnAi: true })
    expect(events('build_started')).toHaveLength(0)
    expect(events('build_waiting_ai')).toHaveLength(1)
    // the AI comes back: the next detail starts the design
    h.ai.down = false
    await mergeBrief(CONTACT, { audience: 'Couples' })
    expect(h.startRun).toHaveBeenCalledTimes(1)
    expect(row().extra.build).toMatchObject({ state: 'running', builds: 1 })
    expect(row().extra.build.waitingOnAi).toBeFalsy()
  })

  it('re-themes the sketch for a look asked for before the full design', async () => {
    await mergeBrief(CONTACT, { style: 'bold and orange' })
    expect(h.applyTheme).toHaveBeenLastCalledWith(expect.anything(), 'brutalist.safety-orange', { replace: true })
  })

  it('starts the draft itself when the call gave details first', async () => {
    h.db.contacts.set(CONTACT, contact())
    h.createShowcaseDraft.mockClear()
    await mergeBrief(CONTACT, { whatTheyDo: 'Tuition classes' })
    expect(h.createShowcaseDraft).toHaveBeenCalledTimes(1)
    expect(row().showcase_site_id).toBe(SITE)
  })

  it('names the site after the business they name, not after the lead row', async () => {
    h.db.contacts.set(CONTACT, contact())
    h.createShowcaseDraft.mockClear()
    await mergeBrief(CONTACT, { businessName: 'Sunrise Bakery', whatTheyDo: 'We bake cakes' }, undefined, { source: 'call' })
    expect(h.createShowcaseDraft.mock.calls.map(c => [c[0].slug, c[0].business.name])).toEqual([['sunrise-bakery', 'Sunrise Bakery']])
    expect(JSON.stringify(h.createShowcaseDraft.mock.calls[0][0].business)).not.toMatch(/photograph/i)
    expect(row().extra.provenance.businessName).toMatchObject({ source: 'call', was: 'Lens & Light' })
    expect(h.startRun).toHaveBeenCalledTimes(1)
  })

  it('keeps what a caller without a name says, and starts the site and its design once they give one', async () => {
    h.db.contacts.set(CONTACT, contact(UNNAMED))
    h.createShowcaseDraft.mockClear()
    expect(await mergeBrief(CONTACT, { whatTheyDo: 'Tailoring for men and women', city: 'Madurai' }, undefined, { source: 'call' })).toMatchObject({ building: false, owned: false, needsName: true })
    expect(row()).toMatchObject({ showcase_site_id: null, city: 'Madurai', extra: { brief: { whatTheyDo: 'Tailoring for men and women' } } })
    expect(h.createShowcaseDraft).not.toHaveBeenCalled()
    expect(h.startRun).not.toHaveBeenCalled()
    await mergeBrief(CONTACT, { businessName: 'Ganesh Tailors' }, undefined, { source: 'call' })
    expect(h.createShowcaseDraft.mock.calls.map(c => c[0].slug)).toEqual(['ganesh-tailors'])
    expect(h.site.business).toMatchObject({ name: 'Ganesh Tailors', city: 'Madurai' })
    expect(h.startRun).toHaveBeenCalledTimes(1)
    // Blank, so a workflow test's reset gives the contact its number back (forgetSaid).
    expect(row().extra.provenance.businessName).toMatchObject({ source: 'call', was: '' })
  })
})

// The numbers band as last written: the sketch's content patch or a finished design's refresh.
const statsWritten = () => {
  const call = [...h.cp.mock.calls].reverse().find(c => /'stats'|\|\| \$2::jsonb/.test(String(c[0])) && /"stats"|^\[/.test(String(c[1]?.[1])))
  if (!call) return null
  const v = JSON.parse(String(call[1][1]))
  return (Array.isArray(v) ? v : v.stats) as { value: string; label: string }[]
}

describe('one language per site, and their own numbers', () => {
  beforeEach(async () => {
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })
    h.db.events.length = 0
  })

  it('is English though the call is in Tamil: the start form’s language is the call’s, never the site’s', async () => {
    await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography' }, { language: 'ta' })
    expect(row().extra.brief.language).toBeUndefined()
    expect(h.site.business.language || '').toBe('')
  })

  it('drops a language an input set before, and takes none said on the call or in a chat: the site stays English', async () => {
    h.db.contacts.get(CONTACT).extra.brief = { whatTheyDo: 'Wedding photography', language: 'ta' }
    h.site = { ...h.site, business: { ...h.site.business, language: 'ta' } }
    await mergeBrief(CONTACT, { hours: '9-6' })
    expect(row().extra.brief.language).toBeUndefined()
    expect(h.site.business.language || '').toBe('')
    await mergeBrief(CONTACT, { language: 'ta' }, undefined, { source: 'call' })
    await mergeBrief(CONTACT, { language: 'hi', hours: '9-7' }, undefined, { source: 'chat' })
    expect(row().extra.brief).toMatchObject({ hours: '9-7' })
    expect(row().extra.brief.language).toBeUndefined()
    expect(h.site.business.language || '').toBe('')
  })

  it('keeps a tagline written in the site’s language rather than one in another script', async () => {
    h.db.contacts.get(CONTACT).extra.brief = { whatTheyDo: 'Wedding photography in Chennai.', language: 'ta' }
    h.db.contacts.get(CONTACT).extra.provenance = { siteLanguage: { source: 'call', at: 'a' } }
    h.site = { ...h.site, business: { ...h.site.business, language: 'ta', tagline: 'திருமண புகைப்படங்கள்', about: 'சென்னையில் திருமண புகைப்படங்கள்' } }
    await mergeBrief(CONTACT, { hours: '9-6' })
    expect(h.site.business).toMatchObject({ tagline: 'திருமண புகைப்படங்கள்', about: 'சென்னையில் திருமண புகைப்படங்கள்', language: 'ta' })
  })

  it('shows the years they say over the start form’s, on the sketch and on a finished design', async () => {
    await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography' }, { yearsRunning: 15 })
    expect(statsWritten()?.map(s => s.value)).toEqual(['15+'])
    await mergeBrief(CONTACT, { yearsRunning: 14 }, { yearsRunning: 15 }, { source: 'call' })
    expect(row().extra.saidFacts).toEqual({ yearsRunning: 14 })
    expect(statsWritten()?.map(s => s.value)).toEqual(['14+'])
    // The design finished; its numbers band holds the listing's and their own. A later input changes neither.
    h.db.contacts.get(CONTACT).extra.build = { ...row().extra.build, state: 'done', builtAt: '2026-12-28T10:00:00.000Z' }
    h.site = { ...h.site, content: { stats: [factStatsOf({ yearsRunning: 15 }, 'Chennai')[0], { value: '500+', label: 'Weddings shot' }] } }
    h.cp.mockClear()
    await mergeBrief(CONTACT, { audience: 'Couples' }, { yearsRunning: 16 })
    expect(statsWritten()).toEqual([factStatsOf({ yearsRunning: 14 }, 'Chennai')[0], { value: '500+', label: 'Weddings shot' }])
  })

  it('puts reviews pasted on the start form on the site as they are written, with the rating where it was given', async () => {
    const reviews = 'Justdial\n4.4 ★ 1,024 Ratings\nMeena K\n5.0\n12 Mar 2024\nVery good service and on time delivery'
    await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography' }, { reviews })
    const patch = [...h.cp.mock.calls].map(c => String(c[1]?.[1] ?? '')).find(v => v.includes('"reviews"'))
    expect(JSON.parse(patch!).reviews).toEqual([{ name: 'Meena K', quote: 'Very good service and on time delivery', rating: 5, date: '12 Mar 2024', source: 'Justdial' }])
    expect(statsWritten()).toEqual([{ value: '4.4★', label: 'on Justdial' }, { value: '1024', label: 'Justdial reviews' }])
  })

  it('shows pasted reviews on the first link, and takes them off once the lead turns out to be another business', async () => {
    const reviews = 'Meena K\n5.0\n12 Mar 2024\nVery good service and on time delivery'
    const meena = [{ name: 'Meena K', quote: 'Very good service and on time delivery', rating: 5, date: '12 Mar 2024' }]
    h.cp.mockClear()
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' }, { reviews })
    const first = h.cp.mock.calls.find(c => /jsonb_build_object\('reviews'/.test(String(c[0])))
    expect(JSON.parse(String(first?.[1]?.[1]))).toEqual(meena)
    expect(row().extra.facts.reviews).toEqual(meena)
    const c = h.db.contacts.get(CONTACT)
    c.extra.provenance = { ...c.extra.provenance, businessName: { source: 'call', at: 'b', was: 'Sharma Sweets' } }
    await mergeBrief(CONTACT, { hours: '9-6' })
    const drop = h.cp.mock.calls.find(q => String(q[0]).includes(`'{"reviews": []}'`))
    expect(JSON.parse(String(drop?.[1]?.[1]))).toEqual(meena)
  })

  it('asks the everyday questions on the first link, answers them with the ways to reach the business, and only in English', async () => {
    const asked = (call?: unknown[]) => JSON.parse(String(call?.[1]?.[1] ?? 'null'))
    const sketchPatch = () => asked([...h.cp.mock.calls].reverse().find(c => /"faqs"/.test(String(c[1]?.[1] ?? ''))))
    h.cp.mockClear()
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })
    const first = asked(h.cp.mock.calls.find(c => /jsonb_build_object\('faqs'/.test(String(c[0]))))
    expect(first.map((f: { q: string }) => f.q)).toEqual(STARTER_QUESTIONS)
    h.site = { ...h.site, content: { faqs: first } }
    await mergeBrief(CONTACT, { contact: { email: 'hello@example.com' } })
    expect(sketchPatch().faqs[0].a).toBe('Email us or leave your details in the form on this page, and we will get back to you.')
    // A language said on the call changes nothing: the site and its questions stay English.
    await mergeBrief(CONTACT, { language: 'ta' }, undefined, { source: 'call' })
    expect(sketchPatch().faqs.map((f: { q: string }) => f.q)).toEqual(STARTER_QUESTIONS)
  })

  it('takes no years from an input as theirs', async () => {
    await mergeBrief(CONTACT, { yearsRunning: 9 })
    expect(row().extra.saidFacts).toBeUndefined()
  })
})

describe('requestChange', () => {
  beforeEach(async () => {
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })
    await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography', audience: 'Couples' })
    h.db.contacts.get(CONTACT).extra.build = { ...row().extra.build, state: 'done', builtAt: '2026-11-24T10:02:00.000Z' }
    h.db.events.length = 0
    h.startRun.mockClear()
  })

  it('takes the address off when asked; no input brings it back, only they do', async () => {
    h.db.contacts.set(CONTACT, { ...row(), address: '12 Anna Salai' })
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })
    expect(h.site.business.address).toBe('12 Anna Salai')
    expect(await requestChange(CONTACT, "Don't show our address on the website")).toEqual({ ...id, ok: true, summary: "Done. The address won't show on your website." })
    expect(h.site.business.address).toBeFalsy()
    const later = await mergeBrief(CONTACT, { audience: 'Families' }, { address: '12 Anna Salai' })
    expect(h.site.business.address).toBeFalsy()
    expect(later.missing).not.toContain('address')
    await mergeBrief(CONTACT, { address: '14 Lake Road' }, undefined, { source: 'call' })
    expect(h.site.business.address).toBe('14 Lake Road')
  })

  it('shows it again when they want it back', async () => {
    h.db.contacts.set(CONTACT, { ...row(), address: '12 Anna Salai' })
    await mergeBrief(CONTACT, { hours: '9-9' }, undefined, { source: 'call' })
    await requestChange(CONTACT, 'Remove the address and the hours')
    expect([h.site.business.address, h.site.business.hours].filter(Boolean)).toEqual([])
    // Live by now, so nothing fills an empty detail by itself.
    h.site.status = 'live'
    expect(await requestChange(CONTACT, 'No, put the address back')).toEqual({ ...id, ok: true, summary: 'Done. The address will show on your website again.' })
    expect(h.site.business.address).toBe('12 Anna Salai')
    expect(await requestChange(CONTACT, 'Show the opening hours again')).toEqual({ ...id, ok: true, summary: 'Done. The opening hours will show on your website again.' })
    expect(h.site.business.hours).toBe('9-9')
    expect(row().extra.brief.leaveOut).toBeUndefined()
    expect(h.tweakSection).not.toHaveBeenCalled()
  })

  it('asks for one we never had, or had only for the business they renamed', async () => {
    const ask = 'We no longer have their opening hours: ask, then save the answer with addDetails.'
    h.site.business = { ...h.site.business, hours: '9-9' }
    await requestChange(CONTACT, 'Remove the hours')
    expect(await requestChange(CONTACT, 'Remove the address and show the opening hours again')).toEqual({ ...id, ok: true, tell: true, changed: true, summary: `Done. The address won't show on your website. ${ask}` })
    await mergeBrief(CONTACT, { hours: '9-9' })
    await requestChange(CONTACT, 'Remove the hours')
    row().extra.provenance = { ...row().extra.provenance, businessName: { source: 'call', at: 'a', was: 'Apple Store' } }
    expect(await requestChange(CONTACT, 'Show the opening hours again')).toEqual({ ...id, ok: false, tell: true, summary: ask })
  })

  it('makes the other change of a request that also takes a detail off', async () => {
    h.site.business = { ...h.site.business, hours: '9-9' }
    h.askJson.mockResolvedValue({ target: 'section', section: 1 })
    h.tweakSection.mockResolvedValue({ id: 'new', type: 'code_section', props: { label: 'Opening', source: 'y' } })
    expect(await requestChange(CONTACT, 'Hide the timings and make the headline bigger')).toEqual({ ...id, ok: true, summary: expect.stringMatching(/^Done\. The opening hours won't show on your website\. Done\. I've updated/) })
    expect(h.site.business.hours).toBeFalsy()
    expect(h.tweakSection.mock.calls[0][2]).toBe('make the headline bigger')
  })

  it('says the detail is off also when the other change fails, or has to wait', async () => {
    const off = "Done. The opening hours won't show on your website."
    h.askJson.mockRejectedValue(new Error('gateway down'))
    h.tweakSection.mockRejectedValue(new Error('could not compile'))
    expect(await requestChange(CONTACT, 'Hide the timings and change the services layout')).toEqual({ ...id, ok: true, tell: true, changed: true, summary: expect.stringContaining(`${off} I couldn't make that change`) })
    h.ai.down = true
    h.db.contacts.get(CONTACT).extra.build = { state: 'failed', builds: 3, hash: 'x' }
    expect(await requestChange(CONTACT, 'Hide the timings and make the photos bigger')).toEqual({ ...id, ok: true, tell: true, changed: true, summary: expect.stringContaining(`${off} Noted`) })
  })

  it('folds a change into the next design while the first is not done', async () => {
    h.db.contacts.get(CONTACT).extra.build = { state: 'running', builds: 1, runId: 'r', hash: 'x', startedAt: new Date().toISOString() }
    const r = await requestChange(CONTACT, 'show more wedding photos')
    expect(r.ok).toBe(true)
    expect(r.summary).toMatch(/working that into the design/)
    expect(row().extra.brief.changes).toEqual(['show more wedding photos'])
    expect(row().extra.build.queued).toBe(true)
    expect(h.tweakSection).not.toHaveBeenCalled()
  })

  it('rewrites the one section asked about through the studio tweak, on the faster model', async () => {
    h.askJson.mockResolvedValue({ target: 'section', section: 2 })
    h.tweakSection.mockResolvedValue({ id: 'new', type: 'code_section', props: { label: 'Our services', source: 'y' } })
    const r = await requestChange(CONTACT, 'add candid shoots to the services')
    expect(r).toEqual({ ...id, ok: true, summary: "Done. I've updated the services section; it's on your preview now." })
    expect(h.tweakSection.mock.calls[0][1]).toBe(DOC.blocks.svc)
    expect(h.tweakSection.mock.calls[0][2]).toBe('add candid shoots to the services')
    const saved = h.saveStudioPage.mock.calls[0][2]
    expect(saved.blocks.svc).toMatchObject({ id: 'svc', props: { source: 'y' }, visibility: { hidden: false } })
    expect(h.settleRebuild).toHaveBeenCalledWith('sess-1')
    expect(h.pushPage).toHaveBeenCalled()
    expect(h.models).toEqual(['agent'])
    expect(events('change_applied')[0].data.label).toBe('Our services')
  })

  it('changes only the colours with another palette, no AI rewrite', async () => {
    h.askJson.mockResolvedValue({ target: 'colours', section: null })
    const r = await requestChange(CONTACT, 'can it be blue instead')
    expect(r.ok).toBe(true)
    expect(r.summary).toContain('Ocean')
    expect(h.updateStudioSession).toHaveBeenCalledWith('sess-1', expect.objectContaining({ direction: expect.objectContaining({ name: expect.stringContaining('Ocean') }) }))
    expect(h.tweakSection).not.toHaveBeenCalled()
    expect(row().extra.brief.style).toBe('can it be blue instead')
    expect(h.startRun).not.toHaveBeenCalled()
  })

  it('says sorry, keeps the page and records it when the AI fails', async () => {
    h.askJson.mockRejectedValue(new Error('gateway down'))
    h.tweakSection.mockRejectedValue(new Error('could not compile'))
    const r = await requestChange(CONTACT, 'change the services layout')
    expect(r.ok).toBe(false)
    expect(h.saveStudioPage).not.toHaveBeenCalled()
    expect(h.settleRebuild).toHaveBeenCalled()
    expect(events('change_failed')[0].data).toMatchObject({ what: 'section', label: 'Our services', reason: 'could not compile' })
  })

  it('restyles the sketch at once when no design finished, and never refuses for failed runs', async () => {
    h.ai.down = true
    h.db.contacts.get(CONTACT).extra.build = { state: 'failed', builds: 3, hash: 'x' }
    const r = await requestChange(CONTACT, 'Rebuild the entire site in a bold orange, warm and welcoming style')
    expect(r).toEqual({ ...id, ok: true, summary: expect.stringContaining('Done') })
    expect(row().extra.brief.style).toBe('Rebuild the entire site in a bold orange, warm and welcoming style')
    expect(h.applyTheme).toHaveBeenLastCalledWith(expect.anything(), 'brutalist.safety-orange', { replace: true })
    expect(h.startRun).not.toHaveBeenCalled()
    const other = await requestChange(CONTACT, 'show our opening hours near the top')
    expect(other).toEqual({ ...id, ok: true, tell: true, summary: expect.stringContaining('Noted') })
  })

  it('tells each wish once and in order under its own id: asked, started, then applied or failed', async () => {
    h.askJson.mockResolvedValue({ target: 'section', section: 2 })
    h.tweakSection.mockResolvedValue({ id: 'new', type: 'code_section', props: { label: 'Our services', source: 'y' } })
    const r = await requestChange(CONTACT, 'add candid shoots to the services')
    expect(wishEvents()).toEqual([['change_requested', undefined, r.changeId], ['change_started', 'Our services', r.changeId], ['change_applied', 'Our services', r.changeId]])
    expect(events('change_started')[0].data).toMatchObject({ asked: 'add candid shoots to the services', what: 'section', seconds: 20 })
    expect(events('change_applied')[0].data).toMatchObject({ asked: 'add candid shoots to the services', what: 'section', took: expect.any(Number) })
    h.db.events.length = 0
    const off = await requestChange(CONTACT, "Don't show our address on the website")
    expect(wishEvents()).toEqual([['change_requested', undefined, off.changeId], ['change_started', 'the details', off.changeId], ['change_applied', 'the details', off.changeId]])
    expect(events('details_left_out')[0].data).toEqual({ leftOut: ['address'] })
    h.db.events.length = 0
    h.site.business = { ...h.site.business, hours: '9-9' }
    h.askJson.mockRejectedValue(new Error('gateway down'))
    h.tweakSection.mockRejectedValue(new Error('could not compile'))
    const half = await requestChange(CONTACT, 'Hide the timings and change the services layout')
    expect(wishEvents()).toEqual([['change_requested', undefined, half.changeId], ['change_started', 'Our services', half.changeId], ['change_failed', 'Our services', half.changeId]])
    expect(events('change_failed')[0].data).toMatchObject({ partly: true, reason: 'could not compile' })
  })

  it('keeps a wish for the page for the design that carries it, and ends at once one no design will carry or that is refused', async () => {
    h.db.contacts.get(CONTACT).extra.build = { state: 'running', builds: 1, runId: 'r', hash: 'x', startedAt: new Date().toISOString() }
    const r = await requestChange(CONTACT, 'show more wedding photos')
    expect(wishEvents()).toEqual([['change_requested', undefined, r.changeId]])
    expect(row().extra.build.wishes).toEqual([{ id: r.changeId, asked: 'show more wedding photos', what: 'text', label: 'the texts on the page', seconds: 60, at: expect.any(String) }])
    h.db.events.length = 0
    h.db.contacts.get(CONTACT).extra.build = { state: 'running', builds: MAX_BUILDS, runId: 'r', hash: 'x', startedAt: new Date().toISOString() }
    const last = await requestChange(CONTACT, 'show more wedding photos too')
    expect(last).toEqual({ ...id, ok: false, summary: expect.stringContaining("I can't redesign the whole page again") })
    expect(wishEvents()).toEqual([['change_requested', undefined, last.changeId], ['change_failed', 'the texts on the page', last.changeId]])
    expect(events('change_failed')[0].data.reason).toBe('no more designs on this call')
    expect(row().extra.build.wishes).toBeUndefined()
    h.db.events.length = 0
    h.db.contacts.get(CONTACT).status = 'dnd'
    const no = await requestChange(CONTACT, 'make it blue')
    expect(wishEvents()).toEqual([['change_requested', undefined, no.changeId], ['change_failed', undefined, no.changeId]])
  })

  it('asks again for an empty instruction', async () => {
    expect(await requestChange(CONTACT, ' ok ')).toEqual({ ok: false, summary: 'What would you like me to change on the site?' })
  })
})

describe('publish', () => {
  beforeEach(async () => {
    await startDraft(CONTACT, { businessName: 'Lens & Light', language: 'ta' })
    await mergeBrief(CONTACT, { whatTheyDo: 'Wedding photography', audience: 'Couples', contact: { phone: '9840012345' } })
    h.db.events.length = 0
  })

  it('waits while a design runs, and refuses only when the brief lacks what they do', async () => {
    await expect(publish(CONTACT)).rejects.toMatchObject({ code: 'building' })
    h.db.contacts.get(CONTACT).extra = { build: { state: 'idle', builds: 0 } }
    await expect(publish(CONTACT)).rejects.toMatchObject({ code: 'not_built', message: 'Tell me a little about what your business does first.' })
    expect(h.publishOwnerShowcase).not.toHaveBeenCalled()
  })

  it('publishes the sketch when the full design failed or the site AI is down', async () => {
    h.publishOwnerShowcase.mockResolvedValue({ ok: true, url: 'https://live', first: true, site: { ...h.site, status: 'live', slug: 'lens-light-chennai', trialEndsAt: 't' } })
    h.db.contacts.get(CONTACT).extra.build = { state: 'failed', builds: 1, error: 'x' }
    expect(await publish(CONTACT)).toMatchObject({ liveUrl: 'https://live', design: 'sketch' })
    expect(events('published')[0].data).toMatchObject({ design: 'sketch' })
    h.db.contacts.set(CONTACT, { ...row(), status: 'interested', extra: { ...row().extra, build: { state: 'idle', builds: 0 } } })
    h.ai.down = true
    expect(await publish(CONTACT)).toMatchObject({ design: 'sketch' })
  })

  it('goes live (the trial starts) and hands back the live and claim links', async () => {
    h.db.contacts.get(CONTACT).extra.build = { state: 'done', builds: 1, builtAt: '2026-11-24T10:02:00.000Z' }
    h.publishOwnerShowcase.mockResolvedValue({ ok: true, url: 'https://site-lens-light-chennai.jeffistores.in', first: true, site: { ...h.site, status: 'live', slug: 'lens-light-chennai', trialEndsAt: '2026-12-01T10:00:00.000Z' } })
    const r = await publish(CONTACT)
    expect(r).toEqual({ liveUrl: 'https://site-lens-light-chennai.jeffistores.in', claimUrl: 'https://ecom.jeffistores.in/claim/claim-tok', design: 'design' })
    expect(h.publishOwnerShowcase).toHaveBeenCalledWith(SYSTEM.id, SITE)
    expect(h.createClaimToken).toHaveBeenCalledWith(CONTACT)
    expect(events('published')[0].data).toMatchObject({ liveUrl: r.liveUrl, claimLinkCreated: true, claimExpiresAt: '2026-12-08T00:00:00.000Z', first: true })
    const stored = JSON.stringify([...h.db.events])
    expect(stored).not.toContain('claim-tok')
    expect(stored).not.toContain('/claim/')
    expect(row().status).toBe('published')
  })

  it('says what is missing when the site has no way to reach the business', async () => {
    h.db.contacts.get(CONTACT).extra.build = { state: 'done', builds: 1, builtAt: '2026-11-24T10:02:00.000Z' }
    h.publishOwnerShowcase.mockResolvedValue({ ok: false, status: 400, code: 'details', error: 'Add a phone number' })
    await expect(publish(CONTACT)).rejects.toMatchObject({ code: 'details', message: expect.stringContaining('phone number') })
    expect(h.createClaimToken).not.toHaveBeenCalled()
  })
})
