// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

// A whole made-up lead on its one ₹50 budget, with recorded answers: the first design (no AI), three pictures made by
// AI (only when stock photos find nothing), the brief check, the words, four wishes on the call (two by rules, a text
// rewritten, one sorted by the model and rewritten) and the words once more for another trade. Each AI call is charged
// what the studio reserves for it (cost.ts: its real prompt in, every output token it may write), an upper bound.

const h = vi.hoisted(() => {
  class StudioBudgetError extends Error {}
  class StudioAiDownError extends Error {}
  return {
    StudioBudgetError,
    StudioAiDownError,
    site: null as any,
    session: null as any,
    contact: null as any,
    call: [] as unknown[],
    budget: 0,
    spent: 0,
    funds: 0,
    calls: 0,
    answers: [] as unknown[],
    price: null as null | ((hint: string | null | undefined, maxTokens: number, tokensIn: number) => number),
  }
})

vi.mock('@/lib/site/studio/ai', () => ({
  StudioBudgetError: h.StudioBudgetError,
  StudioAiDownError: h.StudioAiDownError,
  orNull: () => null,
  askJson: async (system: string, user: string, opts: { maxTokens: number; modelHint?: string }) => {
    const inr = h.price!(opts.modelHint, opts.maxTokens, Math.ceil((system.length + user.length) / 3))
    if (h.budget - h.spent < inr) throw new h.StudioBudgetError()
    h.spent += inr
    h.calls += 1
    return h.answers.shift() ?? null
  },
}))
vi.mock('@controller/lib/site-studio/funded', () => ({
  funded: async (_id: string, budget: number, fn: () => Promise<unknown>) => {
    h.funds += 1
    h.budget = budget
    h.spent = 0
    try {
      return await fn()
    } finally {
      h.session = { ...h.session, spent_inr: Number(h.session.spent_inr || 0) + h.spent }
    }
  },
}))
vi.mock('@/lib/shared/db', () => ({ queryMany: vi.fn(async () => []), queryOne: vi.fn(async () => null), query: vi.fn(), withTransaction: vi.fn() }))
vi.mock('@controller/lib/site-studio/sessions', () => ({
  buildRunning: () => false,
  getStudioSession: async () => h.session,
  updateStudioSession: async (_id: string, patch: Record<string, unknown>) => (h.session = { ...h.session, ...patch }),
}))
vi.mock('@controller/lib/showcase-builder/studio', () => ({ startShowcaseStudio: async () => h.session }))
vi.mock('@controller/lib/showcase-builder/publish', () => ({ copyStudioPage: async () => true }))
vi.mock('@controller/lib/showcase-builder/revisions', () => ({ getRevision: async () => null }))
vi.mock('@controller/lib/showcase-builder/pictures', () => ({ photoQuery: () => '', searchPhotos: async () => [], pickPhoto: async () => null }))
vi.mock('@/lib/showcase/store', () => ({
  getShowcaseById: async () => h.site,
  updateShowcase: async (_id: string, patch: Record<string, unknown>) => (h.site = { ...h.site, ...patch }),
}))
vi.mock('@/lib/tenant-registry/shared', () => ({ controlPlanePool: () => ({ query: async () => ({ rows: [] }) }) }))
// The lead: its contact, what the owner said on the call, and the records the brief check writes.
vi.mock('@controller/lib/outreach/contacts', () => ({ getContact: async () => h.contact }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: async () => undefined }))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: async (sql: string) => ({ rows: /SELECT transcript/.test(sql) ? [{ transcript: h.call }] : [] }) }) }))
vi.mock('@controller/lib/outreach/build/state', () => ({
  isRunning: () => false,
  readBuild: () => ({}),
  withContact: async (_id: string, fn: (c: unknown, tx: unknown) => unknown) => fn(h.contact, { query: async () => ({ rows: [], rowCount: 1 }) }),
  writeExtra: async () => undefined,
}))

import { callEstimateInr, USD_INR } from '@/lib/site/studio/cost'
import { reconcileBrief } from '@controller/lib/outreach/build/reconcile'
import { leftOf, siteFunded, SHOWCASE_SITE_BUDGET_INR } from '@controller/lib/showcase-builder/budget'
import { changeSite } from '@controller/lib/showcase-builder/change-site'
import { firstDesign } from '@controller/lib/showcase-builder/pick'
import { writeWords } from '@controller/lib/showcase-builder/write-words'

h.price = callEstimateInr

/** sketch-content.ts AI_PICTURE_CAP; each at the gateway's draft image price (gpt-image-1-mini, low: US$0.005). */
const AI_PICTURES = 3
const PICTURE_INR = 0.005 * USD_INR

const line = (i: number) =>
  i % 2
    ? { role: 'user', text: `Yes, we bake cakes, cookies and bread every morning in Madurai, and people order for birthdays and office parties (${i}).` }
    : { role: 'agent', text: `That sounds lovely. What do your customers ask for most, and when do they usually come in? (${i})` }
// A long call: the brief check reads up to 8,000 characters of it.
const CALL = Array.from({ length: 80 }, (_, i) => line(i))

const SITE = {
  id: 'site-1',
  ownerId: 'owner-1',
  status: 'draft',
  country: 'IN',
  business: { name: 'Sample Bakes', profession: 'Bakery', city: 'Madurai', phone: '+91 90000 00000', hours: 'Mon to Sat, 8 am to 9 pm', address: '12 Example Street' },
  content: { services: [{ title: 'Birthday cakes' }, { title: 'Cookies' }, { title: 'Breads' }], work: [], reviews: [], stats: [], faqs: [] },
}

const WORDS = {
  words: { headline: 'Fresh bakes for every day', lead: 'Cakes, cookies and bread from our ovens in Madurai.', cta: 'Order a cake', services_title: 'What we bake' },
  services: [
    { title: 'Birthday cakes', of: 'Birthday cakes', description: 'Made to order for your day.' },
    { title: 'Cookies', of: 'Cookies', description: 'Baked in small batches.' },
    { title: 'Breads', of: 'Breads', description: 'Out of the oven every morning.' },
  ],
  questions: [{ q: 'Do you take party orders?', a: 'Yes, get in touch a few days before.' }],
}

describe('a whole made-up lead', () => {
  it('stays inside its ₹50 with every AI call on the site budget', async () => {
    h.site = structuredClone(SITE)
    h.call = CALL
    h.session = { id: 'sess-1', product: 'showcase', site_id: 'site-1', owner_id: 'owner-1', spent_inr: 0, pages: {}, direction: null }
    h.contact = { id: 'contact-1', status: 'interested', business_name: 'Sample Bakes', category: 'Bakery', city: 'Madurai', language: 'en', extra: { brief: { businessName: 'Sample Bakes', whatTheyDo: 'cakes, cookies and bread', style: 'warm and simple' } } }
    const spent = () => Number(h.session.spent_inr)
    const steps: [string, number][] = []
    const step = async (name: string, run: () => Promise<unknown>) => {
      const before = spent()
      await run()
      steps.push([name, Math.round((spent() - before) * 100) / 100])
    }

    await step('first design', async () => expect((await firstDesign(h.site, { wish: 'warm and simple' })).ok).toBe(true))
    await step('pictures', () =>
      siteFunded(h.site, async () => {
        for (let i = 0; i < AI_PICTURES; i++) h.spent += PICTURE_INR
      })
    )
    h.answers.push({ issues: [], inferred: { audience: 'Families and offices nearby', feel: 'warm and homely' } })
    await step('brief check', () => reconcileBrief('contact-1', h.site))
    h.answers.push(WORDS)
    await step('words', async () => expect((await writeWords(h.site, { notes: 'They bake for birthdays and office parties. '.repeat(27) })).ok).toBe(true))
    await step('wish by rules', () => changeSite(h.site, 'remove the questions', 'call'))
    await step('wish by rules', () => changeSite(h.site, 'change the colours', 'call'))
    h.answers.push({ text: 'Warm bakes, fresh every morning' })
    await step('text rewritten', () => changeSite(h.site, 'the headline should feel warmer', 'call'))
    h.answers.push({ action: 'text', key: 'lead' }, { text: 'A family bakery in Madurai, baking for the neighbourhood every day.' })
    await step('wish sorted and rewritten', () => changeSite(h.site, 'make it feel more like a family place', 'call'))
    h.answers.push(WORDS)
    await step('words for another trade', async () => expect((await writeWords(h.site, { fresh: true, keep: ['headline'] })).ok).toBe(true))

    expect(steps.filter(([, inr]) => inr > 0).map(([name]) => name)).toEqual(['pictures', 'brief check', 'words', 'text rewritten', 'wish sorted and rewritten', 'words for another trade'])
    expect(h.calls).toBe(6)
    expect(h.funds).toBe(h.calls + 1)
    expect(h.answers).toEqual([])
    expect(spent()).toBeLessThan(SHOWCASE_SITE_BUDGET_INR)
    expect(leftOf(h.session)).toBeGreaterThan(0)
  })
})
