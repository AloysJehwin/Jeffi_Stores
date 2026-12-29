import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const inbox = vi.hoisted(() => ({ getPerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/inbox', () => inbox)
const reply = vi.hoisted(() => ({ replyToPerson: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/owner-support/reply', () => reply)
const store = vi.hoisted(() => ({
  addEvent: vi.fn<(...a: any[]) => any>(),
  claimReports: vi.fn<(...a: any[]) => any>(),
  dbNow: vi.fn<(...a: any[]) => any>(),
  listReports: vi.fn<(...a: any[]) => any>(),
  markIncidentNotified: vi.fn<(...a: any[]) => any>(),
  markNotified: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/incidents/store', () => store)

import { pickChannel, planNotice, publicTarget, sendNotice } from '@controller/lib/owner-support/incidents/notify'
import { channelState, leadPerson, personDetail } from '../../../components/support/support-fixtures'
import { NOW, report } from '../../../components/support/incidents/incident-fixtures'

const author = { id: 'c-1', name: 'Test Member' }
const told = { state: 'sent' as const, error: null, at: NOW }
const sentOk = { ok: true, message: { id: 'm1', owner: { status: 'sent', error: null } }, target: { kind: 'owner', id: 'c1' } }
const lead = (o: Parameters<typeof report>[0] = {}) => report({ source: 'team', conversationId: 'w1', reporter: 'p:919800000001', ownerId: null, channel: 'whatsapp', ...o })

beforeEach(() => {
  vi.clearAllMocks()
  store.listReports.mockResolvedValue([])
  store.addEvent.mockResolvedValue({})
  store.claimReports.mockImplementation(async (ids: string[]) => ids)
  store.dbNow.mockResolvedValue('2026-12-10 00:00:00+00')
  inbox.getPerson.mockImplementation(async (id: string) => (id === 'w1' ? leadPerson() : personDetail()))
  reply.replyToPerson.mockResolvedValue(sentOk)
})

describe('pickChannel', () => {
  it('answers on the channel they reported on while it reaches them', () => {
    const p = personDetail({ channels: [channelState('chat'), channelState('email')], replyChannel: 'chat' })
    expect(pickChannel(p, 'email')).toEqual({ channel: 'email', via: 'text', refusal: null })
  })

  it('falls back to where their replies go', () => {
    const p = personDetail({ channels: [channelState('email', { reachable: false, refusal: 'no_email' }), channelState('chat')], replyChannel: 'chat' })
    expect(pickChannel(p, 'email')).toEqual({ channel: 'chat', via: 'text', refusal: null })
  })

  it('uses the approved template once the WhatsApp window is closed', () => {
    const p = leadPerson({ channels: [channelState('whatsapp', { number: 'team', windowOpen: false })] })
    expect(pickChannel(p, 'whatsapp')).toEqual({ channel: 'whatsapp', via: 'template', refusal: null })
  })

  it('says why nobody can be reached', () => {
    const p = personDetail({ channels: [channelState('whatsapp', { reachable: false, refusal: 'opted_out' })], replyChannel: null })
    expect(pickChannel(p, 'whatsapp')).toEqual({ channel: null, via: null, refusal: 'opted_out' })
    expect(pickChannel(personDetail({ channels: [] }), 'chat')).toEqual({ channel: null, via: null, refusal: 'no_channel' })
    expect(pickChannel(null, 'chat')).toEqual({ channel: null, via: null, refusal: 'not_found' })
  })
})

describe('planNotice', () => {
  it('reaches each person once, however many of their conversations reported it; told with one, told', async () => {
    store.listReports.mockResolvedValue([report({ id: 'r1' }), report({ id: 'r2', conversationId: 'c2', notify: told }), lead({ id: 'r3' })])
    const plan = await planNotice('i1')
    expect(plan.map(publicTarget)).toEqual([
      { conversationId: 'c1', name: 'Test Owner', channel: 'chat', via: 'text', refusal: null, reports: 2, told: true },
      { conversationId: 'w1', name: 'Lead Person', channel: 'whatsapp', via: 'text', refusal: null, reports: 1, told: false },
    ])
    expect(plan[0].reportIds).toEqual(['r1', 'r2'])
    expect(inbox.getPerson).toHaveBeenCalledWith('c1', { ids: ['c1', 'c2'], ownerId: 'o1' })
    expect(inbox.getPerson).toHaveBeenCalledWith('w1', { ids: ['w1'], ownerId: null })
  })

  it('counts a number the inbox filed under an owner as a person of its own', async () => {
    // The inbox puts both conversations under one person; only the owner's Help chat names them.
    inbox.getPerson.mockResolvedValue(personDetail())
    store.listReports.mockResolvedValue([report({ id: 'r1' }), report({ id: 'r2', conversationId: 'c9', reporter: 'p:919800000009', ownerId: null, channel: 'whatsapp', notify: told })])
    const plan = await planNotice('i1')
    expect(plan.map(t => [t.conversationId, t.reports, t.told])).toEqual([['c1', 1, false], ['c9', 1, true]])
    expect(inbox.getPerson).toHaveBeenCalledWith('c9', { ids: ['c9'], ownerId: null })
  })

  it('keeps someone it cannot look up, by their conversation', async () => {
    store.listReports.mockResolvedValue([report({ name: 'Gone Owner' })])
    inbox.getPerson.mockRejectedValue(new Error('down'))
    expect((await planNotice('i1')).map(publicTarget)).toEqual([{ conversationId: 'c1', name: 'Gone Owner', channel: null, via: null, refusal: 'not_found', reports: 1, told: false }])
  })
})

describe('sendNotice', () => {
  beforeEach(() => store.listReports.mockResolvedValue([report({ id: 'r1' }), lead({ id: 'r2', notify: told })]))

  it('tells only who was not told yet, and stamps the incident', async () => {
    expect(await sendNotice('i1', 'It is fixed now', author)).toEqual({ sent: 1, failed: 0, refused: 0 })
    expect(reply.replyToPerson).toHaveBeenCalledTimes(1)
    expect(reply.replyToPerson.mock.calls[0][0]).toMatchObject({ channel: 'chat', kind: 'message', body: 'It is fixed now', author })
    expect(store.markNotified).toHaveBeenCalledWith(['r1'], 'sent', null)
    expect(store.addEvent).toHaveBeenCalledWith('i1', { kind: 'notify', body: 'It is fixed now', to: '1/0/0', actor: author })
    expect(store.markIncidentNotified).toHaveBeenCalledWith('i1')
  })

  it('tells everyone again when asked', async () => {
    expect(await sendNotice('i1', 'Fixed', author, true)).toEqual({ sent: 2, failed: 0, refused: 0 })
    // Told before this run started, never by it.
    expect(store.claimReports.mock.calls).toEqual([[['r1'], '2026-12-10 00:00:00+00'], [['r2'], '2026-12-10 00:00:00+00']])
  })

  it("takes a person's reports right before their message; one another run has gets nothing", async () => {
    store.listReports.mockResolvedValue([report({ id: 'r1' }), lead({ id: 'r2' })])
    store.claimReports.mockImplementation(async (ids: string[]) => (ids.includes('r1') ? [] : ids))
    expect(await sendNotice('i1', 'Fixed', author)).toEqual({ sent: 1, failed: 0, refused: 0 })
    expect(store.claimReports.mock.calls).toEqual([[['r1'], null], [['r2'], null]])
    expect(reply.replyToPerson).toHaveBeenCalledTimes(1)
    expect(reply.replyToPerson.mock.calls[0][0]).toMatchObject({ channel: 'whatsapp' })
    expect(store.markNotified.mock.calls).toEqual([[['r2'], 'sent', null]])
  })

  it('records refusals and failed sends, and stamps nothing without a message out', async () => {
    store.listReports.mockResolvedValue([report({ id: 'r1' })])
    reply.replyToPerson.mockResolvedValueOnce({ ok: false, code: 'no_consent' })
    expect(await sendNotice('i1', 'Fixed', author)).toEqual({ sent: 0, failed: 0, refused: 1 })
    expect(store.markNotified).toHaveBeenLastCalledWith(['r1'], 'refused', 'no_consent')
    reply.replyToPerson.mockResolvedValueOnce({ ok: true, message: { id: 'm2', owner: { status: 'failed', error: 'bounced' } }, target: {} })
    expect(await sendNotice('i1', 'Fixed', author)).toEqual({ sent: 0, failed: 1, refused: 0 })
    expect(store.markNotified).toHaveBeenLastCalledWith(['r1'], 'failed', 'bounced')
    reply.replyToPerson.mockRejectedValueOnce(new Error('timeout'))
    expect(await sendNotice('i1', 'Fixed', author)).toEqual({ sent: 0, failed: 1, refused: 0 })
    expect(store.markNotified).toHaveBeenLastCalledWith(['r1'], 'failed', 'send_failed')
    expect(store.addEvent).toHaveBeenCalledTimes(3)
    expect(store.markIncidentNotified).not.toHaveBeenCalled()
  })

  it('sends nothing to somebody told already when another of their conversations is added', async () => {
    store.listReports.mockResolvedValue([report({ id: 'r1', notify: told }), report({ id: 'r2', conversationId: 'c2' })])
    expect(await sendNotice('i1', 'Fixed', author)).toEqual({ sent: 0, failed: 0, refused: 0 })
    expect(store.claimReports).not.toHaveBeenCalled()
    expect(reply.replyToPerson).not.toHaveBeenCalled()
  })

  it('writes nothing when everyone was told', async () => {
    store.listReports.mockResolvedValue([report({ notify: told })])
    expect(await sendNotice('i1', 'Fixed', author)).toEqual({ sent: 0, failed: 0, refused: 0 })
    expect(reply.replyToPerson).not.toHaveBeenCalled()
    expect(store.addEvent).not.toHaveBeenCalled()
    expect(store.markIncidentNotified).not.toHaveBeenCalled()
  })

  it('counts someone without a channel as not reachable', async () => {
    store.listReports.mockResolvedValue([report({ id: 'r1' })])
    inbox.getPerson.mockResolvedValue(personDetail({ channels: [channelState('chat', { reachable: false, refusal: 'no_owner' })] }))
    expect(await sendNotice('i1', 'Fixed', author)).toEqual({ sent: 0, failed: 0, refused: 1 })
    expect(store.markNotified).toHaveBeenCalledWith(['r1'], 'refused', 'no_owner')
    expect(reply.replyToPerson).not.toHaveBeenCalled()
  })
})
