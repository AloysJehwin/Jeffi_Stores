import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('server-only', () => ({}))
const wa = vi.hoisted(() => ({ markWhatsAppRead: vi.fn<(...a: any[]) => any>() }))
vi.mock('@/lib/shared/whatsapp', () => wa)
const cap = vi.hoisted(() => ({ captureMode: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/outreach/whatsapp', () => cap)
const team = vi.hoisted(() => ({
  getConversation: vi.fn<(...a: any[]) => any>(),
  lastInboundProviderId: vi.fn<(...a: any[]) => any>(),
  updateConversation: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/team-whatsapp/store', () => team)
const take = vi.hoisted(() => ({ setTakeover: vi.fn<(...a: any[]) => any>() }))
vi.mock('@controller/lib/team-whatsapp/takeover', () => take)
const owner = vi.hoisted(() => ({
  getConversation: vi.fn<(...a: any[]) => any>(),
  markRead: vi.fn<(...a: any[]) => any>(),
  updateConversation: vi.fn<(...a: any[]) => any>(),
}))
vi.mock('@controller/lib/owner-support/store', () => owner)

import { patchTargets, updatePerson } from '@controller/lib/owner-support/person-patch'
import type { PersonDetail } from '@controller/lib/owner-support/inbox-types'

// The person: their latest owner conversation (O1) and Team chat (T1) are resolved; O3 and T2 are still open; O2 and
// T3 are older resolved ones.
const O1 = '11111111-1111-4111-8111-111111111111'
const O2 = '12222222-2222-4222-8222-222222222222'
const O3 = '13333333-3333-4333-8333-333333333333'
const T1 = '21111111-1111-4111-8111-111111111111'
const T2 = '22222222-2222-4222-8222-222222222222'
const T3 = '23333333-3333-4333-8333-333333333333'
const MEMBER = '44444444-4444-4444-8444-444444444444'
const TENANT = '55555555-5555-4555-8555-555555555555'
const by = { id: 'c-1', name: 'Test Member' }

const person = (over: Record<string, unknown> = {}) =>
  ({
    key: 'o:owner-1',
    id: O1,
    conversations: [
      { id: O1, kind: 'owner', status: 'resolved', unread: 0 },
      { id: T1, kind: 'team', status: 'resolved', unread: 0 },
      { id: O3, kind: 'owner', status: 'pending', unread: 1 },
      { id: T2, kind: 'team', status: 'open', unread: 2 },
      { id: O2, kind: 'owner', status: 'resolved', unread: 0 },
      { id: T3, kind: 'team', status: 'resolved', unread: 0 },
    ],
    owner: { id: O1, ownerId: 'owner-1' },
    ownerConversationIds: [O1, O3, O2],
    team: { id: T1, takenOverAt: null },
    teamConversationIds: [T1, T2, T3],
    ...over,
  }) as unknown as PersonDetail

const ownerRows: Record<string, any> = {
  [O1]: { id: O1, status: 'resolved', assigneeId: null, tenantId: null },
  [O3]: { id: O3, status: 'pending', assigneeId: MEMBER, tenantId: TENANT },
}
const teamRows: Record<string, any> = {
  [T1]: { id: T1, status: 'resolved', assigneeRole: null, assigneeId: null, unread: 0 },
  [T2]: { id: T2, status: 'open', assigneeRole: 'manager', assigneeId: null, unread: 2 },
  [T3]: { id: T3, status: 'resolved', assigneeRole: null, assigneeId: null, unread: 0 },
}

beforeEach(() => {
  vi.clearAllMocks()
  team.getConversation.mockReset()
  cap.captureMode.mockReturnValue(false)
  owner.getConversation.mockImplementation(async (id: string) => ownerRows[id] ?? null)
  owner.updateConversation.mockImplementation(async (id: string) => ownerRows[id] ?? null)
  team.getConversation.mockImplementation(async (id: string) => teamRows[id] ?? null)
  team.updateConversation.mockImplementation(async (id: string) => ({ id }))
  team.lastInboundProviderId.mockResolvedValue('wamid.test')
  take.setTakeover.mockResolvedValue({ id: T1 })
})

describe('patchTargets', () => {
  it('every open conversation plus the latest of each kind', () => {
    expect(patchTargets(person())).toEqual({ owner: [O1, O3], team: [T1, T2] })
  })

  it('a lead with only Team chats has no owner targets', () => {
    expect(patchTargets(person({ owner: null, conversations: [{ id: T1, kind: 'team', status: 'resolved', unread: 0 }] }))).toEqual({ owner: [], team: [T1] })
  })
})

describe('updatePerson', () => {
  it('a status goes to every open conversation and the latest of each kind, one entry each', async () => {
    const entries = await updatePerson(person(), { status: 'resolved' }, by)
    expect(owner.updateConversation.mock.calls).toEqual([
      [O1, { status: 'resolved', assigneeId: undefined, tenantId: undefined }],
      [O3, { status: 'resolved', assigneeId: undefined, tenantId: undefined }],
    ])
    expect(team.updateConversation.mock.calls).toEqual([
      [T1, { status: 'resolved', assigneeRole: undefined, assigneeId: undefined }],
      [T2, { status: 'resolved', assigneeRole: undefined, assigneeId: undefined }],
    ])
    expect(entries.map(e => [e.entityType, e.entityId])).toEqual([
      ['owner_support_conversation', O1],
      ['owner_support_conversation', O3],
      ['team_wa_conversation', T1],
      ['team_wa_conversation', T2],
    ])
    expect(entries[1]).toEqual({
      action: 'update',
      entityType: 'owner_support_conversation',
      entityId: O3,
      summary: 'Support conversation updated (status)',
      diff: { status: { from: 'pending', to: 'resolved' } },
    })
    expect(entries[3]).toEqual({
      action: 'update',
      entityType: 'team_wa_conversation',
      entityId: T2,
      summary: 'Team WhatsApp chat updated (status)',
      diff: { status: { from: 'open', to: 'resolved' } },
    })
  })

  it('a member goes to the owner conversations and the Team chats; the team role only to Team chats', async () => {
    team.getConversation
      .mockResolvedValueOnce(teamRows[T1])
      .mockResolvedValueOnce({ ...teamRows[T1], assigneeRole: 'support', assigneeId: MEMBER })
      .mockResolvedValueOnce(teamRows[T2])
      .mockResolvedValueOnce({ ...teamRows[T2], assigneeRole: 'support', assigneeId: MEMBER })
    const entries = await updatePerson(person(), { assigneeId: MEMBER, assigneeRole: 'support' }, by)
    expect(owner.updateConversation.mock.calls).toEqual([
      [O1, { status: undefined, assigneeId: MEMBER, tenantId: undefined }],
      [O3, { status: undefined, assigneeId: MEMBER, tenantId: undefined }],
    ])
    for (const [, patch] of owner.updateConversation.mock.calls) expect(patch).not.toHaveProperty('assigneeRole')
    expect(team.updateConversation.mock.calls).toEqual([
      [T1, { status: undefined, assigneeRole: 'support', assigneeId: MEMBER }],
      [T2, { status: undefined, assigneeRole: 'support', assigneeId: MEMBER }],
    ])
    expect(entries[0]).toMatchObject({ summary: 'Support conversation updated (assigneeId)', diff: { assigneeId: { from: null, to: MEMBER } } })
    expect(entries[3]).toEqual({
      action: 'update',
      entityType: 'team_wa_conversation',
      entityId: T2,
      summary: 'Team WhatsApp chat updated (assigneeRole, assigneeId)',
      diff: { assigneeRole: { from: 'manager', to: 'support' }, assigneeId: { from: null, to: MEMBER } },
    })
  })

  it('a team alone touches no owner conversation', async () => {
    await updatePerson(person(), { assigneeRole: 'support' }, by)
    expect(owner.getConversation).not.toHaveBeenCalled()
    expect(owner.updateConversation).not.toHaveBeenCalled()
    expect(team.updateConversation.mock.calls.map(c => c[0])).toEqual([T1, T2])
    expect(team.updateConversation.mock.calls[0][1]).toEqual({ status: undefined, assigneeRole: 'support', assigneeId: undefined })
  })

  it('the store goes to their latest owner conversation only', async () => {
    const entries = await updatePerson(person(), { tenantId: TENANT }, by)
    expect(owner.getConversation.mock.calls).toEqual([[O1]])
    expect(owner.updateConversation.mock.calls).toEqual([[O1, { status: undefined, assigneeId: undefined, tenantId: TENANT }]])
    expect(team.updateConversation).not.toHaveBeenCalled()
    expect(entries).toEqual([
      { action: 'update', entityType: 'owner_support_conversation', entityId: O1, summary: 'Support conversation updated (tenantId)', diff: { tenantId: { from: null, to: TENANT } } },
    ])
  })

  it('unlinking the store is a change too', async () => {
    owner.getConversation.mockImplementation(async (id: string) => (id === O1 ? { ...ownerRows[O1], tenantId: TENANT } : ownerRows[id]))
    const entries = await updatePerson(person(), { tenantId: null }, by)
    expect(owner.updateConversation.mock.calls).toEqual([[O1, { status: undefined, assigneeId: undefined, tenantId: null }]])
    expect(entries[0].diff).toEqual({ tenantId: { from: TENANT, to: null } })
  })

  it('a conversation that is gone is skipped', async () => {
    owner.getConversation.mockImplementation(async (id: string) => (id === O3 ? null : ownerRows[id]))
    team.updateConversation.mockImplementation(async (id: string) => (id === T2 ? null : { id }))
    const entries = await updatePerson(person(), { status: 'open' }, by)
    expect(owner.updateConversation.mock.calls.map(c => c[0])).toEqual([O1])
    expect(entries.map(e => e.entityId)).toEqual([O1, T1])
  })

  it('takes over their latest Team chat as the member', async () => {
    const entries = await updatePerson(person(), { takeover: true }, by)
    expect(take.setTakeover).toHaveBeenCalledWith(T1, true, by)
    expect(entries).toEqual([
      { action: 'update', entityType: 'team_wa_conversation', entityId: T1, summary: 'Team WhatsApp lead taken over', diff: { takenOver: { from: false, to: true } } },
    ])
    expect(owner.updateConversation).not.toHaveBeenCalled()
    expect(team.updateConversation).not.toHaveBeenCalled()
  })

  it('hands a taken-over chat back; the same state again, or no Team chat, changes nothing', async () => {
    const taken = person({ team: { id: T1, takenOverAt: '2026-12-20T10:00:00.000Z' } })
    const entries = await updatePerson(taken, { takeover: false }, by)
    expect(take.setTakeover).toHaveBeenCalledWith(T1, false, by)
    expect(entries[0]).toMatchObject({ summary: 'Team WhatsApp lead handed back', diff: { takenOver: { from: true, to: false } } })
    take.setTakeover.mockClear()
    expect(await updatePerson(taken, { takeover: true }, by)).toEqual([])
    expect(await updatePerson(person({ team: null, teamConversationIds: [] }), { takeover: true }, by)).toEqual([])
    expect(take.setTakeover).not.toHaveBeenCalled()
  })

  it('read: every owner conversation, and the unread Team chats with a read receipt', async () => {
    const entries = await updatePerson(person(), { read: true }, by)
    expect(owner.markRead.mock.calls).toEqual([[O1], [O3], [O2]])
    expect(team.updateConversation.mock.calls).toEqual([[T2, { read: true }]])
    expect(team.lastInboundProviderId).toHaveBeenCalledWith(T2)
    expect(wa.markWhatsAppRead).toHaveBeenCalledWith('wamid.test', 'team')
    expect(entries).toEqual([])
  })

  it('no read receipt while capturing, or with no inbound message to answer', async () => {
    cap.captureMode.mockReturnValue(true)
    await updatePerson(person(), { read: true }, by)
    expect(team.updateConversation).toHaveBeenCalledWith(T2, { read: true })
    expect(team.lastInboundProviderId).not.toHaveBeenCalled()
    expect(wa.markWhatsAppRead).not.toHaveBeenCalled()
    cap.captureMode.mockReturnValue(false)
    team.lastInboundProviderId.mockResolvedValue(null)
    await updatePerson(person(), { read: true }, by)
    expect(wa.markWhatsAppRead).not.toHaveBeenCalled()
  })
})
