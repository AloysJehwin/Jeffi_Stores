import { describe, it, expect, vi, beforeEach } from 'vitest'

const m = vi.hoisted(() => ({
  query: vi.fn(),
  client: { query: vi.fn() },
  createRequest: vi.fn(),
  decideRequest: vi.fn(),
  cancelRequest: vi.fn(),
  closePending: vi.fn(),
  getRequest: vi.fn(),
  requestsOn: vi.fn(),
  requestsForDrafts: vi.fn(),
  listRequests: vi.fn(),
  settleRequests: vi.fn(),
  notify: vi.fn(),
  audit: vi.fn(),
  publish: vi.fn(),
  canReceiveHandover: vi.fn(),
  describeDraft: vi.fn(),
  entityLabel: vi.fn(),
  hasScope: vi.fn(),
}))

vi.mock('@/lib/shared/db', () => ({
  query: m.query,
  withTransaction: async (fn: (c: unknown) => unknown) => fn(m.client),
}))
vi.mock('@jeffi/draft-locks', async () => {
  const actual = await vi.importActual<any>('@jeffi/draft-locks')
  return {
    DraftRequestError: actual.DraftRequestError,
    isDraftRequestError: actual.isDraftRequestError,
    REQUEST_TTL_HOURS: actual.REQUEST_TTL_HOURS,
    createRequest: m.createRequest,
    decideRequest: m.decideRequest,
    cancelRequest: m.cancelRequest,
    closePending: m.closePending,
    getRequest: m.getRequest,
    requestsOn: m.requestsOn,
    requestsForDrafts: m.requestsForDrafts,
    listRequests: m.listRequests,
    settleRequests: m.settleRequests,
  }
})
vi.mock('@/lib/shared/admin-notify', () => ({ createAdminNotification: m.notify }))
vi.mock('@/lib/shared/admin-audit', () => ({ logAdminAudit: m.audit }))
vi.mock('@/lib/admin/draft-lock-events', () => ({ publishLockEvent: m.publish }))
vi.mock('@/lib/admin/draft-locks', () => ({ canReceiveHandover: m.canReceiveHandover, describeDraft: m.describeDraft, entityLabel: m.entityLabel }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: m.hasScope }))

import {
  requestDraft,
  decideDraftRequest,
  cancelDraftRequest,
  closeDraftRequests,
  draftRequestsFor,
  draftRequestsByKey,
  settleDraftRequests,
  getDraftRequest,
  listDraftRequests,
  REQUEST_NOTIFICATION_PREFIX,
} from '@/lib/admin/draft-requests'
import { REQUEST_TTL_HOURS } from '@/lib/admin/draft-requests'
import { DraftRequestError } from '@jeffi/draft-locks'

const ACTOR = { adminId: 'holder', role: 'administrator', scopes: [] as string[], displayName: 'Hal' }
const ASKER = { adminId: 'asker', role: 'administrator', scopes: [] as string[], displayName: 'Alice' }

function req(over: Record<string, any> = {}): any {
  return {
    id: 'req-1',
    resourceType: 'product',
    resourceId: 'p1',
    requesterId: 'asker',
    requesterName: 'Alice',
    holderId: 'holder',
    holderName: 'Hal',
    message: null,
    status: 'pending',
    response: null,
    decidedById: null,
    decidedByName: null,
    createdAt: '',
    expiresAt: '',
    decidedAt: null,
    ...over,
  }
}

const notices = () => m.notify.mock.calls.map(c => c[0])

beforeEach(() => {
  vi.clearAllMocks()
  m.query.mockResolvedValue({ rows: [] })
  m.notify.mockResolvedValue(undefined)
  m.audit.mockResolvedValue(undefined)
  m.publish.mockResolvedValue(undefined)
  m.canReceiveHandover.mockResolvedValue(true)
  m.describeDraft.mockResolvedValue({ label: 'Widget', href: '/admin/products/p1/edit' })
  m.entityLabel.mockReturnValue('product')
})

describe('requestDraft', () => {
  it('creates the request, bells the holder, audits and publishes a request frame', async () => {
    m.createRequest.mockResolvedValue(req({ message: 'need it' }))
    const out = await requestDraft(ASKER, 'product', 'p1', 'need it')
    expect(out.id).toBe('req-1')
    expect(m.createRequest).toHaveBeenCalledWith(m.client, ASKER, 'product', 'p1', 'need it', expect.objectContaining({ hasScope: m.hasScope }))
    expect(m.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'draft_ask:req-1',
        category: 'drafts',
        entityType: 'product',
        entityId: 'p1',
        message: 'need it',
        link: '/admin/products/p1/edit',
        recipientAdminId: 'holder',
      })
    )
    expect(notices()[0].title).toBe('Alice asked for your product draft Widget')
    expect(m.audit).toHaveBeenCalledWith(
      expect.objectContaining({ adminId: 'asker', action: 'request_access', entityType: 'product', entityId: 'p1', metadata: expect.objectContaining({ requestId: 'req-1', holderId: 'holder', message: 'need it' }) })
    )
    expect(m.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'request', resourceType: 'product', resourceId: 'p1', lock: null, by: 'asker', byName: 'Alice', reason: 'need it' })
    )
  })
  it('uses the default text when there is no note, and a generic name', async () => {
    m.createRequest.mockResolvedValue(req())
    await requestDraft({ adminId: 'asker', role: 'administrator' }, 'product', 'p1')
    expect(notices()[0].message).toBe('Approve to hand it over, or decline.')
    expect(notices()[0].title).toBe('An admin asked for your product draft Widget')
    expect(m.publish.mock.calls[0][0]).toMatchObject({ byName: null, reason: null })
  })
  it('exposes the notification prefix', () => {
    expect(REQUEST_NOTIFICATION_PREFIX).toBe('draft_ask:')
  })
  it('propagates a DraftRequestError and writes nothing', async () => {
    m.createRequest.mockRejectedValue(new DraftRequestError('SELF'))
    await expect(requestDraft(ASKER, 'product', 'p1')).rejects.toMatchObject({ code: 'SELF' })
    expect(m.notify).not.toHaveBeenCalled()
    expect(m.audit).not.toHaveBeenCalled()
    expect(m.publish).not.toHaveBeenCalled()
  })
})

describe('decideDraftRequest approve', () => {
  const approved = req({ status: 'approved', response: 'sure' })
  const sup = req({ id: 'req-2', requesterId: 'bob', requesterName: 'Bob', status: 'superseded' })

  it('CANNOT_EDIT when the requester can no longer receive the draft', async () => {
    m.getRequest.mockResolvedValue(req())
    m.canReceiveHandover.mockResolvedValue(false)
    const err = await decideDraftRequest(ACTOR, 'req-1', 'approve').catch(e => e)
    expect(err.code).toBe('CANNOT_EDIT')
    expect(m.canReceiveHandover).toHaveBeenCalledWith('product', 'asker')
    expect(m.decideRequest).not.toHaveBeenCalled()
  })
  it('skips the edit check when the request is not pending or not the actor own', async () => {
    m.canReceiveHandover.mockResolvedValue(false)
    m.decideRequest.mockResolvedValue({ request: approved, lock: null, superseded: [] })
    m.getRequest.mockResolvedValue(req({ status: 'declined' }))
    await decideDraftRequest(ACTOR, 'req-1', 'approve')
    m.getRequest.mockResolvedValue(req({ holderId: 'someone' }))
    await decideDraftRequest(ACTOR, 'req-1', 'approve')
    expect(m.decideRequest).toHaveBeenCalledTimes(2)
  })
  it('hands over, tells everyone, clears the bell rows and audits', async () => {
    m.getRequest.mockResolvedValue(req())
    m.decideRequest.mockResolvedValue({ request: approved, lock: { lock: { epoch: 3 }, change: 'handover' }, superseded: [sup] })
    await decideDraftRequest(ACTOR, 'req-1', 'approve', 'sure')
    expect(m.decideRequest).toHaveBeenCalledWith(m.client, ACTOR, 'req-1', 'approve', 'sure', expect.objectContaining({ hasScope: m.hasScope }))
    expect(m.publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'handover', resourceId: 'p1', lock: { epoch: 3 }, by: 'holder' }))
    expect(m.publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'request_update' }))
    const n = notices()
    const a = n.find(x => x.type === 'draft_request_approved')
    expect(a).toMatchObject({ recipientAdminId: 'asker', entityType: 'draft_request', entityId: 'req-1', severity: 'info', message: 'sure' })
    const c = n.find(x => x.type === 'draft_request_closed')
    expect(c).toMatchObject({ recipientAdminId: 'bob', entityId: 'req-2' })
    expect(c.message).toBe('Hal handed it to Alice.')
    const upd = m.query.mock.calls.find(c => String(c[0]).includes('UPDATE admin_notifications') && String(c[0]).includes('type = ANY'))
    expect(upd?.[1]).toEqual([['draft_ask:req-1', 'draft_ask:req-2']])
    expect(m.audit).toHaveBeenCalledWith(
      expect.objectContaining({ adminId: 'holder', action: 'request_approve', entityType: 'product', entityId: 'p1', metadata: expect.objectContaining({ requestId: 'req-1', requesterId: 'asker', epoch: 3 }) })
    )
  })
  it('records a null epoch when there is no lock result', async () => {
    m.getRequest.mockResolvedValue(null)
    m.decideRequest.mockResolvedValue({ request: approved, lock: null, superseded: [] })
    await decideDraftRequest(ACTOR, 'req-1', 'approve')
    expect(m.audit.mock.calls[0][0].metadata.epoch).toBeNull()
  })
  it('propagates a decide error without telling anyone', async () => {
    m.getRequest.mockResolvedValue(req())
    m.decideRequest.mockRejectedValue(new DraftRequestError('NOT_PENDING'))
    await expect(decideDraftRequest(ACTOR, 'req-1', 'approve')).rejects.toMatchObject({ code: 'NOT_PENDING' })
    expect(m.notify).not.toHaveBeenCalled()
    expect(m.audit).not.toHaveBeenCalled()
  })
})

describe('decideDraftRequest decline', () => {
  it('tells the requester with a warning and audits the decline', async () => {
    const declined = req({ status: 'declined', response: 'busy' })
    m.decideRequest.mockResolvedValue({ request: declined, lock: null, superseded: [] })
    await decideDraftRequest(ACTOR, 'req-1', 'decline', 'busy')
    expect(m.getRequest).not.toHaveBeenCalled()
    expect(m.publish).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'handover' }))
    expect(notices()).toEqual([expect.objectContaining({ type: 'draft_request_declined', severity: 'warning', recipientAdminId: 'asker', message: 'busy' })])
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'request_decline', adminId: 'holder', entityId: 'p1' }))
    expect(m.publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'request_update' }))
  })
})

describe('cancelDraftRequest', () => {
  it('audits request_cancel, clears the bell row and publishes an update', async () => {
    m.cancelRequest.mockResolvedValue(req({ status: 'cancelled' }))
    const out = await cancelDraftRequest(ASKER, 'req-1')
    expect(out.status).toBe('cancelled')
    expect(m.cancelRequest).toHaveBeenCalledWith(m.client, ASKER, 'req-1')
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'asker', action: 'request_cancel', metadata: { requestId: 'req-1' } }))
    expect(m.query.mock.calls.find(c => String(c[0]).includes('type = ANY'))?.[1]).toEqual([['draft_ask:req-1']])
    expect(m.publish).toHaveBeenCalledWith(expect.objectContaining({ type: 'request_update', by: 'asker' }))
    expect(m.notify).not.toHaveBeenCalled()
  })
  it('propagates errors', async () => {
    m.cancelRequest.mockRejectedValue(new DraftRequestError('FORBIDDEN'))
    await expect(cancelDraftRequest(ASKER, 'req-1')).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(m.audit).not.toHaveBeenCalled()
  })
})

describe('closeDraftRequests', () => {
  const r1 = req({ id: 'r1', requesterId: 'u1', status: 'superseded' })

  it('does nothing when no request was pending', async () => {
    m.closePending.mockResolvedValue([])
    await closeDraftRequests(ACTOR, 'product', 'p1', 'released')
    expect(m.notify).not.toHaveBeenCalled()
    expect(m.publish).not.toHaveBeenCalled()
    expect(m.query).not.toHaveBeenCalled()
  })
  it('released: tells each requester, not the actor, and publishes one update', async () => {
    m.closePending.mockResolvedValue([r1, req({ id: 'r2', requesterId: 'holder', status: 'superseded' })])
    await closeDraftRequests(ACTOR, 'product', 'p1', 'released')
    expect(m.closePending).toHaveBeenCalledWith(m.client, 'product', 'p1', 'superseded', null)
    expect(notices()).toEqual([expect.objectContaining({ type: 'draft_request_closed', recipientAdminId: 'u1', title: 'Hal released the product draft Widget' })])
    expect(m.publish).toHaveBeenCalledTimes(1)
    expect(m.query.mock.calls.find(c => String(c[0]).includes('type = ANY'))?.[1]).toEqual([['draft_ask:r1', 'draft_ask:r2']])
  })
  it('takeover: closed notice says it was taken over', async () => {
    m.closePending.mockResolvedValue([r1])
    await closeDraftRequests(ACTOR, 'product', 'p1', 'takeover')
    expect(notices()[0].message).toBe('Hal took it over.')
  })
  it('handover: approves the new holder request, does not tell them or the actor', async () => {
    m.closePending.mockResolvedValue([
      req({ id: 'r-new', requesterId: 'u9', status: 'approved' }),
      r1,
      req({ id: 'r-self', requesterId: 'holder', status: 'superseded' }),
    ])
    await closeDraftRequests(ACTOR, 'product', 'p1', 'handover', { id: 'u9', name: 'Bob' })
    expect(m.closePending).toHaveBeenCalledWith(m.client, 'product', 'p1', 'superseded', { requesterId: 'u9', by: 'holder' })
    expect(notices()).toHaveLength(1)
    expect(notices()[0]).toMatchObject({ recipientAdminId: 'u1', message: 'Hal handed it to Bob.' })
  })
  it('handover without a name falls back to another admin; without toAdmin nothing is approved', async () => {
    m.closePending.mockResolvedValue([r1])
    await closeDraftRequests(ACTOR, 'product', 'p1', 'handover')
    expect(m.closePending).toHaveBeenCalledWith(m.client, 'product', 'p1', 'superseded', null)
    expect(notices()[0].message).toBe('Hal handed it to another admin.')
  })
  it('never throws when the DB fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.closePending.mockRejectedValue(new Error('db down'))
    await expect(closeDraftRequests(ACTOR, 'product', 'p1', 'released')).resolves.toBeUndefined()
    expect(spy).toHaveBeenCalled()
    spy.mockRestore()
  })
  it('never throws when notifying fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    m.closePending.mockResolvedValue([r1])
    m.notify.mockRejectedValue(new Error('x'))
    await expect(closeDraftRequests(ACTOR, 'product', 'p1', 'released')).resolves.toBeUndefined()
    spy.mockRestore()
  })
})

describe('draftRequestsFor', () => {
  it('splits incoming (as holder) from mine (as requester)', async () => {
    const inc = req({ id: 'a', holderId: 'me', requesterId: 'x' })
    const mine = req({ id: 'b', holderId: 'y', requesterId: 'me' })
    m.requestsOn.mockResolvedValue([inc, mine])
    const v = await draftRequestsFor('me', 'product', 'p1')
    expect(v.incoming.map(r => r.id)).toEqual(['a'])
    expect(v.mine?.id).toBe('b')
    expect(m.requestsOn).toHaveBeenCalledWith(expect.objectContaining({ query: expect.any(Function) }), 'product', 'p1')
  })
  it('mine is null when the viewer asked for nothing', async () => {
    m.requestsOn.mockResolvedValue([])
    expect(await draftRequestsFor('me', 'product', 'p1')).toEqual({ incoming: [], mine: null })
  })
  it('returns empty on error', async () => {
    m.requestsOn.mockRejectedValue(new Error('no table'))
    expect(await draftRequestsFor('me', 'product', 'p1')).toEqual({ incoming: [], mine: null })
  })
})

describe('draftRequestsByKey', () => {
  it('groups by type:id', async () => {
    m.requestsForDrafts.mockResolvedValue([
      req({ id: 'a', resourceId: 'p1', holderId: 'me', requesterId: 'x' }),
      req({ id: 'b', resourceId: 'p1', holderId: 'me', requesterId: 'y' }),
      req({ id: 'c', resourceId: 'p2', holderId: 'z', requesterId: 'me' }),
      req({ id: 'd', resourceType: 'invoice', resourceId: 'i1', holderId: 'q', requesterId: 'w' }),
    ])
    const out = await draftRequestsByKey('me', [{ type: 'product', id: 'p1' }])
    expect(out['product:p1'].incoming.map(r => r.id)).toEqual(['a', 'b'])
    expect(out['product:p1'].mine).toBeNull()
    expect(out['product:p2'].mine?.id).toBe('c')
    expect(out['invoice:i1']).toEqual({ incoming: [], mine: null })
  })
  it('returns {} on error', async () => {
    m.requestsForDrafts.mockRejectedValue(new Error('x'))
    expect(await draftRequestsByKey('me', [])).toEqual({})
  })
})

describe('getDraftRequest / listDraftRequests', () => {
  it('getDraftRequest reads through the pool', async () => {
    m.getRequest.mockResolvedValue(req())
    expect((await getDraftRequest('req-1'))?.id).toBe('req-1')
    expect(m.getRequest).toHaveBeenCalledWith(expect.anything(), 'req-1')
  })
  it('pool.query forwards to the shared query', async () => {
    m.getRequest.mockImplementation(async (pool: any) => {
      await pool.query('SELECT 1', [1])
      return null
    })
    await getDraftRequest('x')
    expect(m.query).toHaveBeenCalledWith('SELECT 1', [1])
  })
  it('listDraftRequests passes the limit by pendingOnly', async () => {
    m.listRequests.mockResolvedValue([])
    await listDraftRequests('me', 'received', ['product'], true)
    await listDraftRequests('me', 'sent', ['product'], false)
    expect(m.listRequests.mock.calls[0][1]).toEqual({ adminId: 'me', box: 'received', types: ['product'], pendingOnly: true, limit: 200 })
    expect(m.listRequests.mock.calls[1][1]).toMatchObject({ box: 'sent', pendingOnly: false, limit: 50 })
  })
})

describe('settleDraftRequests', () => {
  it('returns 0 and writes nothing when nothing settled', async () => {
    m.settleRequests.mockResolvedValue([])
    expect(await settleDraftRequests()).toBe(0)
    expect(m.notify).not.toHaveBeenCalled()
    expect(m.query).not.toHaveBeenCalled()
  })
  it('tells expired requesters and audits request_expire with a null admin', async () => {
    m.settleRequests.mockResolvedValue([req({ id: 'e1', status: 'expired' })])
    expect(await settleDraftRequests()).toBe(1)
    expect(notices()[0]).toMatchObject({ type: 'draft_request_expired', recipientAdminId: 'asker', entityId: 'e1' })
    expect(notices()[0].message).toBe(`Hal did not answer within ${REQUEST_TTL_HOURS} hours.`)
    expect(m.audit).toHaveBeenCalledTimes(1)
    expect(m.audit).toHaveBeenCalledWith(expect.objectContaining({ adminId: null, action: 'request_expire', entityId: 'p1', metadata: { requestId: 'e1', requesterId: 'asker', holderId: 'holder' } }))
    expect(m.query.mock.calls.find(c => String(c[0]).includes('type = ANY'))?.[1]).toEqual([['draft_ask:e1']])
  })
  it('superseded requesters get the closed notice and no audit', async () => {
    m.settleRequests.mockResolvedValue([req({ id: 's1', status: 'superseded' }), req({ id: 'e1', status: 'expired' })])
    expect(await settleDraftRequests()).toBe(2)
    const n = notices()
    expect(n[0]).toMatchObject({ type: 'draft_request_closed', message: 'The draft was published, discarded or changed hands.' })
    expect(n[1].type).toBe('draft_request_expired')
    expect(m.audit).toHaveBeenCalledTimes(1)
  })
  it('falls back to generic names when the holder or requester is unknown', async () => {
    m.settleRequests.mockResolvedValue([req({ status: 'expired', holderName: null, requesterName: null })])
    await settleDraftRequests()
    expect(notices()[0].message).toContain('The holder did not answer')
    expect(m.audit.mock.calls[0][0].summary).toContain("An admin's request")
  })
})
