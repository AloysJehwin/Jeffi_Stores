import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/lib/shared/db', () => ({ query: vi.fn(), queryOne: vi.fn(), queryMany: vi.fn() }))
vi.mock('@/lib/shared/pubsub', () => ({ publish: vi.fn(), subscribe: vi.fn(() => () => {}) }))
vi.mock('@/lib/tenancy/tenant-context', () => ({ resolveTenantId: vi.fn(async () => 't1') }))
vi.mock('@/lib/shared/redis', () => ({ getRedisClient: vi.fn() }))
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: vi.fn() }))
vi.mock('@/lib/shared/mail-audit', () => ({ sendAuditedMail: vi.fn() }))
vi.mock('@/lib/team-hub/google-account', () => ({ accessTokenFor: vi.fn() }))
vi.mock('@/lib/region/store-region-server', () => ({ getStoreRegion: vi.fn() }))
vi.mock('@/lib/google/gmail', async orig => ({ ...(await orig<any>()), sendGmail: vi.fn() }))

import { query, queryOne, queryMany } from '@/lib/shared/db'
import { publish } from '@/lib/shared/pubsub'
import { getRedisClient } from '@/lib/shared/redis'
import { createAdminNotification } from '@/lib/shared/admin-notify'
import { sendAuditedMail } from '@/lib/shared/mail-audit'
import { accessTokenFor } from '@/lib/team-hub/google-account'
import { sendGmail } from '@/lib/google/gmail'
import { parseMentions } from '@/lib/team-hub/mentions'
import { dmKey, openDm, addMembers, removeMember, listChannels } from '@/lib/team-hub/channels'
import { listMessages, postMessage, editMessage, deleteMessage, toggleReaction } from '@/lib/team-hub/messages'
import { teamChannel } from '@/lib/team-hub/events'
import { isOnline, touchMember, lastSeen } from '@/lib/team-hub/presence'
import { sendMeetingReminders } from '@/lib/team-hub/reminders'
import { sendTeamEmail } from '@/lib/team-hub/email'
import { createMeeting } from '@/lib/team-hub/meetings'
import { getStoreRegion } from '@/lib/region/store-region-server'
import { INDIA_REGION, defaultsForCountry } from '@/lib/region/store-region'
import { TeamHubError } from '@/lib/team-hub/types'

const q1 = vi.mocked(queryOne)
const qm = vi.mocked(queryMany)

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(getRedisClient).mockReturnValue({ set: vi.fn(), get: vi.fn(async () => new Date().toISOString()) } as any)
  vi.mocked(getStoreRegion).mockResolvedValue(INDIA_REGION)
})

describe('mentions', () => {
  const m = [{ adminId: 'a', name: 'Asha Rao' }, { adminId: 'b', name: 'Asha' }, { adminId: 'c', name: 'Dev', email: 'dev.kumar@x.co' }]
  it('picks the longest matching name at a word start', () => {
    expect(parseMentions('hi @Asha Rao please look', m)).toEqual(['a'])
    expect(parseMentions('@asha, thanks', m)).toEqual(['b'])
  })
  it('matches the email local part, once per person', () => {
    expect(parseMentions('@dev.kumar and @Dev', m)).toEqual(['c'])
  })
  it('ignores an @ inside a word or an unknown name', () => {
    expect(parseMentions('mail me@Asha now, @Nobody', m)).toEqual([])
  })
})

describe('channels', () => {
  it('sorts the pair into one DM key', () => {
    expect(dmKey('b', 'a')).toBe(dmKey('a', 'b'))
  })

  it('opens a new DM, adds both members and tells them', async () => {
    q1.mockResolvedValueOnce({ 1: 1 } as any).mockResolvedValueOnce({ id: 'c1' } as any)
    expect(await openDm('a1', 'a2')).toEqual({ channelId: 'c1', created: true })
    expect(vi.mocked(query).mock.calls[0][0]).toContain('team_channel_members')
    expect(publish).toHaveBeenCalledTimes(2)
  })

  it('reuses an existing DM quietly', async () => {
    q1.mockResolvedValueOnce({ 1: 1 } as any).mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'c0' } as any)
    expect(await openDm('a1', 'a2')).toEqual({ channelId: 'c0', created: false })
    expect(publish).not.toHaveBeenCalled()
  })

  it('refuses a DM with yourself or a missing member', async () => {
    await expect(openDm('a1', 'a1')).rejects.toMatchObject({ status: 400 })
    q1.mockResolvedValueOnce(null)
    await expect(openDm('a1', 'zz')).rejects.toMatchObject({ status: 404 })
  })

  it('only owners add members, and DMs have none to manage', async () => {
    q1.mockResolvedValueOnce({ role: 'member', kind: 'group' } as any)
    await expect(addMembers('c1', 'a1', ['a2'])).rejects.toMatchObject({ status: 403 })
    q1.mockResolvedValueOnce({ role: 'owner', kind: 'dm' } as any)
    await expect(addMembers('c1', 'a1', ['a2'])).rejects.toMatchObject({ status: 400 })
  })

  it('lets a member leave but not remove others, and keeps the last owner', async () => {
    q1.mockResolvedValueOnce({ role: 'member', kind: 'group' } as any)
    await expect(removeMember('c1', 'a1', 'a2')).rejects.toMatchObject({ status: 403 })
    q1.mockResolvedValueOnce({ role: 'owner', kind: 'group' } as any).mockResolvedValueOnce({ n: '1' } as any)
    qm.mockResolvedValueOnce([{ admin_id: 'a1' }, { admin_id: 'a2' }] as any)
    await expect(removeMember('c1', 'a1', 'a1')).rejects.toMatchObject({ status: 400 })
  })

  it('names a DM after the other member and carries the unread count', async () => {
    qm.mockResolvedValueOnce([{ id: 'c1', kind: 'dm', name: null, unread: '3', muted: false, role: 'member', lm_at: null }] as any)
    qm.mockResolvedValueOnce([{ channel_id: 'c1', admin_id: 'a1', name: 'Me' }, { channel_id: 'c1', admin_id: 'a2', name: 'Asha' }] as any)
    const [c] = await listChannels('a1')
    expect(c).toMatchObject({ name: 'Asha', unread: 3, lastMessage: null })
  })
})

describe('messages', () => {
  const MEMBER = { role: 'member', kind: 'group' }
  it('404s for a non-member and never reads the messages', async () => {
    q1.mockResolvedValueOnce(null)
    await expect(listMessages('a1', 'c1')).rejects.toMatchObject({ status: 404 })
    expect(qm).not.toHaveBeenCalled()
  })

  it('pages back with a before cursor and returns oldest first', async () => {
    q1.mockResolvedValueOnce(MEMBER as any)
    qm.mockResolvedValueOnce([{ id: '2', created_at: 't2' }, { id: '1', created_at: 't1' }, { id: '0', created_at: 't0' }] as any)
    const r = await listMessages('a1', 'c1', { before: 'x', limit: 2 })
    expect(r.hasMore).toBe(true)
    expect(r.messages.map(m => m.id)).toEqual(['1', '2'])
    expect(r.hasNewer).toBe(false)
    expect(r.nextCursor).toBe('1')
    expect(qm.mock.calls[0][0]).toContain('(x.created_at, x.id) <')
  })

  it('maps records, pins and a forwarded author onto the message', async () => {
    q1.mockResolvedValueOnce(MEMBER as any)
    qm.mockResolvedValueOnce([{ id: '1', created_at: 't', records: [{ kind: 'order', id: 'o1' }], forwarded_from: 'f', forwarded_author: 'Asha', pinned_at: 'p', pinned_by: 'a2' }] as any)
    const [m] = (await listMessages('a1', 'c1')).messages
    expect(m).toMatchObject({ records: [{ kind: 'order', id: 'o1' }], forwarded: { authorName: 'Asha' }, pinnedAt: 'p', pinnedBy: 'a2' })
  })

  it('centres on a message with around and reports both directions', async () => {
    q1.mockResolvedValueOnce(MEMBER as any).mockResolvedValueOnce({ id: 'm', thread_root_id: null } as any).mockResolvedValueOnce({ id: 'm', created_at: 't' } as any)
    const older = Array.from({ length: 21 }, (_, i) => ({ id: `o${i}`, created_at: 't' }))
    qm.mockResolvedValueOnce(older as any).mockResolvedValueOnce([{ id: 'n0', created_at: 't' }] as any)
    const r = await listMessages('a1', 'c1', { around: 'm' })
    expect(r.messages).toHaveLength(22)
    expect(r.messages[20].id).toBe('m')
    expect(r).toMatchObject({ hasMore: true, hasNewer: false })
  })

  it('catches up ascending with an after cursor', async () => {
    q1.mockResolvedValueOnce(MEMBER as any)
    qm.mockResolvedValueOnce([{ id: '3' }, { id: '4' }] as any)
    const r = await listMessages('a1', 'c1', { after: 'x' })
    expect(r.messages.map(m => m.id)).toEqual(['3', '4'])
    expect(qm.mock.calls[0][0]).toContain('ASC')
  })

  it('posts, fans out to every member and notifies a mention once', async () => {
    q1.mockResolvedValueOnce(MEMBER as any)
    qm.mockResolvedValueOnce([{ admin_id: 'a1', name: 'Me', email: '' }, { admin_id: 'a2', name: 'Asha', email: '' }] as any)
    q1.mockResolvedValueOnce({ id: 'm1' } as any)
    q1.mockResolvedValueOnce({ id: 'm1', channel_id: 'c1', author_name: 'Me', body: 'hi @Asha', created_at: 't', mentions: ['a2'] } as any)
    const m = await postMessage('a1', 'c1', { body: 'hi @Asha' })
    expect(m.id).toBe('m1')
    expect(publish).toHaveBeenCalledTimes(2)
    expect(vi.mocked(publish).mock.calls.map(c => c[0]).sort()).toEqual([teamChannel('t1', 'a1'), teamChannel('t1', 'a2')].sort())
    expect(createAdminNotification).toHaveBeenCalledTimes(1)
    expect(createAdminNotification).toHaveBeenCalledWith(expect.objectContaining({ category: 'team', recipientAdminId: 'a2' }))
  })

  it('notifies the other side of a DM on its first message', async () => {
    q1.mockResolvedValueOnce({ role: 'member', kind: 'dm' } as any)
    qm.mockResolvedValueOnce([{ admin_id: 'a1', name: 'Me', email: '' }, { admin_id: 'a2', name: 'Asha', email: '' }] as any)
    q1.mockResolvedValueOnce({ id: 'm1' } as any).mockResolvedValueOnce({ id: 'm1', channel_id: 'c1', created_at: 't' } as any).mockResolvedValueOnce({ n: '1' } as any)
    await postMessage('a1', 'c1', { body: 'hello' })
    expect(createAdminNotification).toHaveBeenCalledWith(expect.objectContaining({ type: 'team_dm', recipientAdminId: 'a2' }))
  })

  it('rejects an empty or over-long message', async () => {
    q1.mockResolvedValue(MEMBER as any)
    await expect(postMessage('a1', 'c1', { body: '  ' })).rejects.toMatchObject({ status: 400 })
    await expect(postMessage('a1', 'c1', { body: 'x'.repeat(4001) })).rejects.toMatchObject({ status: 400 })
  })

  it('lets only the author edit or delete', async () => {
    q1.mockResolvedValue({ channel_id: 'c1', author_id: 'other', deleted_at: null, role: 'member', kind: 'group' } as any)
    await expect(editMessage('a1', 'm1', 'x')).rejects.toBeInstanceOf(TeamHubError)
    await expect(deleteMessage('a1', 'm1')).rejects.toMatchObject({ status: 403 })
  })

  it('toggles a reaction on, then off', async () => {
    q1.mockResolvedValueOnce({ channel_id: 'c1', author_id: 'x', deleted_at: null, role: 'member', kind: 'group' } as any)
    q1.mockResolvedValueOnce({ role: 'member', kind: 'group' } as any)
    q1.mockResolvedValueOnce({ reactions: {} } as any)
    qm.mockResolvedValue([{ admin_id: 'a1' }] as any)
    expect(await toggleReaction('a1', 'm1', 'ok')).toEqual({ ok: ['a1'] })
    q1.mockResolvedValueOnce({ channel_id: 'c1', author_id: 'x', deleted_at: null } as any)
    q1.mockResolvedValueOnce({ role: 'member', kind: 'group' } as any)
    q1.mockResolvedValueOnce({ reactions: { ok: ['a1'] } } as any)
    expect(await toggleReaction('a1', 'm1', 'ok')).toEqual({})
  })

  it('rejects a blank or spaced emoji', async () => {
    await expect(toggleReaction('a1', 'm1', 'a b')).rejects.toMatchObject({ status: 400 })
  })
})

describe('presence', () => {
  it('is online within 90 seconds of a beat', () => {
    expect(isOnline(new Date().toISOString())).toBe(true)
    expect(isOnline(new Date(Date.now() - 120_000).toISOString())).toBe(false)
    expect(isOnline(null)).toBe(false)
  })

  it('stores the beat per tenant and tells peers; leaving marks offline', async () => {
    const set = vi.fn()
    vi.mocked(getRedisClient).mockReturnValue({ set } as any)
    await touchMember('a1', { leaving: true, peers: ['a2'] })
    expect(set.mock.calls[0][0]).toBe('team:t1:seen:a1')
    expect(isOnline(set.mock.calls[0][1])).toBe(false)
    expect(publish).toHaveBeenCalledWith(teamChannel('t1', 'a2'), expect.objectContaining({ type: 'presence', online: false }))
  })

  it('reads last seen and survives a Redis failure', async () => {
    expect((await lastSeen(['a1'])).has('a1')).toBe(true)
    vi.mocked(getRedisClient).mockImplementation(() => { throw new Error('down') })
    expect((await lastSeen(['a1'])).size).toBe(0)
  })
})

describe('meetings', () => {
  const input = { title: 'Sync', startsAt: '2026-12-20T10:00:00Z', endsAt: '2026-12-20T10:30:00Z' }
  it('rejects an end before the start and bad emails before touching the database', async () => {
    await expect(createMeeting('a1', { ...input, endsAt: input.startsAt })).rejects.toMatchObject({ status: 400 })
    await expect(createMeeting('a1', { ...input, extraEmails: ['nope'] })).rejects.toMatchObject({ status: 400 })
    expect(q1).not.toHaveBeenCalled()
  })

  it('saves locally when Google is not connected', async () => {
    vi.mocked(accessTokenFor).mockResolvedValue(null)
    q1.mockResolvedValueOnce({ id: 'm1' } as any).mockResolvedValueOnce({ id: 'm1', title: 'Sync', status: 'scheduled', attendees: [] } as any)
    const m = await createMeeting('a1', { ...input, extraEmails: ['x@y.co'] })
    expect(m.synced).toBe(false)
    expect(vi.mocked(query).mock.calls[0][1]).toEqual(['m1', null, 'x@y.co'])
    expect(q1.mock.calls[0][1]?.[5]).toBe('Asia/Kolkata')
  })

  it('books a meeting without a zone on the clock of a store abroad', async () => {
    vi.mocked(getStoreRegion).mockResolvedValue({ ...defaultsForCountry('DE'), country: 'DE', isIndia: false })
    vi.mocked(accessTokenFor).mockResolvedValue(null)
    q1.mockResolvedValueOnce({ id: 'm1' } as any).mockResolvedValueOnce({ id: 'm1', title: 'Sync', status: 'scheduled', attendees: [] } as any)
    await createMeeting('a1', input)
    expect(q1.mock.calls[0][1]?.[5]).toBe('Europe/Berlin')
  })
})

describe('email and reminders', () => {
  it('sends through the caller\'s Gmail with validated, de-duplicated recipients', async () => {
    vi.mocked(accessTokenFor).mockResolvedValue({ token: 'tok', email: 'me@x.co' })
    vi.mocked(sendGmail).mockResolvedValue({ id: 'g1' })
    await sendTeamEmail('a1', { to: ['A@b.co', 'a@b.co'], subject: 'Hi', body: 'text' })
    expect(sendGmail).toHaveBeenCalledWith('tok', { from: 'me@x.co', to: ['a@b.co'], subject: 'Hi', text: 'text' })
  })

  it('refuses bad input and a missing Google connection', async () => {
    await expect(sendTeamEmail('a1', { to: [], subject: 's', body: 'b' })).rejects.toMatchObject({ status: 400 })
    await expect(sendTeamEmail('a1', { to: ['bad'], subject: 's', body: 'b' })).rejects.toMatchObject({ status: 400 })
    await expect(sendTeamEmail('a1', { to: ['a@b.co'], subject: ' ', body: 'b' })).rejects.toMatchObject({ status: 400 })
    vi.mocked(accessTokenFor).mockResolvedValue(null)
    await expect(sendTeamEmail('a1', { to: ['a@b.co'], subject: 's', body: 'b' })).rejects.toMatchObject({ status: 409 })
  })

  it('stamps due meetings first, then mails each attendee once', async () => {
    qm.mockResolvedValueOnce([{ id: 'm1', title: 'Sync', starts_at: '2026-12-20T10:00:00Z', timezone: 'Asia/Kolkata', meet_url: 'https://meet/x' }] as any)
    qm.mockResolvedValueOnce([{ email: 'a@b.co' }, { email: 'c@d.co' }] as any)
    expect(await sendMeetingReminders()).toEqual({ meetings: 1, sent: 2 })
    expect(qm.mock.calls[0][0]).toContain('reminder_sent_at = now()')
    expect(sendAuditedMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'a@b.co', kind: 'team_meeting_reminder' }))
  })

  it('keeps going when one mail fails', async () => {
    qm.mockResolvedValueOnce([{ id: 'm1', title: 'T', starts_at: '2026-12-20T10:00:00Z', timezone: 'Asia/Kolkata', meet_url: null }] as any)
    qm.mockResolvedValueOnce([{ email: 'a@b.co' }, { email: 'c@d.co' }] as any)
    vi.mocked(sendAuditedMail).mockRejectedValueOnce(new Error('ses'))
    expect((await sendMeetingReminders()).sent).toBe(1)
  })
})
