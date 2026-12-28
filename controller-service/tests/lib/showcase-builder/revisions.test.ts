// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

// A Showcase's new version from an outreach call, held beside the site: one open per site, a newer request replacing
// it; published by its owner onto the site (its page through the studio's compile, its look, the details and content
// it changes over the owner's, their studio following) or discarded. The table lives in an in-memory map.

const SITE = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
const OWNER = 'owner-1'
const KEY = 'showcase:home'

const h = vi.hoisted(() => {
  const rows = new Map<string, any>()
  const OPEN = ['building', 'ready', 'failed']
  const run = async (text: string, p: any[] = []) => {
    const q = text.replace(/\s+/g, ' ').trim()
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(q)) return { rows: [], rowCount: 0 }
    const r = rows.get(p[0])
    if (q.startsWith('SELECT') && q.includes('FROM showcase_site_revisions WHERE id = $1')) return { rows: r ? [{ ...r }] : [], rowCount: r ? 1 : 0 }
    if (q.startsWith("UPDATE showcase_site_revisions SET status = 'discarded', decided_at = now(), updated_at = now() WHERE site_id = $1")) {
      const open = [...rows.values()].filter(x => x.site_id === p[0] && OPEN.includes(x.status))
      for (const x of open) x.status = 'discarded'
      return { rows: [], rowCount: open.length }
    }
    if (q.startsWith('INSERT INTO showcase_site_revisions')) {
      const id = `rev-${rows.size + 1}`
      rows.set(id, { id, site_id: p[0], contact_id: p[1], source: p[2], brief_hash: p[3], request: JSON.parse(p[4]), status: 'building', created_at: new Date() })
      return { rows: [{ id }], rowCount: 1 }
    }
    if (q.startsWith("UPDATE showcase_site_revisions SET status = 'ready', page = $2")) {
      if (r?.status !== 'building') return { rows: [], rowCount: 0 }
      Object.assign(r, { status: 'ready', page: JSON.parse(p[1]), theme: JSON.parse(p[2]), business: JSON.parse(p[3]), content: JSON.parse(p[4]), studio: JSON.parse(p[5]), ready_at: new Date() })
      return { rows: [{ id: r.id }], rowCount: 1 }
    }
    if (q.startsWith("UPDATE showcase_site_revisions SET status = 'published'")) {
      if (r?.site_id !== p[1] || r.status !== 'ready') return { rows: [], rowCount: 0 }
      Object.assign(r, { status: 'published', decided_by: p[2] })
      return { rows: [{ id: r.id }], rowCount: 1 }
    }
    if (q.startsWith("UPDATE showcase_site_revisions SET status = 'ready', decided_at = NULL")) {
      if (r?.status === 'published') Object.assign(r, { status: 'ready', decided_by: null })
      return { rows: [], rowCount: 1 }
    }
    if (q.startsWith("UPDATE showcase_site_revisions SET status = 'discarded', decided_at = now(), decided_by = $3")) {
      if (r?.site_id !== p[1] || !['ready', 'failed'].includes(r.status)) return { rows: [], rowCount: 0 }
      Object.assign(r, { status: 'discarded', decided_by: p[2] })
      return { rows: [{ contact_id: r.contact_id }], rowCount: 1 }
    }
    throw new Error(`unexpected SQL: ${q}`)
  }
  return {
    rows,
    pool: { query: run, connect: async () => ({ query: run, release: () => {} }) },
    getShowcaseById: vi.fn(),
    updateShowcase: vi.fn(),
    getStudioSession: vi.fn(),
    saveStudioPage: vi.fn(),
    updateStudioSession: vi.fn(),
    copyStudioPage: vi.fn(),
    startShowcaseStudio: vi.fn(),
    syncShowcaseStudio: vi.fn(),
  }
})

vi.mock('@/lib/tenant-registry', () => ({ controlPlanePool: () => h.pool }))
vi.mock('@/lib/showcase/clean', () => ({ cleanBusiness: (b: unknown) => b, cleanContent: (c: unknown) => c }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById, updateShowcase: h.updateShowcase }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  buildRunning: (s: { status: string }) => s.status === 'building',
  getStudioSession: h.getStudioSession,
  saveStudioPage: h.saveStudioPage,
  updateStudioSession: h.updateStudioSession,
}))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: h.copyStudioPage }))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: h.startShowcaseStudio, syncShowcaseStudio: h.syncShowcaseStudio }))

import { createRevision, discardRevision, finishRevision, getRevision, publishRevision, revisedSite } from '@controller/lib/showcase-builder/revisions'

const OLD = { order: ['old'], blocks: { old: {} } }
const NEW = { order: ['hero'], blocks: { hero: {} } }
const THEME = { colors: { primary: '#b5523b' } }
const DIRECTION = { id: 'mithai', name: 'Mithai', theme: THEME }
const site = () => ({
  id: SITE,
  ownerId: OWNER,
  status: 'live',
  theme: { colors: { primary: '#222' } },
  business: { name: 'Apple Store', profession: 'Refurbished phone seller', city: 'Whitefield', about: 'Phones.' },
  content: { services: [{ title: 'Phone repair', ai: true }], faqs: [], work: [], reviews: [], stats: [] },
})
const ready = (over: Record<string, unknown> = {}) => ({
  id: 'rev-r',
  site_id: SITE,
  contact_id: 'c-1',
  status: 'ready',
  source: 'call',
  brief_hash: 'abc',
  request: { whatTheyDo: 'Sweets across Karnataka' },
  page: NEW,
  theme: THEME,
  business: { profession: 'Sweet shop', about: '' },
  content: { services: [{ title: 'Laddu', ai: true }] },
  studio: { answers: { sell: 'Sweets' }, brief: { storeName: 'Apple Store' }, plan: { pages: [] }, direction: DIRECTION },
  created_at: new Date(),
  ready_at: new Date(),
  ...over,
})
let session: any

beforeEach(() => {
  vi.clearAllMocks()
  h.rows.clear()
  session = { id: 'sess-1', status: 'ready', pages: { [KEY]: OLD }, theme: null, direction: { id: 'old' } }
  h.getShowcaseById.mockImplementation(async () => site())
  h.updateShowcase.mockImplementation(async (_id: string, patch: any) => ({ ...site(), ...patch }))
  h.getStudioSession.mockImplementation(async () => session)
  h.updateStudioSession.mockImplementation(async (_id: string, patch: any) => ({ ...session, ...patch }))
  h.syncShowcaseStudio.mockImplementation(async (s: unknown) => s)
  h.copyStudioPage.mockResolvedValue(true)
})

describe('publishRevision', () => {
  it('puts the page and look on the site, its details and content over the owner\'s, and their studio follows', async () => {
    h.rows.set('rev-r', ready())
    const r = await publishRevision(OWNER, site() as never, 'rev-r')
    expect(r).toMatchObject({ ok: true, contactId: 'c-1' })
    expect(h.copyStudioPage).toHaveBeenCalledWith(expect.objectContaining({ id: SITE }), expect.objectContaining({ pages: { [KEY]: NEW }, theme: THEME, direction: DIRECTION }))
    const [, patch] = h.updateShowcase.mock.calls[0]
    expect(patch.business).toEqual({ name: 'Apple Store', profession: 'Sweet shop', city: 'Whitefield', about: '' })
    expect(patch.content).toMatchObject({ services: [{ title: 'Laddu', ai: true }], work: [] })
    expect(h.saveStudioPage).toHaveBeenCalledWith('sess-1', KEY, NEW)
    expect(h.updateStudioSession).toHaveBeenCalledWith('sess-1', expect.objectContaining({ status: 'ready', theme: null, direction: DIRECTION, answers: { sell: 'Sweets' } }))
    expect(h.rows.get('rev-r')).toMatchObject({ status: 'published', decided_by: OWNER })
  })

  it('starts the owner\'s studio when they have none yet', async () => {
    h.rows.set('rev-r', ready())
    h.getStudioSession.mockResolvedValueOnce(null)
    h.startShowcaseStudio.mockResolvedValueOnce(session)
    expect(await publishRevision(OWNER, site() as never, 'rev-r')).toMatchObject({ ok: true })
    expect(h.startShowcaseStudio).toHaveBeenCalledWith(OWNER, expect.objectContaining({ id: SITE }))
  })

  it('refuses one still being made, one already decided, another site\'s, and while the editor is designing', async () => {
    h.rows.set('rev-b', ready({ id: 'rev-b', status: 'building', page: null }))
    expect(await publishRevision(OWNER, site() as never, 'rev-b')).toMatchObject({ ok: false, status: 409, code: 'building' })
    h.rows.set('rev-p', ready({ id: 'rev-p', status: 'published' }))
    expect(await publishRevision(OWNER, site() as never, 'rev-p')).toMatchObject({ ok: false, status: 409, code: 'decided' })
    h.rows.set('rev-o', ready({ id: 'rev-o', site_id: 'other-site' }))
    expect(await publishRevision(OWNER, site() as never, 'rev-o')).toMatchObject({ ok: false, status: 404 })
    h.rows.set('rev-r', ready())
    session = { ...session, status: 'building' }
    expect(await publishRevision(OWNER, site() as never, 'rev-r')).toMatchObject({ ok: false, status: 409, code: 'running' })
    expect(h.rows.get('rev-r').status).toBe('ready')
    expect(h.copyStudioPage).not.toHaveBeenCalled()
    expect(h.updateShowcase).not.toHaveBeenCalled()
  })

  it('leaves a custom design to its own code', async () => {
    h.rows.set('rev-c', ready({ id: 'rev-c', kind: 'custom' }))
    expect(await publishRevision(OWNER, site() as never, 'rev-c')).toMatchObject({ ok: false, status: 404 })
    expect(h.rows.get('rev-c').status).toBe('ready')
    expect(h.copyStudioPage).not.toHaveBeenCalled()
  })

  it('a page that does not compile leaves the site as it was and the version ready to try again', async () => {
    h.rows.set('rev-r', ready())
    h.copyStudioPage.mockResolvedValueOnce(false)
    expect(await publishRevision(OWNER, site() as never, 'rev-r')).toMatchObject({ ok: false, status: 422, code: 'apply_failed' })
    expect(h.updateShowcase).not.toHaveBeenCalled()
    expect(h.saveStudioPage).not.toHaveBeenCalled()
    expect(h.rows.get('rev-r')).toMatchObject({ status: 'ready', decided_by: null })
  })
})

describe('discardRevision', () => {
  it('sets a ready or failed version aside once; one being made stays', async () => {
    h.rows.set('rev-r', ready())
    expect(await discardRevision(OWNER, SITE, 'rev-r')).toEqual({ contactId: 'c-1' })
    expect(h.rows.get('rev-r')).toMatchObject({ status: 'discarded', decided_by: OWNER })
    expect(await discardRevision(OWNER, SITE, 'rev-r')).toBeNull()
    h.rows.set('rev-f', ready({ id: 'rev-f', status: 'failed' }))
    expect(await discardRevision(OWNER, 'other-site', 'rev-f')).toBeNull()
    expect(await discardRevision(OWNER, SITE, 'rev-f')).toEqual({ contactId: 'c-1' })
    h.rows.set('rev-b', ready({ id: 'rev-b', status: 'building' }))
    expect(await discardRevision(OWNER, SITE, 'rev-b')).toBeNull()
  })
})

describe('making a version', () => {
  it('a new request replaces the open one, and only a version still being made is finished', async () => {
    h.rows.set('rev-r', ready())
    const id = await createRevision({ siteId: SITE, contactId: 'c-1', source: 'chat', briefHash: 'def', request: { style: 'festive' } })
    expect(id).toBeTruthy()
    expect(h.rows.get('rev-r').status).toBe('discarded')
    expect(await getRevision(id!)).toMatchObject({ status: 'building', source: 'chat', briefHash: 'def', request: { style: 'festive' } })
    const made = { page: NEW, theme: THEME, business: {}, content: {}, studio: { answers: {}, brief: {}, plan: {}, direction: DIRECTION } }
    expect(await finishRevision(id!, made as never)).toBe(true)
    expect(await getRevision(id!)).toMatchObject({ status: 'ready', page: NEW })
    expect(await finishRevision('rev-r', made as never)).toBe(false)
  })

  it('a version that changes no content leaves the site\'s as it is', () => {
    const s = site()
    expect(revisedSite(s as never, { business: { tagline: 'Fresh daily' }, content: {} }).content).toBe(s.content)
  })
})
