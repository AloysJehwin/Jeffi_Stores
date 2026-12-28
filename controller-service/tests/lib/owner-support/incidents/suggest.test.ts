import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const said = vi.hoisted(() => ({ lastWords: vi.fn<(...a: any[]) => any>(), recentMedia: vi.fn<(...a: any[]) => any>(), recentMessages: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/said', () => said)
const store = vi.hoisted(() => ({ openIncidentsWithText: vi.fn<(...a: any[]) => any>(), reportedConversationIds: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)

import { matchesFor, reportFor, suggestions } from '@controller/lib/owner-support/incidents/suggest'
import { leadPerson, personDetail } from '../../../components/support/support-fixtures'
import { incident, media, NOW } from '../../../components/support/incidents/incident-fixtures'

const said1 = (o: Record<string, unknown> = {}) => ({ source: 'owner', conversationId: 'c1', person: 'o1', name: 'Test Owner', store: 'Test Store', channel: 'chat', text: 'payment error at checkout', at: NOW, ...o })

beforeEach(() => {
  vi.clearAllMocks()
  said.lastWords.mockResolvedValue(said1())
  said.recentMedia.mockResolvedValue([media()])
  store.reportedConversationIds.mockResolvedValue(new Set())
  store.openIncidentsWithText.mockResolvedValue([
    { ...incident({ id: 'a', title: 'Logo upload' }), text: 'Logo upload settings' },
    { ...incident({ id: 'b' }), text: 'Checkout payment error' },
  ])
})

describe('suggestions', () => {
  it('groups people writing about the same thing, leaving out what is already reported', async () => {
    said.recentMessages.mockResolvedValue([
      said1({ conversationId: 'c2', person: 'o2', text: 'Checkout page shows payment error' }),
      said1({ source: 'team', conversationId: 'w1', person: '5555550142', channel: 'whatsapp', text: 'payment error on the checkout page. '.repeat(10) }),
      said1({ conversationId: 'c3', person: 'o3', text: 'checkout payment error page' }),
      said1({ conversationId: 'c4', person: 'o4', text: '   ' }),
    ])
    store.reportedConversationIds.mockResolvedValue(new Set(['c3']))
    const out = await suggestions()
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ key: 'c2', words: ['checkout', 'error', 'page', 'payment'], people: 2 })
    expect(out[0].items.map(i => i.conversationId)).toEqual(['c2', 'w1'])
    expect(out[0].items[1].text).toHaveLength(280)
    expect('person' in out[0].items[0]).toBe(false)
  })
})

describe('matchesFor', () => {
  it('ranks the open incidents by what the person last wrote', async () => {
    const r = await matchesFor(personDetail())
    expect(said.lastWords).toHaveBeenCalledWith(['c1'], [])
    expect(r.said).toEqual({ source: 'owner', conversationId: 'c1', name: 'Test Owner', store: 'Test Store', channel: 'chat', text: 'payment error at checkout', at: NOW })
    expect(r.matches.map(i => i.id)).toEqual(['b'])
    expect('text' in r.matches[0]).toBe(false)
    expect(r.media).toEqual([media()])
  })

  it('still offers the open ones when there is nothing to match on', async () => {
    said.lastWords.mockResolvedValue(null)
    const r = await matchesFor(leadPerson())
    expect(said.recentMedia).toHaveBeenCalledWith([], ['w1'])
    expect(r.said).toBeNull()
    expect(r.matches.map(i => i.id)).toEqual(['a', 'b'])
  })
})

describe('reportFor', () => {
  it('carries what they last wrote and sent', async () => {
    expect(await reportFor(personDetail())).toEqual({
      source: 'owner', conversationId: 'c1', ownerId: 'o1', tenantId: 't1', channel: 'chat', excerpt: 'payment error at checkout', media: [media()], reportedAt: NOW,
    })
  })

  it('takes the member words and can leave the files out', async () => {
    const r = await reportFor(personDetail(), '  Cannot pay by card  ', false)
    expect(r).toMatchObject({ excerpt: 'Cannot pay by card', media: [] })
    expect(said.recentMedia).not.toHaveBeenCalled()
  })

  it('falls back to their conversation when they wrote nothing yet', async () => {
    said.lastWords.mockResolvedValue(null)
    said.recentMedia.mockResolvedValue([])
    expect(await reportFor(leadPerson())).toEqual({ source: 'team', conversationId: 'w1', ownerId: null, tenantId: null, channel: 'whatsapp', excerpt: null, media: [], reportedAt: null })
    expect(await reportFor(personDetail({ owner: null, team: null }))).toBeNull()
  })
})
