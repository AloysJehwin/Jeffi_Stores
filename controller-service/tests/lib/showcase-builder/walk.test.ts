// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

// The founder's walk: a made-up bakery's answers on a call make the first link (a ready-made design, no AI), the one
// words run writes its texts, the owner claims the site, opens the portal and publishes. One design all the way, no AI
// once the words are written, the whole walk inside the site's ₹50. Real code from the call's brief to the live row;
// the AI stands in at its doors (askJson, aiChat, AI pictures), charged what the studio reserves for each call, and
// the rows live in memory. The custom design's switch is off: none of it is offered or worn.

const h = vi.hoisted(() => {
  const s: any = { site: null, session: null, call: [], runs: [], answers: [], step: 'call', calls: {}, inr: {}, pictures: 0, miss: [], cpSql: [], price: null }
  s.SYSTEM = { id: '99999999-9999-4999-8999-999999999999', email: 'outreach-system@example.com' }
  s.db = { contacts: new Map<string, any>(), events: [] as { kind: string; data: any }[] }
  s.charge = (inr: number) => {
    s.calls[s.step] = (s.calls[s.step] ?? 0) + 1
    s.inr[s.step] = (s.inr[s.step] ?? 0) + inr
  }
  const run = async (sql: string, p: any[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim()
    const c = s.db.contacts.get(p[0])
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(q)) return { rows: [], rowCount: 0 }
    if (q.startsWith('SELECT * FROM outreach_contacts WHERE id = $1')) return { rows: c ? [structuredClone(c)] : [], rowCount: c ? 1 : 0 }
    if (/^UPDATE outreach_contacts SET (business_name|owner_name|category|city|address|language) = /.test(q) || q.includes("jsonb_build_object('provenance'")) {
      for (const m of q.matchAll(/(?:SET |, )(business_name|owner_name|category|city|address|language) = \$(\d+)/g)) c[m[1]] = p[Number(m[2]) - 1]
      const patch = q.match(/extra = COALESCE\(extra, '\{\}'::jsonb\) \|\| \$(\d+)::jsonb/)
      if (patch) c.extra = { ...c.extra, ...JSON.parse(p[Number(patch[1]) - 1]) }
      const stamps = q.match(/jsonb_build_object\('provenance', .*?\|\| \$(\d+)::jsonb\)/)
      if (stamps) c.extra = { ...c.extra, provenance: { ...c.extra.provenance, ...JSON.parse(p[Number(stamps[1]) - 1]) } }
      return { rows: [], rowCount: 1 }
    }
    if (q.startsWith("UPDATE outreach_contacts SET extra = COALESCE(extra, '{}'::jsonb) || $2::jsonb")) {
      c.extra = { ...c.extra, ...JSON.parse(p[1]) }
      if (p[2]) c.showcase_site_id = p[2]
      return { rows: [], rowCount: 1 }
    }
    if (q.startsWith('INSERT INTO outreach_events')) return (s.db.events.push({ kind: p[2], data: p[3] ? JSON.parse(p[3]) : null }), { rows: [], rowCount: 1 })
    if (q.startsWith('SELECT status FROM outreach_contacts WHERE id = $1 FOR UPDATE')) return { rows: [{ status: c.status }], rowCount: 1 }
    if (q.startsWith('SELECT pg_try_advisory_lock')) return { rows: [{ ok: true }], rowCount: 1 }
    if (q.startsWith('SELECT pg_advisory_unlock')) return { rows: [], rowCount: 1 }
    if (q.startsWith('SELECT transcript')) return { rows: [{ transcript: s.call }], rowCount: 1 }
    if (q.startsWith('SELECT body FROM outreach_messages')) return { rows: [], rowCount: 0 }
    if (q.startsWith('UPDATE outreach_contacts SET status = $2')) return ((c.status = p[1]), { rows: [structuredClone(c)], rowCount: 1 })
    s.miss.push(q.slice(0, 100))
    return { rows: [], rowCount: 0 }
  }
  s.pool = { query: run, connect: async () => ({ query: run, release: () => {} }) }
  s.cp = async (sql: string, p: any[] = []) => {
    const q = sql.replace(/\s+/g, ' ').trim()
    if (/^UPDATE showcase_sites SET content = COALESCE\(content, '\{\}'::jsonb\) \|\| \$2::jsonb/.test(q) && s.site?.id === p[0]) {
      s.site = { ...s.site, content: { ...s.site.content, ...JSON.parse(p[1]) } }
      return { rows: [], rowCount: 1 }
    }
    // One part written while it is still empty (the first link's questions, numbers and reviews).
    const part = q.match(/^UPDATE showcase_sites SET content = COALESCE\(content, '\{\}'::jsonb\) \|\| jsonb_build_object\('(\w+)', \$2::jsonb\)/)?.[1]
    if (part && s.site?.id === p[0] && !s.site.content?.[part]?.length) {
      s.site = { ...s.site, content: { ...s.site.content, [part]: JSON.parse(p[1]) } }
      return { rows: [], rowCount: 1 }
    }
    s.cpSql.push(q.slice(0, 100))
    return { rows: [], rowCount: 0 }
  }
  return s
})

vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(async () => ({ rows: [], rowCount: 0 })), withTransaction: vi.fn() }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => h.pool }))
vi.mock('@/lib/tenant-registry/shared', async orig => ({ ...(await orig<object>()), controlPlanePool: () => ({ query: h.cp }) }))
vi.mock('@/lib/showcase/store', async orig => ({
  ...(await orig<object>()),
  getShowcaseById: async (id: string) => (h.site?.id === id ? { ...h.site } : null),
  getOwnedShowcase: async (id: string, ownerId: string) => (h.site?.id === id && h.site.ownerId === ownerId ? { ...h.site } : null),
  updateShowcase: async (_id: string, patch: object) => (h.site = { ...h.site, ...patch }),
  createShowcaseDraft: async (input: object) => ({ ok: true, site: (h.site = { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', status: 'draft', page: null, theme: null, content: {}, country: 'IN', ...input }) }),
  checkShowcaseSlug: async (slug: string) => ({ ok: true, slug }),
  publishShowcase: async () => ({ ok: true, site: (h.site = { ...h.site, status: 'live' }) }),
  recordShowcaseGeneration: async () => undefined,
}))
vi.mock('@controller/lib/site-studio/sessions', async orig => ({
  ...(await orig<object>()),
  buildRunning: (s: { status?: string } | null) => s?.status === 'building',
  getStudioSession: async () => h.session,
  getStudioSessionById: async () => h.session,
  updateStudioSession: async (_id: string, patch: object) => (h.session = { ...h.session, ...patch }),
  saveStudioPage: async (_id: string, key: string, doc: unknown) => (h.session = { ...h.session, pages: { ...h.session.pages, [key]: doc } }),
}))
vi.mock('@controller/lib/showcase-builder/studio', async orig => ({
  ...(await orig<object>()),
  startShowcaseStudio: async (ownerId: string, site: { id: string }) =>
    (h.session ??= { id: 'sess-1', product: 'showcase', site_id: site.id, owner_id: ownerId, status: 'ready', spent_inr: 0, pages: {}, direction: null, brief: {} }),
  syncShowcaseStudio: async (s: unknown) => s,
}))
vi.mock('@/lib/site/studio/ai', async orig => ({
  ...(await orig<object>()),
  askJson: async (system: string, user: string, opts: { maxTokens: number; modelHint?: string }) => {
    h.charge(h.price(opts.modelHint, opts.maxTokens, Math.ceil((system.length + user.length) / 3)))
    return h.answers.shift() ?? null
  },
}))
vi.mock('@/lib/shared/ai-client', async orig => ({ ...(await orig<object>()), aiChat: async () => (h.charge(0), { text: '' }) }))
vi.mock('@controller/lib/site-studio/funded', () => ({
  funded: async (_id: string, _budget: number, fn: () => Promise<unknown>) => {
    const before = Object.values(h.inr as Record<string, number>).reduce((a, b) => a + b, 0)
    try {
      return await fn()
    } finally {
      const after = Object.values(h.inr as Record<string, number>).reduce((a, b) => a + b, 0)
      h.session = { ...h.session, spent_inr: Number(h.session?.spent_inr || 0) + after - before }
    }
  },
}))
vi.mock('@/lib/ai/stock', () => ({ seedOf: () => 7, stockPicture: async () => null, pictureFor: async () => (h.pictures++, null) }))
vi.mock('@controller/lib/showcase-builder/pictures', () => ({ photoQuery: () => '', searchPhotos: async () => [], pickPhoto: async () => null }))
vi.mock('@controller/lib/outreach/claim', () => ({ ensureOutreachSystemOwner: async () => h.SYSTEM, siteHolderId: async (c: { owner_id?: string | null }) => c.owner_id || h.SYSTEM.id }))
vi.mock('@/lib/showcase/preview-token', () => ({ mintPreview: async () => ({ token: 't', jti: 'j', expiresAt: '2027-01-05T10:00:00.000Z', url: 'https://sample.example/preview?t=t' }) }))
vi.mock('@/lib/showcase/map-link', async orig => ({ ...(await orig<object>()), resolveMapPin: async () => null }))
vi.mock('@/lib/site/ai-status', () => ({ siteAiKnownDown: () => false, AI_UNAVAILABLE_MESSAGE: 'AI site generation isn’t available right now.' }))
vi.mock('@/lib/site/studio', async orig => ({ ...(await orig<object>()), runStudioWithModel: (_m: string, fn: () => unknown) => fn() }))
// The words run is awaited here instead of left in the background; what follows a run elsewhere does nothing.
vi.mock('@controller/lib/outreach/build/run', async orig => {
  const real = await orig<typeof import('@controller/lib/outreach/build/run')>()
  return { ...real, startRun: (contactId: string, runId: string) => void h.runs.push(() => real.runLoop(contactId, runId)) }
})
vi.mock('@controller/lib/outreach/workflows/engine', () => ({ emitSiteEvent: async () => undefined }))
vi.mock('@controller/lib/outreach/build/auto-publish', () => ({ publishWhenBuilt: async () => undefined }))
vi.mock('@controller/lib/showcase/billing', () => ({ goLiveShowcase: async () => ({ ok: false, code: 'not_found', error: 'not here' }) }))
vi.mock('@controller/lib/attribution/fire', () => ({ fireAndForget: () => undefined }))

import { normalizeTheme } from '@jeffi/site-blocks'
import { SHOWCASE_PAGE_KEY } from '@/lib/showcase/types'
import { callEstimateInr, USD_INR } from '@/lib/site/studio/cost'
import { mergeBrief } from '@controller/lib/outreach/build'
import { AI_PICTURE_CAP } from '@controller/lib/outreach/build/sketch-content'
import { SHOWCASE_BUILD_LIMIT_INR, SHOWCASE_SITE_BUDGET_INR } from '@controller/lib/showcase-builder/budget'
import { recipeOf } from '@controller/lib/showcase-builder/design'
import { designStateOf, runDesignAction } from '@controller/lib/showcase-builder/design-actions'
import { publishOwnerShowcase } from '@controller/lib/showcase-builder/publish'
import { saveShowcaseDetails } from '@controller/lib/showcase-builder/site'
import { customDesignOn } from '@controller/lib/showcase-custom/switch'

h.price = callEstimateInr

const CONTACT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const OWNER = '77777777-7777-4777-8777-777777777777'
/** A draft AI picture at the gateway (gpt-image-1-mini, low: US$0.005). */
const PICTURE_INR = 0.005 * USD_INR
const SAID = { businessName: 'Sample Bakes', whatTheyDo: 'Cakes, cookies and bread, baked every morning', audience: 'Families and offices nearby', style: 'warm and simple', city: 'Madurai' }
const WORDS = {
  words: { headline: 'Fresh bakes for every day', lead: 'Cakes, cookies and bread from our ovens in Madurai.', cta: 'Order a cake', services_title: 'What we bake' },
  services: [
    { title: 'Birthday cakes', of: 'Birthday cakes', description: 'Made to order for your day.' },
    { title: 'Cookies', of: 'Cookies', description: 'Baked in small batches.' },
  ],
  questions: [{ q: 'Do you take party orders?', a: 'Yes, get in touch a few days before.' }],
}

// The design a visitor sees: which one, its colours and theme, and the page's sections in order (kind and version).
function look() {
  const r = recipeOf(h.session)
  const page = h.session?.pages?.[SHOWCASE_PAGE_KEY]
  return { design: r && { id: r.id, colours: r.colours }, theme: h.session?.theme ?? null, sections: sectionsOf(page) }
}
const sectionsOf = (page: any) => page?.order.map((id: string) => `${page.blocks[id].type}:${page.blocks[id].props?.version ?? ''}`) ?? null
const spent = () => Object.values(h.inr as Record<string, number>).reduce((a, b) => a + b, 0) + h.pictures * PICTURE_INR

describe('the walk from the call to the live page', () => {
  it('wears one design from the first link through the portal to the live page, with no AI after the words and under ₹50', async () => {
    delete process.env.SHOWCASE_CUSTOM_DESIGN
    expect(customDesignOn()).toBe(false)
    h.db.contacts.set(CONTACT, { id: CONTACT, status: 'interested', phone: '+91 90000 00000', business_name: 'Sample Bakes', category: 'Bakery', city: 'Madurai', language: 'en', extra: {}, showcase_site_id: null, owner_id: null })
    h.call = [
      { role: 'agent', text: 'What do you bake, and who comes in most?' },
      { role: 'user', text: 'Cakes, cookies and bread every morning; families and offices nearby order for birthdays.' },
    ]

    // The call: what they said makes the first link at once, without AI.
    await mergeBrief(CONTACT, SAID, undefined, { source: 'call' })
    const first = look()
    const firstPage = sectionsOf(h.site.page)
    expect(first.design).toBeTruthy()
    expect(firstPage).toEqual(first.sections)
    expect(h.site.content.faqs?.length).toBeGreaterThan(0)
    expect(h.calls.call ?? 0).toBe(0)

    // The one words run.
    expect(h.runs).toHaveLength(1)
    h.step = 'words'
    h.answers.push({ issues: [], inferred: { audience: 'Families and offices nearby', feel: 'warm and homely' } }, WORDS)
    for (const r of h.runs.splice(0)) await r()
    const written = look()
    expect(written.design).toEqual(first.design)
    expect(written.theme).toEqual(first.theme)

    // The owner claims it and opens the portal: the same design, offered first, nothing of the custom design.
    h.step = 'portal'
    h.site = { ...h.site, ownerId: OWNER }
    h.session = { ...h.session, owner_id: OWNER }
    h.db.contacts.get(CONTACT).status = 'claimed'
    const state = await designStateOf(h.site)
    expect(state.design).toEqual(first.design)
    expect(state.designs[0]?.id).toBe(first.design!.id)
    expect(state.designs.filter(d => d.own || d.id.startsWith('custom:'))).toEqual([])
    expect((await runDesignAction(h.site, { action: 'start' })).ok).toBe(true)
    expect(look()).toEqual(written)
    // Its Details step: a way to reach the shop, which going live needs. The design is drawn again for it, the same one.
    expect(await saveShowcaseDetails(OWNER, h.site.id, { business: { ...h.site.business, phone: '+91 90000 00000' } })).toMatchObject({ ok: true })
    const portal = look()
    expect(portal.design).toEqual(first.design)
    expect(portal.theme).toEqual(first.theme)

    // It goes live as the portal shows it.
    h.step = 'live'
    const live = await publishOwnerShowcase(OWNER, h.site.id)
    expect(live).toMatchObject({ ok: true, first: true })
    expect(h.site.status).toBe('live')
    expect(sectionsOf(h.site.page)).toEqual(portal.sections)
    expect(h.site.theme).toEqual(normalizeTheme(h.session.theme ?? h.session.direction?.theme ?? null))
    expect(look()).toEqual(portal)

    // Three AI calls in all, all in the words run (the brief check, the words and the one trade check); with every AI
    // picture a site may ever get on top, still well inside its ₹50, and the build inside its own limit.
    expect(h.calls).toEqual({ words: 3 })
    expect(h.inr.words).toBeLessThanOrEqual(SHOWCASE_BUILD_LIMIT_INR)
    expect(h.db.events.map((e: { kind: string }) => e.kind)).toContain('build_finished')
    expect(h.db.events.map((e: { kind: string }) => e.kind)).not.toContain('build_failed')
    expect(h.miss).toEqual([])
    expect(spent() + (AI_PICTURE_CAP - h.pictures) * PICTURE_INR).toBeLessThan(SHOWCASE_SITE_BUDGET_INR)
  })
})
