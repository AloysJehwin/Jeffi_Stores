// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ query: vi.fn(), loadCallContext: vi.fn(), getOpenRun: vi.fn(), getProgramState: vi.fn(), getAgent: vi.fn(), getShowcaseById: vi.fn() }))
vi.mock('@controller/lib/outreach/workflows/engine', () => ({
  emitWorkflowEvent: vi.fn(async () => ({ resumed: 0 })),
  emitSiteEvent: vi.fn(async () => ({ resumed: 0 })),
  findWaitingContactByPhone: vi.fn(async () => null),
  advanceRun: vi.fn(async () => null),
  runDueWorkflows: vi.fn(async () => ({ listStarted: 0, resumed: 0, timedOut: 0, failed: 0 })),
  startEventTriggeredRuns: vi.fn(async () => ({ workflows: 0, candidates: 0, started: 0, skipped: 0 })),
}))
vi.mock('@controller/lib/outreach/db', () => ({ outreachPool: () => ({ query: h.query }) }))
vi.mock('@controller/lib/outreach/events', () => ({ recordEvent: vi.fn(async () => {}) }))
vi.mock('@controller/lib/outreach/program-state', () => ({ getProgramState: h.getProgramState, WINDOW_MIN: '09:30', WINDOW_MAX: '20:30' }))
vi.mock('@controller/lib/outreach/session', () => ({
  loadCallContext: h.loadCallContext,
  readVoiceSettings: async () => ({ provider: 'exotel', settings: { sarvam: { voices: { en: 'ishita', ta: 'kavya' } } } }),
  knownBrief: async () => ({}),
  hadAnsweredCall: async () => false,
  cutOffCall: async () => null,
  previewLinkSent: async () => true,
  MAX_DURATION_S: 720,
  SILENCE_S: 14,
}))
vi.mock('@controller/lib/outreach/suppress', () => ({ isSuppressed: async () => false }))
vi.mock('@controller/lib/outreach/whatsapp', () => ({ sendOutreachText: vi.fn(), sendOutreachTemplate: vi.fn(), windowOpen: () => true }))
vi.mock('@controller/lib/outreach/build', () => ({ OutreachBuildError: class extends Error {} }))
vi.mock('@controller/lib/outreach/claim', () => ({ createClaimToken: vi.fn() }))
vi.mock('@/lib/showcase/store', () => ({ getShowcaseById: h.getShowcaseById }))
vi.mock('@controller/lib/outreach/agent/runs', () => ({ getOpenRun: h.getOpenRun, createRun: vi.fn(), recordTurn: vi.fn(), handOff: vi.fn(), scheduleTask: vi.fn(), claimDueTasks: vi.fn(), finishTask: vi.fn(), pendingTaskCount: vi.fn() }))
vi.mock('@controller/lib/outreach/agent/skill/store', async orig => {
  const m = await orig<typeof import('@controller/lib/outreach/agent/skill/store')>()
  return { ...m, getAgent: h.getAgent, loadRunSkill: async () => m.builtinSkill() }
})

import { buildVoiceSession } from '@controller/lib/outreach/agent/runtime'
import { createJob } from '@controller/lib/outreach/agent/jobs'
import { builtinSkill } from '@controller/lib/outreach/agent/skill/store'
import { renderSystemPrompt } from '@controller/lib/outreach/agent/skill/render'
import { LINES } from '@controller/lib/outreach/prompt'

const NOW = new Date('2026-12-04T06:00:00Z')
const CALL = '11111111-1111-4111-8111-111111111111'
const SKILL = builtinSkill()
const FACTS = { business_name: 'Sri Ganesh Sweets', name: 'Murugan', category: 'Sweet shop', city: 'Madurai', google_rating: 4.6, review_count: 312, years_running: 12, source: 'google_maps' }
const contact = { id: 'k1', program: 'showcase-offer', kind: 'lead', phone: '+919000000012', business_name: '+919000000012', owner_name: null, category: null, city: null, language: 'en', status: 'new', consent_whatsapp_at: null, showcase_site_id: null, opted_out_at: null }

const render = (over: Record<string, unknown> = {}) =>
  renderSystemPrompt(SKILL.skill, {
    channel: 'voice', language: 'en', personaName: 'Ishita', business: 'Acme', owner: null, category: null, city: null, status: 'new', now: NOW, continuing: false,
    consentWhatsApp: false, previewStarted: false, published: false, known: {}, scriptVersion: SKILL.ref, ...over,
  } as any)

beforeEach(() => {
  vi.clearAllMocks()
  h.getProgramState.mockResolvedValue({ test_numbers: [] })
  h.getShowcaseById.mockResolvedValue(null)
  h.getOpenRun.mockResolvedValue({ id: 'r1', contact_id: 'k1', job_id: 'j1', skill_ref: SKILL.ref, status: 'active' })
})

describe('createJob with a call context', () => {
  it('stores the context on the job when a phone is given', async () => {
    h.query.mockImplementation(async (sql: string) => {
      if (sql.includes('INSERT INTO outreach_jobs')) return { rows: [{ id: 'j1', skill_id: 's1', source: 'api', inputs: {}, refs: {}, context: { facts: { a: 1 } }, due_at: new Date(), created_at: new Date(), updated_at: new Date() }] }
      if (sql.includes('INSERT INTO outreach_contacts')) return { rows: [{ id: 'k1', status: 'new', opted_out_at: null, phone: '+919000000012' }] }
      return { rows: [] }
    })
    h.getAgent.mockResolvedValue({ archived: false, status: 'active', resolved: { versionId: 'v1', skill: { meta: { audience: 'lead', inputs: {}, trigger: { dedupe: null } } } } })
    const r = await createJob({ skillId: 's1', inputs: {}, source: 'api', actor: { id: null, label: 'workflow:w1' }, phone: '+919000000012', context: { facts: { a: 1 }, instruction: 'x' } })
    expect(r.errors).toEqual([])
    const ins = h.query.mock.calls.find(c => String(c[0]).includes('INSERT INTO outreach_jobs'))!
    expect(JSON.parse(ins[1][5])).toEqual({ facts: { a: 1 }, instruction: 'x' })
  })
})

describe('renderSystemPrompt facts', () => {
  it('lists the facts humanized and the instruction', () => {
    const p = render({ facts: { source: 'google_maps', open_now: true }, instruction: 'Mention the reviews' })
    expect(p).toContain('## What we know about them (from the lead list, not confirmed)\n- Source: google_maps\n- Open now: true')
    expect(p).toContain('## For this call\nMention the reviews')
  })

  // The live case of 7 Dec: the agent quoted "4.6 stars from 312 reviews" that were another business's.
  it('holds a listing\'s numbers and place back until they agree it is their business', () => {
    const facts = { google_rating: 4.6, review_count: 312, address: '12 MG Road', source: 'google_maps' }
    const p = render({ facts })
    expect(p).toContain('## What we know about them (from the lead list, not confirmed)\n- Source: google_maps\n\n')
    expect(p).toContain('## From a public listing, not confirmed\n- Google rating: 4.6\n- Review count: 312\n- Address: 12 MG Road\nThese come from a public listing')
    const ok = render({ facts, listingConfirmed: true })
    expect(ok).not.toContain('From a public listing')
    expect(ok).toContain('- Google rating: 4.6')
  })

  it('drops the unconfirmed mark once they have said it themselves', () => {
    const p = render({ category: 'refurbished phones', city: 'Whitefield', confirmed: true, facts: { source: 'google_maps' } })
    expect(p).toContain('refurbished phones, Whitefield.')
    expect(p).not.toContain('not confirmed')
  })

  it('omits both blocks when there is nothing', () => {
    const p = render({ facts: {}, instruction: '  ' })
    expect(p).not.toContain('What we know about them')
    expect(p).not.toContain('For this call')
  })
})

describe('buildVoiceSession with a job context', () => {
  const session = (context: unknown) => {
    h.loadCallContext.mockResolvedValue({ call: { id: CALL, contact_id: 'k1', language: 'en' }, contact })
    h.query.mockImplementation(async (sql: string) => (sql.startsWith('SELECT * FROM outreach_jobs WHERE id') ? { rows: [{ id: 'j1', skill_id: 's1', contact_id: 'k1', source: 'api', inputs: {}, refs: {}, context, due_at: NOW, created_at: NOW, updated_at: NOW, ended_at: null }] } : { rows: [] }))
    return buildVoiceSession(CALL, NOW)
  }

  it('takes the business and the owner from the facts, for the prompt and the greeting, and lists the rest', async () => {
    const s = (await session({ facts: FACTS, instruction: 'Pitch the 7-day trial' }))!
    expect(s.greeting).toBe(LINES.en.opening('Priya', { business: 'Sri Ganesh Sweets', owner: 'Murugan' }))
    expect(s.systemPrompt).toContain('Sri Ganesh Sweets')
    expect(s.systemPrompt).toContain('Sweet shop, Madurai (from the lead list, not confirmed)')
    expect(s.systemPrompt).toContain('- Google rating: 4.6')
    expect(s.systemPrompt).toContain('- Review count: 312')
    expect(s.systemPrompt).toContain('- Source: google_maps')
    expect(s.systemPrompt).not.toContain('- Business name:')
    expect(s.systemPrompt).toContain('## For this call\nPitch the 7-day trial')
  })

  it('gives an address and hours from the run as known, so the agent asks for neither', async () => {
    const s = (await session({ facts: { ...FACTS, address: '3 Temple Street', hours: '8 am to 9 pm' } }))!
    expect(s.systemPrompt).toContain('3 Temple Street')
    expect(s.systemPrompt).toContain('8 am to 9 pm')
    const without = (await session({ facts: FACTS }))!
    expect(without.systemPrompt).not.toContain('Temple Street')
  })

  it('adds the recording notice to an agent\'s own greeting that has none', async () => {
    const agent = { tools: [], custom: [], meta: {}, greeting: 'Hello, this is Priya. Is this a good time?' }
    const s = (await session({ facts: FACTS, agent }))!
    expect(s.greeting).toMatch(/^Hello, this is Priya\. .*record.* Is this a good time\?$/)
    const own = { ...agent, greeting: 'Hello, this is Priya. This call may be recorded. Okay?' }
    expect((await session({ facts: FACTS, agent: own }))!.greeting).toBe(own.greeting)
    // Judged before the names were filled in (workflows/attach.ts): this one only calls a shop with such a name.
    const named = { ...agent, greeting: 'Hello, a quick call: is this Record World?', announced: false }
    expect((await session({ facts: FACTS, agent: named }))!.greeting).toBe('Just so you know, this call is being recorded. Hello, a quick call: is this Record World?')
  })

  it('tells the agent how a yes to WhatsApp is kept: with a send of the workflow, or recorded when nothing is sent', async () => {
    const step = { kind: 'node', name: 'send_menu', description: 'Sends the menu.', consent: true, inputSchema: { type: 'object', properties: {} } }
    const agent = { tools: ['recordConsent'], custom: [step], meta: {} }
    const [sends, asks] = ['call the send tool with whatsapp_consent true', 'call recordConsent with whatsapp true and their words as the quote']
    const withStep = (await session({ facts: FACTS, agent }))!.systemPrompt
    expect(withStep).toContain(sends)
    expect(withStep).not.toContain(asks)
    const without = (await session({ facts: FACTS, agent: { ...agent, custom: [] } }))!.systemPrompt
    expect(without).toContain(asks)
    expect(without).not.toContain(sends)
  })

  it('keeps the language the call was dialled in (the context language is applied at dial)', async () => {
    const s = (await session({ facts: {}, language: 'ta' }))!
    expect(s.language).toBe('en')
    expect(s.persona.name).toBe('Priya')
  })

  it('a later call takes what they said on the phone over the job’s facts', async () => {
    const said = { source: 'call', at: NOW.toISOString() }
    const told = { ...contact, category: 'refurbished phones', city: 'Whitefield, Bangalore', extra: { provenance: { whatTheyDo: said, city: said } } }
    h.loadCallContext.mockResolvedValue({ call: { id: CALL, contact_id: 'k1', language: 'en' }, contact: told })
    h.query.mockImplementation(async (sql: string) => (sql.startsWith('SELECT * FROM outreach_jobs WHERE id') ? { rows: [{ id: 'j1', skill_id: 's1', contact_id: 'k1', source: 'api', inputs: {}, refs: {}, context: { facts: FACTS }, due_at: NOW, created_at: NOW, updated_at: NOW, ended_at: null }] } : { rows: [] }))
    const s = (await buildVoiceSession(CALL, NOW))!
    expect(s.systemPrompt).toContain('refurbished phones, Whitefield, Bangalore.')
    expect(s.systemPrompt).not.toContain('Madurai')
    expect(s.systemPrompt).not.toContain('Sweet shop')
  })

  it('a test number starts from its own run: a site an earlier test left live, and its link, do not count', async () => {
    const at = '2026-12-04T05:55:00.000Z'
    h.loadCallContext.mockResolvedValue({ call: { id: CALL, contact_id: 'k1', language: 'en' }, contact: { ...contact, showcase_site_id: 's1' } })
    h.getShowcaseById.mockResolvedValue({ status: 'live', publishedAt: '2026-12-03T06:00:00.000Z', createdAt: '2026-12-03T05:00:00.000Z' })
    const prompt = async (context: Record<string, unknown>, published = false) => {
      const job = { id: 'j1', skill_id: 's1', contact_id: 'k1', source: 'api', inputs: {}, refs: {}, context: { facts: {}, ...context }, due_at: NOW, created_at: NOW, updated_at: NOW, ended_at: null }
      h.query.mockImplementation(async (sql: string) => ({ rows: sql.startsWith('SELECT * FROM outreach_jobs WHERE id') ? [job] : published && /outreach_events[\s\S]*'published'/.test(sql) ? [{}] : [] }))
      return (await buildVoiceSession(CALL, NOW))!.systemPrompt
    }
    expect(await prompt({ testRecipient: true, testSince: at })).toContain('a draft exists, but its link has not reached them yet')
    expect(h.query.mock.calls.find(c => String(c[0]).includes('outreach_messages'))![1]).toEqual(['k1', at])
    // Published again on this run: the site keeps its first date.
    expect(await prompt({ testRecipient: true, testSince: at }, true)).toContain('- Preview site: already live')
    expect(await prompt({})).toContain('- Preview site: already live')
  })

  it('puts the call node’s Gemini Live engine on the session, leaving the prompt, greeting and tools as for the pipeline', async () => {
    const engine = { kind: 'gemini_live', provider: 'google', model: 'gemini-live-1', voice: 'Kore' }
    const live = (await session({ facts: FACTS, voiceEngine: engine }))!
    const pipeline = (await session({ facts: FACTS }))!
    expect(live.voiceEngine).toEqual(engine)
    expect(pipeline).not.toHaveProperty('voiceEngine')
    expect(live.systemPrompt).toBe(pipeline.systemPrompt)
    expect(live.greeting).toBe(pipeline.greeting)
    expect(live.tools).toEqual(pipeline.tools)
    expect((await session({ facts: {}, voiceEngine: { kind: 'other' } }))!).not.toHaveProperty('voiceEngine')
  })

  it('a job without a context keeps the contact columns', async () => {
    const s = (await session({}))!
    expect(s.systemPrompt).not.toContain('What we know about them')
    expect(s.language).toBe('en')
  })
})
