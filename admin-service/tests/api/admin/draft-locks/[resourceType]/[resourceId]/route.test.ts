import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

vi.mock('@jeffi/draft-locks', () => ({
  DRAFT_RESOURCES: { product: { readScope: 'products:read' }, brand: { readScope: 'brands:read' } },
  isDraftResourceType: vi.fn((t: string) => t === 'product' || t === 'brand'),
  viewers: vi.fn(),
}))
vi.mock('@/lib/auth/jwt', () => ({ authenticateAdmin: vi.fn() }))
vi.mock('@/lib/auth/scopes', () => ({ hasScope: vi.fn(), isPlatformOwner: vi.fn() }))
vi.mock('@/lib/shared/db', () => ({ query: vi.fn() }))
vi.mock('@/lib/admin/draft-locks', () => ({
  acquireDraftLock: vi.fn(),
  canReceiveHandover: vi.fn(),
  draftLockResponse: vi.fn(),
  getDraftLockState: vi.fn(),
  handoverCandidates: vi.fn(),
  handoverDraftLock: vi.fn(),
  releaseDraftLock: vi.fn(),
  takeoverDraftLock: vi.fn(),
}))
vi.mock('@/lib/admin/draft-requests', () => ({
  cancelDraftRequest: vi.fn(),
  closeDraftRequests: vi.fn(),
  decideDraftRequest: vi.fn(),
  draftRequestsFor: vi.fn(),
  getDraftRequest: vi.fn(),
  isDraftRequestError: vi.fn((e: any) => !!e && e.name === 'DraftRequestError'),
  requestDraft: vi.fn(),
}))
vi.mock('@/lib/admin/draft-discard', () => ({ discardDraft: vi.fn() }))

import { GET, POST, DELETE } from '@admin/app/api/(admin)/admin/draft-locks/[resourceType]/[resourceId]/route'
import { viewers } from '@jeffi/draft-locks'
import { authenticateAdmin } from '@/lib/auth/jwt'
import { hasScope, isPlatformOwner } from '@/lib/auth/scopes'
import * as locks from '@/lib/admin/draft-locks'
import * as reqs from '@/lib/admin/draft-requests'
import { discardDraft } from '@/lib/admin/draft-discard'
import { query } from '@/lib/shared/db'

const ID = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const RID = '44444444-4444-4444-8444-444444444444'
const NONE = { incoming: [], mine: null }
const reqErr = (code: string, status: number, request: unknown = null) => Object.assign(new Error(code), { name: 'DraftRequestError', code, status, request })
const ctx = (type = 'product', id = ID) => ({ params: Promise.resolve({ resourceType: type, resourceId: id }) })
const req = (method: string, body?: unknown, qs = '') =>
  new NextRequest(`http://localhost/api/admin/draft-locks/product/${ID}${qs}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })

describe('draft-locks/[resourceType]/[resourceId]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: 'a1', role: 'manager', scopes: [], email: 'a@x.in', first_name: 'Ann', last_name: 'Lee' } as any)
    vi.mocked(hasScope).mockReturnValue(true)
    vi.mocked(isPlatformOwner).mockReturnValue(false)
    vi.mocked(locks.getDraftLockState).mockResolvedValue({ draftExists: true } as any)
    vi.mocked(locks.draftLockResponse).mockReturnValue(null as any)
    vi.mocked(viewers).mockResolvedValue([] as any)
    vi.mocked(reqs.draftRequestsFor).mockResolvedValue(NONE as any)
    vi.mocked(reqs.getDraftRequest).mockResolvedValue(null as any)
    vi.mocked(locks.handoverDraftLock).mockResolvedValue({ lock: { ownerName: null } } as any)
    vi.mocked(locks.takeoverDraftLock).mockResolvedValue({ change: null } as any)
    vi.mocked(discardDraft).mockResolvedValue({ ok: true } as any)
  })

  describe('auth and target', () => {
    const calls = { GET: () => GET(req('GET'), ctx()), POST: () => POST(req('POST', { action: 'claim' }), ctx()), DELETE: () => DELETE(req('DELETE'), ctx()) }
    for (const [name, call] of Object.entries(calls)) {
      it(`${name} 401s without a session`, async () => {
        vi.mocked(authenticateAdmin).mockResolvedValue(null as any)
        expect((await call()).status).toBe(401)
      })
      it(`${name} 403s without the scope`, async () => {
        vi.mocked(hasScope).mockReturnValue(false)
        expect((await call()).status).toBe(403)
      })
    }
    it('rejects an invalid type or id (400 / 404 for DELETE)', async () => {
      expect((await GET(req('GET'), ctx('nope'))).status).toBe(400)
      expect((await POST(req('POST', { action: 'claim' }), ctx('product', 'bad'))).status).toBe(400)
      expect((await DELETE(req('DELETE'), ctx('nope'))).status).toBe(404)
    })
  })

  describe('GET', () => {
    it('returns state, me, viewers and requests', async () => {
      vi.mocked(viewers).mockResolvedValue([{ adminId: 'a2' }] as any)
      expect(await (await GET(req('GET'), ctx())).json()).toEqual({ draftExists: true, me: 'a1', viewers: [{ adminId: 'a2' }], requests: NONE })
    })
    it('includes the callers pending requests', async () => {
      const requests = { incoming: [{ id: RID }], mine: null }
      vi.mocked(reqs.draftRequestsFor).mockResolvedValue(requests as any)
      expect((await (await GET(req('GET'), ctx())).json()).requests).toEqual(requests)
      expect(reqs.draftRequestsFor).toHaveBeenCalledWith('a1', 'product', ID)
    })
    it('lists handover candidates only for writers', async () => {
      vi.mocked(locks.handoverCandidates).mockResolvedValue([{ id: 'a2' }] as any)
      expect(await (await GET(req('GET', undefined, '?candidates=1'), ctx())).json()).toEqual({ candidates: [{ id: 'a2' }] })
      vi.mocked(hasScope).mockImplementation(((_r: string, _s: string[], s: string) => s === 'products:read') as any)
      expect(await (await GET(req('GET', undefined, '?candidates=1'), ctx())).json()).toEqual({ candidates: [] })
    })
  })

  describe('POST', () => {
    it('400s on an invalid action', async () => {
      expect((await POST(req('POST', { action: 'explode' }), ctx())).status).toBe(400)
      expect((await POST(req('POST', { action: 'takeover', reason: 'x' }), ctx())).status).toBe(400)
    })
    it('claim 404s without a draft, else acquires', async () => {
      vi.mocked(locks.getDraftLockState).mockResolvedValueOnce({ draftExists: false } as any)
      expect((await POST(req('POST', { action: 'claim' }), ctx())).status).toBe(404)
      expect(locks.acquireDraftLock).not.toHaveBeenCalled()
      const res = await POST(req('POST', { action: 'claim' }), ctx())
      expect(res.status).toBe(200)
      expect(locks.acquireDraftLock).toHaveBeenCalledWith({ adminId: 'a1', role: 'manager', scopes: [], displayName: 'Ann Lee' }, 'product', ID)
    })
    it('release releases', async () => {
      await POST(req('POST', { action: 'release' }), ctx())
      expect(locks.releaseDraftLock).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'a1' }), 'product', ID, expect.anything())
    })
    it('handover rejects self and ineligible targets, else hands over', async () => {
      expect((await POST(req('POST', { action: 'handover', toAdminId: 'a1' }), ctx())).status).toBe(400)
      const self = '33333333-3333-4333-8333-333333333333'
      // A session sign-in carries no name: it is read from the admin's user row.
      vi.mocked(authenticateAdmin).mockResolvedValue({ adminId: self, role: 'm', scopes: [] } as any)
      vi.mocked(query).mockResolvedValue({ rows: [{ name: 'Sam Roe' }] } as any)
      expect((await POST(req('POST', { action: 'handover', toAdminId: self }), ctx())).status).toBe(400)
      vi.mocked(locks.canReceiveHandover).mockResolvedValue(false as any)
      expect((await POST(req('POST', { action: 'handover', toAdminId: OTHER }), ctx())).status).toBe(400)
      expect(locks.handoverDraftLock).not.toHaveBeenCalled()
      vi.mocked(locks.canReceiveHandover).mockResolvedValue(true as any)
      expect((await POST(req('POST', { action: 'handover', toAdminId: OTHER }), ctx())).status).toBe(200)
      expect(locks.handoverDraftLock).toHaveBeenCalledWith(expect.objectContaining({ displayName: 'Sam Roe' }), 'product', ID, OTHER, expect.anything())
    })
    it('takeover is owner only', async () => {
      const body = { action: 'takeover', reason: 'urgent fix' }
      expect((await POST(req('POST', body), ctx())).status).toBe(403)
      expect(locks.takeoverDraftLock).not.toHaveBeenCalled()
      vi.mocked(isPlatformOwner).mockReturnValue(true)
      expect((await POST(req('POST', body), ctx())).status).toBe(200)
      expect(locks.takeoverDraftLock).toHaveBeenCalledWith(expect.anything(), 'product', ID, 'urgent fix', expect.anything())
    })
    it('request_access passes the trimmed message and returns the state with the request', async () => {
      vi.mocked(reqs.requestDraft).mockResolvedValueOnce({ id: RID } as any)
      const res = await POST(req('POST', { action: 'request_access', message: '  pls  ' }), ctx())
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ draftExists: true, me: 'a1', requests: NONE, request: { id: RID } })
      expect(vi.mocked(reqs.requestDraft).mock.calls[0][0]).toMatchObject({ adminId: 'a1', displayName: 'Ann Lee' })
      expect(vi.mocked(reqs.requestDraft).mock.calls[0].slice(1, 4)).toEqual(['product', ID, 'pls'])
    })
    it('request_access works without a note', async () => {
      vi.mocked(reqs.requestDraft).mockResolvedValueOnce({ id: RID } as any)
      expect((await POST(req('POST', { action: 'request_access' }), ctx())).status).toBe(200)
      expect(vi.mocked(reqs.requestDraft).mock.calls[0][3]).toBeUndefined()
    })
    it('request_access 400s on a note over 500 chars', async () => {
      expect((await POST(req('POST', { action: 'request_access', message: 'x'.repeat(501) }), ctx())).status).toBe(400)
      expect(reqs.requestDraft).not.toHaveBeenCalled()
    })
    it('request_access 403s without the types write scope', async () => {
      vi.mocked(hasScope).mockImplementation(((_r: string, _s: string[], s: string) => s === 'products:read') as any)
      expect((await POST(req('POST', { action: 'request_access' }), ctx())).status).toBe(403)
      expect(reqs.requestDraft).not.toHaveBeenCalled()
    })
    it('approve and decline need a uuid requestId', async () => {
      for (const action of ['approve', 'decline']) {
        expect((await POST(req('POST', { action }), ctx())).status).toBe(400)
        expect((await POST(req('POST', { action, requestId: 'nope' }), ctx())).status).toBe(400)
      }
      expect(reqs.decideDraftRequest).not.toHaveBeenCalled()
    })
    it('approve and decline 404 when the request belongs to another draft or is missing', async () => {
      for (const action of ['approve', 'decline']) {
        vi.mocked(reqs.getDraftRequest).mockResolvedValueOnce({ id: RID, resourceType: 'product', resourceId: OTHER } as any)
        expect((await POST(req('POST', { action, requestId: RID }), ctx())).status).toBe(404)
        vi.mocked(reqs.getDraftRequest).mockResolvedValueOnce({ id: RID, resourceType: 'brand', resourceId: ID } as any)
        expect((await POST(req('POST', { action, requestId: RID }), ctx())).status).toBe(404)
        vi.mocked(reqs.getDraftRequest).mockResolvedValueOnce(null as any)
        expect((await POST(req('POST', { action, requestId: RID }), ctx())).status).toBe(404)
      }
      expect(reqs.decideDraftRequest).not.toHaveBeenCalled()
    })
    it('approve and decline decide the request with the trimmed response', async () => {
      vi.mocked(reqs.getDraftRequest).mockResolvedValue({ id: RID, resourceType: 'product', resourceId: ID } as any)
      vi.mocked(reqs.decideDraftRequest).mockResolvedValue({ request: { id: RID, state: 'x' } } as any)
      const res = await POST(req('POST', { action: 'approve', requestId: RID, response: ' go ahead ' }), ctx())
      expect(res.status).toBe(200)
      expect(await res.json()).toMatchObject({ me: 'a1', request: { id: RID, state: 'x' } })
      expect(vi.mocked(reqs.decideDraftRequest).mock.calls[0].slice(1, 4)).toEqual([RID, 'approve', 'go ahead'])
      await POST(req('POST', { action: 'decline', requestId: RID }), ctx())
      expect(vi.mocked(reqs.decideDraftRequest).mock.calls[1].slice(1, 4)).toEqual([RID, 'decline', undefined])
    })
    it('cancel_request cancels the given request, 404s for another draft', async () => {
      vi.mocked(reqs.getDraftRequest).mockResolvedValueOnce({ id: RID, resourceType: 'product', resourceId: OTHER } as any)
      expect((await POST(req('POST', { action: 'cancel_request', requestId: RID }), ctx())).status).toBe(404)
      expect(reqs.cancelDraftRequest).not.toHaveBeenCalled()
      vi.mocked(reqs.getDraftRequest).mockResolvedValueOnce({ id: RID, resourceType: 'product', resourceId: ID } as any)
      vi.mocked(reqs.cancelDraftRequest).mockResolvedValueOnce({ id: RID, state: 'cancelled' } as any)
      const res = await POST(req('POST', { action: 'cancel_request', requestId: RID }), ctx())
      expect(res.status).toBe(200)
      expect((await res.json()).request).toEqual({ id: RID, state: 'cancelled' })
      expect(vi.mocked(reqs.cancelDraftRequest).mock.calls[0][1]).toBe(RID)
    })
    it('cancel_request without an id cancels the callers own pending request, or 404s', async () => {
      expect((await POST(req('POST', { action: 'cancel_request' }), ctx())).status).toBe(404)
      expect(reqs.getDraftRequest).not.toHaveBeenCalled()
      vi.mocked(reqs.draftRequestsFor).mockResolvedValue({ incoming: [], mine: { id: RID } } as any)
      vi.mocked(reqs.getDraftRequest).mockResolvedValueOnce({ id: RID, resourceType: 'product', resourceId: ID } as any)
      vi.mocked(reqs.cancelDraftRequest).mockResolvedValueOnce({ id: RID } as any)
      expect((await POST(req('POST', { action: 'cancel_request' }), ctx())).status).toBe(200)
      expect(reqs.getDraftRequest).toHaveBeenCalledWith(RID)
    })
    it('returns a DraftRequestError with its status, code, request and the state', async () => {
      vi.mocked(reqs.requestDraft).mockRejectedValueOnce(reqErr('ALREADY_PENDING', 409, { id: RID }))
      let res = await POST(req('POST', { action: 'request_access' }), ctx())
      expect(res.status).toBe(409)
      expect(await res.json()).toMatchObject({ draftExists: true, me: 'a1', code: 'ALREADY_PENDING', request: { id: RID }, error: 'You already asked for this draft' })
      vi.mocked(reqs.getDraftRequest).mockResolvedValue({ id: RID, resourceType: 'product', resourceId: ID } as any)
      vi.mocked(reqs.decideDraftRequest).mockRejectedValueOnce(reqErr('FORBIDDEN', 403))
      res = await POST(req('POST', { action: 'approve', requestId: RID }), ctx())
      expect(res.status).toBe(403)
      expect((await res.json()).code).toBe('FORBIDDEN')
      vi.mocked(reqs.decideDraftRequest).mockRejectedValueOnce(reqErr('NOT_PENDING', 409))
      res = await POST(req('POST', { action: 'decline', requestId: RID }), ctx())
      expect(res.status).toBe(409)
      expect((await res.json()).code).toBe('NOT_PENDING')
    })
    it('release closes the requests as released', async () => {
      await POST(req('POST', { action: 'release' }), ctx())
      expect(reqs.closeDraftRequests).toHaveBeenCalledWith(expect.objectContaining({ adminId: 'a1' }), 'product', ID, 'released')
    })
    it('handover closes the requests as handover with the new holder', async () => {
      vi.mocked(locks.canReceiveHandover).mockResolvedValue(true as any)
      vi.mocked(locks.handoverDraftLock).mockResolvedValue({ lock: { ownerName: 'Bob' } } as any)
      await POST(req('POST', { action: 'handover', toAdminId: OTHER }), ctx())
      expect(reqs.closeDraftRequests).toHaveBeenCalledWith(expect.anything(), 'product', ID, 'handover', { id: OTHER, name: 'Bob' })
    })
    it('handover that is refused closes nothing', async () => {
      vi.mocked(locks.canReceiveHandover).mockResolvedValue(false as any)
      await POST(req('POST', { action: 'handover', toAdminId: OTHER }), ctx())
      expect(reqs.closeDraftRequests).not.toHaveBeenCalled()
    })
    it('takeover closes the requests as takeover only when it changed hands', async () => {
      vi.mocked(isPlatformOwner).mockReturnValue(true)
      const body = { action: 'takeover', reason: 'urgent fix' }
      vi.mocked(locks.takeoverDraftLock).mockResolvedValueOnce({ change: false } as any)
      await POST(req('POST', body), ctx())
      expect(reqs.closeDraftRequests).not.toHaveBeenCalled()
      vi.mocked(locks.takeoverDraftLock).mockResolvedValueOnce({ change: { from: 'a2' } } as any)
      await POST(req('POST', body), ctx())
      expect(reqs.closeDraftRequests).toHaveBeenCalledWith(expect.anything(), 'product', ID, 'takeover')
    })
    it('maps a lock error to its response and 500s on others', async () => {
      vi.mocked(locks.releaseDraftLock).mockRejectedValueOnce(new Error('locked'))
      vi.mocked(locks.draftLockResponse).mockReturnValueOnce(NextResponse.json({}, { status: 423 }) as any)
      expect((await POST(req('POST', { action: 'release' }), ctx())).status).toBe(423)
      vi.mocked(locks.releaseDraftLock).mockRejectedValueOnce(new Error('boom'))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      expect((await POST(req('POST', { action: 'release' }), ctx())).status).toBe(500)
    })
  })

  describe('DELETE', () => {
    it('discards through the types own discard', async () => {
      const j = await (await DELETE(req('DELETE'), ctx())).json()
      expect(j).toEqual({ success: true, draftExists: true, me: 'a1' })
      expect(discardDraft).toHaveBeenCalledWith({ adminId: 'a1', role: 'manager', scopes: [] }, 'product', ID)
    })
    it('relays a refused discard', async () => {
      vi.mocked(discardDraft).mockResolvedValue({ ok: false, status: 423, body: { error: 'held' } } as any)
      const res = await DELETE(req('DELETE'), ctx())
      expect(res.status).toBe(423)
      expect(await res.json()).toEqual({ error: 'held' })
    })
    it('500s when the discard throws', async () => {
      vi.mocked(discardDraft).mockRejectedValue(new Error('boom'))
      vi.spyOn(console, 'error').mockImplementation(() => {})
      expect((await DELETE(req('DELETE'), ctx())).status).toBe(500)
    })
  })
})
